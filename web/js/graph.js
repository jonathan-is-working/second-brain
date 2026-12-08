// Graph: a force-directed layout on a canvas, settled before the first frame.
"use strict";

views.graph = async () => {
  main().innerHTML = skeleton();
  const g = await api.get("graph");
  main().innerHTML = `
  <div class="page-head"><div><h1>${esc(t("graph"))}</h1><div class="sub">${g.nodes.length} · ${g.edges.length} ${esc(t("connections")).toLowerCase()}</div></div></div>
  <section class="card graph-wrap">
    <canvas id="graph-canvas"></canvas>
    <div class="graph-tools"><input class="input" id="g-find" placeholder="${esc(t("graphFilter"))}"></div>
    <div class="graph-legend" id="g-legend"></div>
    <div class="card graph-side" id="g-side" hidden></div>
  </section>`;
  graph.start($("#graph-canvas"), g);
};


// force-directed graph on a canvas
const graph = {
  stop: null,
  start(canvas, data) {
    this.stop?.();
    const ctx = canvas.getContext("2d");
    const hiddenKinds = new Set(["journal"]);
    const nodes = data.nodes.map((n, i) => ({ ...n, x: Math.cos(i) * 200 + Math.random() * 40, y: Math.sin(i) * 200 + Math.random() * 40, vx: 0, vy: 0, deg: 0 }));
    const byId = new Map(nodes.map((n) => [n.id, n]));
    const edges = data.edges.map((e) => ({ ...e, a: byId.get(e.s), b: byId.get(e.t) })).filter((e) => e.a && e.b);
    for (const e of edges) { e.a.deg++; e.b.deg++; }
    const kinds = [...new Set(nodes.map((n) => n.kind))];
    let view = { x: 0, y: 0, k: 1 }, hover = null, selected = null, drag = null, pan = null, alpha = 1, find = "";
    const visible = (n) => !hiddenKinds.has(n.kind);
    const radius = (n) => (n.kind === "area" ? 10 : n.kind === "theme" ? 7 : 3.5 + Math.min(5, Math.sqrt(n.deg) * 1.4)) / Math.sqrt(view.k);
    const css = getComputedStyle(document.documentElement);
    const col = { text: css.getPropertyValue("--text").trim(), muted: css.getPropertyValue("--muted").trim(), edge: css.getPropertyValue("--border-strong").trim(), accent: css.getPropertyValue("--accent").trim() };

    const legend = $("#g-legend");
    legend.innerHTML = kinds.map((k) => `<span data-k="${esc(k)}" class="${hiddenKinds.has(k) ? "off" : ""}"><span class="k-dot" style="background:${kindColor(k)}"></span>${esc(k)}</span>`).join("");
    legend.onclick = (e) => { const s = e.target.closest("[data-k]"); if (!s) return; const k = s.dataset.k; hiddenKinds.has(k) ? hiddenKinds.delete(k) : hiddenKinds.add(k); s.classList.toggle("off"); alpha = Math.max(alpha, 0.5); };
    $("#g-find").oninput = (e) => { find = e.target.value.toLowerCase(); const hit = nodes.find((n) => visible(n) && find && n.label.toLowerCase().includes(find)); if (hit) { select(hit); view.x = -hit.x * view.k; view.y = -hit.y * view.k; } };

    const resize = () => { const r = canvas.getBoundingClientRect(); canvas.width = r.width * devicePixelRatio; canvas.height = r.height * devicePixelRatio; };
    resize();
    const onResize = () => resize();
    addEventListener("resize", onResize);

    const step = () => {
      const vis = nodes.filter(visible);
      if (alpha > 0.01) {
        for (let i = 0; i < vis.length; i++) {
          const a = vis[i];
          for (let j = i + 1; j < vis.length; j++) {
            const b = vis[j];
            let dx = a.x - b.x, dy = a.y - b.y, d2 = dx * dx + dy * dy || 0.01;
            if (d2 > 90000) continue;
            const f = (520 / d2) * alpha;
            a.vx += dx * f; a.vy += dy * f; b.vx -= dx * f; b.vy -= dy * f;
          }
          a.vx -= a.x * 0.01 * alpha; a.vy -= a.y * 0.01 * alpha;
        }
        for (const e of edges) {
          if (!visible(e.a) || !visible(e.b)) continue;
          const dx = e.b.x - e.a.x, dy = e.b.y - e.a.y, d = Math.sqrt(dx * dx + dy * dy) || 1;
          const target = e.rel === "part_of" || e.rel === "in_theme" || e.rel === "in_area" ? 60 : 90;
          const f = ((d - target) / d) * 0.1 * alpha;
          e.a.vx += dx * f; e.a.vy += dy * f; e.b.vx -= dx * f; e.b.vy -= dy * f;
        }
        for (const n of vis) { if (n === drag) continue; n.vx *= 0.82; n.vy *= 0.82; n.x += n.vx; n.y += n.vy; }
        alpha *= 0.992;
      }
    };
    const tick = () => { step(); draw(); raf = requestAnimationFrame(tick); };
    // Settle most of the layout before the first frame, then frame it.
    for (let i = 0; i < 260; i++) step();
    const fit = () => {
      const vis = nodes.filter(visible);
      if (!vis.length) return;
      const xs = vis.map((n) => n.x), ys = vis.map((n) => n.y);
      const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
      const r = canvas.getBoundingClientRect();
      view.k = Math.min(2.2, Math.max(0.3, Math.min((r.width - 280) / (x1 - x0 || 1), (r.height - 110) / (y1 - y0 || 1))));
      view.x = -((x0 + x1) / 2) * view.k; view.y = -((y0 + y1) / 2) * view.k;
    };
    fit();
    const neighbours = (n) => new Set(edges.filter((e) => e.a === n || e.b === n).flatMap((e) => [e.a, e.b]));
    const draw = () => {
      const W = canvas.width, H = canvas.height, dpr = devicePixelRatio;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, W, H);
      ctx.setTransform(view.k * dpr, 0, 0, view.k * dpr, W / 2 + view.x * dpr, H / 2 + view.y * dpr);
      const focus = selected || hover;
      const near = focus ? neighbours(focus) : null;
      ctx.lineWidth = 1 / view.k;
      for (const e of edges) {
        if (!visible(e.a) || !visible(e.b)) continue;
        const lit = near && near.has(e.a) && near.has(e.b) && (e.a === focus || e.b === focus);
        ctx.strokeStyle = lit ? col.accent : col.edge;
        ctx.globalAlpha = near ? (lit ? 0.9 : 0.12) : e.rel === "related" ? 0.75 : 0.45;
        ctx.beginPath(); ctx.moveTo(e.a.x, e.a.y); ctx.lineTo(e.b.x, e.b.y); ctx.stroke();
      }
      for (const n of nodes) {
        if (!visible(n)) continue;
        const r = radius(n);
        ctx.globalAlpha = near && !near.has(n) ? 0.2 : 1;
        ctx.fillStyle = kindColor(n.kind);
        ctx.beginPath(); ctx.arc(n.x, n.y, r, 0, Math.PI * 2); ctx.fill();
        if (n === selected) { ctx.strokeStyle = col.text; ctx.lineWidth = 2 / view.k; ctx.stroke(); ctx.lineWidth = 1 / view.k; }
        const showLabel = n.kind === "area" || n.kind === "theme" || view.k > 1.4 || (near && near.has(n)) || (find && n.label.toLowerCase().includes(find));
        if (showLabel) {
          ctx.fillStyle = n.kind === "area" ? col.text : col.muted;
          ctx.font = `${n.kind === "area" ? 650 : 450} ${(n.kind === "area" ? 13.5 : 11.5) / view.k}px ui-sans-serif, system-ui`;
          ctx.fillText(n.label.length > 34 ? n.label.slice(0, 33) + "…" : n.label, n.x + r + 4 / view.k, n.y + 4 / view.k);
        }
      }
      ctx.globalAlpha = 1;
    };
    const toWorld = (ev) => {
      const r = canvas.getBoundingClientRect();
      return { x: (ev.clientX - r.left - r.width / 2 - view.x) / view.k, y: (ev.clientY - r.top - r.height / 2 - view.y) / view.k };
    };
    const pick = (p) => {
      let best = null, bd = Infinity;
      for (const n of nodes) { if (!visible(n)) continue; const d = Math.hypot(n.x - p.x, n.y - p.y); if (d < radius(n) + 5 / view.k && d < bd) { best = n; bd = d; } }
      return best;
    };
    const select = (n) => {
      selected = n;
      const side = $("#g-side");
      if (!n) { side.hidden = true; return; }
      const links = edges.filter((e) => (e.a === n || e.b === n) && e.rel !== "source");
      side.hidden = false;
      side.innerHTML = `<div class="row"><span class="k-dot" style="background:${kindColor(n.kind)}"></span><span class="chip kind">${esc(n.kind)}</span><span class="grow"></span><button class="ghost small" id="g-close">✕</button></div>
        <h2 style="margin:10px 0 6px;font-size:18px">${esc(n.label)}</h2>
        ${n.summary ? `<p class="sub">${esc(n.summary)}</p>` : ""}
        ${(n.items || []).length ? `<h3 style="margin-top:14px">${esc(t("items"))}</h3><ul class="mem">${n.items.slice(0, 12).map((i) => `<li><span class="glyph" style="background:${kindColor(i.kind)}"></span><div class="body"><div>${esc(i.text)}</div><div class="meta">${esc(i.kind)} · ${esc(i.date || "")}</div></div></li>`).join("")}</ul>` : ""}
        ${links.length ? `<h3 style="margin-top:14px">${esc(t("connections"))}</h3><ul class="mem">${links.slice(0, 16).map((e) => { const o = e.a === n ? e.b : e.a; return `<li data-go="${esc(o.id)}" style="cursor:pointer"><span class="glyph" style="background:${kindColor(o.kind)}"></span><div class="body"><div>${esc(o.label)}</div><div class="meta">${esc(e.rel)}${e.why ? ` · ${esc(e.why)}` : ""}</div></div></li>`; }).join("")}</ul>` : ""}
        ${n.path ? `<a class="btn small" style="margin-top:12px" href="#/knowledge?note=${encodeURIComponent(n.path)}">${esc(t("open"))} →</a>` : ""}`;
      $("#g-close").onclick = () => select(null);
      side.onclick = (e) => { const li = e.target.closest("[data-go]"); if (li) select(byId.get(li.dataset.go)); };
    };
    canvas.onmousedown = (ev) => {
      const p = toWorld(ev), n = pick(p);
      if (n) { drag = n; alpha = Math.max(alpha, 0.3); } else pan = { x: ev.clientX - view.x, y: ev.clientY - view.y };
      canvas.classList.add("dragging");
      canvas._moved = false;
    };
    canvas.onmousemove = (ev) => {
      const p = toWorld(ev);
      if (drag) { drag.x = p.x; drag.y = p.y; drag.vx = drag.vy = 0; canvas._moved = true; }
      else if (pan) { view.x = ev.clientX - pan.x; view.y = ev.clientY - pan.y; canvas._moved = true; }
      else { hover = pick(p); canvas.style.cursor = hover ? "pointer" : "grab"; }
    };
    canvas.onmouseup = (ev) => {
      if (!canvas._moved) select(pick(toWorld(ev)));
      drag = pan = null; canvas.classList.remove("dragging");
    };
    canvas.onmouseleave = () => { drag = pan = null; hover = null; };
    canvas.onwheel = (ev) => {
      ev.preventDefault();
      const r = canvas.getBoundingClientRect();
      const mx = ev.clientX - r.left - r.width / 2, my = ev.clientY - r.top - r.height / 2;
      const k = Math.min(4, Math.max(0.25, view.k * Math.exp(-ev.deltaY * 0.0015)));
      view.x = mx - ((mx - view.x) * k) / view.k; view.y = my - ((my - view.y) * k) / view.k; view.k = k;
    };
    let raf = requestAnimationFrame(tick);
    this.stop = () => { cancelAnimationFrame(raf); removeEventListener("resize", onResize); };
  },
};

hooks.leave.push(() => graph.stop?.());
addEventListener("sb:theme", () => { if (location.hash.startsWith("#/graph")) views.graph(); });
