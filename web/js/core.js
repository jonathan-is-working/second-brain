// Second Brain web UI: a thin client over the local `sb web` API (same routes as the mobile app).
// Plain ES2020 classic scripts sharing one global scope, no dependency, no build step.
// core.js holds what every view needs; each view lives in its own file and registers in `views`.
// Everything rendered goes through esc() or md().
"use strict";

// ---------------------------------------------------------------- i18n
const STRINGS = {
  en: {
    search: "Search or ask", today: "Today", journal: "Journal", tasks: "Tasks", knowledge: "Knowledge",
    graph: "Graph", activity: "Activity", history: "History",
    paletteHint: "Type to search · Enter asks your notes · Esc closes",
    locked: "Open the link printed by <code>sb web</code> to connect this tab.",
    goodMorning: "Good morning", goodAfternoon: "Good afternoon", goodEvening: "Good evening",
    streak: "Streak", days: "days", best: "best", wordsToday: "Words today", week: "this week",
    openTasks: "Open tasks", overdue: "overdue", knowledgeItems: "Knowledge", total: "items in memory",
    schedule: "Schedule", nothingPlanned: "Nothing planned today.", priorities: "Priorities",
    addTask: "Add a task: Call Sam tomorrow ~15m !! +Work", add: "Add", deadlines: "Upcoming deadlines",
    noDeadline: "No deadline in the next two weeks.", learned: "Recently learned", nothingLearned: "Nothing yet. Write in your journal.",
    synthesis: "Daily synthesis", generate: "Generate", regenerate: "Regenerate", noSynthesis: "No synthesis for today yet. It uses one model call.",
    write: "Write", preview: "Preview", save: "Save", saveAnalyze: "Save & analyze", saved: "Saved", unsaved: "Unsaved changes",
    analyzing: "Analyzing…", syntax: "Syntax", syntaxHint: "Understood without any model call:",
    lastRun: "Last analysis", files: "files changed", newTasks: "tasks", memories: "memories", links: "links", calls: "model calls",
    open: "Open", all: "All", done: "Done", noTask: "No task here.", priority: "Priority", due: "Due", estimate: "Estimate (min)",
    project: "Project", title: "Title", notes: "Notes", source: "Source", delete: "Delete", cancelTask: "Cancel task", reopen: "Reopen",
    confirmDelete: "Delete this task for good?", themes: "Themes", filter: "Filter…", pickNote: "Pick a theme or a note on the left.",
    search_: "Search", graphFilter: "Find a node…", connections: "Connections", items: "Items",
    contributions: "contributions", usage: "Model usage", purpose: "Purpose", provider: "Provider", tokensIn: "Tokens in",
    tokensOut: "Tokens out", cost: "Est. cost", efficiency: "Efficiency", journals: "Journals", blocks: "Blocks",
    deterministic: "Parsed without model", extraction: "Extraction calls", last30: "Last 30 days",
    undo: "Undo", undone: "undone", noHistory: "Nothing recorded yet.", asking: "Asking your notes…",
    noResult: "No match. Press Enter to ask.", today_: "today", tomorrow: "tomorrow", inDays: "in {n} d", agoDays: "{n} d late",
    taskDone: "Task completed", taskAdded: "Task added", saveFailed: "Save failed", connected: "Connected", offline: "Offline",
    theme: "Theme", grandThemes: "grand themes",
  },
  fr: {
    search: "Chercher ou demander", today: "Aujourd'hui", journal: "Journal", tasks: "Tâches", knowledge: "Savoir",
    graph: "Graphe", activity: "Activité", history: "Historique",
    paletteHint: "Tapez pour chercher · Entrée interroge vos notes · Échap ferme",
    locked: "Ouvrez le lien affiché par <code>sb web</code> pour connecter cet onglet.",
    goodMorning: "Bonjour", goodAfternoon: "Bon après-midi", goodEvening: "Bonsoir",
    streak: "Série", days: "jours", best: "record", wordsToday: "Mots aujourd'hui", week: "cette semaine",
    openTasks: "Tâches ouvertes", overdue: "en retard", knowledgeItems: "Savoir", total: "éléments en mémoire",
    schedule: "Programme", nothingPlanned: "Rien de prévu aujourd'hui.", priorities: "Priorités",
    addTask: "Ajouter : Appeler Sam demain ~15m !! +Travail", add: "Ajouter", deadlines: "Échéances",
    noDeadline: "Aucune échéance dans les deux semaines.", learned: "Appris récemment", nothingLearned: "Rien pour l'instant. Écrivez dans votre journal.",
    synthesis: "Synthèse du jour", generate: "Générer", regenerate: "Régénérer", noSynthesis: "Pas encore de synthèse aujourd'hui. Elle coûte un appel au modèle.",
    write: "Écrire", preview: "Aperçu", save: "Enregistrer", saveAnalyze: "Enregistrer et analyser", saved: "Enregistré", unsaved: "Modifications non enregistrées",
    analyzing: "Analyse…", syntax: "Syntaxe", syntaxHint: "Compris sans appel au modèle :",
    lastRun: "Dernière analyse", files: "fichiers modifiés", newTasks: "tâches", memories: "souvenirs", links: "liens", calls: "appels au modèle",
    open: "Ouvertes", all: "Toutes", done: "Terminées", noTask: "Aucune tâche ici.", priority: "Priorité", due: "Échéance", estimate: "Estimation (min)",
    project: "Projet", title: "Titre", notes: "Notes", source: "Source", delete: "Supprimer", cancelTask: "Annuler la tâche", reopen: "Rouvrir",
    confirmDelete: "Supprimer définitivement cette tâche ?", themes: "Thèmes", filter: "Filtrer…", pickNote: "Choisissez un thème ou une note à gauche.",
    search_: "Recherche", graphFilter: "Trouver un nœud…", connections: "Connexions", items: "Éléments",
    contributions: "contributions", usage: "Usage du modèle", purpose: "Usage", provider: "Fournisseur", tokensIn: "Tokens entrée",
    tokensOut: "Tokens sortie", cost: "Coût estimé", efficiency: "Efficacité", journals: "Journaux", blocks: "Blocs",
    deterministic: "Lus sans modèle", extraction: "Appels d'extraction", last30: "30 derniers jours",
    undo: "Annuler", undone: "annulé", noHistory: "Rien d'enregistré.", asking: "Interrogation de vos notes…",
    noResult: "Aucun résultat. Entrée pour demander.", today_: "aujourd'hui", tomorrow: "demain", inDays: "dans {n} j", agoDays: "{n} j de retard",
    taskDone: "Tâche terminée", taskAdded: "Tâche ajoutée", saveFailed: "Échec de l'enregistrement", connected: "Connecté", offline: "Hors ligne",
    theme: "Thème", grandThemes: "grands thèmes",
  },
};
let lang = localStorage.getItem("sb.lang") || "en";
const t = (k, vars) => {
  let s = (STRINGS[lang] && STRINGS[lang][k]) || STRINGS.en[k] || k;
  if (vars) for (const [a, b] of Object.entries(vars)) s = s.replace(`{${a}}`, b);
  return s;
};

// ---------------------------------------------------------------- helpers
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const pad = (n) => String(n).padStart(2, "0");
const isoDay = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parseDay = (s) => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const daysBetween = (a, b) => Math.round((parseDay(b) - parseDay(a)) / 86400000);
const locale = () => (lang === "fr" ? "fr-FR" : "en-GB");
const fmtDate = (s, opts = { weekday: "long", day: "numeric", month: "long" }) => parseDay(s).toLocaleDateString(locale(), opts);
const fmtTime = (iso) => new Date(iso).toLocaleTimeString(locale(), { hour: "2-digit", minute: "2-digit" });
const fmtMin = (m) => (m == null ? "" : m >= 60 ? `${Math.floor(m / 60)}h${m % 60 ? pad(m % 60) : ""}` : `${m}m`);
const fmtNum = (n) => Number(n || 0).toLocaleString(locale());
const todayIso = () => isoDay(new Date());

function toast(msg, kind = "") {
  const el = document.createElement("div");
  el.className = `toast ${kind}`;
  el.textContent = msg;
  $("#toasts").append(el);
  setTimeout(() => el.remove(), kind === "err" ? 7000 : 3500);
}

const KIND_COLOR = {
  area: "#8b7cf6", theme: "#b3a8ff", concept: "#5fb3f6", idea: "#f2b84b", resource: "#4fd1a1",
  project: "#f48fb1", goal: "#ff9f6e", task: "#f46b7a", journal: "#6f7487", person: "#7dd3c0",
  knowledge: "#5fb3f6", decision: "#ff9f6e", episodic: "#a9adbd", profile: "#7dd3c0", semantic: "#5fb3f6",
};
const kindColor = (k) => KIND_COLOR[k] || "#8a8d9c";

// ---------------------------------------------------------------- API
const api = {
  token: null,
  async get(route, params = {}) {
    const q = new URLSearchParams(Object.entries(params).filter(([, v]) => v != null && v !== "")).toString();
    const res = await fetch(`/v1/${route}${q ? `?${q}` : ""}`, { headers: { Authorization: `Bearer ${this.token}` } });
    if (res.status === 401) { lock(); throw new Error("unauthorized"); }
    const body = await res.json();
    if (!res.ok) throw new Error(body.error || res.statusText);
    return body;
  },
  // Mutations are durable jobs: post once, then poll until done or failed.
  async job(kind, payload = {}) {
    const request_id = crypto.randomUUID();
    const res = await fetch("/v1/jobs", {
      method: "POST",
      headers: { Authorization: `Bearer ${this.token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ request_id, kind, payload }),
    });
    if (res.status === 401) { lock(); throw new Error("unauthorized"); }
    let job = await res.json();
    if (!res.ok) throw new Error(job.error || res.statusText);
    for (let wait = 120; job.status === "queued" || job.status === "running"; wait = Math.min(wait * 1.5, 1000)) {
      await sleep(wait);
      job = await this.get(`jobs/${job.id}`);
    }
    if (job.status === "failed") throw new Error(job.error || "failed");
    for (const m of job.result?.messages || []) toast(m);
    return job.result;
  },
};

function lock() { $("#locked").hidden = false; }

// ---------------------------------------------------------------- markdown (escaped first, then a small safe subset)
function inline(s) {
  return s
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/(^|[^*])\*([^*\s][^*]*)\*/g, "$1<em>$2</em>")
    .replace(/(^|[\s(])_([^_\s][^_]*)_(?=[\s).,;:!?]|$)/g, "$1<em>$2</em>")
    .replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_, target, label) => `<span class="wl" data-wl="${target}">${label || target}</span>`)
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>')
    .replace(/(^|[\s(])(https?:\/\/[^\s<)]+)/g, '$1<a href="$2" target="_blank" rel="noopener noreferrer">$2</a>');
}
function md(src) {
  const body = String(src || "").replace(/^---\n[\s\S]*?\n---\n?/, ""); // YAML front matter is metadata
  const lines = esc(body).split("\n");
  const out = [];
  let list = false, code = false, para = [];
  const flush = () => { if (para.length) { out.push(`<p>${inline(para.join(" "))}</p>`); para = []; } };
  const close = () => { if (list) { out.push("</ul>"); list = false; } };
  for (const raw of lines) {
    const line = raw.replace(/\s+$/, "");
    if (line.startsWith("```")) { flush(); close(); out.push(code ? "</code></pre>" : "<pre><code>"); code = !code; continue; }
    if (code) { out.push(line + "\n"); continue; }
    if (/^&lt;!--.*--&gt;$/.test(line.trim())) { continue; }
    let m;
    if ((m = line.match(/^(#{1,4})\s+(.*)$/))) { flush(); close(); const n = Math.min(m[1].length, 3); out.push(`<h${n}>${inline(m[2])}</h${n}>`); continue; }
    if (/^(-{3,}|\*{3,})$/.test(line.trim())) { flush(); close(); out.push("<hr>"); continue; }
    if ((m = line.match(/^&gt;\s?(.*)$/))) { flush(); close(); out.push(`<blockquote>${inline(m[1])}</blockquote>`); continue; }
    if ((m = line.match(/^\s*(?:[-*+]|\d+[.)])\s+(.*)$/))) {
      flush();
      if (!list) { out.push("<ul>"); list = true; }
      const cb = m[1].match(/^\[( |x|X)\]\s+(.*)$/);
      out.push(cb ? `<li class="cb"><input type="checkbox" disabled ${cb[1] !== " " ? "checked" : ""}>${inline(cb[2])}</li>` : `<li>${inline(m[1])}</li>`);
      continue;
    }
    if (!line.trim()) { flush(); close(); continue; }
    close();
    para.push(line);
  }
  flush(); close();
  if (code) out.push("</code></pre>");
  return out.join("\n");
}


// ---------------------------------------------------------------- heatmap
function heatmap(days, weeks, big = false) {
  const today = new Date();
  const end = addDays(today, 6 - ((today.getDay() + 6) % 7)); // Sunday of this week
  const start = addDays(end, -(weeks * 7) + 1);
  const values = Object.values(days || {}).filter((v) => v > 0).sort((a, b) => a - b);
  const q = (p) => values[Math.floor(p * (values.length - 1))] || 1;
  const levels = [q(0.25), q(0.5), q(0.75)];
  let html = "";
  for (let d = new Date(start); d <= end; d = addDays(d, 1)) {
    const key = isoDay(d);
    const v = days?.[key] || 0;
    const l = v <= 0 ? 0 : v <= levels[0] ? 1 : v <= levels[1] ? 2 : v <= levels[2] ? 3 : 4;
    const future = d > today;
    html += `<i class="l${l} ${key === todayIso() ? "today" : ""}" style="${future ? "opacity:.25" : ""}" title="${esc(fmtDate(key, { day: "numeric", month: "short" }))}: ${v}"></i>`;
  }
  return `<div class="heat ${big ? "big" : ""}">${html}</div>`;
}
function streaks(days) {
  let cur = 0, best = 0, run = 0;
  const start = addDays(new Date(), -400);
  for (let d = start; d <= new Date(); d = addDays(d, 1)) {
    if ((days?.[isoDay(d)] || 0) > 0) { run++; best = Math.max(best, run); } else run = 0;
  }
  for (let d = new Date(); (days?.[isoDay(d)] || 0) > 0; d = addDays(d, -1)) cur++;
  if (cur === 0 && (days?.[isoDay(addDays(new Date(), -1))] || 0) > 0) {
    for (let d = addDays(new Date(), -1); (days?.[isoDay(d)] || 0) > 0; d = addDays(d, -1)) cur++;
  }
  return { cur, best: Math.max(best, cur) };
}
const sumDays = (days, n) => { let s = 0; for (let i = 0; i < n; i++) s += days?.[isoDay(addDays(new Date(), -i))] || 0; return s; };

// ---------------------------------------------------------------- views and shared chrome
const views = {};
// Called when leaving a view (stop animations, timers…).
const hooks = { leave: [] };
const main = () => $("#view");
const skeleton = () => `<div class="card"><div class="skeleton" style="width:40%"></div><div class="skeleton"></div><div class="skeleton" style="width:70%"></div></div>`;
function closeDrawer() { $("#drawer").hidden = true; }
