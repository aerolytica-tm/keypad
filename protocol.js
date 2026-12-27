// Builds the messages a 1189:8840 keypad (12 keys, 3 dials) understands.
// This file only builds and decodes bytes; device.js does the talking.
// Message format learned from github.com/kriomant/ch57x-keyboard-tool (MIT).
(function (root) {
  'use strict';

  const LAYERS = 3, KEYS = 12, DIALS = 3, MAX_STEPS = 18, MAX_DELAY = 6000;
  const MAX_TEXT = 120; // longest text a profile may hold. The original firmware stops at MAX_STEPS; ours takes all of it.
  const PER_MESSAGE = 28; // key presses in one long-text message (see firmware/longtext.h)
  const DIAL_ACTIONS = ['ccw', 'press', 'cw'];

  // Left-hand modifiers are the low four bits, right-hand the high four.
  const MODIFIERS = [
    ['Ctrl', 1, 'ControlLeft'], ['Shift', 2, 'ShiftLeft'], ['Alt', 4, 'AltLeft'], ['Win', 8, 'MetaLeft'],
    ['Right Ctrl', 16, 'ControlRight'], ['Right Shift', 32, 'ShiftRight'],
    ['Alt Gr', 64, 'AltRight'], ['Right Win', 128, 'MetaRight'],
  ].map(([label, bit, code]) => ({ label, bit, code }));

  // [browser key code, HID usage, label]
  const KEY_LIST = [];
  const add = (code, usage, label) => KEY_LIST.push({ code, usage, label });
  for (let i = 0; i < 26; i++) { const c = String.fromCharCode(65 + i); add('Key' + c, 4 + i, c); }
  for (let i = 1; i <= 10; i++) add('Digit' + (i % 10), 29 + i, String(i % 10));
  [['Enter', 40, 'Enter'], ['Escape', 41, 'Esc'], ['Backspace', 42, 'Backspace'], ['Tab', 43, 'Tab'],
   ['Space', 44, 'Space'], ['Minus', 45, '-'], ['Equal', 46, '='], ['BracketLeft', 47, '['],
   ['BracketRight', 48, ']'], ['Backslash', 49, '# (US \\)'], ['Semicolon', 51, ';'], ['Quote', 52, "'"],
   ['Backquote', 53, '`'], ['Comma', 54, ','], ['Period', 55, '.'], ['Slash', 56, '/'],
   ['CapsLock', 57, 'Caps Lock']].forEach(k => add(...k));
  for (let i = 1; i <= 12; i++) add('F' + i, 57 + i, 'F' + i);
  for (let i = 13; i <= 24; i++) add('F' + i, 91 + i, 'F' + i);
  [['PrintScreen', 70, 'Print Screen'], ['ScrollLock', 71, 'Scroll Lock'], ['Pause', 72, 'Pause'],
   ['Insert', 73, 'Insert'], ['Home', 74, 'Home'], ['PageUp', 75, 'Page Up'], ['Delete', 76, 'Delete'],
   ['End', 77, 'End'], ['PageDown', 78, 'Page Down'], ['ArrowRight', 79, 'Right'], ['ArrowLeft', 80, 'Left'],
   ['ArrowDown', 81, 'Down'], ['ArrowUp', 82, 'Up'], ['NumLock', 83, 'Num Lock'],
   ['NumpadDivide', 84, 'Num /'], ['NumpadMultiply', 85, 'Num *'], ['NumpadSubtract', 86, 'Num -'],
   ['NumpadAdd', 87, 'Num +'], ['NumpadEnter', 88, 'Num Enter']].forEach(k => add(...k));
  for (let i = 1; i <= 10; i++) add('Numpad' + (i % 10), 88 + i, 'Num ' + (i % 10));
  add('NumpadDecimal', 99, 'Num .');
  add('IntlBackslash', 100, '\\ (UK)');
  add('ContextMenu', 101, 'Menu');

  // [id, HID consumer code, label, browser key code when the browser reports one]
  const MEDIA = [
    ['play', 0xcd, 'Play / pause', 'MediaPlayPause'], ['stop', 0xb7, 'Stop', 'MediaStop'],
    ['next', 0xb5, 'Next track', 'MediaTrackNext'], ['previous', 0xb6, 'Previous track', 'MediaTrackPrevious'],
    ['volumeup', 0xe9, 'Volume up', 'AudioVolumeUp'], ['volumedown', 0xea, 'Volume down', 'AudioVolumeDown'],
    ['mute', 0xe2, 'Mute', 'AudioVolumeMute'], ['brightnessup', 0x6f, 'Brightness up', 'BrightnessUp'],
    ['brightnessdown', 0x70, 'Brightness down', 'BrightnessDown'], ['calculator', 0x192, 'Calculator', 'LaunchApp2'],
    ['screenlock', 0x19e, 'Lock screen', ''], ['favorites', 0x182, 'Favourites', 'BrowserFavorites'],
    ['webhome', 0x223, 'Web home', 'BrowserHome'], ['webback', 0x224, 'Web back', 'BrowserBack'],
    ['webforward', 0x225, 'Web forward', 'BrowserForward'],
  ].map(([id, usage, label, code]) => ({ id, usage, label, code }));

  const MOUSE = [
    ['left', 'Left click', [1, 0, 1]], ['right', 'Right click', [1, 0, 2]], ['middle', 'Middle click', [1, 0, 4]],
    ['wheelup', 'Scroll up', [3, 0, 0, 0, 0, 1]], ['wheeldown', 'Scroll down', [3, 0, 0, 0, 0, 0xff]],
  ].map(([id, label, bytes]) => ({ id, label, bytes }));

  const LED_MODES = [['off', 'Off', 0], ['backlight', 'Always on', 1], ['shock', 'Ripple on press', 2],
    ['shock2', 'Ripple on press 2', 3], ['press', 'Light pressed key', 4]].map(([id, label, value]) => ({ id, label, value }));
  const LED_COLOURS = ['white', 'red', 'orange', 'yellow', 'green', 'cyan', 'blue', 'purple'];

  // Which key types each character. A keypad sends key positions, so this depends on the Windows keyboard layout.
  const LAYOUTS = [['uk', 'UK'], ['us', 'US']].map(([id, label]) => ({ id, label }));
  const CHARS = { uk: {}, us: {} };
  for (const id of ['uk', 'us']) {
    const put = (plain, shifted, usage) => { CHARS[id][plain] = { mods: 0, usage }; if (shifted) CHARS[id][shifted] = { mods: 2, usage }; };
    for (let i = 0; i < 26; i++) put(String.fromCharCode(97 + i), String.fromCharCode(65 + i), 4 + i);
    [...'1234567890'].forEach((c, i) => put(c, [...(id === 'uk' ? '!"£$%^&*()' : '!@#$%^&*()')][i], 30 + i));
    [[' ', '', 44], ['-', '_', 45], ['=', '+', 46], ['[', '{', 47], [']', '}', 48], [';', ':', 51], [',', '<', 54], ['.', '>', 55], ['/', '?', 56],
      ...(id === 'uk' ? [["'", '@', 52], ['`', '¬', 53], ['#', '~', 49], ['\\', '|', 100]] : [["'", '"', 52], ['`', '~', 53], ['\\', '|', 49]])].forEach(k => put(...k));
  }
  CHARS.uk['€'] = { mods: 64, usage: 33 };
  const textSteps = a => [...a.text].map(c => CHARS[a.layout][c]).concat(a.enter ? [{ mods: 0, usage: 40 }] : []);

  const CONTROLS = [];
  for (let i = 1; i <= KEYS; i++) CONTROLS.push({ id: 'k' + i, keyId: i, label: 'Key ' + i });
  const turn = { ccw: 'turn left', press: 'press', cw: 'turn right' };
  for (let d = 1; d <= DIALS; d++) DIAL_ACTIONS.forEach((a, i) =>
    CONTROLS.push({ id: 'd' + d + a, keyId: 16 + 3 * (d - 1) + i, label: 'Dial ' + d + ' ' + turn[a] }));

  const isInt = (n, lo, hi) => Number.isInteger(n) && n >= lo && n <= hi;
  function message(bytes) { const m = new Uint8Array(64); m.set(bytes); return m; }
  const finish = () => [message([3, 0xaa, 0xaa]), message([3, 0xfd, 0xfe, 0xff]), message([3, 0xaa, 0xaa])];

  // Returns '' when the action is valid, otherwise what is wrong with it.
  function problem(action) {
    if (!action || typeof action !== 'object') return 'No action';
    if (action.type === 'keys') {
      if (!Array.isArray(action.steps) || !action.steps.length) return 'Add at least one key';
      if (action.steps.length > MAX_STEPS) return 'At most ' + MAX_STEPS + ' steps';
      for (const s of action.steps) {
        if (!s || !isInt(s.mods, 0, 255) || !isInt(s.usage, 0, 255)) return 'Bad key';
        if (!s.usage && !s.mods) return 'Choose a key for every step';
        if (s.usage && !KEY_LIST.some(k => k.usage === s.usage)) return 'Unknown key';
      }
      if (!isInt(action.delay || 0, 0, MAX_DELAY)) return 'Delay must be 0 to ' + MAX_DELAY + ' ms';
      return '';
    }
    if (action.type === 'text') {
      if (!LAYOUTS.some(l => l.id === action.layout)) return 'Choose a keyboard layout';
      if (typeof action.text !== 'string' || !action.text) return 'Type some text';
      const bad = [...new Set([...action.text].filter(c => !CHARS[action.layout][c]))];
      if (bad.length) return "The keypad can't type: " + bad.join(' ');
      const n = textSteps(action).length;
      return n > MAX_TEXT ? 'Too long: ' + n + ' of ' + MAX_TEXT + ' key presses' : '';
    }
    if (action.type === 'media') return MEDIA.some(m => m.id === action.id) ? '' : 'Choose a media key';
    if (action.type === 'mouse') return MOUSE.some(m => m.id === action.id) ? '' : 'Choose a mouse action';
    return 'Unknown action';
  }

  function crc16(bytes) {
    let c = 0xffff;
    for (const b of bytes) { c ^= b << 8; for (let i = 0; i < 8; i++) c = (c & 0x8000 ? (c << 1) ^ 0x1021 : c << 1) & 0xffff; }
    return c;
  }
  // Our firmware only: the text in parts, then its length and checksum, which makes the keypad save it.
  function encodeLongText(keyId, layer, steps) {
    const pairs = steps.flatMap(s => [s.mods, s.usage]), out = [], crc = crc16(pairs);
    for (let i = 0; i < steps.length; i += PER_MESSAGE) {
      const part = pairs.slice(2 * i, 2 * (i + PER_MESSAGE));
      out.push(message([3, 0xfa, 0x30, keyId, layer + 1, steps.length, i, part.length / 2, ...part]));
    }
    return [...out, message([3, 0xfa, 0x31, keyId, layer + 1, steps.length, crc & 255, crc >> 8])];
  }

  // takesLong: the keypad has our firmware.
  function encodeAction(controlId, layer, action, takesLong = false) {
    const control = CONTROLS.find(c => c.id === controlId);
    if (!control) throw new Error('Unknown control ' + controlId);
    if (!isInt(layer, 0, LAYERS - 1)) throw new Error('Bad layer');
    const wrong = problem(action);
    if (wrong) throw new Error(wrong);
    if (action.type === 'text') {
      const steps = textSteps(action);
      if (steps.length > MAX_STEPS && takesLong) return encodeLongText(control.keyId, layer, steps);
      if (steps.length > MAX_STEPS) throw new Error('Writing more than ' + MAX_STEPS + ' key presses is not possible with the original firmware: the keypad stops there');
      return encodeAction(controlId, layer, { type: 'keys', steps, delay: 0 });
    }
    const head = kind => [3, 0xfe, control.keyId, layer + 1, kind, 0, 0, 0, 0, 0];
    const out = [];
    if (action.type === 'keys') {
      const loneModifier = action.steps.length === 1 && !action.steps[0].usage;
      out.push(message([...head(1), loneModifier ? 0 : action.steps.length, ...action.steps.flatMap(s => [s.mods, s.usage])]));
      if (action.delay) out.push(message([3, 0xfe, control.keyId, layer + 1, 5, action.delay & 255, action.delay >> 8]));
    } else if (action.type === 'media') {
      const u = MEDIA.find(m => m.id === action.id).usage;
      out.push(message([...head(2), 0, u & 255, u >> 8]));
    } else {
      out.push(message([...head(3), ...MOUSE.find(m => m.id === action.id).bytes]));
    }
    return out.concat(finish());
  }

  function encodeLight(layer, mode, colour) {
    if (!isInt(layer, 0, LAYERS - 1)) throw new Error('Bad layer');
    const m = LED_MODES.find(x => x.id === mode), c = LED_COLOURS.indexOf(colour);
    if (!m || c < 0) throw new Error('Bad light setting');
    if (c === 0 && mode !== 'off' && mode !== 'backlight') throw new Error('White only works with Always on');
    const code = mode === 'off' ? 0 : c === 0 ? 5 : (c << 4) | m.value;
    return [message([3, 0xfe, 0xb0, layer + 1, 8, 0, 0, 0, 0, 0, 1, 0, code]), message([3, 0xfd, 0xfe, 0xff])];
  }

  function describe(action) {
    if (!action) return '';
    if (action.type === 'media') return (MEDIA.find(m => m.id === action.id) || {}).label || '?';
    if (action.type === 'mouse') return (MOUSE.find(m => m.id === action.id) || {}).label || '?';
    if (action.type === 'text') return '“' + action.text + '”' + (action.enter ? ' + Enter' : '');
    return action.steps.map(s => {
      const parts = MODIFIERS.filter(m => s.mods & m.bit).map(m => m.label);
      if (s.usage) parts.push((KEY_LIST.find(k => k.usage === s.usage) || {}).label || '?');
      return parts.join('+') || '…';
    }).join(', ');
  }

  // Turns one read reply ("03-FA-...") into { controlId, layer, action, note }.
  // The real keypad reported 32 and 36 steps for two keys, but pressing them typed only the 18 in the reply.
  // So 18 is taken as all it holds, and the larger count is only noted.
  function decodeReply(hex) {
    const b = hex.split('-').map(x => parseInt(x, 16));
    if (b.length < 47 || b[0] !== 3 || b[1] !== 0xfa) throw new Error('Not a key reply');
    const control = CONTROLS.find(c => c.keyId === b[2]);
    if (!control || !isInt(b[3], 1, LAYERS)) throw new Error('Unknown key or layer in reply');
    const out = { controlId: control.id, layer: b[3] - 1, action: null, note: '' };
    let action = null;
    if (b[4] === 1) {
      const count = b[10] || 1;
      if (count > MAX_STEPS) out.note = 'reports ' + count + ' steps but holds ' + MAX_STEPS;
      action = { type: 'keys', steps: [], delay: 0 };
      for (let i = 0; i < Math.min(count, MAX_STEPS); i++) action.steps.push({ mods: b[11 + 2 * i], usage: b[12 + 2 * i] });
      if (b[7] === 0x4b) action.delay = b[5] | b[6] << 8; // marked this way by our firmware
      else if (b[5] || b[6]) { out.note = 'has a delay whose format is not confirmed'; return out; }
      // Show a run of ordinary characters as text. The bytes are the same either way.
      const chars = action.steps.map(s => Object.keys(CHARS.uk).find(c => CHARS.uk[c].mods === s.mods && CHARS.uk[c].usage === s.usage));
      if (chars.length > 1 && chars.every(Boolean)) action = { type: 'text', text: chars.join(''), layout: 'uk', enter: false };
    } else if (b[4] === 6) { // a long text, put together from several replies by device.js
      const steps = [];
      for (let i = 0; i < b[10]; i++) steps.push({ mods: b[11 + 2 * i], usage: b[12 + 2 * i] });
      const enter = steps.length > 1 && !steps[steps.length - 1].mods && steps[steps.length - 1].usage === 40;
      const chars = steps.slice(0, enter ? -1 : undefined).map(s => Object.keys(CHARS.uk).find(c => CHARS.uk[c].mods === s.mods && CHARS.uk[c].usage === s.usage));
      if (chars.length && chars.every(Boolean)) action = { type: 'text', text: chars.join(''), layout: 'uk', enter };
    } else if (b[4] === 2) {
      const m = MEDIA.find(x => x.usage === (b[11] | b[12] << 8));
      if (m) action = { type: 'media', id: m.id };
    } else if (b[4] === 3) {
      const m = MOUSE.find(x => x.bytes.every((v, i) => v === b[10 + i]));
      if (m) action = { type: 'mouse', id: m.id };
    }
    if (action && !problem(action)) out.action = action; else out.note = out.note || 'not recognised (kind ' + b[4] + ')';
    return out;
  }

  // Rebuilds an imported profile from known fields only; throws if it is not usable.
  function cleanProfile(raw) {
    if (!raw || typeof raw !== 'object' || !Array.isArray(raw.layers) || raw.layers.length !== LAYERS)
      throw new Error('This is not a KeyPad profile');
    return {
      name: String(raw.name || 'Imported').slice(0, 60),
      layers: raw.layers.map((l, n) => {
        const bindings = {};
        for (const c of CONTROLS) {
          const b = l && l.bindings && l.bindings[c.id];
          if (!b) continue;
          const wrong = problem(b.action);
          if (wrong) throw new Error('Layer ' + (n + 1) + ', ' + c.label + ': ' + wrong);
          const a = b.action;
          bindings[c.id] = {
            label: String(b.label || '').slice(0, 24),
            action: a.type === 'keys'
              ? { type: 'keys', steps: a.steps.map(s => ({ mods: s.mods, usage: s.usage })), delay: a.delay || 0 }
              : a.type === 'text' ? { type: 'text', text: a.text, layout: a.layout, enter: !!a.enter }
              : { type: a.type, id: a.id },
          };
        }
        let light = null;
        if (l && l.light) { encodeLight(n, l.light.mode, l.light.colour); light = { mode: l.light.mode, colour: l.light.colour }; }
        return { bindings, light };
      }),
    };
  }

  const api = { LAYERS, KEYS, DIALS, DIAL_ACTIONS, MAX_STEPS, MAX_TEXT, MAX_DELAY, LAYOUTS, textSteps, MODIFIERS, KEY_LIST, MEDIA, MOUSE,
    LED_MODES, LED_COLOURS, CONTROLS, problem, encodeAction, encodeLight, describe, decodeReply, cleanProfile };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.KeyPad = api;
})(typeof self !== 'undefined' ? self : this);
