// History: every recorded change, with undo.
"use strict";

views.history = async () => {
  main().innerHTML = skeleton();
  const { actions } = await api.get("history", { limit: 150 });
  main().innerHTML = `
  <div class="page-head"><div><h1>${esc(t("history"))}</h1><div class="sub">${actions.length}</div></div></div>
  <section class="card"><ul class="mem hist" id="hist">${actions.map((a) => `
    <li class="${a.undone ? "undone" : ""}"><span class="meta">${esc(new Date(a.ts).toLocaleString(locale(), { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }))}</span>
    <span><span class="chip">${esc(a.actor)}</span></span><span>${esc(a.summary)} <span class="meta">${esc(a.kind)}</span></span>
    <span>${a.undoable && !a.undone ? `<button class="btn small" data-undo="${a.id}">${esc(t("undo"))}</button>` : a.undone ? `<span class="meta">${esc(t("undone"))}</span>` : ""}</span></li>`).join("") || `<li class="empty">${esc(t("noHistory"))}</li>`}</ul></section>`;
  $("#hist").addEventListener("click", async (e) => {
    const b = e.target.closest("[data-undo]"); if (!b) return;
    b.disabled = true;
    try { const r = await api.job("undo", { id: Number(b.dataset.undo) }); toast(r.message || t("undone"), "ok"); views.history(); }
    catch (err) { toast(err.message, "err"); b.disabled = false; }
  });
};

