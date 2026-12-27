// Talks to the keypad from Chrome or Edge (WebHID). Every write is checked by reading the keypad back.
(function (root) {
  'use strict';
  const P = root.KeyPad || require('./protocol.js');
  const FILTER = { vendorId: 0x1189, productId: 0x8840, usagePage: 0xff00 };
  const hex = s => Uint8Array.from(s.split(' '), x => parseInt(x, 16));
  // Fixed bytes of the read request, as used by github.com/kamaaina/macropad_tool.
  const TAIL = hex('06 00 cc 80 00 c0 cc 80 00 7c f2 02 69 00 00 00 00 4d 00 14 06 c0 cc 80 00 49 01 00 00 06 01 00 00 00 00 00 00 b0 cc 80 00 40 cd 80 00 88 05 00 06 c0 0a 10 06 e0 cc 80 00 c7 b6 48');
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const place = (layer, id) => `Layer ${layer + 1}, ${P.CONTROLS.find(c => c.id === id).label}`;

  async function open(hid) {
    if (!hid) throw new Error('This browser can\'t reach the keypad. Use Chrome or Edge.');
    const fits = d => d.vendorId === FILTER.vendorId && d.productId === FILTER.productId && d.collections.some(c => c.usagePage === FILTER.usagePage);
    const device = (await hid.getDevices()).find(fits) || (await hid.requestDevice({ filters: [FILTER] })).find(fits);
    if (!device) throw new Error('No keypad was chosen');
    if (!device.opened) await device.open();
    return device;
  }
  // Messages start with 3, which is the report number, so it is sent separately.
  // The keypad's reports are 64 bytes after that.
  const send = (device, bytes) => { const data = new Uint8Array(64); data.set(bytes.slice(1)); return device.sendReport(bytes[0], data); };

  async function read(device, quiet = 500) {
    const layers = [];
    let replies = [], last = 0;
    const listen = e => {
      if (e.reportId !== 3) return;
      const b = new Uint8Array(e.data.buffer, e.data.byteOffset, e.data.byteLength);
      if (b[0] !== 0xfa) return;
      replies.push(['03', ...Array.from(b, x => x.toString(16).padStart(2, '0'))].join('-').toUpperCase()); last = Date.now();
    };
    device.addEventListener('inputreport', listen);
    try {
      for (let n = 1; n <= P.LAYERS; n++) {
        replies = []; last = Date.now();
        const q = new Uint8Array(65); q.set([3, 0xfa, P.KEYS, P.DIALS, n]); q.set(TAIL, 5);
        await send(device, q);
        while (Date.now() - last < quiet && replies.length < P.CONTROLS.length) await wait(10);
        const ids = new Set(replies.map(r => P.decodeReply(r)).filter(r => r.layer === n - 1).map(r => r.controlId));
        if (ids.size !== P.CONTROLS.length) throw new Error(`The keypad only reported ${ids.size} of ${P.CONTROLS.length} settings on layer ${n}`);
        layers.push(replies);
      }
    } finally { device.removeEventListener('inputreport', listen); }
    layers.takesLong = await takesLong(device);
    if (layers.takesLong) for (const replies of layers) for (let i = 0; i < replies.length; i++) {
      const b = replies[i].split('-').map(x => parseInt(x, 16));
      if (b[4] === 6) replies[i] = await readLongText(device, b);
    }
    return layers;
  }
  // Sends one message and waits for the reply that fits.
  async function ask(device, bytes, fits, ms = 400) {
    let got = null;
    const listen = e => { const b = [e.reportId, ...new Uint8Array(e.data.buffer, e.data.byteOffset, e.data.byteLength)]; if (!got && fits(b)) got = b; };
    device.addEventListener('inputreport', listen);
    try { await send(device, bytes); for (const end = Date.now() + ms; !got && Date.now() < end;) await wait(5); }
    finally { device.removeEventListener('inputreport', listen); }
    return got;
  }
  // Both firmwares answer this with FB 0C 03. Ours adds "KP", and only ours stores long texts.
  const takesLong = async device => { const r = await ask(device, [3, 0xfb, 0xfb, 0xfb], b => b[1] === 0xfb); return !!r && r[4] === 0x4b && r[5] === 0x50; };
  async function readLongText(device, first) {
    const [, , id, layer] = first, total = first[10], pairs = [];
    while (pairs.length < 2 * total) {
      const at = pairs.length / 2, r = await ask(device, [3, 0xfa, 0x34, id, layer, at], b => b[1] === 0xfa && b[2] === 0x34 && b[3] === id && b[4] === layer && b[6] === at);
      if (!r || r[5] !== total || !r[7]) throw new Error('The keypad did not send back a whole long text');
      pairs.push(...r.slice(8, 8 + 2 * r[7]));
    }
    const all = [...first.slice(0, 11), ...pairs]; while (all.length < 64) all.push(0);
    return all.map(x => x.toString(16).padStart(2, '0')).join('-').toUpperCase();
  }
  const index = layers => new Map(layers.flat().map(r => { const d = P.decodeReply(r); return [d.layer + ' ' + d.controlId, { ...d, raw: r }]; }));
  const plain = a => JSON.stringify(a.type === 'text' ? { type: 'keys', steps: P.textSteps(a), delay: 0 }
    : a.type === 'keys' ? { type: 'keys', steps: a.steps, delay: a.delay || 0 } : { type: a.type, id: a.id });

  // Compares a profile with what the keypad holds. Controls the profile leaves unset are never touched.
  function plan(profile, layers) {
    const now = index(layers), changes = [], blocked = [];
    profile.layers.forEach((l, layer) => P.CONTROLS.forEach(({ id }) => {
      const b = l.bindings[id]; if (!b) return;
      const cur = now.get(layer + ' ' + id);
      if (cur.action && plain(cur.action) === plain(b.action)) return;
      const item = { layer, id, action: b.action, where: place(layer, id), what: P.describe(b.action), was: cur.action ? P.describe(cur.action) : cur.note };
      try { item.messages = P.encodeAction(id, layer, b.action, !!layers.takesLong); changes.push(item); }
      catch (e) { blocked.push({ ...item, why: e.message }); }
    }));
    return { changes, blocked };
  }

  async function write(device, changes, before) {
    for (const c of changes) for (const m of c.messages) { await send(device, m); await wait(30); }
    await wait(300);
    const now = index(await read(device)), old = index(before), touched = new Set(changes.map(c => c.layer + ' ' + c.id));
    const wrong = changes.filter(c => { const r = now.get(c.layer + ' ' + c.id); return !r.action || plain(r.action) !== plain(c.action); }).map(c => c.where);
    const others = [...old].filter(([k, v]) => !touched.has(k) && now.get(k).raw !== v.raw).map(([, v]) => place(v.layer, v.controlId));
    return { wrong, others };
  }

  // Sets one layer's lights. The keypad can't report its lights, so all that can be checked is that no key setting changed.
  async function light(device, layer, setting, before) {
    for (const m of P.encodeLight(layer, setting.mode, setting.colour)) { await send(device, m); await wait(30); }
    await wait(300);
    const now = index(await read(device));
    return [...index(before)].filter(([k, v]) => now.get(k).raw !== v.raw).map(([, v]) => place(v.layer, v.controlId));
  }

  const api = { open, read, plan, write, light };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.KeyPadDevice = api;
})(typeof self !== 'undefined' ? self : this);
