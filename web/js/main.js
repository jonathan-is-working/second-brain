// Router, keyboard shortcuts, theme, language and start-up. Loaded last.
"use strict";

const keyHandlers = {};
let leaveGuard = null;
let lastHash = location.hash;

async function route() {
  if (leaveGuard && !leaveGuard()) { history.replaceState(null, "", lastHash); return; }
  leaveGuard = null; delete keyHandlers.save; delete keyHandlers.dirty; hooks.leave.forEach((f) => f()); closeDrawer();
  lastHash = location.hash;
  const [path, query] = (location.hash.slice(2) || "today").split("?");
  const name = views[path] ? path : views.today ? "today" : Object.keys(views)[0];
  $$("#nav a").forEach((a) => a.classList.toggle("active", a.dataset.view === name));
  if (!name) { main().innerHTML = `<div class="card empty">Second Brain</div>`; return; }
  document.title = `${t(name)} · Second Brain`;
  try { await views[name](new URLSearchParams(query || "")); }
  catch (err) { if (err.message !== "unauthorized") main().innerHTML = `<div class="card"><h3>Error</h3><p>${esc(err.message)}</p></div>`; }
  main().focus({ preventScroll: true });
}

function applyLang() {
  $$("[data-i18n]").forEach((el) => (el.innerHTML = t(el.dataset.i18n)));
  $("#lang-toggle").textContent = lang.toUpperCase();
  document.documentElement.lang = lang;
}
function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  localStorage.setItem("sb.theme", theme);
  dispatchEvent(new Event("sb:theme"));
}

async function health() {
  try { const d = await api.get("doctor"); $("#status").innerHTML = `<span class="dot ok"></span>${esc(t("connected"))} · ${esc(d.provider)}`; return d; }
  catch { $("#status").innerHTML = `<span class="dot bad"></span>${esc(t("offline"))}`; return null; }
}

function init() {
  // The token arrives in the URL fragment (never sent over the network), then lives in this tab only.
  const m = location.hash.match(/token=([0-9a-f]+)/);
  if (m) {
    sessionStorage.setItem("sb.token", m[1]);
    const rest = location.hash.replace(/[#&?]?token=[0-9a-f]+/, "");
    history.replaceState(null, "", rest.startsWith("#/") ? rest : "#/today");
  }
  api.token = sessionStorage.getItem("sb.token");
  applyTheme(localStorage.getItem("sb.theme") || (matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark"));
  if (!api.token) { applyLang(); lock(); return; }
  $("#drawer-close").onclick = closeDrawer;
  $("#drawer").addEventListener("click", (e) => { if (e.target.id === "drawer") closeDrawer(); });
  $("#theme-toggle").onclick = () => applyTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark");
  $("#lang-toggle").onclick = () => { lang = lang === "en" ? "fr" : "en"; localStorage.setItem("sb.lang", lang); applyLang(); api.job("ui_language", { language: lang }).catch(() => {}); route(); };
  addEventListener("keydown", (e) => {
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === "s" && keyHandlers.save) { e.preventDefault(); keyHandlers.save(); }
    else if (e.key === "Escape") closeDrawer();
    else if (!mod && !e.altKey && /^[1-9]$/.test(e.key) && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName)) {
      // 1..9 follow the order of the sidebar.
      const link = $$("#nav a")[Number(e.key) - 1];
      if (link) location.hash = link.getAttribute("href");
    }
  });
  addEventListener("beforeunload", (e) => { if (keyHandlers.dirty?.()) e.preventDefault(); });
  addEventListener("hashchange", route);
  health().then((d) => {
    if (d && !localStorage.getItem("sb.lang") && d.ui_language) { lang = d.ui_language; }
    applyLang();
    route();
  });
  setInterval(health, 30000);
}

init();
