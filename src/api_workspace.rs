//! Read models shared by the private mobile API.
use crate::{Brain, actions, planner, tasks};
use anyhow::{Context, Result, bail, ensure};
use chrono::{Datelike, Duration, NaiveDate};
use rusqlite::types::ValueRef;
use serde_json::{Value, json};
use std::{
    collections::HashMap,
    path::{Component, Path},
};

type Query = HashMap<String, String>;

pub(crate) fn read(brain: &Brain, route: &str, query: &Query) -> Result<Value> {
    match route.trim_start_matches("/v1/") {
        "tasks" => task_list(brain, query),
        "agenda" | "calendar" => agenda(brain, query),
        "themes" => themes(brain),
        "memories" => memories(brain, query),
        "notes" => notes(brain),
        "note" => note(brain, query.get("path").context("path required")?),
        "history" => history(brain, query),
        "search" => search(brain, query),
        "synth" => synthesis(brain, query),
        "journal" => journal(brain, query),
        _ => bail!("unknown route"),
    }
}

fn limit(query: &Query) -> Result<usize> {
    Ok(query.get("limit").map(|v| v.parse::<usize>()).transpose()?.unwrap_or(100).clamp(1, 500))
}

fn date(brain: &Brain, query: &Query) -> Result<NaiveDate> {
    query
        .get("date")
        .map(|s| NaiveDate::parse_from_str(s, "%Y-%m-%d").map_err(Into::into))
        .unwrap_or_else(|| Ok(brain.today()))
}

fn rows(brain: &Brain, sql: &str, params: impl rusqlite::Params) -> Result<Vec<Value>> {
    let mut statement = brain.conn.prepare(sql)?;
    let names = statement.column_names().iter().map(|s| s.to_string()).collect::<Vec<_>>();
    let results = statement
        .query_map(params, |row| {
            let mut object = serde_json::Map::new();
            for (i, name) in names.iter().enumerate() {
                let value = match row.get_ref(i)? {
                    ValueRef::Null => Value::Null,
                    ValueRef::Integer(v) => json!(v),
                    ValueRef::Real(v) => json!(v),
                    ValueRef::Text(v) => json!(String::from_utf8_lossy(v)),
                    ValueRef::Blob(_) => Value::Null,
                };
                object.insert(name.clone(), value);
            }
            Ok(Value::Object(object))
        })?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(results)
}

pub(crate) fn task_version(brain: &Brain, id: i64) -> Result<String> {
    Ok(crate::util::sha256_hex(&serde_json::to_string(&actions::TaskSnapshot::load(&brain.conn, id)?)?))
}

fn task_json(brain: &Brain, task: tasks::TaskRow) -> Result<Value> {
    let source: Option<String> = brain.conn.query_row(
        "SELECT s.path || ':' || b.line FROM tasks t LEFT JOIN blocks b ON b.id=t.block_id LEFT JOIN sources s ON s.id=b.source_id WHERE t.id=?1",
        [task.id], |r| r.get(0))?;
    Ok(json!({"id":task.id,"kind":task.kind,"title":task.title,"status":task.status,
        "priority":task.priority,"due":task.due,"estimate_min":task.estimate_min,
        "estimate_source":task.estimate_source,"project":task.project,"notes":task.notes,
        "done_min":task.done_min,"planned_min":task.planned_min,"completed_at":task.completed_at,
        "version":task_version(brain, task.id)?,"source":source}))
}

fn task_list(brain: &Brain, query: &Query) -> Result<Value> {
    let all = query.get("all").is_some_and(|v| v == "true" || v == "1");
    let mut list =
        if all { tasks::query(&brain.conn, "1=1", &crate::util::ts(brain.now()))? } else { tasks::ranked(brain)? };
    if let Some(id) = query.get("id") {
        let id = id.parse::<i64>()?;
        list = tasks::query(&brain.conn, "1=1", &crate::util::ts(brain.now()))?
            .into_iter()
            .filter(|t| t.id == id)
            .collect();
    }
    let output = list.into_iter().take(limit(query)?).map(|t| task_json(brain, t)).collect::<Result<Vec<_>>>()?;
    Ok(json!({"tasks":output}))
}

fn agenda(brain: &Brain, query: &Query) -> Result<Value> {
    let day = date(brain, query)?;
    let monthly = query.get("month").is_some_and(|v| v == "true" || v == "1");
    let from = if monthly { day.with_day(1).context("invalid month")? } else { day };
    let to = if monthly {
        from.checked_add_months(chrono::Months::new(1)).context("invalid month")?
    } else {
        day.checked_add_signed(Duration::days(1)).context("invalid date")?
    };
    let start = brain.day_start(from);
    let end = brain.day_start(to);
    let mut items = rows(
        brain,
        "SELECT id, 'event' AS kind, source, coalesce(title,'Busy') AS title, start, end FROM busy WHERE end > ?1 AND start < ?2 ORDER BY start",
        rusqlite::params![crate::util::ts(start), crate::util::ts(end)],
    )?;
    let cached =
        if brain.cfg.calendar.events_access { crate::db::kv_get(&brain.conn, &calendar_cache_key(day))? } else { None };
    if let Some(cached) = cached {
        let entries: Vec<Value> = serde_json::from_str(&cached)?;
        items.retain(|entry| entry["source"] != "gcal");
        let from = crate::util::ts(start);
        let to = crate::util::ts(end);
        items.extend(entries.into_iter().filter(|entry| {
            entry["start"].as_str().is_some_and(|s| s < to.as_str())
                && entry["end"].as_str().is_some_and(|s| s > from.as_str())
        }));
    }
    for session in planner::sessions_between(brain, start, end, &["planned", "done", "missed"])? {
        items.push(json!({"id":session.id,"kind":"session","task_id":session.task_id,
            "title":planner::task_title(brain, session.task_id),"start":session.iv.start,
            "end":session.iv.end,"status":session.status}));
    }
    items.sort_by(|a, b| a["start"].as_str().cmp(&b["start"].as_str()));
    let deadlines = tasks::open_tasks(brain)?
        .into_iter()
        .filter(|t| t.due.is_some_and(|d| d >= from && d < to))
        .map(|t| task_json(brain, t))
        .collect::<Result<Vec<_>>>()?;
    Ok(json!({"date":day,"from":from,"to":to,"timezone":brain.tz.name(),"items":items,"tasks":deadlines}))
}

fn calendar_cache_key(day: NaiveDate) -> String {
    format!("api_primary_events_{}", day.format("%Y-%m"))
}

pub(crate) fn cache_calendar_month(brain: &Brain, backend: &crate::calendar::Backend, day: NaiveDate) -> Result<()> {
    if !brain.cfg.calendar.events_access {
        return Ok(());
    }
    let from = day.with_day(1).context("invalid month")?;
    let to =
        from.checked_add_months(chrono::Months::new(1)).and_then(|next| next.pred_opt()).context("invalid month")?;
    let events = crate::gcal_admin::list(brain, backend, "primary", from, to)?;
    let entries: Vec<_> = events
        .into_iter()
        .filter_map(|event| {
            let date = |key: &str| event.raw[key]["date"].as_str().and_then(crate::util::parse_date);
            let instant = |key: &str| event.raw[key]["dateTime"].as_str().and_then(|s| crate::util::parse_ts(s).ok());
            let all_day = date("start").is_some();
            let start = date("start").map(|day| brain.day_start(day)).or_else(|| instant("start"))?;
            let end = date("end").map(|day| brain.day_start(day)).or_else(|| instant("end"))?;
            Some(json!({
                "id": event.id, "kind": "event", "source": "primary", "title": event.title,
                "start": crate::util::ts(start), "end": crate::util::ts(end), "all_day": all_day,
            }))
        })
        .collect();
    crate::db::kv_set(&brain.conn, &calendar_cache_key(day), &serde_json::to_string(&entries)?)
}

fn themes(brain: &Brain) -> Result<Value> {
    let mut entities = rows(brain,
        "SELECT e.id,e.name,e.kind,e.summary,
         (SELECT l.dst FROM links l WHERE l.src=e.id AND l.relation IN ('in_theme','in_area','part_of') ORDER BY CASE l.relation WHEN 'in_theme' THEN 0 WHEN 'in_area' THEN 1 ELSE 2 END LIMIT 1) AS parent_id,
         (SELECT count(*) FROM memory_entities me JOIN memories m ON m.id=me.memory_id WHERE me.entity_id=e.id AND m.status='active') AS count
         FROM entities e WHERE e.status='active' ORDER BY CASE e.kind WHEN 'area' THEN 0 WHEN 'theme' THEN 1 ELSE 2 END,e.name", [])?;
    for entity in &mut entities {
        let path = crate::notes::note_path(
            brain,
            entity["kind"].as_str().unwrap_or("concept"),
            entity["name"].as_str().unwrap_or(""),
        );
        entity["path"] = json!(path.strip_prefix(brain.vault()).context("note outside vault")?.to_string_lossy());
    }
    Ok(json!({"themes":entities}))
}

fn memories(brain: &Brain, query: &Query) -> Result<Value> {
    let kind = query.get("kind");
    let entity = query.get("entity_id").map(|s| s.parse::<i64>()).transpose()?;
    let results = rows(brain,
        "SELECT m.id,m.kind,m.content,m.status,m.epistemic,coalesce(m.occurred_on,m.recorded_at) AS date,s.path || ':' || b.line AS source
         FROM memories m LEFT JOIN blocks b ON b.id=m.block_id LEFT JOIN sources s ON s.id=b.source_id
         WHERE m.status='active' AND (?1 IS NULL OR m.kind=?1)
         AND (?2 IS NULL OR EXISTS (SELECT 1 FROM memory_entities me WHERE me.memory_id=m.id AND me.entity_id=?2))
         ORDER BY m.id DESC LIMIT ?3", rusqlite::params![kind,entity,limit(query)? as i64])?;
    Ok(json!({"memories":results}))
}

fn safe_path(brain: &Brain, path: &str) -> Result<std::path::PathBuf> {
    let relative = Path::new(path);
    if relative.extension().is_none_or(|ext| ext != "md")
        || relative.components().any(|c| !matches!(c, Component::Normal(_)))
    {
        bail!("path must name a vault Markdown note");
    }
    let first = relative.components().next().context("path required")?;
    let first = first.as_os_str().to_str().context("invalid path")?;
    if !crate::brain::VAULT_DIRS.contains(&first) {
        bail!("unknown note directory");
    }
    let vault = brain.vault().canonicalize()?;
    let candidate = vault.join(relative).canonicalize().context("note not found")?;
    if !candidate.starts_with(&vault) || !candidate.is_file() {
        bail!("note outside vault");
    }
    Ok(candidate)
}

fn note(brain: &Brain, path: &str) -> Result<Value> {
    let candidate = safe_path(brain, path)?;
    if candidate.metadata()?.len() > 2 * 1024 * 1024 {
        bail!("note too large");
    }
    let content = std::fs::read_to_string(candidate)?;
    let title = content.lines().find_map(|s| s.strip_prefix("# ")).unwrap_or(path);
    Ok(json!({"path":path,"title":title,"content":content}))
}

fn notes(brain: &Brain) -> Result<Value> {
    fn walk(brain: &Brain, dir: &Path, output: &mut Vec<Value>) -> Result<()> {
        if !dir.exists() {
            return Ok(());
        }
        if std::fs::symlink_metadata(dir)?.file_type().is_symlink() {
            return Ok(());
        }
        for entry in std::fs::read_dir(dir)? {
            let entry = entry?;
            let file_type = entry.file_type()?;
            if file_type.is_symlink() || entry.file_name().to_string_lossy().starts_with('.') {
                continue;
            }
            if file_type.is_dir() {
                walk(brain, &entry.path(), output)?;
            } else if entry.path().extension().is_some_and(|e| e == "md") {
                let path = entry.path().strip_prefix(brain.vault())?.to_string_lossy().into_owned();
                output
                    .push(json!({"path":path,"title":entry.path().file_stem().unwrap_or_default().to_string_lossy()}));
            }
        }
        Ok(())
    }
    let mut output = Vec::new();
    for folder in crate::brain::VAULT_DIRS {
        walk(brain, &brain.vault().join(folder), &mut output)?;
    }
    output.sort_by(|a, b| a["path"].as_str().cmp(&b["path"].as_str()));
    Ok(json!({"notes":output}))
}

fn history(brain: &Brain, query: &Query) -> Result<Value> {
    let actions = actions::recent(&brain.conn, limit(query)?)?
        .into_iter()
        .map(|action| {
            json!({
                "id":action.id,"at":action.ts,"ts":action.ts,"actor":action.actor,"kind":action.kind,
                "summary":action.summary,"undoable":action.undoable,"undone":action.undone
            })
        })
        .collect::<Vec<_>>();
    Ok(json!({"actions":actions}))
}

fn search(brain: &Brain, query: &Query) -> Result<Value> {
    let hits = crate::retrieval::search(brain, query.get("q").map(String::as_str).unwrap_or(""), limit(query)?, None)?
        .into_iter()
        .map(|hit| {
            json!({"id":hit.id,"kind":hit.kind.name(),"title":hit.title,
            "snippet":hit.snippet,"body":hit.body,"source":hit.source})
        })
        .collect::<Vec<_>>();
    Ok(json!({"hits":hits}))
}

/// Path, content and version of one day's journal (empty when not written yet).
fn journal(brain: &Brain, query: &Query) -> Result<Value> {
    let day = date(brain, query)?;
    let relative = format!("journal/{day}.md");
    let path = brain.vault().join(&relative);
    let content = if path.is_file() { std::fs::read_to_string(&path)? } else { String::new() };
    Ok(json!({"date":day,"path":relative,"exists":path.is_file(),"content":content,
        "version":crate::util::sha256_hex(&content)}))
}

/// Write one day's journal. `version` is the hash read with it: a stale version is refused
/// so an edit made elsewhere (editor, phone sync) is never overwritten.
pub(crate) fn save_journal(brain: &Brain, day: NaiveDate, text: &str, version: &str) -> Result<String> {
    ensure!(text.len() <= 2 * 1024 * 1024, "journal too large");
    let relative = format!("journal/{day}.md");
    let path = brain.vault().join(&relative);
    let current = if path.is_file() { std::fs::read_to_string(&path)? } else { String::new() };
    ensure!(crate::util::sha256_hex(&current) == version, "Journal changed elsewhere. Reload it before saving.");
    crate::util::atomic_write(&path, text)?;
    actions::log(&brain.conn, "user", "journal_saved", &relative, None)?;
    Ok(crate::util::sha256_hex(text))
}

fn synthesis(brain: &Brain, query: &Query) -> Result<Value> {
    let period = crate::synth::Period::parse(query.get("period").map(String::as_str).unwrap_or("day"))?;
    let (start, _) = crate::synth::bounds(period, date(brain, query)?);
    let path = crate::synth::path(brain, period, start);
    let relative = path.strip_prefix(brain.vault())?.to_string_lossy().into_owned();
    if !path.exists() {
        return Ok(json!({"path":relative,"content":null}));
    }
    note(brain, &relative)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn journal_saves_refuse_a_stale_version() -> Result<()> {
        let dir = tempfile::tempdir()?;
        Brain::init(dir.path())?;
        let brain = Brain::open(dir.path())?;
        let day = NaiveDate::from_ymd_opt(2026, 12, 8).unwrap();
        let empty = crate::util::sha256_hex("");
        let v1 = save_journal(&brain, day, "# Day\nfirst", &empty)?;
        assert_eq!(std::fs::read_to_string(brain.vault().join("journal/2026-12-08.md"))?, "# Day\nfirst");
        // A second writer still holding the empty version must not overwrite the note.
        assert!(save_journal(&brain, day, "# Day\nother", &empty).is_err());
        save_journal(&brain, day, "# Day\nsecond", &v1)?;
        let read = journal(&brain, &HashMap::from([("date".to_string(), "2026-12-08".to_string())]))?;
        assert_eq!(read["content"], "# Day\nsecond");
        assert_eq!(read["version"], crate::util::sha256_hex("# Day\nsecond"));
        Ok(())
    }

    #[test]
    fn note_reads_are_confined_to_vault_markdown() -> Result<()> {
        let dir = tempfile::tempdir()?;
        Brain::init(dir.path())?;
        let brain = Brain::open(dir.path())?;
        std::fs::write(brain.vault().join("journal/2026-12-03.md"), "# Daily\nTest")?;
        assert_eq!(note(&brain, "journal/2026-12-03.md")?["content"], "# Daily\nTest");
        for path in [
            "../config.toml",
            "/etc/passwd",
            "journal/../../config.toml",
            "data/secrets/token.md",
            "journal/missing.md",
        ] {
            assert!(note(&brain, path).is_err(), "accepted {path}");
        }
        #[cfg(unix)]
        {
            let outside = dir.path().join("private.md");
            std::fs::write(&outside, "secret")?;
            std::os::unix::fs::symlink(&outside, brain.vault().join("journal/link.md"))?;
            assert!(note(&brain, "journal/link.md").is_err());
        }
        Ok(())
    }

    #[test]
    fn workspace_reads_work_with_empty_database() -> Result<()> {
        let dir = tempfile::tempdir()?;
        Brain::init(dir.path())?;
        let brain = Brain::open(dir.path())?;
        for route in ["tasks", "agenda", "themes", "memories", "notes", "history", "search", "synth"] {
            assert!(read(&brain, route, &HashMap::new())?.is_object(), "{route}");
        }
        Ok(())
    }

    #[test]
    fn task_versions_change_when_editable_fields_change() -> Result<()> {
        let dir = tempfile::tempdir()?;
        Brain::init(dir.path())?;
        let brain = Brain::open(dir.path())?;
        tasks::add(&brain, "Write mobile plan ~30m !!")?;
        let before = task_list(&brain, &HashMap::new())?;
        let id = before["tasks"][0]["id"].as_i64().context("missing task")?;
        let version = before["tasks"][0]["version"].clone();
        tasks::edit(&brain, id, Some("Review mobile plan".into()), None, None, None, None)?;
        let after = task_list(&brain, &HashMap::new())?;
        assert_ne!(version, after["tasks"][0]["version"]);
        assert_eq!(after["tasks"][0]["title"], "Review mobile plan");
        Ok(())
    }
}
