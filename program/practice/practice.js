// A pretend keypad for trying the program: the real firmware code, compiled for the browser. Never part of the program.
// The page waits for the answers in order, so the pretend keypad is ready before the first message.
(() => {
  let x; const inputs = new Set(), mem = () => new Uint8Array(x.memory.buffer), flash = new Map(), log = window.practiceLog = [];
  const js_out = (kind, p, size) => { const b = mem().slice(p, p + size); if (kind >= 10) flash.set(kind, b); if (kind === 3) setTimeout(() => inputs.forEach(f => f({ reportId: b[0], data: new DataView(b.buffer, 1) }))); return 1; };
  const ready = fetch('practice.wasm').then(r => r.arrayBuffer()).then(b => WebAssembly.instantiate(b, { env: { js_out } })).then(r => { x = r.instance.exports; x.k_init(); });
  const pad = { addEventListener: (_, f) => inputs.add(f), removeEventListener: (_, f) => inputs.delete(f),
    async sendReport(id, data) { const m = new Uint8Array(64); m.set([id, ...data.slice(0, 63)]); log.push([...m]); if (window.practiceFail && window.practiceFail(m)) throw new Error('The keypad stopped answering'); mem().set(m, x.k_msg()); x.k_receive(64); for (let i = 0; i < 80; i++) x.k_tick(); } };
  Link.pad = async () => { await ready; return pad; };
})();
