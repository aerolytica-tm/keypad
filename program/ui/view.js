// A small screen updater. The page's <template> holds the layout with {{holes}}; each change fills it in again
// and alters only what differs, so the cursor and focus stay where they are.
(function () {
  'use strict';
  const look = (path, scope) => path.split('.').reduce((o, k) => (o == null ? o : o[k]), scope);
  const fill = (s, scope) => { const m = s.match(/^\{\{\s*([^}]+?)\s*\}\}$/); return m ? look(m[1], scope) : s.replace(/\{\{\s*([^}]+?)\s*\}\}/g, (_, p) => look(p, scope) ?? ''); };
  const LIVE = ['value', 'checked', 'disabled'];

  function make(n, scope, out) {
    if (n.nodeType === 3) { if (n.data.trim() || !/\n/.test(n.data)) out.append(String(fill(n.data, scope) ?? '')); return; }
    if (n.nodeType !== 1) return;
    if (n.localName === 'sc-if') { if (fill(n.getAttribute('value'), scope)) n.childNodes.forEach(k => make(k, scope, out)); return; }
    if (n.localName === 'sc-for') { for (const x of fill(n.getAttribute('list'), scope) || []) n.childNodes.forEach(k => make(k, { ...scope, [n.getAttribute('as')]: x }, out)); return; }
    const e = document.createElementNS(n.namespaceURI, n.localName), on = e._on = {}, live = e._live = {};
    for (const a of n.attributes) {
      const v = fill(a.value, scope);
      if (a.name.startsWith('on:')) on[a.name === 'on:change' && (n.localName === 'textarea' || (n.localName === 'input' && n.getAttribute('type') !== 'checkbox')) ? 'oninput' : 'on' + a.name.slice(3)] = v;
      else if (a.name === 'ref') e._ref = v;
      else if (LIVE.includes(a.name)) live[a.name] = v;
      else if (v != null && v !== false) e.setAttribute(a.name, v);
    }
    n.childNodes.forEach(k => make(k, scope, e));
    out.append(e);
  }
  function settle(e, from) {
    for (const k of Object.keys(e._on || {})) if (!(k in from._on)) e[k] = null;
    for (const k of Object.keys(from._on)) e[k] = from._on[k];
    e._on = from._on; e._live = from._live;
    if ('disabled' in e) e.disabled = !!from._live.disabled;
    if ('checked' in from._live) e.checked = !!from._live.checked;
    if ('value' in from._live) { const v = String(from._live.value ?? ''); if (e.localName === 'option') e.setAttribute('value', v); else if (e.value !== v) e.value = v; }
  }
  function born(e) { if (e.nodeType !== 1) return; e.childNodes.forEach(born); settle(e, e); if (e._ref) e._ref(e); if (e.hasAttribute('data-focus')) queueMicrotask(() => { e.focus(); if (e.select) e.select(); }); }
  function match(old, now) {
    if (old.nodeType === 3) { if (old.data !== now.data) old.data = now.data; return; }
    for (const a of [...old.attributes]) if (!now.hasAttribute(a.name) && old.localName !== 'canvas') old.removeAttribute(a.name);
    for (const a of now.attributes) if (old.getAttribute(a.name) !== a.value) old.setAttribute(a.name, a.value);
    children(old, now); settle(old, now);
  }
  const kin = (a, b) => a.nodeType === b.nodeType && a.localName === b.localName && (a.nodeType !== 1 || a.getAttribute('data-key') === b.getAttribute('data-key'));
  function children(old, now) {
    const want = [...now.childNodes];
    // Anything that is still wanted further on is kept, never rebuilt: the 3D picture can't be drawn on a new canvas.
    want.forEach((n, i) => {
      const o = old.childNodes[i], add = () => { old.insertBefore(n, old.childNodes[i] || null); born(n); };
      if (!o) return add();
      if (kin(o, n)) return match(o, n);
      if (want.slice(i + 1).some(w => kin(o, w))) return add();
      const later = [...old.childNodes].slice(i + 1).find(x => kin(x, n));
      if (!later) { o.replaceWith(n); born(n); return; }
      while (old.childNodes[i] !== later) old.childNodes[i].remove();
      match(later, n);
    });
    while (old.childNodes.length > want.length) old.lastChild.remove();
  }
  window.View = (template, root) => values => { const now = document.createElement('div'); template.content.childNodes.forEach(n => make(n, values, now)); children(root, now); };
})();
