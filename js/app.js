import {
  h, frag, icon, toast, clear, openSheet, hasOpenSheet, closeTopSheet, confirmDialog, inputEl, field,
} from './ui.js';
import {
  state, readCache, sync, subscribe, isConfigured, period,
  hasPending, pendingCount, pendingSummary, pushPending, discardPending,
} from './store.js';
import { getEndpoint, onBusy } from './api.js';
import { openConnection } from './dialogs.js';
import { todayKey, fmtDateLong } from './time.js';
import { render as todayView } from './views/today.js';
import { render as timetableView } from './views/timetable.js';
import { render as trackersView } from './views/trackers.js';
import { render as settingsView } from './views/settings.js';

const TABS = [
  { id: 'today', label: 'Today', icon: 'calendar' },
  { id: 'timetable', label: 'Timetable', icon: 'grid' },
  { id: 'trackers', label: 'Trackers', icon: 'chart' },
  { id: 'settings', label: 'Settings', icon: 'sliders' },
];

const VIEWS = { today: todayView, timetable: timetableView, trackers: trackersView, settings: settingsView };

let current = 'today';
let lastSyncAt = 0;
let booted = false;

/* --------------------------------------------------------------------------
   Pending-changes bar
-------------------------------------------------------------------------- */
const pendingRefs = {};
const pendingBar = h('div', { class: 'pendingbar', style: { display: 'none' } },
  h('span', { class: 'pd-dot' }),
  h('div', { class: 'grow', style: { minWidth: 0 } },
    h('div', { class: 'pd-title', ref: 'title' }, ''),
    h('div', { class: 'pd-sub', ref: 'sub' }, '')),
  (pendingRefs.discard = h('button', {
    class: 'icon-btn bare pd-x', title: 'Discard local changes', 'aria-label': 'Discard local changes',
    onClick: discardWithConfirm,
  }, h('span', { html: icon('close') }))),
  (pendingRefs.push = h('button', { class: 'btn sm primary', onClick: () => doPush(true) }, 'Push'))
);
pendingRefs.title = pendingBar.querySelector('.pd-title');
pendingRefs.sub = pendingBar.querySelector('.pd-sub');
document.body.appendChild(pendingBar);

function updatePendingBar() {
  const n = pendingCount();
  const tabbar = document.getElementById('tabbar');
  const show = n > 0 && !!getEndpoint() && tabbar && tabbar.style.display !== 'none';
  pendingBar.style.display = show ? 'flex' : 'none';
  document.body.classList.toggle('has-pending', show);
  if (!show) return;
  pendingRefs.title.textContent = `${n} local change${n === 1 ? '' : 's'} not in sheet`;
  pendingRefs.sub.textContent = state.pushing
    ? 'Pushing to the sheet…'
    : (state.pushError ? String(state.pushError).split('\n')[0] : pendingSummary());
  pendingRefs.push.disabled = state.pushing;
  pendingRefs.discard.disabled = state.pushing;
  pendingRefs.push.textContent = state.pushing ? 'Pushing…' : 'Push';
}

async function doPush(announce = false) {
  if (!hasPending() || state.pushing) return;
  try {
    const res = await pushPending();
    const n = res?.pushed || 0;
    if (announce && n) toast(`${n} change${n === 1 ? '' : 's'} pushed to the sheet`, 'ok');
    if (res?.outdated) {
      toast('Your Apps Script is an older version, so changes were sent one at a time. Update Code.gs for a single-request push.', 'err', 8000);
    }
    lastSyncAt = Date.now();
  } catch (err) {
    if (announce) toast(err.message || 'Push failed', 'err', 7000);
  } finally {
    updatePendingBar();
  }
}

async function discardWithConfirm() {
  const n = pendingCount();
  if (!n) return;
  const ok = await confirmDialog({
    title: 'Discard local changes?',
    message: `${n} change${n === 1 ? '' : 's'} have not reached the sheet yet. Discarding reloads the last saved state and loses those edits.`,
    confirmText: 'Discard changes',
    danger: true,
  });
  if (!ok) return;
  const hadCache = discardPending();
  notifyLocal();
  toast('Local changes discarded', 'ok');
  if (!hadCache && getEndpoint()) await doSync(false);
}

function notifyLocal() { updatePendingBar(); renderApp(); }

/* -------------------------------------------------------------------------- */
function parseHash() {
  const m = /^#\/?([a-z]+)/.exec(location.hash || '');
  const id = m && VIEWS[m[1]] ? m[1] : 'today';
  return id;
}

export function navigate(tab, opts = {}) {
  if (!VIEWS[tab]) tab = 'today';
  if (current === tab && !opts.force) { renderApp(); return; }
  current = tab;
  const target = `#/${tab}`;
  if (location.hash !== target) {
    history.pushState(null, '', target);
    renderApp();
  } else {
    renderApp();
  }
}

window.addEventListener('popstate', () => {
  if (hasOpenSheet()) {
    closeTopSheet(null);
    // Keep the current screen; the back press only dismissed the sheet.
    history.pushState(null, '', `#/${current}`);
    return;
  }
  current = parseHash();
  renderApp();
});

window.addEventListener('hashchange', () => {
  const next = parseHash();
  if (next !== current) { current = next; renderApp(); }
});

document.addEventListener('tt:rerender', () => renderApp());

/* -------------------------------------------------------------------------- */
function buildTabbar() {
  const bar = document.getElementById('tabbar');
  clear(bar);
  TABS.forEach((t) => {
    const a = h('a', {
      href: `#/${t.id}`,
      class: current === t.id ? 'active' : '',
      onClick: (e) => { e.preventDefault(); navigate(t.id); },
    },
      h('span', { class: 'tab-pill' }, h('span', { html: icon(t.icon) })),
      h('span', {}, t.label)
    );
    bar.appendChild(a);
  });
}

function setTopbar({ title, sub, actions }) {
  const bar = document.getElementById('topbar');
  clear(bar);
  const pending = hasPending();
  const row = h('div', { class: 'topbar-row' },
    h('div', { style: { minWidth: 0 } },
      h('h1', { class: 'truncate' }, title || ''),
      sub ? h('div', { class: 'sub truncate' }, sub) : null),
    h('div', { class: 'topbar-actions' },
      state.pushing || state.syncing ? h('span', { class: 'spinner', style: { color: 'var(--ink-3)' } }) : null,
      ...(actions || []),
      h('button', {
        class: `icon-btn bare ${pending ? 'has-badge' : ''}`,
        title: pending ? 'Push pending changes' : 'Sync now',
        'aria-label': pending ? 'Push pending changes' : 'Sync now',
        onClick: () => { if (pending) doPush(true); else doSync(true); },
      }, h('span', { html: icon(pending ? 'upload' : 'refresh') }))
    )
  );
  bar.appendChild(row);
  bar.classList.toggle('scrolled', window.scrollY > 4);
}

/* -------------------------------------------------------------------------- */
function renderApp() {
  if (!getEndpoint() && !booted) { renderOnboarding(); return; }
  const view = VIEWS[current] || VIEWS.today;
  const screen = document.getElementById('screen');
  const y = window.scrollY;
  let out;
  try {
    out = view({
      onNavigate: navigate,
      onOpenSubject: (id) => navigate('trackers'),
    });
  } catch (err) {
    console.error(err);
    out = {
      title: 'Something went wrong',
      sub: '',
      body: h('div', { class: 'card' },
        h('div', { class: 'strong' }, 'This screen failed to render'),
        h('div', { class: 'small muted', style: { marginTop: '6px' } }, String(err.message || err)),
        h('button', { class: 'btn primary', style: { marginTop: '12px' }, onClick: () => location.reload() }, 'Reload app')),
    };
  }

  setTopbar(out);
  clear(screen);
  if (state.offline && getEndpoint()) screen.appendChild(offlineBanner());
  screen.appendChild(out.body);

  document.getElementById('tabbar').style.display = '';
  screen.classList.remove('no-tabbar');
  buildTabbar();
  updatePendingBar();
  requestAnimationFrame(() => window.scrollTo(0, current === parseHash() ? y : 0));
}

window.addEventListener('scroll', () => {
  document.getElementById('topbar')?.classList.toggle('scrolled', window.scrollY > 4);
}, { passive: true });

function offlineBanner() {
  return h('div', { class: 'banner warn' },
    h('span', { html: icon('wifiOff') }),
    h('div', { class: 'grow' },
      h('div', {}, 'Showing cached data'),
      h('div', { class: 'tiny' }, state.error || 'Could not reach Google Sheets. Changes are disabled until you reconnect.')),
    h('button', { class: 'btn sm', onClick: () => doSync(true) }, 'Retry')
  );
}

async function doSync(loud = false) {
  if (!getEndpoint()) { renderOnboarding(); return; }
  if (hasPending()) { await doPush(loud); return; }
  try {
    await sync();
    lastSyncAt = Date.now();
    if (loud) toast('Up to date', 'ok');
    renderApp();
  } catch (err) {
    if (loud) toast(err.message || 'Sync failed', 'err');
    else renderApp();
  }
}

/* -------------------------------------------------------------------------- */
function renderOnboarding() {
  const screen = document.getElementById('screen');
  const bar = document.getElementById('topbar');
  const tabbar = document.getElementById('tabbar');
  tabbar.style.display = 'none';
  screen.classList.add('no-tabbar');
  pendingBar.style.display = 'none';
  document.body.classList.remove('has-pending');

  clear(bar);
  bar.appendChild(h('div', { class: 'topbar-row' },
    h('h1', {}, 'Department Timetable'),
    h('div', { class: 'topbar-actions' })
  ));

  const step = (n, title, text) => h('div', { class: 'row', style: { gap: '11px', alignItems: 'flex-start', padding: '9px 0' } },
    h('span', {
      style: {
        width: '26px', height: '26px', borderRadius: '50%', background: 'var(--brand-soft)',
        color: 'var(--brand)', display: 'grid', placeItems: 'center', fontWeight: '750',
        fontSize: '12px', flex: 'none', marginTop: '1px',
      },
    }, String(n)),
    h('div', {},
      h('div', { class: 'strong small' }, title),
      h('div', { class: 'small muted' }, text))
  );

  clear(screen);
  screen.appendChild(h('div', { class: 'hero', style: { marginTop: '4px' } },
    h('div', { class: 'day', style: { fontSize: '25px' } }, 'Connect your sheet'),
    h('div', { class: 'date' }, 'This app is a front-end for a Google Sheet.'),
    h('div', { class: 'now' },
      h('span', { class: 'dot', style: { background: '#fdb022', width: '10px', height: '10px' } }),
      h('div', { class: 'grow' },
        h('div', { class: 'label' }, 'Not connected'),
        h('div', { class: 'what' }, 'No backend is linked yet'),
        h('div', { class: 'when' }, 'Setup takes about five minutes')))));

  screen.appendChild(h('div', { class: 'card', style: { marginTop: '12px' } },
    h('div', { class: 'section-title', style: { marginTop: 0 } }, 'Quick start'),
    step(1, 'Open your Google Sheet', 'Extensions → Apps Script, paste the Code.gs from this project.'),
    step(2, 'Run setupDatabase()', 'Creates every worksheet with the correct headers.'),
    step(3, 'Deploy → New deployment → Web app', 'Execute as: Me. Who has access: Anyone.'),
    step(4, 'Paste the /exec URL below', 'You can change it any time in Settings → Connection.')
  ));

  screen.appendChild(h('div', { class: 'row', style: { gap: '8px', marginTop: '14px' } },
    h('button', { class: 'btn primary grow', onClick: () => openConnection({ onDone: () => boot() }) }, 'Connect Sheet'),
    h('button', {
      class: 'btn grow', onClick: () => window.open(deploymentUrl(), '_blank', 'noopener'),
    }, 'Deployment guide')
  ));

  screen.appendChild(h('p', { class: 'tiny muted center', style: { marginTop: '18px' } },
    'Everything is stored in your own Google Sheet. No third-party server is used.'));
}

function deploymentUrl() {
  const host = location.hostname;
  const seg = location.pathname.split('/').filter(Boolean)[0];
  if (/github\.io$/.test(host) && seg) return `https://github.com/${host.replace('.github.io', '')}/${seg}/blob/main/DEPLOYMENT.md`;
  return 'https://github.com/Johnmerston/TIMETABLE/blob/main/DEPLOYMENT.md';
}

/* -------------------------------------------------------------------------- */
async function boot() {
  if (new URLSearchParams(location.search).has('mock')) {
    await import('./mock.js');
    if (!localStorage.getItem('tt.endpoint')) localStorage.setItem('tt.endpoint', 'mock://local');
  }
  booted = true;
  if (!getEndpoint()) { booted = false; renderOnboarding(); return; }

  const hadCache = readCache();
  if (hadCache) {
    // Cached data is the last state we saw on the sheet; queued local edits
    // were replayed on top of it by readCache().
    if (hasPending()) state.offline = !navigator.onLine;
    renderApp();
  } else {
    const screen = document.getElementById('screen');
    clear(screen);
    screen.appendChild(h('div', { class: 'card', style: { marginTop: '20px' } },
      h('div', { class: 'row', style: { gap: '10px' } },
        h('span', { class: 'spinner', style: { color: 'var(--brand)' } }),
        h('div', { class: 'strong small' }, 'Loading your timetable…'))));
  }

  // Register the service worker for the home-screen experience.
  if ('serviceWorker' in navigator && !/^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname)) {
    navigator.serviceWorker.register('sw.js').catch(() => { /* offline shell optional */ });
  }

  if (hasPending()) {
    // Never pull over unpushed edits. If there is no cache at all, fetch once
    // and replay the queue on top.
    if (!hadCache) {
      try { await sync({ allowPending: true, silent: true }); lastSyncAt = Date.now(); } catch { /* keep working offline */ }
    }
    renderApp();
    return;
  }

  try {
    await sync({ silent: hadCache });
    lastSyncAt = Date.now();
    renderApp();
  } catch (err) {
    if (!hadCache) renderBootError(err);
    else renderApp();
  }
}

function renderBootError(err) {
  const screen = document.getElementById('screen');
  const bar = document.getElementById('topbar');
  document.getElementById('tabbar').style.display = 'none';
  screen.classList.add('no-tabbar');
  pendingBar.style.display = 'none';
  document.body.classList.remove('has-pending');
  clear(bar);
  bar.appendChild(h('div', { class: 'topbar-row' }, h('h1', {}, 'Connection problem')));

  clear(screen);
  screen.appendChild(h('div', { class: 'hero', style: { background: 'linear-gradient(135deg,#b42318,#d92d20)' } },
    h('div', { class: 'day', style: { fontSize: '24px' } }, 'Cannot reach the sheet'),
    h('div', { class: 'date', style: { marginTop: '6px', opacity: '.92' } }, err.message || 'Unknown error')));

  screen.appendChild(h('div', { class: 'card', style: { marginTop: '12px' } },
    h('div', { class: 'small', style: { lineHeight: '1.6' } },
      h('b', {}, 'Checklist'), h('br'),
      '· The Web App is deployed as “Anyone” access', h('br'),
      '· The URL ends with /exec', h('br'),
      '· The deployment is the latest version', h('br'),
      '· You are online'),
    h('div', { class: 'row', style: { gap: '8px', marginTop: '13px' } },
      h('button', { class: 'btn primary grow', onClick: () => doSync(true).then(() => boot()) }, 'Retry'),
      h('button', { class: 'btn grow', onClick: () => openConnection({ onDone: () => boot() }) }, 'Change URL'))
  ));
}

/* -------------------------------------------------------------------------- */
function tick() {
  if (document.hidden) return;
  if (!getEndpoint() || !state.loaded) return;
  if (hasPending()) return;               // never pull over local edits
  if (Date.now() - lastSyncAt < 60000) return;
  if (hasOpenSheet()) return;
  lastSyncAt = Date.now();
  sync({ silent: true }).then(() => renderApp()).catch(() => {});
}

document.addEventListener('visibilitychange', () => { if (!document.hidden) tick(); });
window.addEventListener('focus', tick);
window.addEventListener('online', () => { toast('Back online', 'ok'); doSync(false); });
window.addEventListener('offline', () => toast('You are offline — changes stay on this device until you push', 'err'));

window.addEventListener('beforeunload', (e) => {
  if (hasPending()) {
    e.preventDefault();
    e.returnValue = 'You have changes that have not been pushed to the sheet.';
    return e.returnValue;
  }
});

subscribe(() => {
  // Data changes from dialogs: refresh the active screen unless a sheet is open.
  updatePendingBar();
  if (!hasOpenSheet()) renderApp();
});

/* Busy indicator ----------------------------------------------------------- */
const busyBar = h('div', {
  style: {
    position: 'fixed', top: '0', left: '0', height: '2px', background: 'var(--brand)',
    width: '0%', zIndex: '999', transition: 'width .3s, opacity .3s', opacity: '0',
  },
});
document.body.appendChild(busyBar);
onBusy((busy) => {
  if (busy) {
    busyBar.style.opacity = '1';
    busyBar.style.width = '70%';
  } else {
    busyBar.style.width = '100%';
    setTimeout(() => { busyBar.style.opacity = '0'; busyBar.style.width = '0%'; }, 350);
  }
});

/* Boot --------------------------------------------------------------------- */
current = parseHash();
buildTabbar();
boot();
