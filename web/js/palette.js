// Command palette (Ctrl K or /): search as you type, Enter asks your notes.
"use strict";

// command palette: search as you type, Enter asks
const palette = {
  sel: 0, hits: [], timer: null,
  open() {
    $("#palette").hidden = false;
    const input = $("#palette-input");
    input.placeholder = t("search");
    input.value = "";
    $("#palette-results").innerHTML = "";
    input.focus();
  },
  close() { $("#palette").hidden = true; },
  render() {
    $("#palette-results").innerHTML = this.hits.map((h, i) => `<div class="hit ${i === this.sel ? "sel" : ""}" data-i="${i}"><span class="chip kind">${esc(h.kind)}</span><span class="t">${esc(h.title)}</span><span class="s">${esc(h.snippet || "")}</span></div>`).join("") || (this.q ? `<div class="hit"><span class="s">${esc(t("noResult"))}</span></div>` : "");
  },
  async search(q) {
    this.q = q;
    if (!q.trim()) { this.hits = []; this.render(); return; }
    try { this.hits = (await api.get("search", { q, limit: 12 })).hits; } catch { this.hits = []; }
    this.sel = -1; this.render();
  },
  go(hit) {
    this.close();
    const path = (hit.source || "").split(":")[0];
    if (hit.kind === "task") location.hash = "#/tasks";
    else if (path) location.hash = `#/knowledge?note=${encodeURIComponent(path)}`;
  },
  async ask(q) {
    const box = $("#palette-results");
    box.innerHTML = `<div class="answer"><span class="spin"></span> ${esc(t("asking"))}</div>`;
    try {
      const r = await api.job("ask", { question: q });
      box.innerHTML = `<div class="answer md">${md(r.text)}</div>${(r.sources || []).map((s) => `<div class="hit"><span class="s">${esc(typeof s === "string" ? s : JSON.stringify(s))}</span></div>`).join("")}`;
    } catch (err) { box.innerHTML = `<div class="answer" style="color:var(--due)">${esc(err.message)}</div>`; }
  },
  bind() {
    const input = $("#palette-input");
    input.addEventListener("input", () => { clearTimeout(this.timer); this.timer = setTimeout(() => this.search(input.value), 140); });
    input.addEventListener("keydown", (e) => {
      if (e.key === "Escape") this.close();
      else if (e.key === "ArrowDown") { e.preventDefault(); this.sel = Math.min(this.hits.length - 1, this.sel + 1); this.render(); }
      else if (e.key === "ArrowUp") { e.preventDefault(); this.sel = Math.max(-1, this.sel - 1); this.render(); }
      else if (e.key === "Enter") { e.preventDefault(); if (this.sel >= 0 && this.hits[this.sel]) this.go(this.hits[this.sel]); else if (input.value.trim()) this.ask(input.value.trim()); }
    });
    $("#palette-results").addEventListener("click", (e) => { const h = e.target.closest("[data-i]"); if (h) this.go(this.hits[Number(h.dataset.i)]); });
    $("#palette").addEventListener("click", (e) => { if (e.target.id === "palette") this.close(); });
  },
};


palette.bind();
$("#open-palette").onclick = () => palette.open();
addEventListener("keydown", (e) => {
  const mod = e.ctrlKey || e.metaKey;
  const typing = /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName);
  if ((mod && e.key.toLowerCase() === "k") || (e.key === "/" && !mod && !typing && $("#palette").hidden)) { e.preventDefault(); palette.open(); }
  else if (e.key === "Escape") palette.close();
});
