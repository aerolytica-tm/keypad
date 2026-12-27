// Usage: node make-profile.js raw.json out.keypad.json
const fs = require('node:fs'), P = require('../protocol.js');
const [, , src, dst] = process.argv;
const raw = JSON.parse(fs.readFileSync(src, 'utf8').replace(/^\uFEFF/, ''));
const p = { name: 'Original ' + raw.readAt.slice(0, 10), layers: raw.layers.map(() => ({ bindings: {}, light: null })) };
let copied = 0;
for (const r of raw.layers.flat().map(P.decodeReply)) {
  if (r.action && r.note) console.log(`Note: layer ${r.layer + 1}, ${r.controlId}: ${r.note}: ${P.describe(r.action)}`);
  if (r.action) { p.layers[r.layer].bindings[r.controlId] = { label: '', action: r.action }; copied++; }
  else console.log(`Not copied: layer ${r.layer + 1}, ${P.CONTROLS.find(c => c.id === r.controlId).label}: ${r.note}`);
}
fs.writeFileSync(dst, JSON.stringify(P.cleanProfile(p), null, 2), { flag: 'wx' });
console.log(`Copied ${copied} controls to ${dst}`);
