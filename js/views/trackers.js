import {
  h, frag, icon, emptyState, fmtHours, statBox, openSheet, toast, alpha, inkOn, confirmDialog,
} from '../ui.js';
import {
  state, activeFaculty, activeSubjects, faculty, subject, unit, facultyColor,
  subjectColor, facultyName, subjectName, period,
} from '../store.js';
import { computeStats, facultyTotals, subjectTotals, unitTotals } from '../stats.js';
import { fmtDateMed, todayKey, parseKey, MONTHS } from '../time.js';
import { openPeriodForm, openSubstitution } from '../dialogs.js';

let tab = 'faculty';
let periodKey = 'all';
const expanded = new Set();

const PERIOD_LABELS = { all: 'Overall', before: 'Before midsem', after: 'After midsem' };

export function setTab(t) { tab = t; }

export function render({ onNavigate } = {}) {
  const stats = computeStats();
  const p = period();
  const body = h('div', {});

  body.appendChild(h('div', { class: 'segmented', style: { marginBottom: '9px' } },
    ...[['faculty', 'Faculty'], ['subjects', 'Subjects'], ['units', 'Units'], ['ledger', 'Ledger']].map(([k, label]) =>
      h('button', { class: tab === k ? 'on' : '', onClick: () => { tab = k; onNavigate?.('trackers', { force: true }); } }, label))
  ));

  body.appendChild(h('div', { class: 'pill-tabs', style: { marginBottom: '10px' } },
    ...['all', 'before', 'after'].map((k) =>
      h('button', { class: periodKey === k ? 'on' : '', onClick: () => { periodKey = k; onNavigate?.('trackers', { force: true }); } }, PERIOD_LABELS[k]))
  ));

  if (!p) {
    body.appendChild(h('div', { class: 'banner warn' },
      h('span', { html: icon('alert') }),
      h('div', { class: 'grow' }, 'Set the academic period to get accurate before/after midsem statistics.'),
      h('button', { class: 'btn sm', onClick: () => openPeriodForm({ onSaved: () => onNavigate?.('trackers', { force: true }) }) }, 'Set')
    ));
  } else {
    body.appendChild(rangeBanner(stats, onNavigate));
  }

  if (!state.data.Faculty.length) {
    body.appendChild(h('div', { class: 'card' },
      emptyState('chart', 'No data yet', 'Add faculty and build a timetable to see trackers.',
        h('button', { class: 'btn primary', onClick: () => onNavigate?.('settings') }, 'Open settings'))));
    return { title: 'Trackers', sub: 'Workload & missed hours', body };
  }

  const full = computeStats({ includeFuture: true });
  const totals = sumBuckets(stats);
  body.appendChild(h('div', { class: 'stat-hero', style: { marginBottom: '12px' } },
    statBox('Scheduled', fmtHours(totals.scheduled), 'h'),
    statBox('Taught', fmtHours(totals.taught), 'h'),
    statBox('Missed', fmtHours(totals.missed), 'h')
  ));

  if (tab === 'faculty') body.appendChild(facultyList(stats, full, onNavigate));
  else if (tab === 'subjects') body.appendChild(subjectList(stats, full, onNavigate));
  else if (tab === 'units') body.appendChild(unitList(stats, full, onNavigate));
  else body.appendChild(ledger(stats, onNavigate));

  return { title: 'Trackers', sub: `${PERIOD_LABELS[periodKey]} · ${stats.range.teachingDays} teaching days`, body };
}

/* -------------------------------------------------------------------------- */
function sumBuckets(stats) {
  let scheduled = 0; let taught = 0; let missed = 0; let extra = 0; let subOut = 0;
  stats.faculty.forEach((e) => {
    const b = e[periodKey];
    scheduled += b.scheduled;
    taught += b.own + b.subIn + b.extra;
    missed += b.missed;
    extra += b.extra;
    subOut += b.subOut;
  });
  return { scheduled, taught, missed, extra, subOut };
}

function rangeBanner(stats, onNavigate) {
  const p = period();
  const midsem = p?.midsem ? fmtDateMed(p.midsem) : 'not set';
  return h('div', { class: 'card', style: { padding: '10px 12px', marginBottom: '12px' } },
    h('div', { class: 'row', style: { gap: '9px' } },
      h('span', { class: 'ico', style: { width: '30px', height: '30px', borderRadius: '9px', background: 'var(--brand-soft)', color: 'var(--brand)', display: 'grid', placeItems: 'center' } }, h('span', { html: icon('calendar') })),
      h('div', { class: 'grow' },
        h('div', { class: 'small strong' }, p?.label || 'Academic year'),
        h('div', { class: 'tiny muted' }, `${fmtDateMed(stats.range.start)} → ${fmtDateMed(stats.range.end)} · Midsem ${midsem}`)),
      h('button', { class: 'btn sm ghost', onClick: () => openPeriodForm({ onSaved: () => onNavigate?.('trackers', { force: true }) }) }, 'Edit'))
  );
}

/* -------------------------------------------------------------------------- */
function facultyList(stats, full, onNavigate) {
  const wrap = h('div', { class: 'stack', style: { gap: '9px' } });
  const list = [...state.data.Faculty].sort((a, b) => String(a.name).localeCompare(String(b.name)));

  list.forEach((f) => {
    const e = stats.faculty.get(f.id) || { before: zero(), after: zero(), all: zero() };
    const b = e[periodKey] || zero();
    const t = facultyTotals(e);
    const conducted = b.own + b.subIn + b.extra;
    const isOpen = expanded.has(f.id);
    const c = f.color || '#94a3b8';
    const maxH = Number(f.maxWeeklyHours) || 0;

    const head = h('button', { class: 'head', onClick: () => { toggleExpand(f.id); onNavigate?.('trackers', { force: true }); } },
      h('span', { class: 'avatar', style: { background: c, color: inkOn(c) } }, initialsOf(f.name)),
      h('div', { class: 'grow', style: { minWidth: 0 } },
        h('div', { class: 'nm truncate' }, f.name),
        h('div', { class: 'sub2' },
          `${fmtHours(b.scheduled)} h scheduled`,
          b.missed ? ` · ${fmtHours(b.missed)} missed` : '',
          f.active === false ? ' · inactive' : '')),
      h('div', { class: 'num' },
        h('b', {}, fmtHours(conducted)),
        h('span', {}, 'hours taught'))
    );

    const metrics = h('div', { class: 'metrics' },
      meter('Own classes', b.own),
      meter('Substituted in', b.subIn),
      meter('Substituted out', b.subOut),
      meter('Missed', b.missed),
      meter('Extra classes', b.extra),
      meter('Total taught', b.own + b.subIn + b.extra),
      meter('Scheduled', b.scheduled),
      meter('Balance', b.subIn - b.subOut, true)
    );

    const detail = h('div', { class: 'detail' },
      metrics,
      maxH ? h('div', { style: { marginTop: '10px' } },
        h('div', { class: 'row between tiny muted', style: { marginBottom: '4px' } },
          h('span', {}, 'Weekly workload'), h('span', {}, `${fmtHours(weeklyHours(stats, f.id))} / ${maxH} h`)),
        progressBar(weeklyHours(stats, f.id), maxH, maxH ? 'var(--brand)' : 'var(--ok)')) : null,
      (b.subIn || b.subOut) ? h('div', { class: 'small', style: { marginTop: '10px' } },
        b.subIn >= b.subOut
          ? h('span', { class: 'ok-text' }, `Owed ${fmtHours(b.subIn - b.subOut)} h by colleagues`)
          : h('span', { class: 'danger-text' }, `Owes ${fmtHours(b.subOut - b.subIn)} h to colleagues`)
      ) : h('div', { class: 'tiny muted', style: { marginTop: '8px' } }, 'No substitution balance')
    );

    wrap.appendChild(h('div', { class: `card fac-card ${isOpen ? 'open' : ''}` }, head, detail));
  });

  return wrap;
}

function weeklyHours(stats, id) {
  // Average weekly scheduled hours from the template.
  const counts = new Map();
  state.data.Default_Timetable.filter((r) => r.facultyId === id).forEach((r) => counts.set(Number(r.day), (counts.get(Number(r.day)) || 0) + 1));
  const per = stats.hrs || 1;
  let total = 0;
  counts.forEach((n) => { total += n * per; });
  return total;
}

/* -------------------------------------------------------------------------- */
function subjectList(stats, full, onNavigate) {
  const wrap = h('div', { class: 'stack', style: { gap: '9px' } });
  const list = [...state.data.Subjects].sort((a, b) => String(a.name).localeCompare(String(b.name)));

  list.forEach((s) => {
    const e = stats.subjects.get(s.id) || { before: zero(), after: zero(), all: zero() };
    const fe = full.subjects.get(s.id) || { before: zero(), after: zero(), all: zero() };
    const b = e[periodKey] || zero();
    const completed = b.own + b.extra;
    const c = s.color || '#94a3b8';
    const isOpen = expanded.has(s.id);

    const head = h('button', { class: 'head', onClick: () => { toggleExpand(s.id); onNavigate?.('trackers', { force: true }); } },
      h('span', { class: 'avatar', style: { background: alpha(c, .18), color: c, fontWeight: '800', fontSize: s.code ? '9.5px' : '13px', letterSpacing: '-.02em' } }, (s.code || s.name.slice(0, 2)).slice(0, 5).toUpperCase()),
      h('div', { class: 'grow', style: { minWidth: 0 } },
        h('div', { class: 'nm truncate' }, s.name),
        h('div', { class: 'sub2' }, `${fmtHours(b.scheduled)} h scheduled · ${fmtHours(b.missed)} missed`)),
      h('div', { class: 'num' }, h('b', {}, fmtHours(completed)), h('span', {}, 'completed'))
    );

    const units = state.data.Units.filter((u) => u.subjectId === s.id && !u.parentUnitId);
    const unitRows = units.map((u) => {
      const ue = stats.units.get(u.id) || { before: zero(), after: zero(), all: zero() };
      const ub = ue[periodKey] || zero();
      const subs = state.data.Units.filter((x) => String(x.parentUnitId) === String(u.id));
      return h('div', { style: { padding: '6px 0', borderBottom: '1px solid var(--line)' } },
        h('div', { class: 'row between' },
          h('div', { class: 'grow', style: { minWidth: 0 } },
            h('div', { class: 'small truncate' }, u.name),
            h('div', { class: 'tiny muted' }, facultyName(u.facultyId))),
          h('div', { class: 'small mono' }, `${fmtHours(ub.own + ub.extra)} / ${fmtHours(ub.scheduled)} h`)),
        subs.length ? h('div', { style: { marginTop: '3px' } },
          subs.map((su) => {
            const se = stats.subUnits.get(su.id);
            const sh = se ? (periodKey === 'all' ? se.all : se[periodKey]) : null;
            return h('div', { class: 'tiny muted' }, `${su.name}: ${fmtHours((sh?.own || 0) + (sh?.extra || 0))} h`);
          })) : null
      );
    });

    const dist = stats.subjectFaculty
      .filter((r) => r.subjectId === s.id && (periodKey === 'all' ? r.all : r[periodKey]) > 0)
      .map((r) => ({ id: r.facultyId, h: periodKey === 'all' ? r.all : r[periodKey] }))
      .sort((a, b2) => b2.h - a.h);

    const distRows = dist.map((d) => {
      const col = facultyColor(d.id);
      return h('div', { class: 'row between', style: { padding: '5px 0' } },
        h('div', { class: 'row', style: { gap: '7px' } }, h('span', { class: 'dot', style: { background: col } }), h('span', { class: 'small' }, facultyName(d.id))),
        h('span', { class: 'small mono strong' }, `${fmtHours(d.h)} h`)
      );
    });

    const detail = h('div', { class: 'detail' },
      h('div', { class: 'metrics' },
        meter('Scheduled', b.scheduled),
        meter('Completed', completed),
        meter('Missed', b.missed),
        meter('Extra', b.extra)
      ),
      h('div', { style: { marginTop: '12px' } },
        h('div', { class: 'tiny muted', style: { textTransform: 'uppercase', letterSpacing: '.06em', fontWeight: '750', marginBottom: '4px' } }, 'Unit-wise breakdown'),
        unitRows.length ? unitRows : h('div', { class: 'small muted' }, 'No units defined')
      ),
      h('div', { style: { marginTop: '12px' } },
        h('div', { class: 'tiny muted', style: { textTransform: 'uppercase', letterSpacing: '.06em', fontWeight: '750', marginBottom: '4px' } }, 'Faculty-wise teaching'),
        distRows.length ? distRows : h('div', { class: 'small muted' }, 'No teaching recorded')
      )
    );

    wrap.appendChild(h('div', { class: `card fac-card ${isOpen ? 'open' : ''}` },
      head, detail));
  });
  return wrap;
}

/* -------------------------------------------------------------------------- */
function unitList(stats, full, onNavigate) {
  const wrap = h('div', { class: 'stack', style: { gap: '9px' } });
  const subjects = [...state.data.Subjects].sort((a, b) => String(a.name).localeCompare(String(b.name)));

  subjects.forEach((s) => {
    const units = state.data.Units
      .filter((u) => u.subjectId === s.id && !u.parentUnitId)
      .sort((a, b) => (Number(a.sort) || 99) - (Number(b.sort) || 99) || String(a.name).localeCompare(String(b.name)));
    if (!units.length) return;
    wrap.appendChild(h('div', { class: 'section-title', style: { marginTop: '6px' } },
      h('span', {}, s.name), h('span', { class: 'link muted' }, `${units.length} units`)));

    units.forEach((u) => {
      const e = stats.units.get(u.id) || { before: zero(), after: zero(), all: zero() };
      const fe = full.units.get(u.id) || { before: zero(), after: zero(), all: zero() };
      const b = e[periodKey] || zero();
      const completed = b.own + b.extra;
      const fullSched = fe[periodKey === 'all' ? 'all' : periodKey].scheduled;
      const remaining = Math.max(0, (fullSched || b.scheduled) - completed);
      const pct = b.scheduled ? Math.min(100, (completed / b.scheduled) * 100) : 0;
      const c = facultyColor(u.facultyId);
      const subs = state.data.Units.filter((x) => String(x.parentUnitId) === String(u.id));
      const subRows = subs.map((su) => {
        const se = stats.subUnits.get(su.id);
        const sh = se ? (periodKey === 'all' ? se.all : se[periodKey]) : null;
        return h('div', { class: 'row between', style: { padding: '3px 0' } },
          h('div', { class: 'tiny', style: { minWidth: 0 } },
            h('span', { style: { color: 'var(--ink-2)' } }, su.name),
            h('span', { class: 'muted' }, ` · ${facultyName(su.facultyId)}`)),
          h('span', { class: 'tiny mono' }, `${fmtHours((sh?.own || 0) + (sh?.extra || 0))} h`)
        );
      });

      wrap.appendChild(h('div', { class: 'card' },
        h('div', { class: 'row', style: { gap: '10px' } },
          h('span', { class: 'dot', style: { background: c } }),
          h('div', { class: 'grow', style: { minWidth: 0 } },
            h('div', { class: 'strong truncate' }, u.name),
            h('div', { class: 'tiny muted' }, facultyName(u.facultyId))),
          h('span', { class: 'chip ' + (remaining === 0 ? 'ok' : 'brand') }, `${fmtHours(completed)} / ${fmtHours(b.scheduled)} h`)
        ),
        h('div', { style: { marginTop: '9px' } },
          h('div', { class: 'bar' },
            h('i', { class: 'done', style: { width: `${pct}%` } }),
            h('i', { class: 'miss', style: { width: `${b.scheduled ? Math.min(100 - pct, (b.missed / b.scheduled) * 100) : 0}%` } })
          ),
          h('div', { class: 'row between tiny muted', style: { marginTop: '5px' } },
            h('span', {}, `${fmtHours(remaining)} h remaining`),
            b.missed ? h('span', { class: 'danger-text' }, `${fmtHours(b.missed)} h missed`) : h('span', {}, 'On track')
          )
        ),
        subs.length ? h('div', { style: { marginTop: '9px', paddingTop: '6px', borderTop: '1px dashed var(--line)' } },
          h('div', { class: 'tiny muted', style: { textTransform: 'uppercase', letterSpacing: '.06em', fontWeight: '750', marginBottom: '2px' } }, 'Sub-units'),
          subRows
        ) : null
      ));
    });
  });

  if (!wrap.firstChild) {
    return h('div', { class: 'card' }, emptyState('layers', 'No units yet', 'Add units under a subject in Settings.',
      h('button', { class: 'btn primary', onClick: () => onNavigate?.('settings') }, 'Open settings')));
  }
  return wrap;
}

/* -------------------------------------------------------------------------- */
function ledger(stats, onNavigate) {
  const wrap = h('div', {});

  const nets = [];
  stats.faculty.forEach((e, id) => {
    const b = e[periodKey] || zero();
    if (b.subIn || b.subOut) nets.push({ id, net: b.subIn - b.subOut, in: b.subIn, out: b.subOut });
  });
  nets.sort((a, b) => b.net - a.net);

  wrap.appendChild(h('div', { class: 'section-title' }, 'Exchange balances'));

  if (!nets.length) {
    wrap.appendChild(h('div', { class: 'card' }, emptyState('swap', 'No substitutions yet',
      'Record a substitution from the Today screen or a class card.')));
  } else {
    const card = h('div', { class: 'card' });
    nets.forEach((n) => {
      const f = faculty(n.id);
      const c = f?.color || '#94a3b8';
      card.appendChild(h('div', { class: 'ledger-row' },
        h('span', { class: 'dot', style: { background: c } }),
        h('div', { class: 'grow' }, h('div', { class: 'small strong' }, f?.name || 'Removed faculty'),
          h('div', { class: 'tiny muted' }, `in ${fmtHours(n.in)} h · out ${fmtHours(n.out)} h`)),
        h('div', { style: { textAlign: 'right' } },
          h('div', { class: `strong mono ${n.net > 0 ? 'ok-text' : n.net < 0 ? 'danger-text' : 'muted'}` },
            `${n.net > 0 ? '+' : ''}${fmtHours(n.net)} h`),
          h('div', { class: 'tiny muted' }, n.net > 0 ? 'is owed' : n.net < 0 ? 'owes' : 'settled'))
      ));
    });
    wrap.appendChild(card);
  }

  if (stats.pairs.length) {
    wrap.appendChild(h('div', { class: 'section-title' }, 'Faculty-to-faculty pairs'));
    const card = h('div', { class: 'card' });
    stats.pairs.forEach((p) => {
      const netAB = p.aToB - p.bToA;
      card.appendChild(h('div', { class: 'ledger-row' },
        h('div', { class: 'grow' },
          h('div', { class: 'small' },
            h('b', {}, facultyName(p.a)), ' ↔ ', h('b', {}, facultyName(p.b))),
          h('div', { class: 'tiny muted' },
            `${facultyName(p.a)} covered ${fmtHours(p.aToB)} h · ${facultyName(p.b)} covered ${fmtHours(p.bToA)} h`)),
        h('span', { class: 'chip ' + (Math.abs(netAB) < 0.001 ? 'ok' : 'warn') },
          Math.abs(netAB) < 0.001 ? 'Settled' : `${netAB > 0 ? facultyName(p.a) : facultyName(p.b)} owed ${fmtHours(Math.abs(netAB))} h`)
      ));
    });
    wrap.appendChild(card);
  }

  const subs = [...state.data.Substitutions].sort((a, b) => (a.date < b.date ? 1 : -1)).slice(0, 30);
  wrap.appendChild(h('div', { class: 'section-title' }, 'Substitution history'));
  if (!subs.length) {
    wrap.appendChild(h('div', { class: 'card' }, h('div', { class: 'small muted' }, 'Nothing recorded yet.')));
  } else {
    const card = h('div', { class: 'card', style: { padding: '4px 12px' } });
    subs.forEach((s) => {
      card.appendChild(h('div', { class: 'ledger-row', style: { alignItems: 'flex-start' } },
        h('div', { class: 'grow' },
          h('div', { class: 'small strong' }, subjectName(s.subjectId)),
          h('div', { class: 'tiny muted' }, `${fmtDateMed(s.date)} · ${facultyName(s.originalFacultyId)} → ${facultyName(s.substituteFacultyId)}`),
          s.reason ? h('div', { class: 'tiny muted', style: { fontStyle: 'italic' } }, s.reason) : null),
        h('span', { class: 'chip brand' }, `${fmtHours(s.hours)} h`)
      ));
    });
    wrap.appendChild(card);
  }

  return wrap;
}

/* -------------------------------------------------------------------------- */
function zero() {
  return { scheduled: 0, own: 0, subIn: 0, subOut: 0, missed: 0, extra: 0, cancelled: 0 };
}

function meter(k, v, signed = false) {
  const val = Number(v) || 0;
  const cls = signed ? (val > 0 ? 'ok-text' : val < 0 ? 'danger-text' : 'muted') : '';
  return h('div', {}, h('span', { class: 'k' }, k), h('span', { class: `v ${cls}` }, `${signed && val > 0 ? '+' : ''}${fmtHours(val)} h`));
}

function progressBar(value, max, color) {
  const pct = max ? Math.min(100, (value / max) * 100) : 0;
  return h('div', { class: 'bar' }, h('i', { class: 'done', style: { width: `${pct}%`, background: color } }));
}

function initialsOf(name) {
  return String(name || '?').trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
}

function toggleExpand(id) {
  if (expanded.has(id)) expanded.delete(id); else expanded.add(id);
}
