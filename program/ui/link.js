// Talks to the Windows side of the program, and makes the keypad look like the browser devices device.js expects.
(function () {
  'use strict';
  const waiting = new Map(), hear = {}, inputs = new Set(); let n = 0, ws;
  const bytes = h => Uint8Array.from(h.match(/../g) || [], x => parseInt(x, 16));
  const on = (name, f) => { hear[name] = f; };
  function start() {
    return new Promise((ok, no) => {
      ws = new WebSocket(`ws://${location.host}/talk?k=${new URLSearchParams(location.search).get('k')}`);
      ws.onopen = ok; ws.onerror = () => no(new Error('KeyPad isn’t running'));
      ws.onclose = () => { for (const w of waiting.values()) w.no(new Error('KeyPad has stopped')); waiting.clear(); if (hear.stopped) hear.stopped(); };
      ws.onmessage = m => {
        const d = JSON.parse(m.data);
        if (d.event === 'input') { const b = bytes(d.hex), e = { reportId: b[0], data: new DataView(b.buffer, 1) }; for (const f of [...inputs]) f(e); return; }
        if (d.event) { if (hear[d.event]) hear[d.event](d); return; }
        const w = waiting.get(d.id); waiting.delete(d.id); if (w) d.error ? w.no(new Error(d.error)) : w.ok(d.value);
      };
    });
  }
  const ask = (op, more = {}) => new Promise((ok, no) => {
    if (!ws || ws.readyState !== 1) return no(new Error('KeyPad has stopped'));
    waiting.set(++n, { ok, no }); ws.send(JSON.stringify({ id: n, op, ...more }));
  });
  const pad = {
    addEventListener: (_, f) => inputs.add(f), removeEventListener: (_, f) => inputs.delete(f),
    sendReport: (id, data) => ask('hidSend', { hex: [id, ...data].map(x => x.toString(16).padStart(2, '0')).join('') }),
  };
  window.Link = { start, ask, on, pad: async () => { await ask('hidOpen'); return pad; } };
})();
