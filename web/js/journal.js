// Journal: one day's Markdown with preview, save (stale-safe) and save & analyze.
"use strict";

views.journal = async (params) => {
  const day = params.get("date") || todayIso();
  main().innerHTML = skeleton();
  const j = await api.get("journal", { date: day });
  let version = j.version, dirty = false, mode = "write";
  const initial = j.content || `# ${fmtDate(day, { weekday: "long", day: "numeric", month: "long", year: "numeric" })}\n\n`;
  main().innerHTML = `
  <div class="page-head"><div><h1>${esc(fmtDate(day))}</h1><div class="sub">${esc(j.path)}</div></div>
    <div class="row">
      <a class="btn" href="#/journal?date=${isoDay(addDays(parseDay(day), -1))}">←</a>
      <input class="input" type="date" id="j-date" value="${esc(day)}" style="width:auto">
      <a class="btn" href="#/journal?date=${isoDay(addDays(parseDay(day), 1))}">→</a>
    </div></div>
  <div class="journal">
    <section class="card editor-card">
      <div class="editor-bar">
        <div class="seg"><button class="on" data-mode="write">${esc(t("write"))}</button><button data-mode="preview">${esc(t("preview"))}</button></div>
        <span class="save-state" id="j-state">${esc(j.exists ? t("saved") : "")}</span>
        <span class="grow"></span>
        <button class="btn" id="j-save">${esc(t("save"))} <kbd>Ctrl S</kbd></button>
        <button class="btn primary" id="j-analyze">${esc(t("saveAnalyze"))}</button>
      </div>
      <textarea class="editor" id="j-text" spellcheck="true"></textarea>
      <div class="editor-preview md" id="j-preview" hidden></div>
    </section>
    <aside class="card cheats">
      <h3>${esc(t("syntax"))}</h3>
      <div class="sub">${esc(t("syntaxHint"))}</div>
      <dl>
        <dt>- [ ] Write report by Friday</dt><dd>task with a due date</dd>
        <dt>~2h · !! · +Project</dt><dd>estimate · priority · project</dd>
        <dt>- [x] Write report</dt><dd>marks it done</dd>
        <dt>TIL: · Idea: · Decision:</dt><dd>knowledge · idea · decision</dd>
        <dt>[[Name]]</dt><dd>link to a concept or project</dd>
        <dt>tomorrow · next Thursday · in 3 days</dt><dd>resolved dates</dd>
      </dl>
      <p class="sub">Everything else is read by the model in one call per changed note.</p>
      <div id="j-report"></div>
    </aside>
  </div>`;
  const ta = $("#j-text");
  ta.value = initial;
  ta.focus();
  ta.setSelectionRange(ta.value.length, ta.value.length);
  const state = (s) => ($("#j-state").textContent = s);
  ta.addEventListener("input", () => { dirty = true; state(t("unsaved")); });
  ta.addEventListener("keydown", (e) => {
    if (e.key === "Tab") { e.preventDefault(); ta.setRangeText("  ", ta.selectionStart, ta.selectionEnd, "end"); }
  });
  $("#j-date").onchange = (e) => { location.hash = `#/journal?date=${e.target.value}`; };
  $$(".seg button").forEach((b) => (b.onclick = () => {
    mode = b.dataset.mode;
    $$(".seg button").forEach((x) => x.classList.toggle("on", x === b));
    $("#j-preview").innerHTML = md(ta.value);
    ta.hidden = mode !== "write"; $("#j-preview").hidden = mode === "write";
  }));
  const save = async () => {
    if (!dirty && j.exists) return true;
    try { version = (await api.job("journal_save", { date: day, text: ta.value, version })).version; dirty = false; j.exists = true; state(t("saved")); return true; }
    catch (err) { toast(`${t("saveFailed")}: ${err.message}`, "err"); return false; }
  };
  $("#j-save").onclick = save;
  $("#j-analyze").onclick = async (e) => {
    if (!(await save())) return;
    const btn = e.currentTarget; btn.disabled = true; btn.innerHTML = `<span class="spin"></span> ${esc(t("analyzing"))}`;
    try {
      const r = await api.job("ingest", { path: j.path });
      $("#j-report").innerHTML = `<h3 style="margin-top:18px">${esc(t("lastRun"))}</h3><div class="report">
        <div><b>${r.tasks_created + r.tasks_updated}</b><span>${esc(t("newTasks"))}</span></div>
        <div><b>${r.memories_created}</b><span>${esc(t("memories"))}</span></div>
        <div><b>${r.links_created}</b><span>${esc(t("links"))}</span></div>
        <div><b>${r.llm_calls}</b><span>${esc(t("calls"))}</span></div></div>
        ${(r.warnings || []).map((w) => `<p class="sub">⚠ ${esc(w)}</p>`).join("")}`;
    } catch (err) { toast(err.message, "err"); }
    btn.disabled = false; btn.textContent = t("saveAnalyze");
  };
  keyHandlers.save = save;
  keyHandlers.dirty = () => dirty;
  leaveGuard = () => !dirty || confirm(t("unsaved"));
};

