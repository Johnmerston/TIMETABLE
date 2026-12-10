import {
  h, frag, icon, toast, emptyState, fmtHours, openSheet, confirmDialog,
  inkOn, alpha, mix,
} from '../ui.js';
import {
  state, facultyName, subjectName, unit, unitDisplay, facultyColor, subjectColor,
  isConfigured, saveRows, deleteRows,
} from '../store.js';
import {
  todayKey, addDays, fmtDateLong, fmtDateMed, fmtTime, fmtRange, nowMinutes,
  weekdayOf, DAY_NAMES, DAY_SHORT, isToday, durationLabel, buildSlots, toHM,
} from '../time.js';
import { resolveDay, dailyRowFor, substitutionFor, groupDayItems } from '../stats.js';
import {
  openSlotEditor, openSubstitution, openHoliday, openExtraClass, openDayActions, openClassActions,
} from '../dialogs.js';
import { setMode as setTimetableMode, setDate as setTimetableDate } from './timetable.js';
import { openPasteSchedule } from '../paste-schedule.js';

let selected = todayKey();

export function setSelectedDate(d) { selected = d; }
export function getSelectedDate() { return selected; }

export function render({ onNavigate } = {}) {
  const day = resolveDay(selected);
  const configured = isConfigured();
  const colorMode = state.settings.colorMode || 'faculty';

  const body = h('div', {});
  body.appendChild(dateStrip());

  if (!configured) {
    body.appendChild(h('div', { class: 'card', style: { marginTop: '12px' } },
      emptyState('sparkle', 'Set up your department',
        'Add faculty, subjects and units before building the timetable.',
        h('button', { class: 'btn primary', onClick: () => onNavigate?.('settings') }, 'Open settings'))));
    return { title: 'Today', sub: fmtDateMed(selected), body };
  }

  body.appendChild(hero(day, colorMode, onNavigate));

  if (day.holiday) {
    body.appendChild(h('div', { class: 'banner warn' },
      h('span', { html: icon('flag') }),
      h('div', { class: 'grow' }, h('b', {}, day.holiday.type || 'Holiday'), day.holiday.label ? ` · ${day.holiday.label}` : ''),
      h('button', { class: 'btn sm ghost', onClick: () => openHoliday({ date: selected, onSaved: () => onNavigate?.('today', { force: true }) }) }, 'Edit')
    ));
  }

  const quick = h('div', { class: 'row', style: { gap: '7px', margin: '12px 0 4px', flexWrap: 'wrap' } },
    h('button', {
      class: 'btn sm', onClick: () => {
        setTimetableMode('day');
        setTimetableDate(selected);
        onNavigate?.('timetable');
      }
    },
      h('span', { html: icon('edit') }), 'Edit periods'),
    h('button', { class: 'btn sm', onClick: () => openSubstitutionPicker() },
      h('span', { html: icon('swap') }), 'Substitution'),
    h('button', { class: 'btn sm', onClick: () => openHoliday({ date: selected, onSaved: () => onNavigate?.('today', { force: true }) }) },
      h('span', { html: icon('flag') }), day.holiday ? 'Edit holiday' : 'Holiday'),
    h('button', { class: 'btn sm', onClick: () => openExtraClass({ date: selected, onSaved: () => onNavigate?.('today', { force: true }) }) },
      h('span', { html: icon('clock') }), 'Extra class'),
    h('button', {
      class: 'btn sm', style: { background: 'var(--brand-soft)', borderColor: 'transparent', color: 'var(--brand)' },
      onClick: () => openPasteSchedule({
        date: selected,
        onApplied: (d) => { selected = d; onNavigate?.('today', { force: true }); },
      }),
    }, h('span', { html: icon('copy') }), 'Paste schedule')
  );
  body.appendChild(quick);

  const list = h('div', { class: 'slots', style: { marginTop: '8px' } });
  const groups = groupDayItems(day.items).filter((g) => g.first.assignment || g.first.status === 'cancelled');
  if (day.holiday) {
    body.appendChild(h('div', { class: 'empty' },
      h('div', { html: icon('sun') }),
      h('div', { class: 'big' }, 'No classes'),
      h('div', { class: 'small' }, day.holiday.label || day.holiday.type || 'Day marked as non-working')));
  } else if (!groups.length) {
    body.appendChild(h('div', { class: 'card' },
      emptyState('calendar', 'Nothing scheduled', 'This day has no classes in the weekly template.',
        h('button', { class: 'btn primary', onClick: () => onNavigate?.('timetable') }, 'Open timetable'))));
  } else {
    groups.forEach((g) => list.appendChild(slotCard(g, colorMode, onNavigate)));
    body.appendChild(list);
  }

  if (day.extras.length) {
    body.appendChild(h('div', { class: 'section-title' }, 'Extra classes'));
    const exl = h('div', { class: 'slots' });
    day.extras.forEach((ex) => {
      const c = facultyColor(ex.facultyId);
      const s0 = parseHM(ex.start); const e0 = parseHM(ex.end);
      exl.appendChild(h('button', {
        class: 'slot', onClick: () => openExtraActions(ex, onNavigate),
      },
        h('span', { class: 'strip', style: { background: c } }),
        h('span', { class: 'time' }, h('b', {}, fmtTime(s0)), h('span', {}, fmtTime(e0))),
        h('span', { class: 'body' },
          h('span', { class: 'subj' }, subjectName(ex.subjectId)),
          h('span', { class: 'meta' }, h('span', { class: 'dot', style: { background: c } }), facultyName(ex.facultyId),
            h('span', { class: 'flag extra' }, 'EXTRA'))),
        h('span', { class: 'chev' }, h('span', { html: icon('chevronRight') }))
      ));
    });
    body.appendChild(exl);
  }

  attachSwipe(body, onNavigate);

  const sub = isToday(selected)
    ? `${fmtDateLong(selected)}`
    : fmtDateLong(selected);

  return {
    title: isToday(selected) ? 'Today' : 'Day view',
    sub,
    body,
    actions: [
      h('button', { class: 'icon-btn bare', title: 'Jump to today', onClick: () => { selected = todayKey(); onNavigate?.('today', { force: true }); } },
        h('span', { html: icon('calendar') })),
    ],
  };
}

/* -------------------------------------------------------------------------- */
function dateStrip() {
  const wrap = h('div', { class: 'daystrip' });
  const base = selected;
  const days = [];
  for (let i = -4; i <= 4; i++) days.push(addDays(base, i));
  days.forEach((d) => {
    const wd = weekdayOf(d);
    const hol = state.data.Holidays.some((x) => x.dateStart <= d && (!x.dateEnd || x.dateEnd >= d));
    const work = state.settings.workingDays.includes(wd);
    const b = h('button', {
      class: `${d === base ? 'on' : ''} ${!work ? 'sun' : ''}`,
      onClick: () => {
        selected = d;
        document.dispatchEvent(new CustomEvent('tt:rerender'));
        requestAnimationFrame(() => {
          const el = document.querySelector('.daystrip button.on');
          el?.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' });
        });
      },
    },
      h('span', {}, DAY_SHORT[wd]),
      h('b', {}, String(Number(d.slice(8, 10)))),
      h('span', { class: 'mark', style: hol ? { background: 'var(--warn)' } : {} })
    );
    if (d === base) setTimeout(() => b.scrollIntoView({ inline: 'center', block: 'nearest' }), 0);
    wrap.appendChild(b);
  });
  return wrap;
}

function hero(day, colorMode, onNavigate) {
  const mins = nowMinutes();
  const today = isToday(selected);
  let label = 'First class';
  let item = null;
  if (day.holiday) {
    item = null;
  } else if (today) {
    const current = day.items.find((it) => it.assignment && mins >= it.start && mins < it.end);
    if (current) { item = current; label = 'Now'; }
    else {
      const next = day.items.find((it) => it.assignment && it.start > mins);
      if (next) { item = next; label = 'Next class'; }
      else label = 'No more classes';
    }
  } else {
    item = day.items.find((it) => it.assignment);
    label = 'First class';
  }

  const nowBox = h('div', { class: 'now' });
  if (day.holiday) {
    nowBox.append(
      h('div', { class: 'grow' },
        h('div', { class: 'label' }, 'No classes'),
        h('div', { class: 'what' }, day.holiday.label || day.holiday.type || 'Day off'),
        h('div', { class: 'when' }, day.holiday.type || '')));
  } else if (item) {
    const fac = item.sub ? item.sub.substituteFacultyId : item.assignment.facultyId;
    const color = colorMode === 'subject' ? subjectColor(item.assignment.subjectId) : facultyColor(fac);
    nowBox.append(
      h('span', { class: 'dot', style: { background: color, width: '11px', height: '11px' } }),
      h('div', { class: 'grow' },
        h('div', { class: 'label' }, label),
        h('div', { class: 'what truncate' }, subjectName(item.assignment.subjectId)),
        h('div', { class: 'when' }, `${fmtRange(item.start, item.end)} · ${facultyName(fac)}`)),
      h('button', {
        class: 'icon-btn bare go', style: { color: '#fff', borderColor: 'rgba(255,255,255,.35)' },
        onClick: () => openClassActions({ item, date: selected, colorMode, onChanged: () => onNavigate?.('today', { force: true }) }),
      }, h('span', { html: icon('chevronRight') }))
    );
  } else {
    const anyClass = day.items.some((it) => it.assignment);
    nowBox.append(h('div', { class: 'grow' },
      h('div', { class: 'label' }, anyClass ? 'Done for today' : 'Timetable'),
      h('div', { class: 'what' }, anyClass ? 'No more classes' : 'No classes scheduled'),
      h('div', { class: 'when' }, day.isWorkingDay ? 'Enjoy the gap' : 'Non-working day')));
  }

  return h('div', { class: 'hero' },
    h('div', { class: 'row between', style: { alignItems: 'flex-start' } },
      h('div', {},
        h('div', { class: 'day' }, isToday(selected) ? 'Today' : DAY_NAMES[weekdayOf(selected)]),
        h('div', { class: 'date' }, fmtDateLong(selected))),
      h('button', {
        class: 'icon-btn bare', style: { color: '#fff', borderColor: 'rgba(255,255,255,.35)' },
        onClick: () => openDayActions({
          date: selected,
          onChanged: () => onNavigate?.('today', { force: true }),
          onOpenTimetable: () => onNavigate?.('timetable'),
        }),
      }, h('span', { html: icon('sliders') }))
    ),
    nowBox
  );
}

function slotCard(g, colorMode, onNavigate) {
  const it = g.first;
  const a = it.assignment || {};
  const fac = it.sub ? it.sub.substituteFacultyId : a.facultyId;
  const color = colorMode === 'subject' ? subjectColor(a.subjectId) : facultyColor(fac);
  const isCancelled = it.status === 'cancelled';
  const isMissed = it.status === 'missed';
  const isSub = it.status === 'substituted';
  const isExtra = it.status === 'added';

  const flags = [];
  if (isSub) flags.push(h('span', { class: 'flag sub' }, `SUB FOR ${facultyName(it.sub.originalFacultyId)}`));
  if (isMissed) flags.push(h('span', { class: 'flag missed' }, 'MISSED'));
  if (isCancelled) flags.push(h('span', { class: 'flag missed' }, 'CANCELLED'));
  if (isExtra) flags.push(h('span', { class: 'flag extra' }, 'ADDED · EXTRA'));
  if (g.hours > 1) flags.push(h('span', { class: 'chip brand' }, `${fmtHours(g.hours)} h`));

  const meta = h('span', { class: 'meta' },
    h('span', { class: 'dot', style: { background: color } }),
    h('span', { class: 'truncate' }, facultyName(fac)),
    a.unitId ? h('span', { class: 'truncate muted' }, ` · ${unitDisplay(a.unitId, a.subUnitId)}`) : null
  );

  return h('button', {
    class: 'slot',
    style: isCancelled
      ? { opacity: '.62' }
      : { background: alpha(color, .10), borderColor: alpha(color, .26) },
    onClick: () => openClassActions({ item: it, date: selected, colorMode, onChanged: () => onNavigate?.('today', { force: true }) }),
  },
    h('span', { class: 'strip', style: { background: isCancelled ? 'var(--line-strong)' : color } }),
    h('span', { class: 'time' }, h('b', {}, fmtTime(g.start)), h('span', {}, fmtTime(g.end))),
    h('span', { class: 'body' },
      h('span', { class: 'subj truncate', style: isCancelled ? { textDecoration: 'line-through' } : {} },
        subjectName(a.subjectId)),
      meta,
      flags.length ? h('span', { class: 'row', style: { gap: '5px', marginTop: '1px', flexWrap: 'wrap' } }, flags) : null
    ),
    h('span', { class: 'chev' }, h('span', { html: icon('chevronRight') }))
  );
}

function openSubstitutionPicker() {
  const day = resolveDay(selected);
  const items = day.items.filter((it) => it.assignment && it.status !== 'cancelled');
  if (!items.length) { toast('No classes on this date', 'err'); return; }
  const rows = items.map((it) => h('button', {
    class: 'list-item',
    onClick: () => { handle.close(); openSubstitution({ date: selected, onSaved: () => document.dispatchEvent(new CustomEvent('tt:rerender')) }); },
  },
    h('span', { class: 'small mono muted', style: { width: '60px', flex: 'none' } }, fmtTime(it.start)),
    h('div', { class: 'grow' },
      h('div', { class: 't' }, subjectName(it.assignment.subjectId)),
      h('div', { class: 'd' }, facultyName(it.assignment.facultyId))),
    h('span', { class: 'chev' }, h('span', { html: icon('chevronRight') }))
  ));
  const handle = openSheet({ title: 'Substitute which class?', body: h('div', { class: 'list', style: { border: '0', boxShadow: 'none' } }, rows) });
}

function openSlotEditorForFirstFree() {
  openDayActions({
    date: selected,
    onChanged: () => document.dispatchEvent(new CustomEvent('tt:rerender')),
    onOpenTimetable: () => document.dispatchEvent(new CustomEvent('tt:rerender')),
  });
}

function openExtraActions(ex, onNavigate) {
  openSheet({
    title: subjectName(ex.subjectId),
    body: h('div', { class: 'list', style: { border: '0', boxShadow: 'none' } },
      h('div', { class: 'list-item' },
        h('span', { class: 'ico' }, h('span', { html: icon('clock') })),
        h('div', { class: 'grow' },
          h('div', { class: 't' }, fmtRange(parseHM(ex.start), parseHM(ex.end))),
          h('div', { class: 'd' }, `${facultyName(ex.facultyId)} · ${fmtHours(ex.hours)} h`))),
      h('button', {
        class: 'list-item',
        onClick: async () => {
          if (!(await confirmDialog({ title: 'Delete extra class?', message: 'These hours will be removed from all trackers.', confirmText: 'Delete', danger: true }))) return;
          deleteRows('Extra_Classes', [ex.id]).then(() => { toast('Deleted', 'ok'); onNavigate?.('today', { force: true }); }).catch((e) => toast(e.message, 'err'));
        },
      },
        h('span', { class: 'ico', style: { background: 'var(--danger-soft)', color: 'var(--danger)' } }, h('span', { html: icon('trash') })),
        h('div', { class: 'grow' }, h('div', { class: 't' }, 'Delete')))
    ),
  });
}

function parseHM(v) { const [a, b] = String(v).split(':').map(Number); return (a || 0) * 60 + (b || 0); }

function attachSwipe(el, onNavigate) {
  let x0 = null; let y0 = null;
  el.addEventListener('touchstart', (e) => {
    if (e.touches.length !== 1) return;
    x0 = e.touches[0].clientX; y0 = e.touches[0].clientY;
  }, { passive: true });
  el.addEventListener('touchend', (e) => {
    if (x0 == null) return;
    const dx = e.changedTouches[0].clientX - x0;
    const dy = e.changedTouches[0].clientY - y0;
    x0 = null;
    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.6) {
      selected = addDays(selected, dx < 0 ? 1 : -1);
      onNavigate?.('today', { force: true });
    }
  }, { passive: true });
}
