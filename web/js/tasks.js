// Task rows, the edit drawer and the add form (shared with Today), then the Tasks page.
"use strict";

// ---------------------------------------------------------------- task helpers
function dueChip(due) {
  if (!due) return "";
  const n = daysBetween(todayIso(), due);
  if (n < 0) return `<span class="chip due">${esc(t("agoDays", { n: -n }))}</span>`;
  if (n === 0) return `<span class="chip due">${esc(t("today_"))}</span>`;
  if (n === 1) return `<span class="chip warn">${esc(t("tomorrow"))}</span>`;
  return `<span class="chip ${n <= 3 ? "warn" : ""}">${esc(t("inDays", { n }))}</span>`;
}
function taskRow(task, { compact = false } = {}) {
  const done = task.status === "done";
  return `<li class="task ${done ? "done" : ""}" data-id="${task.id}">
    <span class="prio p${task.priority}" title="p${task.priority}"></span>
    <button class="check" data-act="toggle" title="${esc(done ? t("reopen") : t("done"))}">✓</button>
    <span class="title" data-act="open">${esc(task.title)}</span>
    ${dueChip(done ? null : task.due)}
    ${task.estimate_min ? `<span class="chip">~${fmtMin(task.estimate_min)}</span>` : ""}
    ${!compact && task.project ? `<span class="chip proj">${esc(task.project)}</span>` : ""}
  </li>`;
}
function bindTasks(root, tasks, refresh) {
  const byId = new Map(tasks.map((x) => [String(x.id), x]));
  root.addEventListener("click", async (e) => {
    const li = e.target.closest(".task"); if (!li) return;
    const task = byId.get(li.dataset.id); if (!task) return;
    const act = e.target.closest("[data-act]")?.dataset.act;
    if (act === "toggle") {
      li.classList.toggle("done");
      try {
        await api.job("task_status", { id: task.id, version: task.version, status: task.status === "done" ? "open" : "done" });
        if (task.status !== "done") toast(t("taskDone"), "ok");
      } catch (err) { toast(err.message, "err"); }
      refresh();
    } else if (act === "open") {
      openTask(task, refresh);
    }
  });
}
function openTask(task, refresh) {
  const body = $("#drawer-body");
  body.innerHTML = `
    <div class="row"><span class="chip">#${task.id}</span>${task.project ? `<span class="chip proj">${esc(task.project)}</span>` : ""}${dueChip(task.due)}</div>
    <div class="field"><label>${esc(t("title"))}</label><input class="input" id="f-title" value="${esc(task.title)}"></div>
    <div class="row">
      <div class="field grow"><label>${esc(t("due"))}</label><input class="input" type="date" id="f-due" value="${esc(task.due || "")}"></div>
      <div class="field grow"><label>${esc(t("priority"))}</label><select class="input" id="f-pri">${[1, 2, 3, 4].map((p) => `<option ${p === task.priority ? "selected" : ""}>${p}</option>`).join("")}</select></div>
      <div class="field grow"><label>${esc(t("estimate"))}</label><input class="input" type="number" min="0" id="f-est" value="${task.estimate_min ?? ""}"></div>
    </div>
    <div class="field"><label>${esc(t("project"))}</label><input class="input" id="f-proj" value="${esc(task.project || "")}"></div>
    <div class="field"><label>${esc(t("notes"))}</label><textarea class="input" rows="4" id="f-notes">${esc(task.notes || "")}</textarea></div>
    ${task.source ? `<p class="sub">${esc(t("source"))}: <a href="#/knowledge?note=${encodeURIComponent(task.source.split(":")[0])}" id="f-src">${esc(task.source)}</a></p>` : ""}
    <div class="row" style="margin-top:18px">
      <button class="btn primary" id="f-save">${esc(t("save"))}</button>
      <span class="grow"></span>
      <button class="btn" id="f-cancel">${esc(t("cancelTask"))}</button>
      <button class="btn" id="f-del" style="color:var(--due)">${esc(t("delete"))}</button>
    </div>`;
  $("#drawer").hidden = false;
  $("#f-src")?.addEventListener("click", closeDrawer);
  $("#f-save").onclick = async () => {
    const est = $("#f-est").value;
    try {
      await api.job("task_edit", {
        id: task.id, version: task.version, title: $("#f-title").value, due: $("#f-due").value || null,
        priority: Number($("#f-pri").value), est: est === "" ? null : Number(est), project: $("#f-proj").value || null,
        notes: $("#f-notes").value,
      });
      toast(t("saved"), "ok"); closeDrawer(); refresh();
    } catch (err) { toast(err.message, "err"); }
  };
  $("#f-cancel").onclick = async () => {
    try { await api.job("task_status", { id: task.id, version: task.version, status: "cancelled" }); closeDrawer(); refresh(); }
    catch (err) { toast(err.message, "err"); }
  };
  $("#f-del").onclick = async () => {
    if (!confirm(t("confirmDelete"))) return;
    try { await api.job("task_delete", { id: task.id, version: task.version, confirm: true }); closeDrawer(); refresh(); }
    catch (err) { toast(err.message, "err"); }
  };
}

function addTaskForm(after) {
  const form = document.createElement("form");
  form.className = "add-task";
  form.innerHTML = `<input class="input" name="text" placeholder="${esc(t("addTask"))}" autocomplete="off"><button class="btn">${esc(t("add"))}</button>`;
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const text = form.text.value.trim(); if (!text) return;
    form.text.disabled = true;
    try { await api.job("task_add", { text }); toast(t("taskAdded"), "ok"); form.text.value = ""; after(); }
    catch (err) { toast(err.message, "err"); }
    form.text.disabled = false; form.text.focus();
  });
  return form;
}


views.tasks = async (params) => {
  const filter = params.get("f") || "open";
  main().innerHTML = skeleton();
  const { tasks: all } = await api.get("tasks", filter === "open" ? { limit: 500 } : { all: 1, limit: 500 });
  const list = filter === "done" ? all.filter((x) => x.status === "done").sort((a, b) => (b.completed_at || "").localeCompare(a.completed_at || ""))
    : filter === "all" ? all : all.filter((x) => x.status === "open");
  const groups = new Map();
  for (const task of list) {
    const k = task.project || "—";
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(task);
  }
  main().innerHTML = `
  <div class="page-head"><div><h1>${esc(t("tasks"))}</h1><div class="sub">${list.length}</div></div>
    <div class="seg">${["open", "all", "done"].map((f) => `<button class="${f === filter ? "on" : ""}" data-f="${f}">${esc(t(f))}</button>`).join("")}</div></div>
  <div class="grid" style="grid-template-columns:repeat(auto-fill,minmax(420px,1fr))" id="task-groups">
    ${list.length ? [...groups].map(([k, v]) => `<section class="card"><h3><span class="chip proj">${esc(k)}</span><span class="count">${v.length}</span></h3><ul class="tasks">${v.map((x) => taskRow(x, { compact: true })).join("")}</ul></section>`).join("") : `<div class="card empty">${esc(t("noTask"))}</div>`}
  </div>
  <div class="card" style="margin-top:16px" id="tasks-add"></div>`;
  $$(".seg button").forEach((b) => (b.onclick = () => (location.hash = `#/tasks?f=${b.dataset.f}`)));
  const refresh = () => views.tasks(params);
  bindTasks($("#task-groups"), list, refresh);
  $("#tasks-add").append(addTaskForm(refresh));
};

