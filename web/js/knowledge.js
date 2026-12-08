// Knowledge: grand themes › themes › items, and the rendered note with wiki links.
"use strict";

views.knowledge = async (params) => {
  main().innerHTML = skeleton();
  const [{ themes }, { notes }] = await Promise.all([api.get("themes"), api.get("notes")]);
  const children = new Map();
  for (const e of themes) {
    const k = e.parent_id ?? "root";
    if (!children.has(k)) children.set(k, []);
    children.get(k).push(e);
  }
  const total = (e) => e.count + (children.get(e.id) || []).reduce((s, c) => s + total(c), 0);
  const areas = themes.filter((e) => e.kind === "area").sort((a, b) => total(b) - total(a));
  const placed = new Set();
  const nodeHtml = (e, depth) => {
    placed.add(e.id);
    const kids = (children.get(e.id) || []).sort((a, b) => (a.kind === "theme" ? 0 : 1) - (b.kind === "theme" ? 0 : 1) || a.name.localeCompare(b.name));
    return `<li class="${e.kind}"><div class="node" data-path="${esc(e.path)}"><span class="k-dot" style="background:${kindColor(e.kind)}"></span><span>${esc(e.name)}</span>${depth < 2 ? `<span class="n">${total(e) || ""}</span>` : ""}</div>${kids.length ? `<ul>${kids.map((c) => nodeHtml(c, depth + 1)).join("")}</ul>` : ""}</li>`;
  };
  const treeHtml = areas.map((a) => nodeHtml(a, 0)).join("");
  const loose = themes.filter((e) => !placed.has(e.id) && e.parent_id == null && !["area"].includes(e.kind));
  const journals = notes.filter((n) => n.path.startsWith("journal/")).reverse();
  const summaries = notes.filter((n) => n.path.startsWith("summaries/")).reverse();
  main().innerHTML = `
  <div class="page-head"><div><h1>${esc(t("knowledge"))}</h1><div class="sub">${areas.length} ${esc(t("grandThemes"))} · ${themes.length} ${esc(t("items").toLowerCase())}</div></div>
    <input class="input" id="k-filter" placeholder="${esc(t("filter"))}" style="width:260px"></div>
  <div class="split">
    <section class="card sticky" style="max-height:calc(100vh - 140px);overflow:auto">
      <ul class="tree" id="k-tree">${treeHtml}
        ${loose.length ? `<li class="area"><div class="node"><span class="k-dot" style="background:var(--muted)"></span>—</div><ul>${loose.map((e) => nodeHtml(e, 1)).join("")}</ul></li>` : ""}
        <li class="area"><div class="node"><span class="k-dot" style="background:${kindColor("journal")}"></span>${esc(t("journal"))}<span class="n">${journals.length}</span></div><ul>${journals.slice(0, 30).map((n) => `<li><div class="node" data-path="${esc(n.path)}">${esc(n.title)}</div></li>`).join("")}</ul></li>
        ${summaries.length ? `<li class="area"><div class="node"><span class="k-dot" style="background:var(--ok)"></span>${esc(t("synthesis"))}<span class="n">${summaries.length}</span></div><ul>${summaries.slice(0, 20).map((n) => `<li><div class="node" data-path="${esc(n.path)}">${esc(n.title)}</div></li>`).join("")}</ul></li>` : ""}
      </ul>
    </section>
    <section class="card" id="k-note" style="padding:24px 30px"><div class="empty">${esc(t("pickNote"))}</div></section>
  </div>`;
  const byName = new Map(notes.map((n) => [n.title.toLowerCase(), n.path]));
  const show = async (path) => {
    $$("#k-tree .node").forEach((n) => n.classList.toggle("sel", n.dataset.path === path));
    try {
      const note = await api.get("note", { path });
      $("#k-note").innerHTML = `<div class="md">${md(note.content)}</div>`;
    } catch (err) { $("#k-note").innerHTML = `<div class="empty">${esc(err.message)}</div>`; }
  };
  $("#k-tree").addEventListener("click", (e) => {
    const n = e.target.closest(".node[data-path]"); if (!n) return;
    history.replaceState(null, "", `#/knowledge?note=${encodeURIComponent(n.dataset.path)}`);
    show(n.dataset.path);
  });
  $("#k-note").addEventListener("click", (e) => {
    const wl = e.target.closest(".wl"); if (!wl) return;
    const path = byName.get(wl.dataset.wl.toLowerCase()) || (/^\d{4}-\d{2}-\d{2}$/.test(wl.dataset.wl) ? `journal/${wl.dataset.wl}.md` : null);
    if (path) { history.replaceState(null, "", `#/knowledge?note=${encodeURIComponent(path)}`); show(path); }
  });
  $("#k-filter").addEventListener("input", (e) => {
    const q = e.target.value.toLowerCase();
    $$("#k-tree li").forEach((li) => { li.hidden = q && !li.textContent.toLowerCase().includes(q); });
  });
  const first = params.get("note") || areas[0]?.path;
  if (first) show(first);
};

