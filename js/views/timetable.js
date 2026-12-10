import { h, frag, icon, toast, emptyState, fmtHours, inkOn, alpha, openSheet } from '../ui.js';
import {
  state, facultyName, subjectName, unit, unitDisplay, facultyColor, subjectColor, isConfigured,
  activeSubjects, activeFaculty, saveSettings,
} from '../store.js';
import {
  buildSlots, todayKey, addDays, fmtTime, fmtRange, fmtDateLong, fmtDateMed, weekdayOf,
  DAY_NAMES, DAY_SHORT, startOfWeek, weekDates, isToday, durationLabel,
} from '../time.js';
import { resolveDay, weeklyTemplate, groupDayItems } from '../stats.js';
import { openSlotEditor, openClassActions, openDayActions, openHoliday } from '../dialogs.js';
import { openPasteSchedule } from '../paste-schedule.js';

let mode = 'week';            // 'week' | 'day'
let selected = todayKey();
let expanded = new Set();
let legendOpen = false;

export function setMode(m) { mode = m; }
export function setDate(d) { selected = d; }

export function render({ onNavigate } = {}) {
  const configured = isConfigured();
  const colorMode = state.settings.colorMode || 'faculty';

  const head = h('div', { style: { marginBottom: '10px' } },
    h('div', { class: 'segmented', style: { marginBottom: '9px' } },
      h('button', { class: mode === 'week' ? 'on' : '', onClick: () => { mode = 'week'; onNavigate?.('timetable', { force: true }); } }, 'Weekly template'),
      h('button', { class: mode === 'day' ? 'on' : '', onClick: () => { mode = 'day'; onNavigate?.('timetable', { force: true }); } }, 'Date view')
    ),
    h('div', { class: 'row between', style: { gap: '8px' } },
      h('div', { class: 'segmented', style: { flex: '1' } },
        h('button', { class: colorMode === 'faculty' ? 'on' : '', onClick: () => setColorMode('faculty', onNavigate) }, 'Faculty colour'),
        h('button', { class: colorMode === 'subject' ? 'on' : '', onClick: () => setColorMode('subject', onNavigate) }, 'Subject colour')
      )
    )
  );

  if (!configured) {
    return {
      title: 'Timetable', sub: 'Weekly template & date view',
      body: h('div', {},
        head,
        h('div', { class: 'card' }, emptyState('grid', 'Nothing to timetable yet',
          'Add faculty, subjects and units first.',
          h('button', { class: 'btn primary', onClick: () => onNavigate?.('settings') }, 'Open settings')))),
    };
  }

  const body = h('div', {}, head);
  if (mode === 'week') body.appendChild(weekView(colorMode, onNavigate));
  else body.appendChild(dayView(colorMode, onNavigate));
  body.appendChild(legend(colorMode, onNavigate));

  return {
    title: 'Timetable',
    sub: mode === 'week' ? 'Default weekly template' : fmtDateLong(selected),
    body,
    actions: mode === 'day' ? [
      h('button', { class: 'icon-btn bare', onClick: () => { selected = todayKey(); onNavigate?.('timetable', { force: true }); } }, h('span', { html: icon('calendar') })),
    ] : [
      h('button', { class: 'icon-btn bare', onClick: () => { expanded = new Set(state.settings.workingDays); onNavigate?.('timetable', { force: true }); } }, h('span', { html: icon('layers') })),
    ],
  };
}

function setColorMode(m, onNavigate) {
  state.settings.colorMode = m;
  saveSettings({ colorMode: m }).catch(() => {});
  onNavigate?.('timetable', { force: true });
}

/* -------------------------------------------------------------------------- */
function weekView(colorMode, onNavigate) {
  const tpl = weeklyTemplate();
  const slots = buildSlots(state.settings);
  const wrap = h('div', { class: 'weekgrid' });

  state.settings.workingDays.forEach((d) => {
    const row = tpl.get(d) || [];
    const filled = row.filter(Boolean);
    const open = expanded.has(d) || (expanded.size === 0 && d === weekdayOf(todayKey()));
    const dayHours = filled.reduce((s) => s + (slots[0] ? (slots[0].end - slots[0].start) / 60 : 1), 0);

    const items = h('div', { class: 'items' });
    slots.forEach((s, idx) => {
      const rec = row[idx];
      if (rec) {
        const c = colorMode === 'subject' ? subjectColor(rec.subjectId) : facultyColor(rec.facultyId);
        items.appendChild(h('button', {
          class: 'mini',
          onClick: () => openSlotEditor({
            date: addDays(startOfWeek(todayKey()), (d + 6) % 7),
            slotIndex: s.i, template: true,
            onSaved: () => onNavigate?.('timetable', { force: true }),
          }),
        },
          h('span', { style: { width: '4px', alignSelf: 'stretch', borderRadius: '3px', background: c } }),
          h('span', { class: 't' }, fmtTime(s.start)),
          h('span', { class: 'stack grow', style: { gap: 0 } },
            h('span', { class: 's truncate' }, subjectName(rec.subjectId)),
            h('span', { class: 'tiny muted truncate' }, `${unitDisplay(rec.unitId, rec.subUnitId)} · ${facultyName(rec.facultyId)}`)),
          h('span', { class: 'dot', style: { background: c } })
        ));
      } else {
        items.appendChild(h('button', {
          class: 'mini empty',
          onClick: () => openSlotEditor({
            date: addDays(startOfWeek(todayKey()), (d + 6) % 7),
            slotIndex: s.i, template: true,
            onSaved: () => onNavigate?.('timetable', { force: true }),
          }),
        },
          h('span', { class: 't' }, fmtTime(s.start)),
          h('span', { class: 's' }, 'Free'),
          h('span', { class: 'tiny' }, '+')
        ));
      }
    });

    const det = h('details', { class: 'weekday', open },
      h('summary', {
        onClick: (e) => {
          // Let the details element toggle natively, keep track of state.
          if (det.open) expanded.delete(d); else expanded.add(d);
        },
      },
        h('span', { style: { width: '4px', height: '26px', borderRadius: '3px', background: 'var(--brand)' } }),
        h('div', { class: 'grow' },
          h('div', { class: 'name' }, DAY_NAMES[d]),
          h('div', { class: 'count' }, `${filled.length} classes · ${fmtHours(dayHours)} h`)),
        h('span', { class: 'caret' }, h('span', { html: icon('chevronRight') }))
      ),
      items
    );
    if (!open) det.open = false;
    wrap.appendChild(det);
  });

  return h('div', {},
    h('div', { class: 'banner info' },
      h('span', { html: icon('info') }),
      h('div', { class: 'grow' }, 'This template fills every matching weekday. Tap a slot to edit it. Changes made on a date never touch this template.')),
    wrap
  );
}

/* -------------------------------------------------------------------------- */
function dayView(colorMode, onNavigate) {
  const day = resolveDay(selected);
  const wrap = h('div', {});

  const nav = h('div', { class: 'datebar' },
    h('button', { class: 'icon-btn', 'aria-label': 'Previous day', onClick: () => { selected = addDays(selected, -1); onNavigate?.('timetable', { force: true }); } }, h('span', { html: icon('chevronLeft') })),
    h('button', { class: 'label grow', style: { background: 'transparent', border: 0 }, onClick: () => pickDate(onNavigate) },
      h('div', {}, weekdayOf(selected) === 0 ? 'Sunday' : DAY_NAMES[weekdayOf(selected)]),
      h('div', { class: 'tiny muted' }, fmtDateMed(selected), isToday(selected) ? ' · Today' : '')),
    h('button', { class: 'icon-btn', 'aria-label': 'Next day', onClick: () => { selected = addDays(selected, 1); onNavigate?.('timetable', { force: true }); } }, h('span', { html: icon('chevronRight') }))
  );
  wrap.appendChild(nav);

  if (day.holiday) {
    wrap.appendChild(h('div', { class: 'banner warn' },
      h('span', { html: icon('flag') }),
      h('div', { class: 'grow' }, day.holiday.label || day.holiday.type || 'Holiday'),
      h('button', { class: 'btn sm', onClick: () => openHoliday({ date: selected, onSaved: () => onNavigate?.('timetable', { force: true }) }) }, 'Edit')
    ));
    return wrap;
  }

  const list = h('div', { class: 'slots' });
  groupDayItems(day.items).forEach((g) => {
    const it = g.first;
    const a = it.assignment;
    if (!a) {
      list.appendChild(h('button', {
        class: 'slot free',
        onClick: () => openSlotEditor({ date: selected, slotIndex: it.slot.i, onSaved: () => onNavigate?.('timetable', { force: true }) }),
      },
        h('span', { class: 'time' }, h('b', {}, fmtTime(g.start)), h('span', {}, fmtTime(g.end))),
        h('span', { class: 'body' }, h('span', { class: 'subj' }, 'Free slot'), h('span', { class: 'meta' }, 'Tap to add a class')),
        h('span', { class: 'chev' }, h('span', { html: icon('plus') }))
      ));
      return;
    }
    const fac = it.sub ? it.sub.substituteFacultyId : a.facultyId;
    const c = colorMode === 'subject' ? subjectColor(a.subjectId) : facultyColor(fac);
    const cancelled = it.status === 'cancelled';
    list.appendChild(h('button', {
      class: 'slot',
      style: cancelled ? { opacity: '.62' } : { background: alpha(c, .10), borderColor: alpha(c, .26) },
      onClick: () => openClassActions({ item: it, date: selected, colorMode, onChanged: () => onNavigate?.('timetable', { force: true }) }),
    },
      h('span', { class: 'strip', style: { background: cancelled ? 'var(--line-strong)' : c } }),
      h('span', { class: 'time' }, h('b', {}, fmtTime(g.start)), h('span', {}, fmtTime(g.end))),
      h('span', { class: 'body' },
        h('span', { class: 'subj truncate', style: cancelled ? { textDecoration: 'line-through' } : {} }, subjectName(a.subjectId)),
        h('span', { class: 'meta' },
          h('span', { class: 'dot', style: { background: c } }),
          h('span', { class: 'truncate' }, facultyName(fac)),
          a.unitId ? h('span', { class: 'truncate muted' }, ` · ${unitDisplay(a.unitId, a.subUnitId)}`) : null),
        h('span', { class: 'row', style: { gap: '5px', flexWrap: 'wrap' } },
          cancelled ? h('span', { class: 'flag missed' }, 'CANCELLED') : null,
          it.status === 'substituted' ? h('span', { class: 'flag sub' }, `SUB FOR ${facultyName(it.sub.originalFacultyId)}`) : null,
          it.status === 'added' ? h('span', { class: 'flag extra' }, 'ADDED') : null,
          g.hours > 1 ? h('span', { class: 'chip brand' }, `${fmtHours(g.hours)} h`) : null
        )
      ),
      h('span', { class: 'chev' }, h('span', { html: icon('chevronRight') }))
    ));
  });
  wrap.appendChild(list);

  if (day.extras.length) {
    wrap.appendChild(h('div', { class: 'section-title' }, 'Extra classes'));
    day.extras.forEach((ex) => {
      wrap.appendChild(h('div', { class: 'card', style: { marginBottom: '8px' } },
        h('div', { class: 'row', style: { gap: '9px' } },
          h('span', { class: 'dot', style: { background: facultyColor(ex.facultyId) } }),
          h('div', { class: 'grow' },
            h('div', { class: 'strong small' }, subjectName(ex.subjectId)),
            h('div', { class: 'tiny muted' }, `${fmtRange(toMin(ex.start), toMin(ex.end))} · ${facultyName(ex.facultyId)}`)),
          h('span', { class: 'chip warn' }, 'EXTRA'))));
    });
  }

  wrap.appendChild(h('div', { class: 'row', style: { gap: '7px', marginTop: '12px', flexWrap: 'wrap' } },
    h('button', { class: 'btn sm', onClick: () => openDayActions({ date: selected, onChanged: () => onNavigate?.('timetable', { force: true }) }) }, h('span', { html: icon('sliders') }), 'Day actions'),
    h('button', { class: 'btn sm', onClick: () => openPasteSchedule({ date: selected, onApplied: (d) => { selected = d; onNavigate?.('timetable', { force: true }); } }) }, h('span', { html: icon('copy') }), 'Paste schedule'),
    h('button', { class: 'btn sm', onClick: () => { selected = todayKey(); onNavigate?.('timetable', { force: true }); } }, 'Today')
  ));

  return wrap;
}

function toMin(v) { const [a, b] = String(v || '0:0').split(':').map(Number); return (a || 0) * 60 + (b || 0); }

function pickDate(onNavigate) {
  const inp = h('input', { type: 'date', class: 'input', value: selected });
  const handle = openSheet({
    title: 'Jump to date',
    center: true,
    body: h('div', {}, inp, h('div', { class: 'row', style: { gap: '7px', marginTop: '10px', flexWrap: 'wrap' } },
      h('button', { class: 'btn sm', onClick: () => { inp.value = todayKey(); } }, 'Today'),
      h('button', { class: 'btn sm', onClick: () => { inp.value = addDays(todayKey(), 1); } }, 'Tomorrow'),
      h('button', { class: 'btn sm', onClick: () => { inp.value = startOfWeek(todayKey()); } }, 'This Monday'))),
    foot: frag(
      h('button', { class: 'btn', onClick: () => handle.close() }, 'Cancel'),
      h('button', {
        class: 'btn primary', onClick: () => {
          if (!inp.value) return;
          selected = inp.value;
          handle.close();
          onNavigate?.('timetable', { force: true });
        }
      }, 'Go')
    ),
  });
}

/* -------------------------------------------------------------------------- */
function legend(colorMode, onNavigate) {
  const people = activeFaculty();
  const subs = activeSubjects();
  const list = colorMode === 'faculty'
    ? people.map((f) => ({ id: f.id, name: f.name, color: f.color }))
    : subs.map((s) => ({ id: s.id, name: s.name, color: s.color }));

  const head = h('button', {
    class: 'section-title', style: { width: '100%', background: 'transparent', border: 0, padding: 0, margin: '18px 2px 9px' },
    onClick: () => { legendOpen = !legendOpen; onNavigate?.('timetable', { force: true }); },
  },
    h('span', {}, `Colour legend · ${colorMode}`),
    h('span', { class: 'link' }, legendOpen ? 'Hide' : 'Show'));

  const items = list.map((x) => h('span', { class: 'chip', style: { background: alpha(x.color, 0.14), color: 'var(--ink)' } },
    h('span', { class: 'dot', style: { background: x.color } }), x.name));

  return h('div', {}, head, legendOpen ? h('div', { class: 'wrap' }, items) : null);
}
