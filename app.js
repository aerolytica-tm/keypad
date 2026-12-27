'use strict';
const P = window.KeyPad, $ = id => document.getElementById(id), STORE = 'keypad.v1';

function el(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props))
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k in e) e[k] = v; else e.setAttribute(k, v);
  e.append(...kids.filter(x => x != null));
  return e;
}
const options = (list, value) => list.map(([v, t]) => el('option', { value: v, selected: v === value }, t));
const blank = name => ({ name, layers: Array.from({ length: P.LAYERS }, () => ({ bindings: {}, light: null })) });
const say = text => { $('status').textContent = text; };

let state = { profiles: [blank('My keypad')], current: 0, keyboard: 'uk' };
let layer = 0, selected = 'k1', draft = null, capture = null, recording = null;

try {
  const saved = JSON.parse(localStorage.getItem(STORE));
  if (saved) {
    const profiles = saved.profiles.map(P.cleanProfile);
    if (profiles.length) state = { profiles, current: profiles[saved.current] ? saved.current : 0,
      keyboard: saved.keyboard === 'us' ? 'us' : 'uk' };
  }
} catch (e) {
  // Keep the unreadable copy so that the next save does not destroy it.
  localStorage.setItem(STORE + '.unreadable', localStorage.getItem(STORE));
  say('Your saved profiles could not be read, so a new one was started. The old data was kept.');
}
const profile = () => state.profiles[state.current];
const bindings = () => profile().layers[layer].bindings;
function save() {
  try { localStorage.setItem(STORE, JSON.stringify(state)); }
  catch (e) { say('Could not save: ' + e.message + '. Use Export to keep your work.'); }
}
const control = id => P.CONTROLS.find(c => c.id === id);

function loadDraft() {
  capture = null;
  const b = bindings()[selected];
  draft = b ? structuredClone(b) : { label: '', action: null };
}
function select(id) { if (recording) return; selected = id; loadDraft(); render(); }

function render() { renderHeader(); renderPad(); renderLight(); renderEditor(); }

function renderHeader() {
  $('profile').replaceChildren(...options(state.profiles.map((p, i) => [String(i), p.name]), String(state.current)));
  $('layers').replaceChildren(...profile().layers.map((_, i) =>
    el('button', { 'aria-pressed': String(i === layer), disabled: !!recording, onclick: () => { layer = i; loadDraft(); render(); } }, 'Layer ' + (i + 1))));
  for (const id of ['profile', 'new', 'copy', 'rename', 'delete', 'import', 'record', 'read', 'write']) $(id).disabled = !!recording;
}

function renderPad() {
  const text = id => { const b = bindings()[id]; return b ? b.label || P.describe(b.action) : 'Not set'; };
  const props = id => ({ 'aria-pressed': 'false', title: text(id), 'data-id': id, onclick: () => select(id) });
  const active = recording ? P.CONTROLS[recording.index].id : selected;
  const keys = el('div', { className: 'keys' }), dials = el('div', { className: 'dials' });
  // As printed on the board, dials at the top: numbers run up each column from the bottom left.
  for (const i of [4, 8, 12, 3, 7, 11, 2, 6, 10, 1, 5, 9])
    keys.append(el('button', { ...props('k' + i), className: 'key', 'aria-label': `Key ${i}: ${text('k' + i)}` }, el('small', {}, String(i)), el('b', {}, text('k' + i))));
  for (let d = 1; d <= P.DIALS; d++)
    dials.append(el('div', { className: 'dial' }, el('small', {}, 'Dial ' + d),
      ...[['ccw', '↺', 'turn left'], ['press', '●', 'press'], ['cw', '↻', 'turn right']].map(([a, icon, name]) =>
        el('button', { ...props('d' + d + a), 'aria-label': `Dial ${d} ${name}: ${text('d' + d + a)}` }, icon + ' ' + text('d' + d + a)))));
  $('pad').replaceChildren(dials, keys);
  $('pad').querySelectorAll('button').forEach(b => {
    const on = b.dataset.id === active;
    b.removeAttribute('aria-pressed'); b.classList.toggle('sel', on);
    if (on) b.setAttribute('aria-current', 'true');
  });
}

function renderLight() {
  const l = profile().layers[layer], cur = l.light || { mode: '', colour: 'white' };
  const set = (mode, colour) => {
    if (mode !== 'backlight' && mode !== 'off' && colour === 'white') colour = 'blue';
    l.light = mode ? { mode, colour } : null; save(); renderLight();
  };
  const colours = P.LED_COLOURS.filter(c => c !== 'white' || cur.mode === 'backlight').map(c => [c, c[0].toUpperCase() + c.slice(1)]);
  $('light').replaceChildren(
    el('label', {}, `Layer ${layer + 1} lights `, el('select', { onchange: e => set(e.target.value, cur.colour) },
      ...options([['', 'Leave as they are'], ...P.LED_MODES.map(m => [m.id, m.label])], cur.mode))),
    cur.mode && cur.mode !== 'off' ? el('label', {}, 'Colour ', el('select', { onchange: e => set(cur.mode, e.target.value) }, ...options(colours, cur.colour))) : '',
    cur.mode ? el('button', { id: 'sendlight', onclick: sendLight, disabled: busy || !!recording }, 'Send lights') : '');
}

function renderEditor() {
  if (recording) return renderRecorder();
  const a = draft.action, box = $('editor');
  const setType = t => {
    capture = null;
    draft.action = t === 'text' ? { type: t, text: '', layout: state.keyboard, enter: false }
      : t === 'keys' ? { type: t, steps: [{ mods: 0, usage: 0 }], delay: 0 }
      : t === 'media' ? { type: t, id: 'play' } : t === 'mouse' ? { type: t, id: 'left' } : null;
    renderEditor();
  };
  const wrong = a ? P.problem(a) : '';
  box.replaceChildren(
    el('h2', {}, `${control(selected).label}, layer ${layer + 1}`),
    el('label', { className: 'field' }, 'Name (optional)', el('input', { value: draft.label, maxLength: 24, placeholder: 'e.g. Copy', oninput: e => { draft.label = e.target.value; } })),
    el('label', { className: 'field' }, 'What it does', el('select', { id: 'type', onchange: e => setType(e.target.value) },
      ...options([['', 'Not set'], ['text', 'Type text'], ['keys', 'Keyboard shortcut'], ['media', 'Media or system key'], ['mouse', 'Mouse action']], a ? a.type : ''))),
    ...(a && a.type === 'keys' ? keyFields(a) : []),
    ...(a && a.type === 'text' ? textFields(a) : []),
    a && a.type === 'media' ? picker('Media key', P.MEDIA, a) : '',
    a && a.type === 'mouse' ? picker('Mouse action', P.MOUSE, a) : '',
    el('p', { id: 'wrong', className: 'warn', role: 'status', hidden: !wrong }, wrong),
    el('div', { className: 'row' },
      el('button', { className: 'primary', id: 'save', disabled: !!wrong, onclick: saveDraft }, 'Save'),
      el('button', { onclick: () => { loadDraft(); renderEditor(); } }, 'Undo changes')));
}
const picker = (label, list, a) => el('label', { className: 'field' }, label,
  el('select', { onchange: e => { a.id = e.target.value; } }, ...options(list.map(m => [m.id, m.label]), a.id)));

function keyFields(a) {
  const steps = a.steps.map((s, i) => el('div', { className: 'step' },
    el('div', { className: 'mods', role: 'group', 'aria-label': 'Modifiers for step ' + (i + 1) }, ...P.MODIFIERS.map(m =>
      el('button', { 'aria-pressed': String(!!(s.mods & m.bit)), onclick: () => { s.mods ^= m.bit; renderEditor(); } }, m.label))),
    el('div', { className: 'row' },
      el('select', { 'aria-label': 'Key for step ' + (i + 1), onchange: e => { s.usage = Number(e.target.value); renderEditor(); } },
        ...options([['0', 'No key'], ...P.KEY_LIST.map(k => [String(k.usage), k.label])], String(s.usage))),
      el('button', { onclick: () => { capture = capture === i ? null : i; renderEditor(); } }, capture === i ? 'Press the keys now…' : 'Press to set'),
      a.steps.length > 1 ? el('button', { 'aria-label': 'Remove step ' + (i + 1), onclick: () => { a.steps.splice(i, 1); capture = null; renderEditor(); } }, 'Remove') : '')));
  return [...steps,
    el('div', { className: 'row field' }, el('button', { disabled: a.steps.length >= P.MAX_STEPS, onclick: () => { a.steps.push({ mods: 0, usage: 0 }); renderEditor(); } }, 'Add another step')),
    a.steps.length > 1 ? el('label', { className: 'field' }, 'Pause between steps (ms)',
      el('input', { type: 'number', min: 0, max: P.MAX_DELAY, value: a.delay, onchange: e => { a.delay = Number(e.target.value); renderEditor(); } })) : '',
    el('p', { className: 'hint' }, 'Windows keeps some shortcuts for itself, such as Win+L. Pick those from the buttons and list.')];
}

function textFields(a) {
  const count = el('p', { id: 'count', className: 'hint' });
  // Updates in place: redrawing the panel would lose the cursor while typing.
  const check = () => {
    const wrong = P.problem(a), n = [...a.text].length + (a.enter ? 1 : 0);
    count.textContent = `${n} of ${P.MAX_TEXT} key presses.` + (n > P.MAX_STEPS && n <= P.MAX_TEXT ? ` Over ${P.MAX_STEPS}: this needs the longer-text firmware. With the original firmware the keypad stops at ${P.MAX_STEPS}, so it won't be written.` : '');
    const w = $('wrong'); if (w) { w.textContent = wrong; w.hidden = !wrong; $('save').disabled = !!wrong; }
  };
  check();
  return [
    el('label', { className: 'field' }, 'Text to type', el('input', { id: 'text', value: a.text, placeholder: 'e.g. name@example.com', autocomplete: 'off', spellcheck: false, oninput: e => { a.text = e.target.value; check(); } })),
    count,
    el('label', { className: 'field' }, 'Windows keyboard layout', el('select', { id: 'kb', onchange: e => { a.layout = state.keyboard = e.target.value; check(); } }, ...options(P.LAYOUTS.map(l => [l.id, l.label]), a.layout))),
    el('label', { className: 'field' }, el('span', {}, el('input', { type: 'checkbox', id: 'enter', checked: a.enter, onchange: e => { a.enter = e.target.checked; check(); } }), ' Press Enter afterwards')),
    el('p', { className: 'hint' }, "Don't use this for passwords. The text isn't protected on the keypad or in this browser."),
  ];
}

function saveDraft() {
  if (draft.action) {
    if (draft.action.type === 'keys' && draft.action.steps.length < 2) draft.action.delay = 0;
    bindings()[selected] = structuredClone(draft);
  } else delete bindings()[selected];
  save(); renderPad();
  say(`Saved ${control(selected).label} in "${profile().name}". Choose Write to keypad to put it on the keypad.`);
}

// ---- Listening to key presses (editor capture and recorder) ----
let heldMods = 0, usedMods = false;
const modBit = code => (P.MODIFIERS.find(m => m.code === code) || {}).bit || 0;
const listening = () => capture !== null || !!recording;

function heard(item) {
  if (recording) {
    const r = recording;
    if (item.step) {
      if (!r.action || r.action.type !== 'keys') r.action = { type: 'keys', steps: [], delay: 0 };
      if (r.action.steps.length < P.MAX_STEPS) r.action.steps.push(item.step); else r.note = `It sends more than ${P.MAX_STEPS} steps. Only the first ${P.MAX_STEPS} were kept.`;
    } else if (item.action) r.action = item.action;
    else r.note = 'It sent something this page does not recognise: ' + item.unknown;
    renderRecorder();
  } else if (capture !== null && item.step) {
    draft.action.steps[capture] = item.step; capture = null; renderEditor();
  }
}
addEventListener('keydown', e => {
  if (!listening()) return;
  e.preventDefault(); e.stopPropagation();
  if (e.repeat) return;
  const bit = modBit(e.code);
  if (bit) { heldMods |= bit; usedMods = false; return; }
  usedMods = true;
  const key = P.KEY_LIST.find(k => k.code === e.code), media = P.MEDIA.find(m => m.code && (m.code === e.code || m.code === e.key));
  heard(key ? { step: { mods: heldMods, usage: key.usage } } : media ? { action: { type: 'media', id: media.id } } : { unknown: e.code || e.key || 'unnamed key' });
}, true);
addEventListener('keyup', e => {
  const bit = modBit(e.code);
  if (!bit) return;
  if (listening()) { e.preventDefault(); if (!usedMods && heldMods) { heard({ step: { mods: heldMods, usage: 0 } }); usedMods = true; } }
  heldMods &= ~bit;
}, true);
addEventListener('blur', () => { heldMods = 0; usedMods = false; });

// ---- Recorder: note what each control does now, by pressing it ----
function startRecording() {
  state.profiles.push(blank('Recorded ' + new Date().toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })));
  state.current = state.profiles.length - 1;
  recording = { index: 0, action: null, note: '' };
  capture = null; document.activeElement.blur(); save(); render();
}
function nextControl(keep) {
  const r = recording;
  if (keep && r.action) { bindings()[P.CONTROLS[r.index].id] = { label: '', action: r.action }; save(); }
  if (r.index + 1 >= P.CONTROLS.length) return stopRecording();
  recording = { index: r.index + 1, action: null, note: '' };
  render();
}
function stopRecording() {
  recording = null; selected = 'k1'; loadDraft(); render();
  say(`Recorded ${Object.keys(bindings()).length} of ${P.CONTROLS.length} controls on layer ${layer + 1}.`);
}
function renderRecorder() {
  const r = recording, c = P.CONTROLS[r.index];
  const box = el('div', { className: 'catch',
    onmousedown: e => { e.preventDefault(); const id = ['left', 'middle', 'right'][e.button]; if (id) heard({ action: { type: 'mouse', id } }); },
    oncontextmenu: e => e.preventDefault() },
    r.action ? el('b', {}, P.describe(r.action)) : 'Listening… keep the mouse pointer here');
  box.addEventListener('wheel', e => { e.preventDefault(); if (!e.deltaY) return; const id = e.deltaY < 0 ? 'wheelup' : 'wheeldown'; if (!r.action || r.action.id !== id) heard({ action: { type: 'mouse', id } }); }, { passive: false });
  $('editor').replaceChildren(
    el('h2', {}, `${c.label} (${r.index + 1} of ${P.CONTROLS.length})`),
    el('p', {}, 'Use this control once on the keypad.'), box,
    r.note ? el('p', { className: 'warn' }, r.note) : '',
    el('div', { className: 'row' },
      el('button', { className: 'primary', id: 'keep', disabled: !r.action, onclick: () => nextControl(true) }, 'Keep and go on'),
      el('button', { onclick: () => { recording.action = null; recording.note = ''; renderRecorder(); } }, 'Try again'),
      el('button', { id: 'skip', onclick: () => nextControl(false) }, 'Nothing happened'),
      el('button', { id: 'stop', onclick: stopRecording }, 'Stop')),
    el('p', { className: 'hint' }, 'The keypad still acts on Windows while you record, so close anything a stray shortcut could affect. Some volume, media and Windows shortcuts never reach this page. If you see one happen, choose "Nothing happened" and set it by hand afterwards.'));
}

// ---- Profiles ----
const addProfile = p => { state.profiles.push(p); state.current = state.profiles.length - 1; save(); loadDraft(); render(); };
const askName = (q, was) => { const n = prompt(q, was); return n && n.trim() ? n.trim().slice(0, 60) : null; };
$('profile').onchange = e => { state.current = Number(e.target.value); save(); loadDraft(); render(); };
$('new').onclick = () => { const n = askName('Name for the new profile', 'New profile'); if (n) addProfile(blank(n)); };
$('copy').onclick = () => { const p = structuredClone(profile()); p.name = (p.name + ' copy').slice(0, 60); addProfile(p); };
$('rename').onclick = () => { const n = askName('New name', profile().name); if (n) { profile().name = n; save(); renderHeader(); } };
$('delete').onclick = () => {
  if (!confirm(`Delete "${profile().name}"? This can't be undone.`)) return;
  state.profiles.splice(state.current, 1);
  if (!state.profiles.length) state.profiles.push(blank('My keypad'));
  state.current = 0; save(); loadDraft(); render();
};
$('export').onclick = () => {
  const url = URL.createObjectURL(new Blob([JSON.stringify(profile(), null, 2)], { type: 'application/json' }));
  el('a', { href: url, download: profile().name.replace(/[^\w -]+/g, '_') + '.keypad.json' }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};
$('import').onclick = () => $('file').click();
$('file').onchange = async e => {
  const f = e.target.files[0]; e.target.value = '';
  if (!f) return;
  try { const p = P.cleanProfile(JSON.parse(await f.text())); addProfile(p); say(`Imported "${p.name}".`); }
  catch (err) { say('Could not import that file: ' + err.message); }
};
// ---- The keypad itself ----
const stamp = () => new Date().toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });
let busy = false;
async function withKeypad(work) {
  busy = true; $('read').disabled = $('write').disabled = true; renderLight();
  try { say('Reading the keypad…'); const pad = await KeyPadDevice.open(navigator.hid); await work(pad, await KeyPadDevice.read(pad)); }
  catch (e) { say('Keypad: ' + e.message); }
  finally { busy = false; $('read').disabled = $('write').disabled = !!recording; renderLight(); }
}
$('read').onclick = () => withKeypad(async (pad, layers) => {
  const p = blank('Keypad ' + stamp()), missed = [];
  for (const r of layers.flat().map(P.decodeReply))
    if (r.action) p.layers[r.layer].bindings[r.controlId] = { label: '', action: r.action };
    else missed.push(`layer ${r.layer + 1} ${control(r.controlId).label}`);
  addProfile(p);
  say('Read the keypad into a new profile.' + (missed.length ? ' Could not be read in full, so left unset: ' + missed.join(', ') + '.' : ''));
});
$('write').onclick = () => withKeypad(async (pad, before) => {
  const { changes, blocked } = KeyPadDevice.plan(profile(), before);
  const held = blocked.length ? '\n\nNot written:\n' + blocked.map(b => `${b.where}: ${b.why}`).join('\n') : '';
  if (!changes.length) return say('Nothing to write: the keypad already matches this profile.' + held.replace(/\n+/g, ' '));
  const lines = changes.slice(0, 15).map(c => `${c.where}: ${c.was} → ${c.what}`);
  if (changes.length > 15) lines.push(`and ${changes.length - 15} more`);
  if (!confirm(`Write ${changes.length} change(s) to the keypad?\n\n${lines.join('\n')}${held}\n\nLights aren't included. Use "Send lights" for those.`)) return say('Nothing was written.');
  say('Writing. Keep the keypad plugged in…');
  // Kept so that the previous setup can be recovered.
  try { localStorage.setItem('keypad.beforeLastWrite', JSON.stringify({ readAt: new Date().toISOString(), layers: before })); }
  catch (e) { return say('Nothing was written, because the current setup could not be saved first: ' + e.message); }
  const { wrong, others } = await KeyPadDevice.write(pad, changes, before);
  if (wrong.length || others.length) say('Check the keypad. ' + (wrong.length ? 'Not confirmed: ' + wrong.join(', ') + '. ' : '') + (others.length ? 'Changed unexpectedly: ' + others.join(', ') + '.' : ''));
  else say(`Wrote ${changes.length} change(s) and read them back correctly.` + held.replace(/\n+/g, ' '));
});
function sendLight() {
  const n = layer, light = { ...profile().layers[n].light };
  const what = P.LED_MODES.find(m => m.id === light.mode).label.toLowerCase() + (light.mode === 'off' ? '' : ', ' + light.colour);
  withKeypad(async (pad, before) => {
    if (!confirm(`Set the layer ${n + 1} lights to ${what}?\n\nThe keypad can't report its lights, so the app can't check the result or save the current lights first.`)) return say('Nothing was sent.');
    const changed = await KeyPadDevice.light(pad, n, light, before);
    say(changed.length ? 'Check the keypad. Changed unexpectedly: ' + changed.join(', ') + '.'
      : `Sent the layer ${n + 1} lights. No key settings changed. Look at the keypad to check the lights.`);
  });
}
$('record').onclick = startRecording;

loadDraft(); render();
