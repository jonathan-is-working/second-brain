// Activity: heatmaps per metric, the last 30 days, model usage and efficiency.
"use strict";

views.activity = async () => {
  main().innerHTML = skeleton();
  const [act, stats] = await Promise.all([api.get("activity"), api.get("stats")]);
  let current = "activity";
  const render = () => {
    const m = act.metrics.find((x) => x.id === current) || act.metrics[0];
    const s = streaks(m.days);
    const last30 = [...Array(30)].map((_, i) => m.days[isoDay(addDays(new Date(), i - 29))] || 0);
    const max = Math.max(1, ...last30);
    const u = stats.usage, e = stats.efficiency;
    const tot = u.reduce((a, r) => ({ calls: a.calls + r.calls, i: a.i + r.input_tokens, o: a.o + r.output_tokens, c: a.c + (r.cost_usd || 0) }), { calls: 0, i: 0, o: 0, c: 0 });
    main().innerHTML = `
    <div class="page-head"><div><h1>${esc(t("activity"))}</h1><div class="sub">${esc(m.name)}</div></div>
      <div class="seg">${act.metrics.map((x) => `<button class="${x.id === current ? "on" : ""}" data-m="${x.id}">${esc(x.name)}</button>`).join("")}</div></div>
    <div class="grid today">
      <div class="stats">
        <div class="stat accent"><div class="label">${esc(t("streak"))}</div><div class="value">${s.cur}</div><div class="hint">${esc(t("best"))} ${s.best}</div></div>
        <div class="stat"><div class="label">${esc(t("today"))}</div><div class="value">${fmtNum(sumDays(m.days, 1))}</div><div class="hint">${esc(m.unit)}</div></div>
        <div class="stat"><div class="label">7 ${esc(t("days"))}</div><div class="value">${fmtNum(sumDays(m.days, 7))}</div><div class="hint">${esc(m.unit)}</div></div>
        <div class="stat"><div class="label">${esc(t("last30"))}</div><div class="value">${fmtNum(sumDays(m.days, 30))}</div><div class="hint">${esc(m.unit)}</div></div>
      </div>
      <section class="card span-12"><h3>${esc(m.name)} · 52 w</h3>${heatmap(m.days, 52, true)}
        <div class="legend">0 <i style="background:var(--heat-0)"></i><i style="background:var(--heat-1)"></i><i style="background:var(--heat-2)"></i><i style="background:var(--heat-3)"></i><i style="background:var(--heat-4)"></i> +</div></section>
      <section class="card span-5"><h3>${esc(t("last30"))}</h3><div class="bars">${last30.map((v, i) => `<span style="height:${(v / max) * 100}%" title="${esc(isoDay(addDays(new Date(), i - 29)))}: ${v}"></span>`).join("")}</div></section>
      <section class="card span-7"><h3>${esc(t("usage"))}<span class="right chip">$${tot.c.toFixed(4)}</span></h3>
        <table><thead><tr><th>${esc(t("purpose"))}</th><th>${esc(t("provider"))}</th><th class="num">${esc(t("calls"))}</th><th class="num">${esc(t("tokensIn"))}</th><th class="num">${esc(t("tokensOut"))}</th><th class="num">${esc(t("cost"))}</th></tr></thead>
        <tbody>${u.map((r) => `<tr><td>${esc(r.purpose)}</td><td>${esc(r.provider)}</td><td class="num">${fmtNum(r.calls)}</td><td class="num">${fmtNum(r.input_tokens)}</td><td class="num">${fmtNum(r.output_tokens)}</td><td class="num">${r.cost_usd != null ? `$${r.cost_usd.toFixed(4)}` : "—"}</td></tr>`).join("")}</tbody></table>
        <h3 style="margin-top:18px">${esc(t("efficiency"))}</h3>
        <div class="report" style="grid-template-columns:repeat(4,1fr)">
          <div><b>${fmtNum(e.journals)}</b><span>${esc(t("journals"))}</span></div>
          <div><b>${fmtNum(e.blocks)}</b><span>${esc(t("blocks"))}</span></div>
          <div><b>${e.blocks ? Math.round((e.deterministic_blocks / e.blocks) * 100) : 0}%</b><span>${esc(t("deterministic"))}</span></div>
          <div><b>${fmtNum(e.extraction_calls)}</b><span>${esc(t("extraction"))}</span></div>
        </div></section>
    </div>`;
    $$(".seg button").forEach((b) => (b.onclick = () => { current = b.dataset.m; render(); }));
  };
  render();
};

