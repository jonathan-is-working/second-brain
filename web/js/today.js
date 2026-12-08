// Today: stats, priorities, schedule, deadlines, recently learned, activity, synthesis.
"use strict";

views.today = async () => {
  main().innerHTML = skeleton();
  const today = todayIso();
  const [act, ranked, agenda, mem, stats, synth] = await Promise.all([
    api.get("activity"), api.get("tasks", { limit: 50 }), api.get("agenda", { date: today }),
    api.get("memories", { limit: 30 }), api.get("stats"), api.get("synth", { period: "day", date: today }).catch(() => ({})),
  ]);
  const metric = (id) => act.metrics.find((m) => m.id === id)?.days || {};
  const s = streaks(metric("activity"));
  const tasks = ranked.tasks;
  const overdue = tasks.filter((x) => x.due && x.due < today).length;
  const soon = tasks.filter((x) => x.due && daysBetween(today, x.due) <= 14).sort((a, b) => a.due.localeCompare(b.due));
  const learned = mem.memories.filter((m) => ["semantic", "knowledge", "idea", "resource", "decision"].includes(m.kind)).slice(0, 7);
  const hour = new Date().getHours();
  const greet = hour < 12 ? t("goodMorning") : hour < 18 ? t("goodAfternoon") : t("goodEvening");
  const items = agenda.items || [];

  main().innerHTML = `
  <div class="page-head"><div><h1>${esc(greet)}</h1><div class="sub">${esc(fmtDate(today))}</div></div>
    <div class="row"><a class="btn primary" href="#/journal">✎ ${esc(t("journal"))}</a></div></div>
  <div class="grid today">
    <div class="stats">
      <div class="stat accent"><div class="label">${esc(t("streak"))}</div><div class="value">${s.cur} <small style="font-size:14px;color:var(--muted)">${esc(t("days"))}</small></div><div class="hint">${esc(t("best"))} ${s.best}</div></div>
      <div class="stat"><div class="label">${esc(t("wordsToday"))}</div><div class="value">${fmtNum(sumDays(metric("words"), 1))}</div><div class="hint">${fmtNum(sumDays(metric("words"), 7))} ${esc(t("week"))}</div></div>
      <div class="stat"><div class="label">${esc(t("openTasks"))}</div><div class="value">${tasks.length}</div><div class="hint" style="color:${overdue ? "var(--due)" : ""}">${overdue} ${esc(t("overdue"))}</div></div>
      <div class="stat"><div class="label">${esc(t("knowledgeItems"))}</div><div class="value">${fmtNum(stats.efficiency.active_memories)}</div><div class="hint">${fmtNum(sumDays(metric("knowledge"), 7))} ${esc(t("week"))}</div></div>
    </div>
    <section class="card span-7"><h3>${esc(t("priorities"))} <span class="count">${tasks.length}</span></h3>
      <ul class="tasks" id="today-tasks">${tasks.slice(0, 9).map((x) => taskRow(x)).join("") || `<li class="empty">${esc(t("noTask"))}</li>`}</ul>
      <div id="today-add"></div></section>
    <section class="card span-5"><h3>${esc(t("schedule"))}</h3>
      ${items.length ? `<ul class="timeline">${items.map((i) => `<li><span class="when">${i.all_day ? "·" : `${fmtTime(i.start)}–${fmtTime(i.end)}`}</span><span class="what ${i.kind}">${esc(i.title)}</span></li>`).join("")}</ul>` : `<div class="empty">${esc(t("nothingPlanned"))}</div>`}
      <h3 style="margin-top:20px">${esc(t("deadlines"))}</h3>
      ${soon.length ? `<ul class="timeline">${soon.slice(0, 6).map((x) => `<li><span class="when">${esc(fmtDate(x.due, { day: "numeric", month: "short" }))}</span><span class="what ${x.due <= today ? "deadline" : ""}">${esc(x.title)}</span></li>`).join("")}</ul>` : `<div class="empty">${esc(t("noDeadline"))}</div>`}
    </section>
    <section class="card span-7"><h3>${esc(t("learned"))}</h3>
      ${learned.length ? `<ul class="mem">${learned.map((m) => `<li><span class="glyph" style="background:${kindColor(m.kind)}"></span><div class="body"><div>${esc(m.content)}</div><div class="meta"><span class="chip kind">${esc(m.kind)}</span> ${esc(m.date || "")}</div></div></li>`).join("")}</ul>` : `<div class="empty">${esc(t("nothingLearned"))}</div>`}
    </section>
    <section class="card span-5"><h3>${esc(t("activity"))}<a class="right small" href="#/activity">→</a></h3>
      ${heatmap(metric("activity"), 20)}
      <h3 style="margin-top:20px">${esc(t("synthesis"))}<button class="btn small right" id="gen-synth">${esc(synth.content ? t("regenerate") : t("generate"))}</button></h3>
      <div class="md" id="synth-body">${synth.content ? md(synth.content.replace(/^# .*\n/, "")) : `<div class="empty">${esc(t("noSynthesis"))}</div>`}</div>
    </section>
  </div>`;
  const refresh = () => views.today();
  bindTasks($("#today-tasks"), tasks, refresh);
  $("#today-add").append(addTaskForm(refresh));
  $("#gen-synth").onclick = async (e) => {
    e.target.disabled = true; e.target.innerHTML = '<span class="spin"></span>';
    try { const r = await api.job("synth", { period: "day", date: today, force: !!synth.content }); $("#synth-body").innerHTML = r.markdown ? md(r.markdown.replace(/^# .*\n/, "")) : `<div class="empty">—</div>`; }
    catch (err) { toast(err.message, "err"); }
    e.target.disabled = false; e.target.textContent = t("regenerate");
  };
};

