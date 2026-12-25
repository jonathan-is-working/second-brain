// Journal: one day's Markdown with preview, autosave (stale-safe) and save & analyze.
"use strict";

Object.assign(STRINGS.en, {
  saving: "Saving…", layout_justify: "Centred column, justified", layout_column: "Centred column", layout_wide: "Full width",
});
Object.assign(STRINGS.fr, {
  saving: "Enregistrement…", layout_justify: "Colonne centrée, justifiée", layout_column: "Colonne centrée", layout_wide: "Pleine largeur",
});
const LAYOUTS = ["justify", "column", "wide"];

views.journal = async (params) => {
  const day = params.get("date") || todayIso();
  main().innerHTML = skeleton();
  const j = await api.get("journal", { date: day });
  let version = j.version, dirty = false;
  const initial = j.content || `# ${fmtDate(day, { weekday: "long", day: "numeric", month: "long", year: "numeric" })}\n\n`;
  main().innerHTML = `
  <div class="journal-page">
  <div class="page-head"><div><h1>${esc(fmtDate(day))}</h1><div class="sub">${esc(j.path)}</div></div>
    <div class="row">
      <a class="btn" href="#/journal?date=${isoDay(addDays(parseDay(day), -1))}">←</a>
      <input class="input" type="date" id="j-date" value="${esc(day)}" style="width:auto">
      <a class="btn" href="#/journal?date=${isoDay(addDays(parseDay(day), 1))}">→</a>
    </div></div>
  <div class="journal">
    <section class="card editor-card">
      <div class="editor-bar">
        <div class="seg modes"><button data-mode="preview">${esc(t("preview"))}</button><button data-mode="write">${esc(t("write"))}</button></div>
        <div class="seg layouts">${LAYOUTS.map((l) => `<button data-layout="${l}" title="${esc(t(`layout_${l}`))}" aria-label="${esc(t(`layout_${l}`))}"><i class="ico ico-${l}"></i></button>`).join("")}</div>
        <span class="save-state" id="j-state" role="status"></span>
        <span class="grow"></span>
        <button class="btn primary" id="j-analyze">${esc(t("saveAnalyze"))}</button>
      </div>
      <textarea class="editor" id="j-text" spellcheck="true"></textarea>
      <div class="editor-preview md" id="j-preview"></div>
    </section>
  </div>
  </div>`;
  const ta = $("#j-text");
  ta.value = initial;
  ta.lang = $("#j-preview").lang = locale();
  // How the text sits on the page, kept between visits.
  const setLayout = (l) => {
    $(".journal").dataset.layout = l; localStorage.setItem("sb.journalLayout", l);
    $$(".layouts button").forEach((b) => b.classList.toggle("on", b.dataset.layout === l));
  };
  $$(".layouts button").forEach((b) => (b.onclick = () => setLayout(b.dataset.layout)));
  const kept = localStorage.getItem("sb.journalLayout");
  setLayout(LAYOUTS.includes(kept) ? kept : LAYOUTS[0]);
  // Save state as an icon: a dot while changes wait, turning arrows while saving, a check once saved.
  const state = (s) => {
    const el = $("#j-state");
    el.className = `save-state ${s}`;
    el.title = s ? t(s) : "";
    el.innerHTML = s ? `<i class="ico ico-${s === "saving" ? "sync" : s === "saved" ? "check" : "dot"}"></i>` : "";
  };
  state(j.exists ? "saved" : "");
  // Changes save themselves a moment after you stop typing.
  let timer = 0;
  ta.addEventListener("input", () => { dirty = true; state("unsaved"); clearTimeout(timer); timer = setTimeout(save, 1500); });
  ta.addEventListener("keydown", (e) => {
    if (e.key === "Tab") { e.preventDefault(); ta.setRangeText("  ", ta.selectionStart, ta.selectionEnd, "end"); }
  });
  $("#j-date").onchange = (e) => { location.hash = `#/journal?date=${e.target.value}`; };
  // A written day opens as its preview (double-click to edit); an empty one opens ready to write.
  const setMode = (mode) => {
    $$(".editor-bar .modes button").forEach((x) => x.classList.toggle("on", x.dataset.mode === mode));
    if (mode === "preview") $("#j-preview").innerHTML = md(ta.value);
    ta.hidden = mode !== "write"; $("#j-preview").hidden = mode === "write";
    if (mode === "write") { ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); }
  };
  $$(".editor-bar .modes button").forEach((b) => (b.onclick = () => setMode(b.dataset.mode)));
  $("#j-preview").ondblclick = () => setMode("write");
  setMode(j.exists && j.content?.trim() ? "preview" : "write");
  const save = async () => {
    clearTimeout(timer);
    if (!dirty && j.exists) return true;
    state("saving");
    const text = ta.value, started = Date.now();
    try {
      version = (await api.job("journal_save", { date: day, text, version })).version; j.exists = true;
      dirty = ta.value !== text;
      // Let the arrows turn at least once, so a fast save is still seen.
      await new Promise((r) => setTimeout(r, Math.max(0, 500 - (Date.now() - started))));
      state(dirty ? "unsaved" : "saved"); return true;
    } catch (err) { state("unsaved"); toast(`${t("saveFailed")}: ${err.message}`, "err"); return false; }
  };
  $("#j-analyze").onclick = async (e) => {
    const btn = e.currentTarget; // null once the handler has awaited
    if (!(await save())) return;
    btn.disabled = true; btn.innerHTML = `<span class="spin"></span> ${esc(t("analyzing"))}`;
    try {
      const r = await api.job("ingest", { path: j.path });
      // The result fits in one line; the editor keeps the whole width.
      toast([`${r.tasks_created + r.tasks_updated} ${t("newTasks")}`, `${r.memories_created} ${t("memories")}`, `${r.links_created} ${t("links")}`].join(" · ").toLowerCase(), "ok");
      for (const w of r.warnings || []) toast(w, "err");
    } catch (err) { toast(err.message, "err"); }
    btn.disabled = false; btn.textContent = t("saveAnalyze");
  };
  keyHandlers.save = save;
  keyHandlers.dirty = () => dirty;
  leaveGuard = () => !dirty || confirm(t("unsaved"));
};

