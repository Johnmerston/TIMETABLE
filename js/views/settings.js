import {
  h, frag, icon, toast, emptyState, openSheet, confirmDialog, field, inputEl,
  selectEl, download, copyText, alpha, fmtHours,
} from '../ui.js';
import {
  state, saveSettings, saveRows, deleteRows, activeFaculty, activeSubjects,
  faculty, subject, unit, facultyColor, subjectColor, facultyName, subjectName,
  period, clearCache, sync, isConfigured, hasPending, pendingCount, pushPending, discardPending,
} from '../store.js';
import { call, getEndpoint, looksLikeSheetUrl } from '../api.js';
import {
  openFacultyForm, openSubjectForm, openUnitForm, openPeriodForm, openScheduleSettings,
  openConnection, openHoliday, openExtraClass,
} from '../dialogs.js';
import { fmtDateMed, fmtRange, fmtTime, todayKey, parseHM, DAY_NAMES } from '../time.js';
import { buildSlots } from '../time.js';

const VERSION = '1.2.0';

export function render({ onNavigate } = {}) {
  const body = h('div', {});
  const rerender = () => onNavigate?.('settings', { force: true });

  body.appendChild(connectionCard(rerender));

  /* Schedule ------------------------------------------------------------- */
  body.appendChild(h('div', { class: 'section-title' }, 'Configuration'));
  const s = state.settings;
  const slots = buildSlots(s);
  const sched = h('div', { class: 'list' },
    item('clock', 'Working schedule',
      `${s.dayStart} – ${s.dayEnd} · lunch ${s.lunchStart}–${s.lunchEnd}`,
      () => openScheduleSettings({ onSaved: rerender }),
      `${slots.length} periods`),
    item('calendar', 'Academic period',
      period() ? `${period().label} · midsem ${fmtDateMed(period().midsem)}` : 'Not configured',
      () => openPeriodForm({ onSaved: rerender }),
      period() ? 'Set' : 'Required'),
    item('sun', 'Colour mode',
      'Faculty or subject colours across the app',
      () => openColorModeSheet(rerender),
      s.colorMode === 'subject' ? 'Subject' : 'Faculty')
  );
  body.appendChild(sched);

  /* Faculty --------------------------------------------------------------- */
  const facs = [...state.data.Faculty].sort((a, b) => String(a.name).localeCompare(String(b.name)));
  body.appendChild(h('div', { class: 'section-title' },
    h('span', {}, `Faculty · ${facs.filter((f) => f.active !== false).length}`),
    h('button', { class: 'link', onClick: () => openFacultyForm({ onSaved: rerender }) }, '+ Add')));

  if (!facs.length) {
    body.appendChild(h('div', { class: 'card' }, emptyState('users', 'No faculty yet', 'Add the teaching staff of your department.',
      h('button', { class: 'btn primary', onClick: () => openFacultyForm({ onSaved: rerender }) }, 'Add faculty'))));
  } else {
    const list = h('div', { class: 'list' });
    facs.forEach((f) => {
      const c = f.color || '#94a3b8';
      list.appendChild(h('button', { class: 'list-item', onClick: () => openFacultyForm({ id: f.id, onSaved: rerender }) },
        h('span', { class: 'avatar', style: { width: '33px', height: '33px', borderRadius: '10px', background: c, color: f.color ? '#fff' : 'var(--ink-2)', display: 'grid', placeItems: 'center', fontWeight: '750', fontSize: '12px', flex: 'none' } },
          initials(f.name)),
        h('div', { class: 'grow' },
          h('div', { class: 't' }, f.name, f.active === false ? h('span', { class: 'chip', style: { marginLeft: '6px' } }, 'inactive') : null),
          h('div', { class: 'd' }, f.maxWeeklyHours ? `Max ${f.maxWeeklyHours} h/week` : `${state.data.Units.filter((u) => u.facultyId === f.id).length} units`)),
        h('span', { class: 'chev' }, h('span', { html: icon('chevronRight') }))
      ));
    });
    body.appendChild(list);
  }

  /* Subjects & units ------------------------------------------------------ */
  const subjects = [...state.data.Subjects].sort((a, b) => String(a.name).localeCompare(String(b.name)));
  body.appendChild(h('div', { class: 'section-title' },
    h('span', {}, `Subjects · ${subjects.length}`),
    h('button', { class: 'link', onClick: () => openSubjectForm({ onSaved: rerender }) }, '+ Add')));

  if (!subjects.length) {
    body.appendChild(h('div', { class: 'card' }, emptyState('book', 'No subjects yet', 'Add subjects, then add their units.',
      h('button', { class: 'btn primary', onClick: () => openSubjectForm({ onSaved: rerender }) }, 'Add subject'))));
  } else {
    const list = h('div', { class: 'list' });
    subjects.forEach((sub) => {
      const c = sub.color || '#94a3b8';
      const units = state.data.Units.filter((u) => u.subjectId === sub.id && !u.parentUnitId);
      const subUnits = state.data.Units.filter((u) => u.subjectId === sub.id && u.parentUnitId);
      list.appendChild(h('button', { class: 'list-item', onClick: () => openSubjectSheet(sub.id, rerender) },
        h('span', { class: 'dot', style: { background: c, width: '12px', height: '12px' } }),
        h('div', { class: 'grow' },
          h('div', { class: 't' }, sub.name, h('span', { class: 'd', style: { marginLeft: '6px' } }, sub.code || '')),
          h('div', { class: 'd' }, units.length
            ? `${units.length} unit${units.length > 1 ? 's' : ''}${subUnits.length ? ` · ${subUnits.length} sub-units` : ''} · ${units.map((u) => u.name).join(', ').slice(0, 40)}`
            : 'No units yet')),
        h('span', { class: 'chev' }, h('span', { html: icon('chevronRight') }))
      ));
    });
    body.appendChild(list);
  }

  /* Holidays -------------------------------------------------------------- */
  const hols = [...state.data.Holidays].sort((a, b) => (a.dateStart < b.dateStart ? 1 : -1));
  body.appendChild(h('div', { class: 'section-title' },
    h('span', {}, `Holidays & events · ${hols.length}`),
    h('button', { class: 'link', onClick: () => openHoliday({ date: todayKey(), onSaved: rerender }) }, '+ Add')));

  if (!hols.length) {
    body.appendChild(h('div', { class: 'card' }, h('div', { class: 'small muted' },
      'No holidays marked. Vacation days still count as scheduled hours until you mark them here.')));
  } else {
    const list = h('div', { class: 'list' });
    hols.slice(0, 12).forEach((hol) => {
      const sameDay = hol.dateStart === hol.dateEnd;
      list.appendChild(h('button', { class: 'list-item', onClick: () => openHoliday({ date: hol.dateStart, onSaved: rerender }) },
        h('span', { class: 'ico', style: { background: 'var(--warn-soft)', color: 'var(--warn)' } }, h('span', { html: icon('flag') })),
        h('div', { class: 'grow' },
          h('div', { class: 't' }, hol.label || hol.type),
          h('div', { class: 'd' }, sameDay ? fmtDateMed(hol.dateStart) : `${fmtDateMed(hol.dateStart)} → ${fmtDateMed(hol.dateEnd)}`)),
        h('span', { class: 'chip warn' }, hol.type)
      ));
    });
    body.appendChild(list);
  }

  /* Extra classes --------------------------------------------------------- */
  const extras = [...state.data.Extra_Classes].sort((a, b) => (a.date < b.date ? 1 : -1)).slice(0, 8);
  body.appendChild(h('div', { class: 'section-title' },
    h('span', {}, 'Extra classes'),
    h('button', { class: 'link', onClick: () => openExtraClass({ date: todayKey(), onSaved: rerender }) }, '+ Add')));
  if (!extras.length) {
    body.appendChild(h('div', { class: 'card' }, h('div', { class: 'small muted' }, 'No extra classes recorded. Use this for classes outside regular hours.')));
  } else {
    const list = h('div', { class: 'list' });
    extras.forEach((ex) => {
      list.appendChild(h('button', { class: 'list-item', onClick: () => openExtraActions(ex, rerender) },
        h('span', { class: 'ico' }, h('span', { html: icon('clock') })),
        h('div', { class: 'grow' },
          h('div', { class: 't' }, subjectName(ex.subjectId)),
          h('div', { class: 'd' }, `${fmtDateMed(ex.date)} · ${fmtRange(toMin(ex.start), toMin(ex.end))} · ${facultyName(ex.facultyId)}`)),
        h('span', { class: 'chip brand' }, `${fmtHours(ex.hours)} h`)
      ));
    });
    body.appendChild(list);
  }

  /* Behaviour ------------------------------------------------------------- */
  body.appendChild(h('div', { class: 'section-title' }, 'Behaviour'));
  const beh = h('div', { class: 'card' });

  beh.appendChild(switchRow('Use 12-hour clock', 'Show times as 9:00 AM instead of 09:00',
    state.settings.use12Hour !== false,
    async (v) => { await saveSettings({ use12Hour: v }); rerender(); }));

  const modeSel = selectEl([
    { value: 'conducted', label: 'Assume conducted' },
    { value: 'missed', label: 'Count as missed' },
  ], state.settings.unrecordedMode || 'conducted');
  modeSel.addEventListener('change', async () => {
    try { await saveSettings({ unrecordedMode: modeSel.value }); toast('Updated', 'ok'); rerender(); }
    catch (e) { toast(e.message, 'err'); }
  });
  beh.appendChild(h('div', { style: { paddingTop: '10px' } },
    field('Past classes with no record', modeSel,
      '“Assume conducted” keeps trackers realistic unless you cancel a class. Choose “Count as missed” to treat every unrecorded past class as missed.'),
    h('div', { class: 'tiny muted', style: { marginTop: '-6px' } }, 'This changes computed statistics, not stored data.')
  ));

  body.appendChild(beh);

  /* Data ------------------------------------------------------------------ */
  const queued = pendingCount();
  body.appendChild(h('div', { class: 'section-title' }, 'Data'));
  body.appendChild(h('div', { class: 'list' },
    queued ? item('upload', 'Push queued changes', 'Send every local change to the sheet in one request', async () => {
      try {
        const res = await pushPending();
        toast(`${res.pushed} change${res.pushed === 1 ? '' : 's'} pushed`, 'ok');
        rerender();
      } catch (e) { toast(e.message, 'err'); }
    }, `${queued} waiting`) : null,
    queued ? item('trash', 'Discard queued changes', 'Reload the last state saved to the sheet', async () => {
      const ok = await confirmDialog({
        title: 'Discard local changes?',
        message: `${queued} change(s) have not reached the sheet. They will be lost.`,
        confirmText: 'Discard',
        danger: true,
      });
      if (!ok) return;
      discardPending();
      toast('Local changes discarded', 'ok');
      rerender();
    }) : null,
    item('download', 'Export backup', 'Download all sheets as JSON', () => exportBackup()),
    item('upload', 'Restore backup', 'Replace the sheet contents from a JSON file', () => restoreBackup(rerender)),
    item('link', 'Open Google Sheet', sheetLink() ? shortUrl(sheetLink()) : 'Set spreadsheet link', () => {
      if (sheetLink()) window.open(sheetLink(), '_blank', 'noopener');
      else openSheetLink(rerender);
    }, ''),
    item('refresh', 'Reload from server', 'Force a fresh download of all data', async () => {
      if (hasPending()) return toast('Push or discard queued changes first', 'err');
      try { await sync(); toast('Reloaded', 'ok'); rerender(); } catch (e) { toast(e.message, 'err'); }
    }),
    item('trash', 'Clear local cache', 'Does not delete anything from Google Sheets', async () => {
      if (!(await confirmDialog({ title: 'Clear cached data?', message: 'The app will download fresh data on the next load.', confirmText: 'Clear' }))) return;
      clearCache(); toast('Cache cleared', 'ok'); rerender();
    })
  ));

  /* About ----------------------------------------------------------------- */
  const backend = state.backendVersion;
  const outdated = backend && compareVersions(backend, '1.1.0') < 0;
  body.appendChild(h('div', { class: 'section-title' }, 'About'));
  body.appendChild(h('div', { class: 'card' },
    outdated ? h('div', { class: 'banner warn', style: { marginBottom: '12px' } },
      h('span', { html: icon('alert') }),
      h('div', { class: 'grow' },
        `Apps Script v${backend} is deployed. Paste the new Code.gs and redeploy (Manage deployments → New version) to make Push send everything in one request.`)) : null,
    h('div', { class: 'kv' }, h('span', { class: 'k' }, 'Version'), h('span', { class: 'v' }, VERSION)),
    h('div', { class: 'kv' }, h('span', { class: 'k' }, 'Backend'), h('span', { class: 'v truncate', style: { maxWidth: '62%' } },
      !getEndpoint() ? 'Not connected' : (backend ? `Apps Script v${backend}` : 'Apps Script connected'))),
    h('div', { class: 'kv' }, h('span', { class: 'k' }, 'Last sync'), h('span', { class: 'v' }, state.cacheAt ? new Date(state.cacheAt).toLocaleString() : '—')),
    h('div', { class: 'kv' }, h('span', { class: 'k' }, 'Queued locally'), h('span', { class: 'v' }, `${pendingCount()} change${pendingCount() === 1 ? '' : 's'}`)),
    h('div', { class: 'kv' }, h('span', { class: 'k' }, 'Offline'), h('span', { class: 'v' }, state.offline ? 'Yes (cached data)' : 'No')),
    h('div', { class: 'tiny muted', style: { marginTop: '10px' } },
      'Data lives in your Google Sheet. This app stores the Web App URL, a read cache and your pending edits on this device.')
  ));

  return { title: 'Settings', sub: 'Configuration & data', body };
}

function compareVersions(a, b) {
  const pa = String(a).split('.').map(Number);
  const pb = String(b).split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d) return d;
  }
  return 0;
}

/* -------------------------------------------------------------------------- */
function connectionCard(rerender) {
  const ep = getEndpoint();
  const statusChip = ep
    ? h('span', { class: `chip ${state.offline ? 'warn' : 'ok'}` }, state.offline ? 'Offline' : 'Connected')
    : h('span', { class: 'chip danger' }, 'Not connected');

  return h('div', { class: 'card', style: { padding: '13px' } },
    h('div', { class: 'row', style: { gap: '10px' } },
      h('span', { class: 'ico', style: { width: '36px', height: '36px', borderRadius: '11px', background: 'var(--brand-soft)', color: 'var(--brand)', display: 'grid', placeItems: 'center', flex: 'none' } },
        h('span', { html: icon('cloud') })),
      h('div', { class: 'grow', style: { minWidth: 0 } },
        h('div', { class: 'strong small' }, 'Google Sheet connection'),
        h('div', { class: 'tiny muted truncate' }, ep ? shortUrl(ep) : 'Paste your Apps Script Web App URL')),
      statusChip
    ),
    h('div', { class: 'row', style: { gap: '7px', marginTop: '11px' } },
      h('button', { class: 'btn sm primary', onClick: () => openConnection({ onDone: rerender }) }, ep ? 'Change' : 'Connect'),
      h('button', {
        class: 'btn sm', onClick: async () => {
          try { await sync(); toast('Synced', 'ok'); rerender(); } catch (e) { toast(e.message, 'err'); }
        }
      }, 'Sync now')
    )
  );
}

function item(iconName, title, desc, onClick, right = '') {
  return h('button', { class: 'list-item', onClick },
    h('span', { class: 'ico' }, h('span', { html: icon(iconName) })),
    h('div', { class: 'grow' }, h('div', { class: 't' }, title), desc ? h('div', { class: 'd' }, desc) : null),
    right ? h('span', { class: 'muted tiny', style: { textAlign: 'right' } }, right) : null,
    h('span', { class: 'chev' }, h('span', { html: icon('chevronRight') }))
  );
}

function switchRow(title, desc, checked, onChange) {
  const cb = h('input', { type: 'checkbox' });
  cb.checked = !!checked;
  cb.addEventListener('change', () => onChange(cb.checked));
  return h('div', { class: 'switch' },
    h('div', { class: 'grow' }, h('div', { class: 't' }, title), h('div', { class: 'd' }, desc)),
    h('label', { class: 'toggle' }, cb, h('span', {}))
  );
}

function initials(name) {
  return String(name || '?').trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
}

function shortUrl(u) {
  return String(u).replace(/^https:\/\//, '').replace(/\/$/, '').slice(0, 52);
}

function toMin(v) { const [a, b] = String(v || '0:0').split(':').map(Number); return (a || 0) * 60 + (b || 0); }

/* -------------------------------------------------------------------------- */
function openColorModeSheet(rerender) {
  const handle = openSheet({
    title: 'Colour mode',
    center: true,
    body: h('div', { class: 'list', style: { border: '0' } },
      h('button', { class: 'list-item', onClick: async () => { await saveSettings({ colorMode: 'faculty' }); handle.close(); rerender(); } },
        h('span', { class: 'ico', style: { background: 'var(--brand-soft)', color: 'var(--brand)' } }, h('span', { html: icon('users') })),
        h('div', { class: 'grow' }, h('div', { class: 't' }, 'Faculty colours'), h('div', { class: 'd' }, 'Cards coloured by who teaches')),
        state.settings.colorMode !== 'subject' ? h('span', { class: 'chip brand' }, 'Active') : null),
      h('button', { class: 'list-item', onClick: async () => { await saveSettings({ colorMode: 'subject' }); handle.close(); rerender(); } },
        h('span', { class: 'ico', style: { background: 'var(--brand-soft)', color: 'var(--brand)' } }, h('span', { html: icon('book') })),
        h('div', { class: 'grow' }, h('div', { class: 't' }, 'Subject colours'), h('div', { class: 'd' }, 'Cards coloured by subject')),
        state.settings.colorMode === 'subject' ? h('span', { class: 'chip brand' }, 'Active') : null)
    ),
  });
}

function openSubjectSheet(subjectId, rerender) {
  const s = subject(subjectId);
  if (!s) return;
  const units = state.data.Units.filter((u) => u.subjectId === subjectId && !u.parentUnitId)
    .sort((a, b) => (Number(a.sort) || 99) - (Number(b.sort) || 99) || String(a.name).localeCompare(String(b.name)));
  const subCount = state.data.Units.filter((u) => u.subjectId === subjectId && u.parentUnitId).length;

  const itemRow = (u, indent = false, addHint = false) => h('button', {
    class: 'list-item',
    style: indent ? { paddingLeft: '30px', background: 'color-mix(in srgb, var(--bg-sunken) 45%, transparent)' } : {},
    onClick: () => { handle.close(); openUnitForm({ id: u.id, onSaved: rerender }); },
  },
    h('span', { class: 'dot', style: { background: facultyColor(u.facultyId), width: '11px', height: '11px' } }),
    h('div', { class: 'grow' },
      h('div', { class: 't', style: indent ? { fontSize: '13px' } : {} }, u.name),
      h('div', { class: 'd' }, facultyName(u.facultyId))),
    h('span', { class: 'chev' }, h('span', { html: icon('chevronRight') }))
  );

  const list = h('div', { class: 'list' });
  units.forEach((u) => {
    list.appendChild(itemRow(u));
    const children = state.data.Units.filter((x) => String(x.parentUnitId) === String(u.id));
    children.forEach((su) => list.appendChild(itemRow(su, true)));
    list.appendChild(h('button', {
      class: 'list-item',
      style: { paddingLeft: '30px', background: 'transparent' },
      onClick: () => { handle.close(); openUnitForm({ subjectId, parentUnitId: u.id, onSaved: rerender }); },
    },
      h('span', { class: 'small muted', style: { width: '11px', textAlign: 'center' } }, '+'),
      h('div', { class: 'grow' }, h('div', { class: 'd' }, `Add sub-unit under ${u.name}`))
    ));
  });
  if (!units.length) list.appendChild(h('div', { class: 'list-item' }, h('div', { class: 'grow small muted' }, 'No units added yet')));

  const handle = openSheet({
    title: s.name,
    body: frag(
      h('div', { class: 'row', style: { gap: '8px', marginBottom: '12px' } },
        h('span', { class: 'dot', style: { background: s.color } }),
        h('div', { class: 'grow small muted' }, s.code || 'No code', ' · ', `${units.length} units`, subCount ? ` · ${subCount} sub-units` : ''),
        h('button', { class: 'btn sm', onClick: () => { handle.close(); openSubjectForm({ id: s.id, onSaved: rerender }); } }, 'Edit subject')
      ),
      h('div', { class: 'section-title', style: { marginTop: 0 } }, 'Units'),
      list
    ),
    foot: frag(h('button', { class: 'btn primary', onClick: () => { handle.close(); openUnitForm({ subjectId, onSaved: rerender }); } }, 'Add unit')),
  });
}

function openExtraActions(ex, rerender) {
  openSheet({
    title: subjectName(ex.subjectId),
    body: h('div', { class: 'stack', style: { gap: '10px' } },
      h('div', { class: 'card' },
        h('div', { class: 'kv' }, h('span', { class: 'k' }, 'Date'), h('span', { class: 'v' }, fmtDateMed(ex.date))),
        h('div', { class: 'kv' }, h('span', { class: 'k' }, 'Time'), h('span', { class: 'v' }, fmtRange(toMin(ex.start), toMin(ex.end)))),
        h('div', { class: 'kv' }, h('span', { class: 'k' }, 'Faculty'), h('span', { class: 'v' }, facultyName(ex.facultyId))),
        h('div', { class: 'kv' }, h('span', { class: 'k' }, 'Unit'), h('span', { class: 'v' }, unit(ex.unitId)?.name || '—'))),
      h('button', {
        class: 'btn danger solid block', onClick: async () => {
          if (!(await confirmDialog({ title: 'Delete extra class?', message: 'Its hours will be removed from trackers.', confirmText: 'Delete', danger: true }))) return;
          deleteRows('Extra_Classes', [ex.id]).then(() => { toast('Deleted', 'ok'); rerender(); }).catch((e) => toast(e.message, 'err'));
        },
      }, 'Delete extra class')
    ),
  });
}

/* -------------------------------------------------------------------------- */
function exportBackup() {
  const payload = {
    app: 'department-timetable',
    version: VERSION,
    exportedAt: new Date().toISOString(),
    data: state.data,
  };
  download(`timetable-backup-${todayKey()}.json`, JSON.stringify(payload, null, 2));
  toast('Backup downloaded', 'ok');
}

function restoreBackup(rerender) {
  if (hasPending()) {
    toast('Push or discard queued changes before restoring a backup', 'err');
    return;
  }
  const input = h('input', { type: 'file', accept: '.json,application/json', style: { display: 'none' } });
  document.body.appendChild(input);
  input.addEventListener('change', async () => {
    const file = input.files?.[0];
    input.remove();
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const data = parsed.data || parsed;
      if (!data || !data.Faculty) throw new Error('Not a valid backup file');
      const ok = await confirmDialog({
        title: 'Restore this backup?',
        message: 'All current records in the Google Sheet will be replaced by the backup. Faculty, subjects, units, timetable and history are all overwritten.',
        confirmText: 'Replace everything',
        danger: true,
      });
      if (!ok) return;
      toast('Restoring…');
      const res = await call('replaceAll', { data });
      if (res?.data) {
        const { applyData } = await import('../store.js');
        applyData(res.data);
      } else await sync();
      toast('Backup restored', 'ok');
      rerender();
    } catch (e) {
      toast(e.message || 'Could not restore backup', 'err');
    }
  });
  input.click();
}

function sheetLink() { return localStorage.getItem('tt.sheetUrl') || ''; }

function openSheetLink(rerender) {
  const inp = inputEl({ value: sheetLink(), placeholder: 'https://docs.google.com/spreadsheets/d/…' });
  const handle = openSheet({
    title: 'Spreadsheet link',
    body: frag(
      h('p', { class: 'small muted', style: { marginBottom: '12px' } }, 'Optional. Stored only on this device so you can open the sheet quickly.'),
      field('Google Sheet URL', inp),
      sheetLink() ? h('button', { class: 'btn sm', onClick: () => { localStorage.removeItem('tt.sheetUrl'); toast('Link removed', 'ok'); handle.close(); rerender(); } }, 'Remove link') : null
    ),
    foot: frag(
      h('button', { class: 'btn', onClick: () => handle.close() }, 'Cancel'),
      h('button', {
        class: 'btn primary', onClick: () => {
          const v = inp.value.trim();
          if (v && !looksLikeSheetUrl(v)) return toast('That does not look like a Google Sheets URL', 'err');
          if (v) localStorage.setItem('tt.sheetUrl', v); else localStorage.removeItem('tt.sheetUrl');
          handle.close(); rerender();
        }
      }, 'Save')
    ),
  });
}

/* Re-export helper used by the sheet-link list item */
export function openSpreadsheet() {
  const url = sheetLink();
  if (url) window.open(url, '_blank', 'noopener');
}
