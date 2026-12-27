// What a setup is, how it compares with the keypad, and how it is saved to it. No screen code here.
// Uses ../protocol.js for the bytes and ../device.js for reading.
(function (root) {
  'use strict';
  const node = typeof module !== 'undefined' && module.exports;
  const P = root.KeyPad || require('../../protocol.js'), D = root.KeyPadDevice || require('../../device.js');
  const LONG_TEXTS = 16;                                     // how many texts over 18 key presses the keypad holds
  const APP_TITLE = 200, PATH = 1000;
  const copyOf = x => JSON.parse(JSON.stringify(x));
  const blankLayers = () => Array.from({ length: P.LAYERS }, () => ({ bindings: {}, light: null }));
  const nameOf = id => (id[0] === 'k' ? 'Key ' + id.slice(1) : 'Dial ' + id[1] + ', ' + { ccw: 'turn left', press: 'press', cw: 'turn right' }[id.slice(2)]);
  const place = (layer, id) => nameOf(id) + ', layer ' + (layer + 1);

  // "Open something": the keypad can only send keys, so every control has its own rarely used key press
  // (F13 to F24 with Ctrl, Shift and Alt), and the program opens the right thing when it sees it.
  const SETS = [7, 5, 3, 6, 1, 2];                           // Ctrl 1, Shift 2, Alt 4
  const trigger = (layer, id) => { const n = layer * P.CONTROLS.length + P.CONTROLS.findIndex(c => c.id === id); return { mods: SETS[Math.floor(n / 12)], usage: 104 + n % 12 }; };
  const wire = (layer, id, a) => (a && a.type === 'open' ? { type: 'keys', steps: [trigger(layer, id)], delay: 0 } : a);
  // One line for the program that listens: Windows' own numbers for the keys.
  const openItem = (layer, id, a) => { const t = trigger(layer, id); return { Where: place(layer, id), Mods: (t.mods & 4 ? 1 : 0) | (t.mods & 1 ? 2 : 0) | (t.mods & 2 ? 4 : 0), Key: 0x7c + t.usage - 104, Kind: a.kind, Target: a.target }; };

  function describe(a) {
    if (!a) return 'nothing';
    if (a.type === 'other') return 'something this program can’t show';
    if (a.type === 'text') return (a.text ? '“' + a.text + '”' : 'empty text') + (a.enter ? ' then Enter' : '');
    if (a.type === 'open') return (a.target || '').trim() ? 'open ' + (a.title || a.target) : 'nothing chosen to open';
    if (a.type === 'keys') return a.steps.map(s => [...P.MODIFIERS.filter(m => s.mods & m.bit).map(m => m.label), ...(s.usage ? [(P.KEY_LIST.find(k => k.usage === s.usage) || {}).label || '?'] : [])].join(' + ') || 'no key').join(', ');
    return P.describe(a);
  }
  const autoName = a => !a ? '' : a.type === 'text' ? a.text : a.type === 'other' ? 'Other' : a.type === 'open' ? (a.title || (a.target || '').trim().replace(/[\\/]+$/, '').split('\\').pop()) : describe(a);
  const labelOf = b => !b || !b.action ? '' : b.label || autoName(b.action);

  function problem(a) {
    if (!a || a.type === 'other') return '';
    if (a.type !== 'open') return P.problem(a);
    if (!['app', 'file', 'web'].includes(a.kind)) return 'Choose what to open';
    const t = typeof a.target === 'string' ? a.target.trim() : '';
    if (!t || t.length > PATH) return 'Choose what to open';
    if (a.kind === 'file' && !/^"?([a-z]:[\\/]|\\\\)/i.test(t)) return 'Give the full path, starting with a drive such as C:\\';
    if (a.kind === 'web' && (/\s/.test(t) || !/^(https?:\/\/)?[^\s/:.]+(\.[^\s/:.]+)*(:\d+)?([/?#]|$)/i.test(t))) return 'That isn’t a website address';
    return '';
  }

  // Rebuilds a setup from known fields only; throws if it can't be used.
  function clean(raw) {
    if (!raw || typeof raw !== 'object' || !Array.isArray(raw.layers) || raw.layers.length !== P.LAYERS) throw new Error('This is not a KeyPad setup');
    const layers = raw.layers.map((l, n) => {
      const special = {}, plain = {};
      for (const [id, b] of Object.entries((l && l.bindings) || {})) {
        if (!P.CONTROLS.some(c => c.id === id) || !b || !b.action) continue;
        const a = b.action, label = String(b.label || '').slice(0, 24);
        if (a.type === 'open') special[id] = { label, action: { type: 'open', kind: ['app', 'file', 'web'].includes(a.kind) ? a.kind : 'app', target: String(a.target || '').slice(0, PATH), title: String(a.title || '').slice(0, APP_TITLE) } };
        else if (a.type === 'other') special[id] = { label, action: { type: 'other' } };
        // Half-finished work is kept as it is, so closing the window never loses it.
        else if (P.problem(a)) special[id] = { label, action: unfinished(a, nameOf(id)) };
        else plain[id] = b;
      }
      const all = blankLayers(); all[n] = { bindings: plain, light: l && l.light };
      const ok = P.cleanProfile({ name: 'x', layers: all }).layers[n];
      return { bindings: { ...ok.bindings, ...special }, light: ok.light };
    });
    return { name: String(raw.name || 'Setup').slice(0, 60), layers };
  }
  function unfinished(a, where) {
    if (a.type === 'text' && typeof a.text === 'string') return { type: 'text', text: a.text.slice(0, 2000), layout: a.layout === 'us' ? 'us' : 'uk', enter: !!a.enter };
    const byte = n => Number.isInteger(n) && n >= 0 && n <= 255;
    if (a.type === 'keys' && Array.isArray(a.steps) && a.steps.length && a.steps.length <= P.MAX_STEPS && a.steps.every(s => s && byte(s.mods) && byte(s.usage))) return { type: 'keys', steps: a.steps.map(s => ({ mods: s.mods, usage: s.usage })), delay: 0 };
    throw new Error(where + ': ' + P.problem(a));
  }

  const keyOf = (layer, id) => layer + ' ' + id;
  // The same text for any two actions the keypad would store and play in the same way.
  const same = a => JSON.stringify(!a ? null : a.type === 'text' ? { type: 'keys', steps: P.textSteps(a), delay: 0 } : a.type === 'keys' ? { type: 'keys', steps: a.steps.map(s => ({ mods: s.mods, usage: s.usage })), delay: a.delay || 0 } : { type: a.type, id: a.id });

  // What the keypad holds, from device.js's read. opens: what this program opens for each control.
  function fromPad(replies, opens = {}) {
    const held = new Map(), layers = blankLayers();
    for (const raw of replies.flat()) {
      const r = P.decodeReply(raw), kind = parseInt(raw.slice(12, 14), 16), key = keyOf(r.layer, r.controlId);
      let a = kind === 0 ? null : r.action || { type: 'other' };
      if (a && a.type === 'keys' && !a.delay && a.steps.length > 2) a = asText(a);
      const wired = a; if (a && opens[key] && same(a) === same(wire(r.layer, r.controlId, { type: 'open' }))) a = { type: 'open', ...opens[key] };
      held.set(key, { action: a, wired, raw });
      if (a) layers[r.layer].bindings[r.controlId] = { label: '', action: copyOf(a) };
    }
    return { held, layers, replies, takesLong: !!replies.takesLong };
  }
  // A short text ending in Enter comes back as separate keys. Shown as text again; the bytes are the same.
  function asText(a) {
    const last = a.steps[a.steps.length - 1]; if (last.mods || last.usage !== 40) return a;
    const probe = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789 !"£$%^&*()-_=+[]{};:\'@#~,<.>/?\\|`¬€';
    const text = a.steps.slice(0, -1).map(s => [...probe].find(c => { const [t] = P.textSteps({ text: c, layout: 'uk' }); return t.mods === s.mods && t.usage === s.usage; }));
    return text.every(Boolean) ? { type: 'text', text: text.join(''), layout: 'uk', enter: true } : a;
  }

  // What saving would do. lights: the last light setting this program sent for each layer, or null.
  function compare(layers, pad, lights, opens) {
    const changes = [], blocked = []; let long = 0;
    layers.forEach((l, layer) => {
      for (const { id } of P.CONTROLS) {
        const b = l.bindings[id], a = b ? b.action : null, where = place(layer, id), key = keyOf(layer, id);
        const wrong = problem(a); if (wrong) { blocked.push({ layer, id, where, why: wrong }); continue; }
        if (a && a.type === 'text' && P.textSteps(a).length > P.MAX_STEPS) long++;
        const now = pad.held.get(key); if (a && a.type === 'other') continue;
        const w = wire(layer, id, a), item = { layer, id, where, action: w, was: describe(now.action), now: describe(a) };
        if (same(w) !== same(now.wired)) {
          if (!pad.takesLong && (!w || (w.type === 'text' && P.textSteps(w).length > P.MAX_STEPS))) { blocked.push({ ...item, why: 'This needs the longer-text firmware' }); continue; }
          changes.push({ ...item, kind: 'key', messages: w ? P.encodeAction(id, layer, w, pad.takesLong) : clearing(layer, id) });
        } else if (a && a.type === 'open' && (!opens[key] || opens[key].kind !== a.kind || opens[key].target.trim() !== a.target.trim())) changes.push({ ...item, kind: 'open' });
      }
      const was = lights[layer];
      if (l.light && !(was && was.mode === l.light.mode && (l.light.mode === 'off' || was.colour === l.light.colour)))
        changes.push({ kind: 'light', layer, where: 'Lights, layer ' + (layer + 1), light: copyOf(l.light), was, now: l.light, messages: P.encodeLight(layer, l.light.mode, l.light.colour) });
    });
    if (long > LONG_TEXTS) blocked.push({ where: 'Long texts', why: `The keypad holds ${LONG_TEXTS} texts over ${P.MAX_STEPS} characters, and this setup has ${long}` });
    return { changes, blocked };
  }
  function clearing(layer, id) { const pad = a => { const m = new Uint8Array(64); m.set(a); return m; }; return [pad([3, 0xfe, P.CONTROLS.find(c => c.id === id).keyId, layer + 1, 0]), pad([3, 0xfd, 0xfe, 0xff])]; }

  // Saves the changes, then reads everything back. Returns what isn't as it should be.
  async function write(device, changes, before, gap = 30, quiet = 500) {
    const wait = ms => new Promise(r => setTimeout(r, ms));
    const isLong = c => c.kind === 'key' && c.action && c.action.type === 'text' && P.textSteps(c.action).length > P.MAX_STEPS;
    // Long texts go last: the ones being replaced make room for them.
    for (const c of [...changes.filter(c => !isLong(c)), ...changes.filter(isLong)]) for (const m of c.messages || []) {
      const data = new Uint8Array(64); data.set(m.slice(1)); await device.sendReport(m[0], data); await wait(gap);
    }
    await wait(10 * gap);
    const after = await D.read(device, quiet), pad = fromPad(after), keys = changes.filter(c => c.kind === 'key'), touched = new Set(keys.map(c => keyOf(c.layer, c.id)));
    return {
      after,
      wrong: keys.filter(c => { const h = pad.held.get(keyOf(c.layer, c.id)); return same(h.wired) !== same(c.action); }).map(c => c.where),
      others: [...before.held].filter(([k, v]) => !touched.has(k) && pad.held.get(k).raw !== v.raw).map(([k]) => place(+k.split(' ')[0], k.split(' ')[1])),
    };
  }
  // The opens list once a setup is on the keypad.
  function opensOf(layers) {
    const out = {};
    layers.forEach((l, layer) => P.CONTROLS.forEach(({ id }) => { const a = l.bindings[id] && l.bindings[id].action; if (a && a.type === 'open' && !problem(a)) out[keyOf(layer, id)] = { kind: a.kind, target: a.target, title: a.title || '' }; }));
    return out;
  }
  const openItems = opens => Object.entries(opens).map(([k, a]) => openItem(+k.split(' ')[0], k.split(' ')[1], a));

  const api = { LONG_TEXTS, copyOf, blankLayers, nameOf, trigger, wire, openItems, opensOf, describe, autoName, labelOf, problem, clean, fromPad, compare, write };
  if (node) module.exports = api; else root.KeyPadModel = api;
})(typeof self !== 'undefined' ? self : this);
