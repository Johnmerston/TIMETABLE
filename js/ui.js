/* Tiny DOM + UI kit. No framework, no dependencies. */

export function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  if (props) {
    for (const [k, v] of Object.entries(props)) {
      if (v == null || v === false) continue;
      if (k === 'class' || k === 'className') el.className = v;
      else if (k === 'html') el.innerHTML = v;
      else if (k === 'text') el.textContent = v;
      else if (k === 'dataset') Object.assign(el.dataset, v);
      else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
      else if (k in el) el[k] = v;
      else el.setAttribute(k, v);
    }
  }
  append(el, kids);
  return el;
}

function append(el, kids) {
  for (const kid of kids) {
    if (kid == null || kid === false) continue;
    if (Array.isArray(kid)) append(el, kid);
    else if (kid instanceof Node) el.appendChild(kid);
    else el.appendChild(document.createTextNode(String(kid)));
  }
}

export function frag(...kids) {
  const f = document.createDocumentFragment();
  append(f, kids);
  return f;
}

export function clear(el) { while (el.firstChild) el.removeChild(el.firstChild); return el; }

/* Icons -------------------------------------------------------------------- */
const ICONS = {
  calendar: '<rect x="3" y="4" width="18" height="17" rx="3"/><path d="M8 2v4M16 2v4M3 10h18"/>',
  grid: '<rect x="3" y="3" width="7" height="7" rx="1.6"/><rect x="14" y="3" width="7" height="7" rx="1.6"/><rect x="3" y="14" width="7" height="7" rx="1.6"/><rect x="14" y="14" width="7" height="7" rx="1.6"/>',
  chart: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  sliders: '<path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/>',
  settings: '<circle cx="12" cy="12" r="3.2"/><path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1.03 1.56V21a2 2 0 1 1-4 0v-.09a1.7 1.7 0 0 0-1.11-1.56 1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.7 1.7 0 0 0 4.6 15a1.7 1.7 0 0 0-1.56-1.03H3a2 2 0 1 1 0-4h.09A1.7 1.7 0 0 0 4.65 8.9a1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.7 1.7 0 0 0 1.87.34H9a1.7 1.7 0 0 0 1-1.56V3a2 2 0 1 1 4 0v.09a1.7 1.7 0 0 0 1.03 1.56 1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.7 1.7 0 0 0-.34 1.87V9a1.7 1.7 0 0 0 1.56 1H21a2 2 0 1 1 0 4h-.09a1.7 1.7 0 0 0-1.51 1Z"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  chevronRight: '<path d="m9 18 6-6-6-6"/>',
  chevronDown: '<path d="m6 9 6 6 6-6"/>',
  chevronLeft: '<path d="m15 18-6-6 6-6"/>',
  close: '<path d="M18 6 6 18M6 6l12 12"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  alert: '<path d="M12 9v4M12 17h.01"/><path d="M10.3 3.8 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.8a2 2 0 0 0-3.4 0Z"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 16v-4M12 8h.01"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  users: '<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
  book: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2Z"/>',
  layers: '<path d="m12 2 9 5-9 5-9-5 9-5Z"/><path d="m3 12 9 5 9-5"/><path d="m3 17 9 5 9-5"/>',
  link: '<path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5M12 15V3"/>',
  upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m17 8-5-5-5 5M12 3v12"/>',
  trash: '<path d="M3 6h18M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6M10 11v6M14 11v6"/>',
  edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
  swap: '<path d="M7 16H3l4-4M17 8h4l-4 4"/><path d="M3 16h14M21 8H7"/>',
  refresh: '<path d="M3 12a9 9 0 0 1 15.5-6.2L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-15.5 6.2L3 16"/><path d="M3 21v-5h5"/>',
  wifiOff: '<path d="m2 2 20 20M8.5 16.5a5 5 0 0 1 7 0M5 12.5a10 10 0 0 1 3-1.8M19 12.5a10 10 0 0 0-4.5-2.3M2 8.8A16 16 0 0 1 7 6M22 8.8a16 16 0 0 0-8.5-2.7"/><path d="M12 20h.01"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  moon: '<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z"/>',
  userPlus: '<path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="8.5" cy="7" r="4"/><path d="M20 8v6M23 11h-6"/>',
  flag: '<path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1Z"/><path d="M4 22v-7"/>',
  ban: '<circle cx="12" cy="12" r="9"/><path d="m5.6 5.6 12.8 12.8"/>',
  checkCircle: '<path d="M22 11.1V12a10 10 0 1 1-5.9-9.1"/><path d="M22 4 12 14l-3-3"/>',
  arrowRight: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  arrowLeft: '<path d="M19 12H5M11 18l-6-6 6-6"/>',
  copy: '<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
  key: '<circle cx="7.5" cy="15.5" r="4.5"/><path d="m10.7 12.3 8.3-8.3M17 3h4v4"/>',
  cloud: '<path d="M18 18a4 4 0 0 0-1.4-7.8A6 6 0 0 0 5 9.5 4 4 0 0 0 6 18Z"/>',
  sparkle: '<path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M18.4 5.6l-2.1 2.1M7.7 16.3l-2.1 2.1"/>',
};

export function icon(name, cls = '') {
  const p = ICONS[name] || ICONS.info;
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" class="${cls}" aria-hidden="true">${p}</svg>`;
}

export function iconEl(name, cls = '') {
  const span = document.createElement('span');
  span.style.display = 'contents';
  span.innerHTML = icon(name, cls);
  return span.firstElementChild;
}

/* Colour ------------------------------------------------------------------- */
export function isHex(v) { return /^#[0-9a-f]{6}$/i.test(String(v || '').trim()); }
export function normalizeHex(v) {
  let s = String(v || '').trim();
  if (!s) return '';
  if (!s.startsWith('#')) s = `#${s}`;
  if (/^#[0-9a-f]{3}$/i.test(s)) s = `#${s[1]}${s[1]}${s[2]}${s[2]}${s[3]}${s[3]}`;
  return /^#[0-9a-f]{6}$/i.test(s) ? s.toLowerCase() : '';
}
export function hexToRgb(hex) {
  const s = normalizeHex(hex) || '#94a3b8';
  return { r: parseInt(s.slice(1, 3), 16), g: parseInt(s.slice(3, 5), 16), b: parseInt(s.slice(5, 7), 16) };
}
export function rgbToHex(r, g, b) {
  const p = (n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
  return `#${p(r)}${p(g)}${p(b)}`;
}
export function inkOn(hex) {
  const { r, g, b } = hexToRgb(hex);
  const lum = [r, g, b].map((c) => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  const L = 0.2126 * lum[0] + 0.7152 * lum[1] + 0.0722 * lum[2];
  return L > 0.46 ? '#0b1120' : '#ffffff';
}
export function mix(hex, amount = 0.85) {
  const { r, g, b } = hexToRgb(hex);
  const f = (c) => Math.round(c + (255 - c) * amount);
  return rgbToHex(f(r), f(g), f(b));
}
export function alpha(hex, a) {
  const { r, g, b } = hexToRgb(hex);
  return `rgba(${r},${g},${b},${a})`;
}

export const PALETTE = [
  '#2563eb', '#7c3aed', '#db2777', '#dc2626', '#ea580c', '#d97706',
  '#65a30d', '#059669', '#0891b2', '#0ea5e9', '#4f46e5', '#9333ea',
  '#475569', '#be123c', '#15803d', '#a16207',
];

/* Toast -------------------------------------------------------------------- */
export function toast(message, type = '', ms = 3200) {
  const host = document.getElementById('toasts');
  if (!host) return;
  const t = h('div', { class: `toast ${type}` },
    h('span', { html: icon(type === 'err' ? 'alert' : type === 'ok' ? 'checkCircle' : 'info') }),
    h('span', { class: 'grow' }, message)
  );
  host.appendChild(t);
  setTimeout(() => {
    t.style.transition = 'opacity .2s, transform .2s';
    t.style.opacity = '0';
    t.style.transform = 'translateY(6px)';
    setTimeout(() => t.remove(), 220);
  }, ms);
}

/* Sheets / modals ---------------------------------------------------------- */
const modalStack = [];

export function openSheet({ title = '', body, foot, center = false, onClose, dismissible = true }) {
  const root = document.getElementById('modal-root');
  const overlay = h('div', { class: `overlay ${center ? 'center' : ''}` });
  const sheet = h('div', { class: 'sheet', role: 'dialog', 'aria-modal': 'true', 'aria-label': title || 'Dialog' });

  const close = (value) => {
    const idx = modalStack.indexOf(close);
    if (idx === -1) return;
    modalStack.splice(idx, 1);
    overlay.style.transition = 'opacity .16s';
    overlay.style.opacity = '0';
    sheet.style.transition = 'transform .16s, opacity .16s';
    sheet.style.transform = center ? 'scale(.97)' : 'translateY(20px)';
    sheet.style.opacity = '0';
    setTimeout(() => overlay.remove(), 170);
    document.removeEventListener('keydown', onKey);
    if (modalStack.length === 0) document.body.style.overflow = '';
    if (onClose) onClose(value);
  };

  const onKey = (e) => {
    if (e.key === 'Escape' && dismissible) { e.preventDefault(); close(null); }
  };

  if (!center) sheet.appendChild(h('div', { class: 'grab' }));
  if (title) {
    sheet.appendChild(h('div', { class: 'head' },
      h('h2', {}, title),
      dismissible ? h('button', { class: 'icon-btn bare', 'aria-label': 'Close', onClick: () => close(null) }, h('span', { html: icon('close') })) : null
    ));
  }
  const bodyEl = h('div', { class: 'body' });
  if (body) bodyEl.appendChild(body);
  sheet.appendChild(bodyEl);
  if (foot) {
    const f = h('div', { class: 'foot' });
    f.appendChild(foot);
    sheet.appendChild(f);
  }
  overlay.appendChild(sheet);
  overlay.addEventListener('click', (e) => { if (e.target === overlay && dismissible) close(null); });
  document.addEventListener('keydown', onKey);
  root.appendChild(overlay);
  document.body.style.overflow = 'hidden';
  modalStack.push(close);
  return { close, el: sheet, body: bodyEl };
}

export function closeTopSheet(value) {
  const top = modalStack[modalStack.length - 1];
  if (top) top(value);
}
export function hasOpenSheet() { return modalStack.length > 0; }

export function confirmDialog({ title = 'Are you sure?', message = '', confirmText = 'Confirm', cancelText = 'Cancel', danger = false }) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (v) => { if (done) return; done = true; resolve(v); };
    const { close } = openSheet({
      title,
      center: true,
      onClose: (v) => finish(v === true),
      body: h('p', { class: 'small muted', style: { marginBottom: '6px' } }, message),
      foot: frag(
        h('button', { class: 'btn', onClick: () => close(false) }, cancelText),
        h('button', { class: `btn ${danger ? 'danger solid' : 'primary'}`, onClick: () => close(true) }, confirmText)
      ),
    });
  });
}

/* Form controls ------------------------------------------------------------ */
export function field(label, control, hint) {
  return h('div', { class: 'field' },
    h('label', {}, label),
    control,
    hint ? h('div', { class: 'hint' }, hint) : null
  );
}

export function inputEl(props = {}) {
  return h('input', { class: 'input', type: 'text', ...props });
}

export function selectEl(options, value, props = {}) {
  const el = h('select', { class: 'input', ...props });
  options.forEach((o) => {
    const opt = document.createElement('option');
    opt.value = o.value;
    opt.textContent = o.label;
    if (String(o.value) === String(value)) opt.selected = true;
    el.appendChild(opt);
  });
  return el;
}

export function colorField(initial, { onInput } = {}) {
  let value = normalizeHex(initial) || PALETTE[0];
  const swatch = h('input', { type: 'color', value });
  const hex = inputEl({ value, maxlength: 7, autocapitalize: 'characters', spellcheck: false });

  const sync = (v, from) => {
    value = v;
    if (from !== 'swatch') swatch.value = v;
    if (from !== 'hex') hex.value = v;
    if (onInput) onInput(v);
  };
  swatch.addEventListener('input', () => sync(normalizeHex(swatch.value) || value, 'swatch'));
  hex.addEventListener('input', () => {
    const v = normalizeHex(hex.value);
    if (v) sync(v, 'hex');
  });

  const palette = h('div', { class: 'swatches', style: { marginTop: '8px' } },
    PALETTE.map((c) => h('button', {
      type: 'button', class: 'swatch', style: { background: c }, title: c, 'aria-label': c,
      onClick: () => sync(c),
    }))
  );

  const el = h('div', {}, h('div', { class: 'color-field' }, swatch, hex), palette);
  return { el, get: () => value, set: (v) => sync(normalizeHex(v) || value) };
}

/* Small display helpers ---------------------------------------------------- */
export function initials(name) {
  return String(name || '?').trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
}

export function statBox(k, v, unit = '') {
  return h('div', { class: 'stat-box' },
    h('div', { class: 'k' }, k),
    h('div', { class: 'v' }, String(v), unit ? h('small', {}, ` ${unit}`) : null)
  );
}

export function emptyState(iconName, title, text, action) {
  return h('div', { class: 'empty' },
    h('div', { html: icon(iconName) }),
    h('div', { class: 'big' }, title),
    text ? h('div', { class: 'small' }, text) : null,
    action ? h('div', { style: { marginTop: '14px', display: 'flex', justifyContent: 'center' } }, action) : null
  );
}

export function skeletonList(n = 4) {
  return frag(Array.from({ length: n }, () => h('div', { class: 'skeleton' })));
}

export function fmtHours(v) {
  const n = Number(v) || 0;
  if (Number.isInteger(n)) return String(n);
  return n.toFixed(1).replace(/\.0$/, '');
}

export function download(filename, text, mime = 'application/json') {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: filename });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export function copyText(text) {
  if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(text);
  return new Promise((resolve, reject) => {
    const ta = h('textarea', { value: text, style: { position: 'fixed', opacity: '0' } });
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); resolve(); } catch (e) { reject(e); }
    ta.remove();
  });
}

export function debounce(fn, ms = 200) {
  let t;
  return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
}
