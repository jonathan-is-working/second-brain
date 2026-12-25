//! Authenticated HTTP access to the same Rust operations used by `sb`.
//! A durable SQLite queue serializes mutations. Reads use independent connections.
use crate::{Brain, actions, calendar, connect, db, ingest, planner, retrieval, synth, tasks};
use anyhow::{Context, Result, bail, ensure};
use rusqlite::{OptionalExtension, params};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::collections::HashMap;
use std::fs::{File, OpenOptions};
use std::io::Read;
use std::path::{Component, Path, PathBuf};
use std::sync::{
    Arc,
    atomic::{AtomicBool, Ordering},
    mpsc,
};
use std::time::Duration;
use tiny_http::{Header, Method, Request, Response, StatusCode};

const MAX_BODY: usize = 1_048_576;
const KINDS: &[&str] = &[
    "ingest",
    "task_add",
    "task_edit",
    "task_status",
    "task_delete",
    "plan",
    "session",
    "session_move",
    "ask",
    "synth",
    "undo",
    "connect",
    "reprocess",
    "briefing",
    "consolidate",
    "memory_retract",
    "unlink",
    "calendar_sync",
    "event",
    "event_delete",
    "event_update",
    "calendar_block",
    "calendar_delete",
    "calendar_restore",
    "reset",
    "ui_language",
    "journal_save",
];

/// Held until dropped, including when a process exits unexpectedly.
pub struct Lock(File);
impl Drop for Lock {
    fn drop(&mut self) {
        #[cfg(unix)]
        unsafe {
            libc::flock(std::os::fd::AsRawFd::as_raw_fd(&self.0), libc::LOCK_UN);
        }
    }
}
fn lock(home: &Path, name: &str, wait: bool) -> Result<Lock> {
    let file =
        OpenOptions::new().create(true).truncate(false).read(true).write(true).open(home.join("data").join(name))?;
    #[cfg(unix)]
    {
        let flags = libc::LOCK_EX | if wait { 0 } else { libc::LOCK_NB };
        let result = unsafe { libc::flock(std::os::fd::AsRawFd::as_raw_fd(&file), flags) };
        ensure!(result == 0, "another process holds {name}");
    }
    Ok(Lock(file))
}
/// CLI mutations and workers use this same lock to protect multi-step operations.
pub fn operation_lock(home: &Path) -> Result<Lock> {
    lock(home, "operation.lock", true)
}
/// The daemon and HTTP service are alternative background controllers.
pub fn controller_lock(home: &Path) -> Result<Lock> {
    lock(home, "controller.lock", false)
}

#[derive(Debug, Serialize, Deserialize)]
pub struct JobRequest {
    pub request_id: String,
    pub kind: String,
    #[serde(default)]
    pub payload: Value,
}
#[derive(Debug, Serialize)]
pub struct Job {
    pub id: String,
    pub kind: String,
    pub status: String,
    pub result: Option<Value>,
    pub error: Option<String>,
}
type JobRow = (String, String, String, Option<String>, Option<String>);
fn schema(brain: &Brain) -> Result<()> {
    brain.conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS api_jobs (
        id TEXT PRIMARY KEY, kind TEXT NOT NULL, payload TEXT NOT NULL,
        status TEXT NOT NULL, result TEXT, error TEXT, attempts INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );",
    )?;
    Ok(())
}
fn job(brain: &Brain, id: &str) -> Result<Option<Job>> {
    let row: Option<JobRow> = brain
        .conn
        .query_row("SELECT id,kind,status,result,error FROM api_jobs WHERE id=?1", [id], |r| {
            Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?))
        })
        .optional()?;
    row.map(|(id, kind, status, result, error)| {
        Ok(Job { id, kind, status, result: result.map(|s| serde_json::from_str(&s)).transpose()?, error })
    })
    .transpose()
}
fn enqueue(brain: &Brain, req: &JobRequest) -> Result<Job> {
    ensure!(
        !req.request_id.is_empty()
            && req.request_id.len() <= 128
            && req.request_id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_'),
        "invalid request_id"
    );
    ensure!(KINDS.contains(&req.kind.as_str()), "unsupported job kind");
    ensure!(req.payload.is_object(), "payload must be an object");
    let payload = serde_json::to_string(&req.payload)?;
    brain.conn.execute(
        "INSERT OR IGNORE INTO api_jobs(id,kind,payload,status) VALUES(?1,?2,?3,'queued')",
        params![req.request_id, req.kind, payload],
    )?;
    let (kind, stored): (String, String) =
        brain.conn.query_row("SELECT kind,payload FROM api_jobs WHERE id=?1", [&req.request_id], |r| {
            Ok((r.get(0)?, r.get(1)?))
        })?;
    ensure!(
        kind == req.kind && serde_json::from_str::<Value>(&stored)? == req.payload,
        "request_id already used for a different operation"
    );
    job(brain, &req.request_id)?.context("job disappeared")
}

/// How the HTTP service is exposed.
pub enum Mode {
    /// Private API for remote clients (the Android app), behind HTTPS or a private network.
    /// SB_API_TOKEN supplies a revocable credential; changing it and restarting revokes old clients.
    Api { origins: Vec<String> },
    /// Web UI (and the same API): a fresh token per run, handed to the browser in the URL
    /// fragment (never sent to the server or logged). On a server, SB_API_TOKEN (hex) makes it
    /// stable so the app and a bookmark keep working across restarts. Runs alongside the
    /// daemon: every mutation still takes the operation lock.
    Web { open: bool, origins: Vec<String> },
}

/// Start behind an HTTPS reverse proxy or an encrypted private network endpoint.
pub fn run(home: &Path, bind: &str, origins: Vec<String>) -> Result<()> {
    serve(home, bind, Mode::Api { origins })
}

pub fn serve(home: &Path, bind: &str, mode: Mode) -> Result<()> {
    let web = matches!(mode, Mode::Web { .. });
    let _controller = if web { None } else { Some(controller_lock(home)?) };
    let (secret, fixed_token) = access_token(web, std::env::var("SB_API_TOKEN").ok())?;
    let brain = Brain::open(home)?;
    schema(&brain)?;
    // An interrupted operation may already have committed side effects. Preserve its record
    // for explicit review rather than silently running it a second time.
    brain.conn.execute("UPDATE api_jobs SET status='failed',error='Service interrupted. Check the activity log before retrying.',updated_at=CURRENT_TIMESTAMP WHERE status='running'", [])?;
    let http = tiny_http::Server::http(bind).map_err(|e| anyhow::anyhow!("HTTP listener: {e}"))?;
    let port = http.server_addr().to_ip().map(|a| a.port()).context("HTTP listener has no TCP address")?;
    let origins = match mode {
        Mode::Api { origins } => origins,
        Mode::Web { open, origins } => {
            let url = format!("http://127.0.0.1:{port}/#token={secret}");
            if fixed_token {
                // A long-lived secret must not end up in a service log.
                println!("Second Brain web UI on port {port}: open it with #token=<SB_API_TOKEN>");
            } else {
                println!("Second Brain web UI: {url}\n(local only, Ctrl-C to stop)");
            }
            if open {
                open_browser(&url);
            }
            let mut all = vec![format!("http://127.0.0.1:{port}"), format!("http://localhost:{port}")];
            all.extend(origins);
            all
        }
    };
    let stop = Arc::new(AtomicBool::new(false));
    let signal = stop.clone();
    ctrlc::set_handler(move || {
        signal.store(true, Ordering::SeqCst);
    })?;
    let (tx, rx) = mpsc::channel();
    let worker_home = home.to_path_buf();
    let worker_stop = stop.clone();
    let worker = std::thread::spawn(move || worker_loop(&worker_home, rx, worker_stop));
    tracing::info!(%bind, "Second Brain API ready");
    while !stop.load(Ordering::SeqCst) {
        if let Some(req) = http.recv_timeout(Duration::from_millis(250))? {
            if web && let Some((body, content_type)) = static_asset(&req) {
                let mut res = Response::from_string(body);
                for (name, value) in [
                    ("Content-Type", content_type),
                    ("Cache-Control", "no-cache"),
                    ("X-Content-Type-Options", "nosniff"),
                    ("Referrer-Policy", "no-referrer"),
                    (
                        "Content-Security-Policy",
                        "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'",
                    ),
                ] {
                    res.add_header(Header::from_bytes(name, value).unwrap());
                }
                let _ = req.respond(res);
                continue;
            }
            handle(req, &brain, &secret, &origins, &tx);
        }
    }
    drop(tx);
    worker.join().map_err(|_| anyhow::anyhow!("worker panicked"))??;
    Ok(())
}

/// The access token and whether it is fixed (SB_API_TOKEN) rather than fresh for this run.
fn access_token(web: bool, fixed: Option<String>) -> Result<(String, bool)> {
    Ok(match (web, fixed.filter(|s| !s.is_empty())) {
        (_, Some(secret)) => {
            ensure!(secret.len() >= 24, "SB_API_TOKEN must contain at least 24 characters");
            // The web UI reads its token from the URL fragment as lowercase hex.
            ensure!(
                !web || secret.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b)),
                "SB_API_TOKEN must be lowercase hex for the web UI (openssl rand -hex 32)"
            );
            (secret, true)
        }
        (true, None) => {
            let mut bytes = [0u8; 24];
            getrandom::getrandom(&mut bytes).map_err(|e| anyhow::anyhow!("rng: {e}"))?;
            (hex::encode(bytes), false)
        }
        (false, None) => bail!("set SB_API_TOKEN to a random secret (at least 24 characters)"),
    })
}

/// The web UI: static files compiled into the binary; they hold no data.
const HTML: &str = "text/html; charset=utf-8";
const CSS: &str = "text/css; charset=utf-8";
const JS: &str = "text/javascript; charset=utf-8";
const ASSETS: &[(&str, &str, &str)] = &[
    ("/", include_str!("../web/index.html"), HTML),
    ("/css/base.css", include_str!("../web/css/base.css"), CSS),
    ("/css/tasks.css", include_str!("../web/css/tasks.css"), CSS),
    ("/css/today.css", include_str!("../web/css/today.css"), CSS),
    ("/css/calendar.css", include_str!("../web/css/calendar.css"), CSS),
    ("/css/journal.css", include_str!("../web/css/journal.css"), CSS),
    ("/css/knowledge.css", include_str!("../web/css/knowledge.css"), CSS),
    ("/css/graph.css", include_str!("../web/css/graph.css"), CSS),
    ("/css/activity.css", include_str!("../web/css/activity.css"), CSS),
    ("/css/palette.css", include_str!("../web/css/palette.css"), CSS),
    ("/css/collections.css", include_str!("../web/css/collections.css"), CSS),
    ("/js/core.js", include_str!("../web/js/core.js"), JS),
    ("/js/tasks.js", include_str!("../web/js/tasks.js"), JS),
    ("/js/schedule.js", include_str!("../web/js/schedule.js"), JS),
    ("/js/calendar.js", include_str!("../web/js/calendar.js"), JS),
    ("/js/today.js", include_str!("../web/js/today.js"), JS),
    ("/js/journal.js", include_str!("../web/js/journal.js"), JS),
    ("/js/knowledge.js", include_str!("../web/js/knowledge.js"), JS),
    ("/js/graph.js", include_str!("../web/js/graph.js"), JS),
    ("/js/activity.js", include_str!("../web/js/activity.js"), JS),
    ("/js/palette.js", include_str!("../web/js/palette.js"), JS),
    ("/js/collections.js", include_str!("../web/js/collections.js"), JS),
    ("/js/main.js", include_str!("../web/js/main.js"), JS),
];

fn static_asset(req: &Request) -> Option<(&'static str, &'static str)> {
    if *req.method() != Method::Get {
        return None;
    }
    let path = req.url().split(['?', '#']).next().unwrap_or("");
    let path = if path == "/index.html" { "/" } else { path };
    ASSETS.iter().find(|(p, _, _)| *p == path).map(|(_, body, mime)| (*body, *mime))
}

fn open_browser(url: &str) {
    let opener = if cfg!(target_os = "macos") { "open" } else { "xdg-open" };
    let _ = std::process::Command::new(opener)
        .arg(url)
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .spawn();
}
fn worker_loop(home: &Path, wake: mpsc::Receiver<()>, stop: Arc<AtomicBool>) -> Result<()> {
    while !stop.load(Ordering::SeqCst) {
        let brain = Brain::open(home)?;
        let next: Option<(String, String, String)> = brain
            .conn
            .query_row(
                "SELECT id,kind,payload FROM api_jobs WHERE status='queued' ORDER BY created_at,rowid LIMIT 1",
                [],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
            )
            .optional()?;
        if let Some((id, kind, payload)) = next {
            let _guard = operation_lock(home)?;
            brain.conn.execute(
                "UPDATE api_jobs SET status='running',attempts=attempts+1,updated_at=CURRENT_TIMESTAMP WHERE id=?1",
                [&id],
            )?;
            let result =
                serde_json::from_str(&payload).map_err(anyhow::Error::from).and_then(|p| execute(brain, &kind, &p));
            let conn = db::open(&home.join("data/brain.db"))?;
            match result {
                Ok(value) => {
                    conn.execute("UPDATE api_jobs SET status='done',result=?2,error=NULL,updated_at=CURRENT_TIMESTAMP WHERE id=?1", params![id,serde_json::to_string(&value)?])?;
                }
                Err(error) => {
                    conn.execute(
                        "UPDATE api_jobs SET status='failed',error=?2,updated_at=CURRENT_TIMESTAMP WHERE id=?1",
                        params![id, format!("{error:#}")],
                    )?;
                }
            }
        } else {
            let _ = wake.recv_timeout(Duration::from_millis(500));
        }
    }
    Ok(())
}
fn authorized(actual: &str, secret: &str) -> bool {
    let expected = format!("Bearer {secret}");
    actual.len() == expected.len() && actual.bytes().zip(expected.bytes()).fold(0u8, |diff, (a, b)| diff | (a ^ b)) == 0
}
fn header(req: &Request, name: &'static str) -> Option<String> {
    req.headers().iter().find(|h| h.field.equiv(name)).map(|h| h.value.as_str().to_string())
}
fn handle(mut req: Request, brain: &Brain, secret: &str, extra_origins: &[String], wake: &mpsc::Sender<()>) {
    let origin = header(&req, "Origin");
    let allowed = origin.as_deref().is_none_or(|o| {
        ["http://localhost", "https://localhost", "capacitor://localhost", "http://localhost:5173"].contains(&o)
            || extra_origins.iter().any(|a| a == o)
    });
    let method = req.method().clone();
    let response: Result<(u16, Value)> = (|| {
        ensure!(allowed, "origin is not allowed");
        if method == Method::Options {
            return Ok((204, Value::Null));
        }
        if !authorized(&header(&req, "Authorization").unwrap_or_default(), secret) {
            return Ok((401, json!({"error":"Authentication required"})));
        }
        let url = reqwest::Url::parse(&format!("http://localhost{}", req.url()))?;
        let path = url.path().strip_prefix("/v1/").context("unknown API version")?;
        let query = url.query_pairs().map(|(k, v)| (k.into_owned(), v.into_owned())).collect::<HashMap<_, _>>();
        match (method.clone(), path) {
            (Method::Get, "health") => Ok((200, json!({"ok":true,"version":1}))),
            (Method::Get, p) if p.starts_with("jobs/") => match job(brain, &p[5..])? {
                Some(j) => Ok((200, serde_json::to_value(j)?)),
                None => Ok((404, json!({"error":"Job not found"}))),
            },
            (Method::Post, "jobs") => {
                let mut body = Vec::new();
                std::io::Read::take(req.as_reader(), (MAX_BODY + 1) as u64).read_to_end(&mut body)?;
                ensure!(body.len() <= MAX_BODY, "request body too large");
                let request: JobRequest = serde_json::from_slice(&body)?;
                let result = enqueue(brain, &request)?;
                let _ = wake.send(());
                Ok((202, serde_json::to_value(result)?))
            }
            (Method::Post, p) if p.starts_with("jobs/") && p.ends_with("/retry") => {
                let id = p.strip_prefix("jobs/").unwrap().strip_suffix("/retry").unwrap();
                let n = brain.conn.execute("UPDATE api_jobs SET status='queued',error=NULL,updated_at=CURRENT_TIMESTAMP WHERE id=?1 AND status='failed' AND attempts<3",[id])?;
                ensure!(n == 1, "job cannot be retried (must be failed and below three attempts)");
                let _ = wake.send(());
                Ok((202, serde_json::to_value(job(brain, id)?.context("job missing")?)?))
            }
            (Method::Get, p) => Ok((200, crate::api_reads::read(brain, p, &query)?)),
            _ => Ok((404, json!({"error":"Route not found"}))),
        }
    })();
    let (status, value) = response.unwrap_or_else(|e| (400, json!({"error":format!("{e:#}")})));
    let mut res = Response::from_string(value.to_string()).with_status_code(StatusCode(status));
    for (name, value) in [
        ("Content-Type", "application/json; charset=utf-8"),
        ("Cache-Control", "no-store"),
        ("Access-Control-Allow-Methods", "GET, POST, OPTIONS"),
        ("Access-Control-Allow-Headers", "Authorization, Content-Type"),
        ("Vary", "Origin"),
    ] {
        res.add_header(Header::from_bytes(name, value).unwrap());
    }
    if allowed && let Some(origin) = origin {
        res.add_header(Header::from_bytes("Access-Control-Allow-Origin", origin).unwrap());
    }
    let _ = req.respond(res);
}

fn text<'a>(p: &'a Value, k: &str) -> Result<&'a str> {
    p.get(k).and_then(Value::as_str).with_context(|| format!("missing {k}"))
}
fn id(p: &Value) -> Result<i64> {
    p.get("id").and_then(Value::as_i64).context("missing id")
}
fn optional(p: &Value, k: &str) -> Option<String> {
    p.get(k).and_then(Value::as_str).map(str::to_string)
}
fn flag(p: &Value, k: &str) -> bool {
    p.get(k).and_then(Value::as_bool).unwrap_or(false)
}
fn date(brain: &Brain, p: &Value, k: &str) -> Result<chrono::NaiveDate> {
    match optional(p, k) {
        Some(d) => crate::util::parse_date(&d).context("invalid date"),
        None => Ok(brain.today()),
    }
}
/// Resolve only real files within the vault; external paths and symlink escapes are rejected.
pub(crate) fn vault_file(brain: &Brain, path: &str) -> Result<PathBuf> {
    let rel = Path::new(path);
    ensure!(!rel.is_absolute() && rel.components().all(|c| matches!(c, Component::Normal(_))), "invalid vault path");
    let root = brain.vault().canonicalize()?;
    let file = root.join(rel).canonicalize()?;
    ensure!(file.starts_with(root) && file.is_file(), "file is outside vault");
    Ok(file)
}
fn check_version(brain: &Brain, p: &Value) -> Result<()> {
    let version = crate::api_workspace::task_version(brain, id(p)?)?;
    ensure!(text(p, "version")? == version, "Task changed. Reload it before saving.");
    Ok(())
}
fn git(brain: &Brain, args: &[&str]) -> Result<String> {
    let output = std::process::Command::new("git").arg("-C").arg(crate::sync::dir(brain)).args(args).output()?;
    ensure!(output.status.success(), "git verification failed");
    Ok(String::from_utf8(output.stdout)?.trim().to_string())
}

fn execute(mut brain: Brain, kind: &str, p: &Value) -> Result<Value> {
    let mut messages = Vec::new();
    let result = match kind {
        "ingest" => {
            if crate::sync::is_set_up(&brain) {
                crate::sync::sync(&brain)?;
            }
            let revision = p.get("rev").or_else(|| p.get("revision")).and_then(Value::as_str);
            if let Some(rev) = revision {
                ensure!(
                    (40..=64).contains(&rev.len()) && rev.bytes().all(|b| b.is_ascii_hexdigit()),
                    "invalid revision"
                );
                git(&brain, &["merge-base", "--is-ancestor", rev, "HEAD"])?;
            }
            let path = optional(p, "path");
            if let Some(ref path) = path {
                ensure!(path.starts_with("journal/"), "ingestion requires a journal path");
                let file = vault_file(&brain, path)?;
                let rel = path.strip_prefix("journal/").unwrap();
                if let Some(rev) = revision {
                    let original = git(&brain, &["rev-parse", &format!("{rev}:{rel}")])?;
                    if let Some(blob) = p.get("blob").and_then(Value::as_str) {
                        ensure!(blob == original, "requested blob does not match revision");
                    }
                    let current = git(&brain, &["hash-object", file.to_str().context("invalid filename")?])?;
                    ensure!(
                        original == current,
                        "Journal changed after the requested revision. Sync and request analysis again."
                    );
                }
            }
            let reviews = crate::sync::pending_review(&brain);
            let blocked = path
                .as_deref()
                .and_then(|path| path.strip_prefix("journal/"))
                .map_or(!reviews.is_empty(), |relative| reviews.iter().any(|review| review == relative));
            ensure!(!blocked, "Resolve journal merge reviews before analysis");
            if flag(p, "offline") {
                brain.cfg.ingest.llm_extraction = false;
            }
            let report = if let Some(path) = path {
                ingest::ingest_paths(&brain, &[vault_file(&brain, &path)?])?
            } else {
                ingest::ingest_all(&brain)?
            };
            if brain.cfg.ingest.auto_connect
                && report.stats.entities_created > 0
                && brain.provider.available()
                && !flag(p, "offline")
            {
                match connect::run(&brain, false) {
                    Ok(r) => messages.push(format!("{} connections", r.links)),
                    Err(e) => messages.push(format!("Connections: {e}")),
                }
            }
            json!({"files_scanned":report.files_scanned,"files_changed":report.files_changed,"new_blocks":report.new_blocks,"llm_calls":report.llm_calls,"pending_left":report.pending_left,"tasks_created":report.stats.tasks_created,"tasks_updated":report.stats.tasks_updated,"memories_created":report.stats.memories_created,"entities_created":report.stats.entities_created,"links_created":report.stats.links_created,"notes_written":report.notes_written,"warnings":report.warnings,"rejected":report.rejected,"revision":revision})
        }
        "task_add" => {
            let r = tasks::add(&brain, text(p, "text")?)?;
            json!({"tasks_created":r.tasks_created,"tasks_updated":r.tasks_updated})
        }
        "task_edit" => {
            check_version(&brain, p)?;
            let estimate = p.get("est").or_else(|| p.get("estimate_min"));
            if let Some(value) = estimate.filter(|v| !v.is_null()) {
                ensure!(value.as_i64().is_some_and(|n| n >= 0), "estimate must be positive minutes");
            }
            if let Some(title) = optional(p, "title") {
                ensure!(!title.trim().is_empty(), "task title is empty");
            }
            let message = tasks::edit(
                &brain,
                id(p)?,
                optional(p, "title"),
                optional(p, "due"),
                estimate.and_then(Value::as_i64),
                p.get("priority").and_then(Value::as_i64),
                optional(p, "project"),
            )?;
            if let Some(desc) = optional(p, "desc").or_else(|| optional(p, "notes")) {
                tasks::set_notes(&brain, id(p)?, &desc)?;
            }
            json!({"message":message})
        }
        "task_status" => {
            check_version(&brain, p)?;
            ensure!(["open", "done", "cancelled", "proposed"].contains(&text(p, "status")?), "invalid task status");
            json!({"message":tasks::set_status(&brain,id(p)?,text(p,"status")?)?})
        }
        "task_delete" => {
            check_version(&brain, p)?;
            ensure!(flag(p, "confirm"), "confirm deletion");
            json!({"message":tasks::delete(&brain,id(p)?)?})
        }
        "plan" => {
            let diff = planner::compute(&brain)?;
            let preview = planner::diff_text(&brain, &diff);
            let version = crate::util::sha256_hex(&preview);
            if flag(p, "apply") {
                ensure!(text(p, "version")? == version, "Plan changed. Preview the current plan before applying.");
                if !diff.is_empty() {
                    planner::apply(&brain, &diff, "user")?;
                    let sync = calendar::Backend::google(&brain)
                        .and_then(|backend| backend.map(|backend| calendar::sync(&brain, &backend, true)).transpose());
                    match sync {
                        Ok(Some(report)) => messages
                            .push(format!("Google Calendar: {} added, {} removed", report.pushed, report.removed)),
                        Ok(None) => {}
                        Err(error) => messages.push(format!("Plan saved. Google sync needs another run: {error}")),
                    }
                }
            }
            json!({"text":preview,"version":version,"applied":flag(p,"apply")})
        }
        "session" => {
            ensure!(["done", "missed"].contains(&text(p, "status")?), "session status must be done or missed");
            json!({"message":planner::mark_session(&brain,id(p)?,text(p,"status")?)?})
        }
        "session_move" => {
            let start = crate::util::parse_ts(text(p, "start")?)?;
            let end = crate::util::parse_ts(text(p, "end")?)?;
            json!({"message":planner::move_session(&brain, id(p)?, start, end)?})
        }
        "ask" => match retrieval::ask(&brain, text(p, "question")?)? {
            retrieval::Answer::Deterministic(text) => json!({"text":text,"sources":[],"model":false}),
            retrieval::Answer::Model { text, sources, context_tokens } => {
                json!({"text":text,"sources":sources,"context_tokens":context_tokens,"model":true})
            }
        },
        "synth" => match synth::generate(
            &brain,
            synth::Period::parse(text(p, "period")?)?,
            date(&brain, p, "date")?,
            flag(p, "force"),
        )? {
            synth::Outcome::Written { path, markdown, calls } => {
                json!({"path":path.strip_prefix(brain.vault())?.to_string_lossy(),"markdown":markdown,"calls":calls})
            }
            synth::Outcome::Unchanged { path, markdown } => {
                json!({"path":path.strip_prefix(brain.vault())?.to_string_lossy(),"markdown":markdown,"calls":0})
            }
            synth::Outcome::Empty => json!({"markdown":"","calls":0}),
        },
        "undo" => {
            let message = actions::undo(&brain.conn, id(p)?)?;
            crate::notes::regenerate_dirty(&brain)?;
            json!({"message":message})
        }
        "connect" => {
            let r = connect::run(&brain, flag(p, "full"))?;
            json!({"links":r.links,"placed":r.placed,"calls":r.calls,"skipped":r.skipped,"rejected":r.rejected})
        }
        "reprocess" => {
            let path = vault_file(&brain, text(p, "path")?)?;
            ensure!(path.starts_with(brain.vault().join("journal").canonicalize()?), "journal path required");
            let r = ingest::reprocess(&brain, &path)?;
            json!({"retracted":r.retracted,"pending_left":r.ingest.pending_left,"warnings":r.ingest.warnings})
        }
        "briefing" => {
            let (path, text) = crate::briefing::generate(&brain, date(&brain, p, "date")?, flag(p, "llm"))?;
            json!({"path":path.strip_prefix(brain.vault())?.to_string_lossy(),"markdown":text})
        }
        "consolidate" => {
            let r = crate::consolidate::run(&brain, flag(p, "llm"))?;
            json!({"message":format!("{r:?}")})
        }
        "memory_retract" => {
            let tx = brain.conn.unchecked_transaction()?;
            ensure!(
                tx.execute("UPDATE memories SET status='retracted' WHERE id=?1 AND status='active'", [id(p)?])? == 1,
                "active memory not found"
            );
            db::fts_delete(&tx, db::DocKind::Memory, id(p)?)?;
            tx.execute(
                "UPDATE entities SET dirty=1 WHERE id IN (SELECT entity_id FROM memory_entities WHERE memory_id=?1)",
                [id(p)?],
            )?;
            db::kv_set(&tx, "profile_dirty", "1")?;
            actions::log(&tx, "user", "memory_retracted", &format!("memory #{} retracted", id(p)?), None)?;
            tx.commit()?;
            crate::notes::regenerate_dirty(&brain)?;
            json!({"message":"Memory retracted"})
        }
        "unlink" => {
            let a = text(p, "a")?;
            let b = text(p, "b")?;
            let x = crate::memory::find_entity(&brain.conn, a)?.context("first entity missing")?.0;
            let y = crate::memory::find_entity(&brain.conn, b)?.context("second entity missing")?.0;
            let tx = brain.conn.unchecked_transaction()?;
            let links:Vec<actions::LinkRow>=tx.prepare("SELECT src,dst,relation,block_id,created_at,why FROM links WHERE (src=?1 AND dst=?2) OR (src=?2 AND dst=?1)")?.query_map([x,y],|r|Ok((r.get(0)?,r.get(1)?,r.get(2)?,r.get(3)?,r.get(4)?,r.get(5)?)))?.collect::<rusqlite::Result<_>>()?;
            tx.execute("DELETE FROM links WHERE (src=?1 AND dst=?2) OR (src=?2 AND dst=?1)", [x, y])?;
            tx.execute("UPDATE entities SET dirty=1 WHERE id IN (?1,?2)", [x, y])?;
            actions::log(&tx, "user", "unlink", &format!("{a} ↮ {b}"), Some(actions::Undo::RestoreLinks { links }))?;
            tx.commit()?;
            crate::notes::regenerate_dirty(&brain)?;
            json!({"message":"Links removed"})
        }
        "calendar_sync" => {
            let be = calendar::Backend::google(&brain)?.context("Connect Google Calendar on the server first")?;
            let day = date(&brain, p, "date")?;
            let r = calendar::sync(&brain, &be, flag(p, "push"))?;
            if let Err(error) = crate::api_workspace::cache_calendar_month(&brain, &be, day) {
                messages.push(format!("Event titles unavailable: {error}"));
            }
            json!({"pushed":r.pushed,"removed":r.removed})
        }
        "event" => {
            let be = calendar::Backend::google(&brain)?;
            let event = if p.get("date").is_some() {
                crate::gcal_admin::from_form(
                    text(p, "date")?,
                    p.get("time").and_then(Value::as_str).unwrap_or(""),
                    text(p, "title")?,
                    p.get("description").and_then(Value::as_str).unwrap_or(""),
                    brain.today(),
                )?
            } else {
                crate::gcal_admin::understand(&brain, text(p, "text")?)?
            };
            let description = event.describe();
            // Without Google the event is kept here only (agenda + planner), never lost.
            let event_id = match (&be, flag(p, "apply")) {
                (Some(be), true) => Some(crate::gcal_admin::create(&brain, be, &event)?),
                (None, true) => Some(crate::gcal_admin::create_local(&brain, &event)?),
                _ => None,
            };
            json!({"text":description,"id":event_id,"applied":flag(p,"apply"),"local":be.is_none()})
        }
        "event_update" => {
            let be = calendar::Backend::google(&brain)?;
            let event = crate::gcal_admin::from_form(
                text(p, "date")?,
                p.get("time").and_then(Value::as_str).unwrap_or(""),
                text(p, "title")?,
                p.get("description").and_then(Value::as_str).unwrap_or(""),
                brain.today(),
            )?;
            let id =
                p.get("id").map(|v| v.as_str().map(String::from).unwrap_or_else(|| v.to_string())).unwrap_or_default();
            crate::gcal_admin::update(&brain, be.as_ref(), text(p, "source")?, &id, &event)?;
            json!({"text":event.describe()})
        }
        "event_delete" => {
            if text(p, "kind")? == "session" {
                // Like deleting it in Google: cancelled, and that slot stays free from re-planning.
                let sid = id(p)?;
                let (start, end): (String, String) =
                    brain.conn.query_row("SELECT start, end FROM sessions WHERE id=?1", [sid], |r| {
                        Ok((r.get(0)?, r.get(1)?))
                    })?;
                brain.conn.execute("UPDATE sessions SET status='cancelled' WHERE id=?1", [sid])?;
                brain.conn.execute(
                    "INSERT INTO busy(source, start, end, title) VALUES ('declined', ?1, ?2, 'declined work block')",
                    rusqlite::params![start, end],
                )?;
                actions::log(&brain.conn, "user", "session_removed", &format!("session #{sid} removed"), None)?;
                json!({"backup":null})
            } else {
                let be = calendar::Backend::google(&brain)?;
                let start = crate::util::parse_ts(text(p, "start")?)?;
                let day = brain.local(start).date_naive();
                let id = p
                    .get("id")
                    .map(|v| v.as_str().map(String::from).unwrap_or_else(|| v.to_string()))
                    .unwrap_or_default();
                json!({"backup":crate::gcal_admin::remove(&brain, be.as_ref(), text(p, "source")?, &id, day)?})
            }
        }
        "calendar_block" => {
            let be = calendar::Backend::google(&brain)?.context("Connect Google Calendar on the server first")?;
            json!({"message":crate::gcal_admin::block(&brain,&be,text(p,"title")?,date(&brain,p,"from")?,date(&brain,p,"to")?,flag(p,"weekdays"))?})
        }
        "calendar_delete" => {
            let be = calendar::Backend::google(&brain)?.context("Connect Google Calendar on the server first")?;
            let events = crate::gcal_admin::matching(
                crate::gcal_admin::list(
                    &brain,
                    &be,
                    p.get("calendar").and_then(Value::as_str).unwrap_or("primary"),
                    date(&brain, p, "from")?,
                    date(&brain, p, "to")?,
                )?,
                text(p, "pattern")?,
            );
            let preview: Vec<_> = events.iter().map(|e| json!({"id":e.id,"title":e.title,"when":e.when})).collect();
            let version = crate::util::sha256_hex(&serde_json::to_string(&preview)?);
            let backup = if flag(p, "confirm") {
                ensure!(text(p, "version")? == version, "Events changed. Preview before deleting.");
                let path = crate::gcal_admin::delete(&brain, &be, &events)?;
                brain.conn.execute("DELETE FROM kv WHERE key GLOB 'api_primary_events_*'", [])?;
                Some(path.strip_prefix(brain.home.join("data/backups"))?.to_string_lossy().to_string())
            } else {
                None
            };
            json!({"events":preview,"version":version,"backup":backup})
        }
        "calendar_restore" => {
            let name = text(p, "file")?;
            ensure!(
                Path::new(name).components().count() == 1
                    && name.starts_with("deleted-events-")
                    && name.ends_with(".json"),
                "invalid backup name"
            );
            let root = brain.home.join("data/backups").canonicalize()?;
            let file = root.join(name).canonicalize()?;
            ensure!(file.starts_with(root), "invalid backup path");
            let be = calendar::Backend::google(&brain)?.context("Connect Google Calendar on the server first")?;
            let restored = crate::gcal_admin::restore(&brain, &be, &file)?;
            brain.conn.execute("DELETE FROM kv WHERE key GLOB 'api_primary_events_*'", [])?;
            json!({"restored":restored})
        }
        "journal_save" => {
            let day = crate::util::parse_date(text(p, "date")?).context("invalid date")?;
            json!({"version":crate::api_workspace::save_journal(&brain, day, text(p, "text")?, text(p, "version")?)?})
        }
        "ui_language" => {
            let language = text(p, "language")?;
            ensure!(matches!(language, "en" | "fr"), "unsupported dashboard language");
            crate::util::atomic_write(&brain.home.join("data/dash_lang"), language)?;
            json!({"language": language})
        }
        "reset" => {
            ensure!(flag(p, "confirm"), "confirm reset");
            let r = crate::consolidate::reset_knowledge(&brain)?;
            json!({"message":format!("{r:?}")})
        }
        _ => bail!("unsupported operation"),
    };
    if matches!(
        kind,
        "ingest"
            | "task_add"
            | "task_edit"
            | "task_status"
            | "task_delete"
            | "session"
            | "session_move"
            | "event_delete"
    ) {
        match calendar::Backend::google(&brain) {
            Ok(Some(be)) => match crate::daemon::sync_google(&brain, &be, true) {
                Ok(mut m) => messages.append(&mut m),
                Err(e) => messages.push(format!("Google sync: {e}")),
            },
            Ok(None) => {}
            Err(e) => messages.push(format!("Google sync: {e}")),
        }
    }
    let mut result = result;
    result["messages"] = json!(messages);
    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;
    fn fixture() -> (tempfile::TempDir, Brain) {
        let home = tempfile::tempdir().unwrap();
        Brain::init(home.path()).unwrap();
        let mut brain = Brain::open(home.path()).unwrap();
        brain.provider = crate::inference::Provider::None;
        brain.cfg.ingest.llm_extraction = false;
        brain.cfg.calendar.tasks_sync = false;
        schema(&brain).unwrap();
        (home, brain)
    }
    #[test]
    fn authentication_requires_the_complete_bearer_credential() {
        assert!(authorized("Bearer test-secret", "test-secret"));
        assert!(!authorized("Bearer test-secreu", "test-secret"));
        assert!(!authorized("test-secret", "test-secret"));
    }
    #[test]
    fn persistent_request_identity_rejects_changed_operations() {
        let (home, brain) = fixture();
        let request = JobRequest {
            request_id: "same-request".into(),
            kind: "task_add".into(),
            payload: json!({"text":"Test task"}),
        };
        assert_eq!(enqueue(&brain, &request).unwrap().status, "queued");
        drop(brain);
        let brain = Brain::open(home.path()).unwrap();
        assert_eq!(enqueue(&brain, &request).unwrap().id, "same-request");
        let other = JobRequest { payload: json!({"text":"Other task"}), ..request };
        assert!(enqueue(&brain, &other).is_err());
        assert_eq!(brain.conn.query_row("SELECT count(*) FROM api_jobs", [], |r| r.get::<_, i64>(0)).unwrap(), 1);
    }
    #[test]
    fn stale_task_edits_are_rejected_even_with_a_fixed_clock() {
        let (_home, brain) = fixture();
        tasks::add(&brain, "Finish report").unwrap();
        let task = tasks::ranked(&brain).unwrap().remove(0);
        let old = actions::TaskSnapshot::load(&brain.conn, task.id).unwrap();
        let version = crate::util::sha256_hex(&serde_json::to_string(&old).unwrap());
        let payload = json!({"id":task.id,"version":version});
        assert!(check_version(&brain, &payload).is_ok());
        tasks::edit(&brain, task.id, Some("Updated report".into()), None, None, None, None).unwrap();
        assert!(check_version(&brain, &payload).is_err());
    }
    #[test]
    fn vault_file_rejects_escape_and_symlink_paths() {
        let (home, brain) = fixture();
        std::fs::write(brain.vault().join("journal/test.md"), "daily").unwrap();
        assert!(vault_file(&brain, "journal/test.md").is_ok());
        assert!(vault_file(&brain, "../config.toml").is_err());
        assert!(vault_file(&brain, "/etc/passwd").is_err());
        #[cfg(unix)]
        {
            std::os::unix::fs::symlink(home.path().join("config.toml"), brain.vault().join("journal/escape.md"))
                .unwrap();
            assert!(vault_file(&brain, "journal/escape.md").is_err());
        }
    }
    #[test]
    fn service_and_daemon_cannot_control_the_same_home() {
        let (home, _brain) = fixture();
        let guard = controller_lock(home.path()).unwrap();
        assert!(controller_lock(home.path()).is_err());
        drop(guard);
        assert!(controller_lock(home.path()).is_ok());
    }
    #[test]
    fn web_token_is_fresh_unless_fixed_and_hex() {
        let (a, fixed) = access_token(true, None).unwrap();
        assert!(!fixed && a.len() == 48 && access_token(true, None).unwrap().0 != a);
        let hex = "0123456789abcdef0123456789abcdef".to_string();
        assert_eq!(access_token(true, Some(hex.clone())).unwrap(), (hex, true));
        assert!(access_token(true, Some("short".into())).is_err());
        assert!(access_token(true, Some("Not-Hex-But-Long-Enough-For-The-API".into())).is_err());
        assert!(access_token(false, Some("Not-Hex-But-Long-Enough-For-The-API".into())).unwrap().1);
        assert!(access_token(false, None).is_err());
    }

    #[test]
    fn events_without_google_are_kept_here_and_removable() {
        let (home, brain) = fixture();
        let made =
            execute(brain, "event", &json!({"date":"2026-12-10","time":"14:00-15:30","title":"Dentist","apply":true}))
                .unwrap();
        assert_eq!(made["local"], true);
        let source = made["id"].as_str().unwrap().to_string();
        let brain = Brain::open(home.path()).unwrap();
        let title: String =
            brain.conn.query_row("SELECT title FROM busy WHERE source=?1", [&source], |r| r.get(0)).unwrap();
        assert_eq!(title, "Dentist");
        execute(
            brain,
            "event_update",
            &json!({"source":source,"date":"2026-12-11 - 2026-12-12","title":"Dentist (moved)"}),
        )
        .unwrap();
        let brain = Brain::open(home.path()).unwrap();
        let days: Vec<(String, String)> = brain
            .conn
            .prepare("SELECT title, start FROM busy WHERE source=?1 ORDER BY start")
            .unwrap()
            .query_map([&source], |r| Ok((r.get(0)?, r.get(1)?)))
            .unwrap()
            .map(|r| r.unwrap())
            .collect();
        assert_eq!(days.len(), 2, "an all-day event over two days: {days:?}");
        assert_eq!(days[0].0, "Dentist (moved)");
        let start = days[0].1.clone();
        execute(brain, "event_delete", &json!({"kind":"event","source":source,"start":start})).unwrap();
        let brain = Brain::open(home.path()).unwrap();
        let left: i64 = brain.conn.query_row("SELECT count(*) FROM busy", [], |r| r.get(0)).unwrap();
        assert_eq!(left, 0);
    }

    #[test]
    fn a_planned_session_can_be_dragged_to_another_time() {
        let (home, brain) = fixture();
        execute(brain, "task_add", &json!({"text":"Write the report 2026-12-20"})).unwrap();
        let brain = Brain::open(home.path()).unwrap();
        let task: i64 = brain.conn.query_row("SELECT id FROM tasks", [], |r| r.get(0)).unwrap();
        brain
            .conn
            .execute(
                "INSERT INTO sessions(task_id, start, end, status, gcal_id, created_at)
                 VALUES (?1, '2026-12-14T09:00:00Z', '2026-12-14T10:00:00Z', 'planned', 'g1', '2026-12-09T00:00:00Z')",
                [task],
            )
            .unwrap();
        let sid = brain.conn.last_insert_rowid();
        execute(brain, "session_move", &json!({"id":sid,"start":"2026-12-15T13:00:00Z","end":"2026-12-15T14:30:00Z"}))
            .unwrap();
        let brain = Brain::open(home.path()).unwrap();
        let (start, end, gcal): (String, String, Option<String>) = brain
            .conn
            .query_row("SELECT start, end, gcal_id FROM sessions WHERE id=?1", [sid], |r| {
                Ok((r.get(0)?, r.get(1)?, r.get(2)?))
            })
            .unwrap();
        assert_eq!((start.as_str(), end.as_str()), ("2026-12-15T13:00:00Z", "2026-12-15T14:30:00Z"));
        assert_eq!(gcal, None, "the old Google event is dropped and pushed again");
        let stale = crate::db::kv_get(&brain.conn, "gcal_tombstones").unwrap().unwrap_or_default();
        assert!(stale.contains("g1"));
    }

    #[test]
    fn completed_task_survives_reingesting_the_same_daily() {
        let (home, brain) = fixture();
        std::fs::write(brain.vault().join("journal/2026-12-03.md"), "Finish the report.\n").unwrap();
        // The model reads the note: one task, every time it sees it.
        let with_model = |mut brain: Brain| {
            brain.provider = crate::inference::Provider::custom(|_| {
                Ok(r#"{"items":[{"t":"task","b":1,"title":"Finish report"}]}"#.into())
            });
            brain.cfg.calendar.tasks_sync = false;
            brain.cfg.ingest.llm_extraction = true;
            brain
        };
        let payload = json!({"path":"journal/2026-12-03.md"});
        let report = execute(with_model(brain), "ingest", &payload).unwrap();
        assert_eq!(report["tasks_created"], 1);
        let brain = Brain::open(home.path()).unwrap();
        let task = tasks::ranked(&brain).unwrap().remove(0);
        tasks::set_status(&brain, task.id, "done").unwrap();
        // Same note re-analysed from scratch: the finished task stays finished.
        brain.conn.execute("UPDATE sources SET content_hash=NULL", []).unwrap();
        brain.conn.execute("UPDATE blocks SET status='pending'", []).unwrap();
        let report = execute(with_model(brain), "ingest", &payload).unwrap();
        assert_eq!(report["tasks_created"], 0);
        let brain = Brain::open(home.path()).unwrap();
        assert_eq!(actions::TaskSnapshot::load(&brain.conn, task.id).unwrap().status, "done");
    }
}
