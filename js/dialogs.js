/* All domain dialogs: slot editors, substitution, holiday, extra class,
   connection settings and the entity forms. */

import {
  h, frag, icon, iconEl, openSheet, confirmDialog, toast, field, inputEl,
  selectEl, colorField, normalizeHex, PALETTE, inkOn, alpha, fmtHours, copyText,
} from './ui.js';
import {
  state, saveRows, deleteRows, saveSettings, uid, activeFaculty, activeSubjects,
  activeUnits, faculty, subject, unit, facultyName, subjectName, facultyColor,
  subjectColor, period, holidaysOn, dayStatus,
  hasPending, pendingCount, pushPending, clearPending,
  topLevelUnits, subUnitsOf, unitsForFaculty, unitPath, isSubUnit, compareVersions,
} from './store.js';
import {
  buildSlots, weekdayOf, parseHM, toHM, fmtTime, fmtRange, fmtDateLong, fmtDateMed,
  DAY_NAMES, DAY_SHORT, todayKey, addDays, durationLabel,
} from './time.js';
import { defaultRowFor, dailyRowFor, substitutionFor } from './stats.js';
import { normalizeEndpoint, looksLikeSheetUrl, getEndpoint } from './api.js';

const busyBtn = (btn, promise, label = 'Saving…') => {
  const original = btn.textContent;
  btn.disabled = true;
  btn.textContent = label;
  return Promise.resolve(promise).finally(() => { btn.disabled = false; btn.textContent = original; });
};

/* --------------------------------------------------------------------------
   Assignment picker — faculty first, then the subjects/units they handle,
   then an optional sub-unit (left blank unless explicitly chosen).
-------------------------------------------------------------------------- */
export function assignmentPicker({ subjectId = '', unitId = '', facultyId = '', subUnitId = '' } = {}) {
  const facList = activeFaculty();

  const facSel = selectEl(
    [{ value: '', label: facList.length ? 'Select faculty…' : 'No faculty yet' },
      ...facList.map((f) => ({ value: f.id, label: f.name }))],
    facultyId
  );

  const allToggle = h('input', { type: 'checkbox' });
  const unitSel = h('select', { class: 'input' });
  const subSel = h('select', { class: 'input' });
  const subField = field('Sub-unit', subSel, 'Optional — leave blank unless you want to record it for this date.');
  const hint = h('div', { class: 'hint' });
  let showAll = false;

  function facultyUnits(fid) {
    if (!fid) return [];
    return showAll ? topLevelUnits() : unitsForFaculty(fid);
  }

  function fillUnits(preferredUnit) {
    let list = facultyUnits(facSel.value);
    // Editing an existing record whose unit is not in this faculty's preset:
    // show every unit so the current assignment is never silently dropped.
    if (preferredUnit && !list.some((u) => String(u.id) === String(preferredUnit))) {
      showAll = true;
      allToggle.checked = true;
      list = facultyUnits(facSel.value);
    }
    unitSel.innerHTML = '';

    const placeholder = document.createElement('option');
    placeholder.value = '';
    placeholder.textContent = list.length ? 'Select unit…' : 'No units for this faculty';
    unitSel.appendChild(placeholder);

    const groups = new Map();
    list.forEach((u) => {
      if (!groups.has(u.subjectId)) groups.set(u.subjectId, []);
      groups.get(u.subjectId).push(u);
    });
    const manySubjects = groups.size > 1;
    groups.forEach((items, subjId) => {
      const og = document.createElement('optgroup');
      og.label = subjectName(subjId);
      items.forEach((u) => {
        const o = document.createElement('option');
        o.value = u.id;
        o.textContent = manySubjects ? `${subjectName(u.subjectId)} · ${u.name}` : u.name;
        og.appendChild(o);
      });
      unitSel.appendChild(og);
    });

    if (preferredUnit && list.some((u) => String(u.id) === String(preferredUnit))) {
      unitSel.value = preferredUnit;
    } else if (!preferredUnit && list.length === 1) {
      // "unless that faculty handles only that subject and unit in preset"
      unitSel.value = list[0].id;
    } else {
      unitSel.value = '';
    }

    if (facSel.value && list.length === 0) {
      hint.textContent = 'This faculty has no units assigned. Tick “Show all units”, or add units in Settings.';
    } else if (showAll) {
      hint.textContent = 'Showing every unit, including ones assigned to another faculty.';
    } else if (list.length > 1) {
      hint.textContent = `${list.length} units available for this faculty.`;
    } else {
      hint.textContent = '';
    }

    fillSubUnits(preferredUnit && unitSel.value === preferredUnit ? subUnitId : '');
  }

  function fillSubUnits(preferredSub) {
    subSel.innerHTML = '';
    const children = subUnitsOf(unitSel.value);
    const blank = document.createElement('option');
    blank.value = '';
    blank.textContent = children.length ? '— (leave blank)' : 'No sub-units';
    subSel.appendChild(blank);
    children.forEach((su) => {
      const o = document.createElement('option');
      o.value = su.id;
      o.textContent = su.name;
      if (String(su.id) === String(preferredSub)) o.selected = true;
      subSel.appendChild(o);
    });
    if (preferredSub && children.some((su) => String(su.id) === String(preferredSub))) subSel.value = preferredSub;
    subField.style.display = children.length ? '' : 'none';
  }

  facSel.addEventListener('change', () => fillUnits(''));
  unitSel.addEventListener('change', () => fillSubUnits(''));
  allToggle.addEventListener('change', () => {
    showAll = allToggle.checked;
    const current = unitSel.value;
    fillUnits(current);
  });

  fillUnits(unitId);

  const el = h('div', {},
    field('Faculty', facSel, 'Choose who teaches first; the unit list follows their presets.'),
    h('label', { class: 'row', style: { gap: '8px', fontSize: '12.5px', padding: '0 2px 9px', color: 'var(--ink-2)' } },
      allToggle, 'Show all units'),
    field('Subject & unit', unitSel),
    hint,
    subField
  );

  return {
    el,
    get: () => ({
      facultyId: facSel.value,
      unitId: unitSel.value,
      subUnitId: subSel.value,
      subjectId: unit(unitSel.value)?.subjectId || '',
    }),
    set: ({ facultyId: f, unitId: u, subUnitId: s }) => {
      if (f) facSel.value = f;
      fillUnits(u || '');
      if (s) { subSel.value = s; }
    },
  };
}

/* --------------------------------------------------------------------------
   Slot editor (daily override or weekly template)
-------------------------------------------------------------------------- */
export function openSlotEditor({ date, slotIndex, template = false, onSaved } = {}) {
  const slots = buildSlots(state.settings);
  const slot = slots[Number(slotIndex)];
  if (!slot) { toast('Slot not found', 'err'); return; }
  const wd = weekdayOf(date);
  const tpl = defaultRowFor(wd, slotIndex);
  const daily = dailyRowFor(date, slotIndex);
  const sub = template ? null : substitutionFor(date, slotIndex);

  const initial = {
    subjectId: (daily && daily.type === 'override' ? daily.subjectId : '') || tpl?.subjectId || '',
    unitId: (daily && daily.type === 'override' ? daily.unitId : '') || tpl?.unitId || '',
    facultyId: (daily && daily.type === 'override' ? daily.facultyId : '') || tpl?.facultyId || '',
    subUnitId: (daily && daily.type === 'override' ? daily.subUnitId : '') || tpl?.subUnitId || '',
  };

  const picker = assignmentPicker(initial);
  const noteInput = inputEl({ placeholder: 'Optional note (room, topic…)', maxlength: 200 });
  if (daily?.note) noteInput.value = daily.note;

  const title = template ? `${DAY_NAMES[wd]} · ${fmtRange(slot.start, slot.end)}` : fmtRange(slot.start, slot.end);

  const body = frag(
    template
      ? h('div', { class: 'banner info' },
        h('span', { html: icon('info') }),
        h('div', { class: 'grow' }, 'This slot repeats every ', h('b', {}, DAY_NAMES[wd]), '. Daily changes are made from the Today or Date view.'))
      : h('div', { class: 'banner info' },
        h('span', { html: icon('calendar') }),
        h('div', { class: 'grow' }, fmtDateLong(date), h('br'), h('span', { class: 'tiny' }, 'Changes apply to this date only. The weekly template is untouched.'))),
    sub ? h('div', { class: 'banner warn' },
      h('span', { html: icon('swap') }),
      h('div', { class: 'grow' }, `Substitution recorded: ${facultyName(sub.originalFacultyId)} → ${facultyName(sub.substituteFacultyId)}`)) : null,
    picker.el,
    field('Note', noteInput),
    !template && tpl ? h('div', { class: 'tiny muted', style: { marginTop: '4px' } },
      'Template for this slot: ', subjectName(tpl.subjectId), tpl.unitId ? ` · ${unitPath(tpl.unitId)}` : '', tpl.subUnitId ? ` · ${unit(tpl.subUnitId)?.name}` : '', ' · ', facultyName(tpl.facultyId)) : null
  );

  const saveBtn = h('button', { class: 'btn primary' }, 'Save');
  const resetBtn = h('button', { class: 'btn ghost' }, template ? 'Clear slot' : (daily ? 'Reset to template' : 'Close'));

  const handle = openSheet({
    title,
    body,
    foot: frag(resetBtn, saveBtn),
  });

  saveBtn.addEventListener('click', () => {
    const v = picker.get();
    if (!v.facultyId) return toast('Choose a faculty member', 'err');
    if (!v.unitId) return toast('Choose a subject and unit', 'err');

    const rows = template
      ? [{
        id: `tpl_${wd}_${slot.i}`, day: wd, slotIndex: slot.i,
        start: toHM(slot.start), end: toHM(slot.end),
        subjectId: v.subjectId, unitId: v.unitId, facultyId: v.facultyId, subUnitId: v.subUnitId || '',
      }]
      : [{
        id: `dly_${date}_${slot.i}`, date, slotIndex: slot.i,
        start: toHM(slot.start), end: toHM(slot.end), type: 'override',
        subjectId: v.subjectId, unitId: v.unitId, facultyId: v.facultyId, subUnitId: v.subUnitId || '',
        note: noteInput.value.trim(),
      }];

    const ops = [saveRows(template ? 'Default_Timetable' : 'Daily_Timetable', rows)];
    if (!template && sub && sub.originalFacultyId !== v.facultyId) {
      ops.push(deleteRows('Substitutions', [sub.id]));
    }

    busyBtn(saveBtn, Promise.all(ops), 'Saving…')
      .then(() => {
        toast('Saved', 'ok');
        handle.close(true);
        if (onSaved) onSaved();
      })
      .catch((err) => toast(err.message || 'Could not save', 'err'));
  });

  resetBtn.addEventListener('click', async () => {
    if (template) {
      if (!tpl) { handle.close(); return; }
      if (!(await confirmDialog({ title: 'Clear this slot?', message: 'The weekly template will no longer have a class in this slot.', confirmText: 'Clear', danger: true }))) return;
      busyBtn(resetBtn, deleteRows('Default_Timetable', [tpl.id]), 'Clearing…')
        .then(() => { toast('Slot cleared', 'ok'); handle.close(true); })
        .catch((e) => toast(e.message, 'err'));
    } else {
      if (!daily) { handle.close(); return; }
      if (!(await confirmDialog({ title: 'Reset this date?', message: 'This date will go back to the weekly template.', confirmText: 'Reset' }))) return;
      busyBtn(resetBtn, deleteRows('Daily_Timetable', [daily.id]), 'Resetting…')
        .then(() => { toast('Reverted to template', 'ok'); handle.close(true); })
        .catch((e) => toast(e.message, 'err'));
    }
  });
}

/* --------------------------------------------------------------------------
   Substitution
-------------------------------------------------------------------------- */
export function openSubstitution({ date, slotIndex, onSaved } = {}) {
  const slots = buildSlots(state.settings);
  const slot = slots[Number(slotIndex)];
  const wd = weekdayOf(date);
  const tpl = defaultRowFor(wd, slotIndex);
  const daily = dailyRowFor(date, slotIndex);
  const src = (daily && daily.type === 'override' ? daily : null) || tpl;
  const existing = substitutionFor(date, slotIndex);

  if (!src) { toast('No class scheduled in this slot', 'err'); return; }

  const originalId = existing ? existing.originalFacultyId : src.facultyId;
  const subjId = existing ? existing.subjectId : src.subjectId;
  const unitId = existing ? existing.unitId : src.unitId;
  const subUnitId = existing ? existing.subUnitId : src.subUnitId;

  const candidates = activeFaculty().filter((f) => f.id !== originalId);
  const subSel = selectEl(
    [{ value: '', label: candidates.length ? 'Select substitute…' : 'No other faculty available' },
      ...candidates.map((f) => ({ value: f.id, label: f.name }))],
    existing ? existing.substituteFacultyId : ''
  );
  const reason = inputEl({ placeholder: 'Reason (optional)', maxlength: 160 });
  if (existing?.reason) reason.value = existing.reason;

  const teacherRow = (label, id, color) => h('div', { class: 'row', style: { gap: '9px', padding: '6px 0' } },
    h('span', { class: 'dot', style: { background: color } }),
    h('span', { class: 'small muted', style: { width: '86px' } }, label),
    h('span', { class: 'small strong truncate' }, facultyName(id))
  );

  const body = frag(
    h('div', { class: 'card', style: { marginBottom: '12px' } },
      h('div', { class: 'row between' },
        h('div', {},
          h('div', { class: 'strong' }, subjectName(subjId)),
          h('div', { class: 'small muted' }, unitPath(unitId), subUnitId ? ` › ${unit(subUnitId)?.name || ''}` : '', ' · ', fmtDateMed(date), ' · ', fmtRange(slot.start, slot.end))),
        h('span', { class: 'chip brand' }, durationLabel((slot.end - slot.start) / 60 * 60))
      ),
      h('hr', { class: 'hr' }),
      teacherRow('Scheduled', originalId, facultyColor(originalId)),
      existing ? teacherRow('Covering', existing.substituteFacultyId, facultyColor(existing.substituteFacultyId)) : null
    ),
    field('Substitute faculty', subSel, 'The hours move from the original faculty to the substitute in the ledger.'),
    field('Reason', reason)
  );

  const saveBtn = h('button', { class: 'btn primary' }, existing ? 'Update' : 'Record substitution');
  const removeBtn = existing ? h('button', { class: 'btn danger' }, 'Remove') : h('button', { class: 'btn ghost' }, 'Cancel');

  const handle = openSheet({ title: 'Substitution', body, foot: frag(removeBtn, saveBtn) });

  saveBtn.addEventListener('click', () => {
    const subId = subSel.value;
    if (!subId) return toast('Choose a substitute', 'err');
    if (subId === originalId) return toast('Substitute must be a different faculty member', 'err');
    const hours = (slot.end - slot.start) / 60;
    busyBtn(saveBtn, saveRows('Substitutions', [{
      id: existing?.id || `subs_${date}_${slot.i}`,
      date, slotIndex: slot.i, start: toHM(slot.start), end: toHM(slot.end),
      hours, originalFacultyId: originalId, substituteFacultyId: subId,
      subjectId: subjId, unitId: unitId, subUnitId: subUnitId || '', reason: reason.value.trim(),
    }]), 'Saving…')
      .then(() => { toast('Substitution recorded', 'ok'); handle.close(true); if (onSaved) onSaved(); })
      .catch((e) => toast(e.message, 'err'));
  });

  removeBtn.addEventListener('click', async () => {
    if (!existing) { handle.close(); return; }
    if (!(await confirmDialog({ title: 'Remove substitution?', message: 'The class goes back to the originally scheduled faculty.', confirmText: 'Remove', danger: true }))) return;
    busyBtn(removeBtn, deleteRows('Substitutions', [existing.id]), 'Removing…')
      .then(() => { toast('Substitution removed', 'ok'); handle.close(true); if (onSaved) onSaved(); })
      .catch((e) => toast(e.message, 'err'));
  });
}

/* --------------------------------------------------------------------------
   Holiday / event
-------------------------------------------------------------------------- */
const HOLIDAY_TYPES = ['Holiday', 'Institutional Event', 'No Classes', 'Vacation', 'Exam Day'];

export function openHoliday({ date = todayKey(), onSaved } = {}) {
  const existing = holidaysOn(date)[0];
  const typeSel = selectEl([{ value: '', label: 'Select type…' }, ...HOLIDAY_TYPES.map((t) => ({ value: t, label: t }))], existing?.type || 'Holiday');
  const label = inputEl({ placeholder: 'e.g. Pongal, Sports Day, Semester break', maxlength: 120 });
  if (existing?.label) label.value = existing.label;
  const start = inputEl({ type: 'date', value: existing?.dateStart || date });
  const end = inputEl({ type: 'date', value: existing?.dateEnd || existing?.dateStart || date });

  const body = frag(
    h('div', { class: 'banner warn' },
      h('span', { html: icon('flag') }),
      h('div', { class: 'grow' }, 'Days marked here are excluded from missed-hour calculations.')),
    field('Type', typeSel),
    field('Label', label),
    h('div', { class: 'grid2' },
      field('From', start),
      field('To', end)
    ),
    h('div', { class: 'hint' }, 'Leave the same date in both fields for a single day.')
  );

  const saveBtn = h('button', { class: 'btn primary' }, existing ? 'Update' : 'Mark day');
  const delBtn = existing ? h('button', { class: 'btn danger' }, 'Remove') : h('button', { class: 'btn ghost' }, 'Cancel');
  const handle = openSheet({ title: 'Holiday / event', body, foot: frag(delBtn, saveBtn) });

  saveBtn.addEventListener('click', () => {
    const s = start.value;
    const e = end.value || start.value;
    if (!s) return toast('Choose a date', 'err');
    if (e < s) return toast('End date cannot be before start date', 'err');
    if (!typeSel.value) return toast('Choose a type', 'err');
    const row = {
      id: existing?.id || uid('hol'),
      dateStart: s, dateEnd: e, type: typeSel.value, label: label.value.trim() || typeSel.value,
    };
    busyBtn(saveBtn, saveRows('Holidays', [row]), 'Saving…')
      .then(() => { toast('Day marked', 'ok'); handle.close(true); if (onSaved) onSaved(); })
      .catch((err) => toast(err.message, 'err'));
  });

  delBtn.addEventListener('click', async () => {
    if (!existing) { handle.close(); return; }
    if (!(await confirmDialog({ title: 'Remove this holiday?', message: 'Classes on these dates will count in the timetable again.', confirmText: 'Remove', danger: true }))) return;
    busyBtn(delBtn, deleteRows('Holidays', [existing.id]), 'Removing…')
      .then(() => { toast('Removed', 'ok'); handle.close(true); if (onSaved) onSaved(); })
      .catch((err) => toast(err.message, 'err'));
  });
}

/* --------------------------------------------------------------------------
   Extra class
-------------------------------------------------------------------------- */
export function openExtraClass({ date = todayKey(), onSaved } = {}) {
  const picker = assignmentPicker({});
  const start = inputEl({ type: 'time', value: '17:00' });
  const end = inputEl({ type: 'time', value: '18:00' });
  const note = inputEl({ placeholder: 'Optional note (reason, venue…)', maxlength: 200 });
  const hoursEl = h('span', { class: 'strong' });

  const updateHours = () => {
    const s = parseHM(start.value); const e = parseHM(end.value);
    hoursEl.textContent = e > s ? durationLabel(e - s) : '—';
  };
  start.addEventListener('change', updateHours);
  end.addEventListener('change', updateHours);
  updateHours();

  const body = frag(
    h('div', { class: 'banner info' },
      h('span', { html: icon('clock') }),
      h('div', { class: 'grow' }, 'Extra classes are counted separately from regular timetable hours.')),
    field('Date', inputEl({ type: 'date', value: date, id: 'extra-date' })),
    picker.el,
    h('div', { class: 'grid2' }, field('Start', start), field('End', end)),
    h('div', { class: 'row between', style: { padding: '2px 0 10px' } },
      h('span', { class: 'small muted' }, 'Duration'), hoursEl),
    field('Note', note)
  );

  const saveBtn = h('button', { class: 'btn primary' }, 'Add extra class');
  const handle = openSheet({ title: 'Extra class', body, foot: frag(saveBtn) });

  saveBtn.addEventListener('click', () => {
    const v = picker.get();
    const d = document.getElementById('extra-date')?.value || date;
    const s = parseHM(start.value); const e = parseHM(end.value);
    if (!d) return toast('Choose a date', 'err');
    if (!v.facultyId) return toast('Choose faculty', 'err');
    if (!v.unitId) return toast('Choose a subject and unit', 'err');
    if (!(e > s)) return toast('End time must be after start time', 'err');
    busyBtn(saveBtn, saveRows('Extra_Classes', [{
      id: uid('ext'), date: d, start: toHM(s), end: toHM(e),
      hours: (e - s) / 60, facultyId: v.facultyId, subjectId: v.subjectId,
      unitId: v.unitId, subUnitId: v.subUnitId || '', note: note.value.trim(),
    }]), 'Saving…')
      .then(() => { toast('Extra class added', 'ok'); handle.close(true); if (onSaved) onSaved(); })
      .catch((err) => toast(err.message, 'err'));
  });
}

/* --------------------------------------------------------------------------
   Class actions (tap a class card)
-------------------------------------------------------------------------- */
export function openClassActions({ item, date, colorMode = 'faculty', onChanged, onOpenSubject } = {}) {
  if (!item || !item.assignment) return;
  const a = item.assignment;
  const slot = item.slot;
  const c = colorMode === 'subject' ? subjectColor(a.subjectId) : facultyColor(a.facultyId);
  const isCancelled = item.status === 'cancelled';
  const isSub = !!item.sub;

  const action = (iconName, title, desc, tone, fn) => h('button', { class: 'list-item', onClick: fn },
    h('span', { class: 'ico', style: tone ? { background: tone.bg, color: tone.fg } : {} }, h('span', { html: icon(iconName) })),
    h('div', { class: 'grow' }, h('div', { class: 't' }, title), desc ? h('div', { class: 'd' }, desc) : null),
    h('span', { class: 'chev' }, h('span', { html: icon('chevronRight') }))
  );

  const body = frag(
    h('div', { class: 'card', style: { marginBottom: '12px' } },
      h('div', { class: 'row', style: { gap: '10px' } },
        h('span', { style: { width: '5px', alignSelf: 'stretch', borderRadius: '999px', background: c } }),
        h('div', { class: 'grow' },
          h('div', { class: 'strong' }, subjectName(a.subjectId)),
          h('div', { class: 'small muted' }, unitPath(a.unitId) || 'No unit', a.subUnitId ? ` › ${unit(a.subUnitId)?.name || ''}` : '', ' · ', fmtRange(slot.start, slot.end)),
          h('div', { class: 'small', style: { marginTop: '3px' } },
            h('span', { class: 'dot', style: { background: facultyColor(isSub ? item.sub.substituteFacultyId : a.facultyId), display: 'inline-block', marginRight: '5px' } }),
            isSub ? `${facultyName(item.sub.substituteFacultyId)} (for ${facultyName(item.sub.originalFacultyId)})` : facultyName(a.facultyId)))
      )
    ),
    h('div', { class: 'list', style: { border: '0', boxShadow: 'none' } },
      action('edit', 'Edit this class', 'Change subject, unit or faculty for this date', null, () => {
        handle.close();
        openSlotEditor({ date, slotIndex: slot.i, onSaved: onChanged });
      }),
      action('swap', isSub ? 'Change substitution' : 'Record substitution', 'Another faculty takes this class', { bg: 'var(--warn-soft)', fg: 'var(--warn)' }, () => {
        handle.close();
        openSubstitution({ date, slotIndex: slot.i, onSaved: onChanged });
      }),
      isCancelled
        ? action('checkCircle', 'Mark as conducted', 'Restore this class for the date', { bg: '#e7f6ee', fg: 'var(--ok)' }, async () => {
          const d = dailyRowFor(date, slot.i);
          if (!d) return;
          handle.close();
          deleteRows('Daily_Timetable', [d.id]).then(() => { toast('Class restored', 'ok'); onChanged?.(); }).catch((e) => toast(e.message, 'err'));
        })
        : action('ban', 'Cancel this class', 'Counts as a missed hour for the faculty', { bg: 'var(--danger-soft)', fg: 'var(--danger)' }, async () => {
          const ok = await confirmDialog({ title: 'Cancel this class?', message: 'The scheduled hours will be recorded as missed for the faculty, subject and unit.', confirmText: 'Cancel class', danger: true });
          if (!ok) return;
          handle.close();
          const ops = [saveRows('Daily_Timetable', [{
            id: `dly_${date}_${slot.i}`, date, slotIndex: slot.i,
            start: toHM(slot.start), end: toHM(slot.end), type: 'cancel',
            subjectId: a.subjectId, unitId: a.unitId, subUnitId: a.subUnitId || '', facultyId: a.facultyId, note: '',
          }])];
          if (item.sub) ops.push(deleteRows('Substitutions', [item.sub.id]));
          Promise.all(ops).then(() => { toast('Class cancelled', 'ok'); onChanged?.(); }).catch((e) => toast(e.message, 'err'));
        }),
      action('chart', 'Trackers', 'See this subject in the trackers', null, () => {
        handle.close();
        onOpenSubject?.(a.subjectId);
      })
    )
  );

  const handle = openSheet({ title: fmtDateMed(date), body });
}

/* --------------------------------------------------------------------------
   Day actions (from Today / date view)
-------------------------------------------------------------------------- */
export function openDayActions({ date, onChanged, onOpenTimetable } = {}) {
  const hs = holidaysOn(date);
  const isHoliday = hs.length > 0;

  const item = (iconName, title, desc, onClick, tone = '') => h('button', {
    class: 'list-item', onClick,
  },
    h('span', { class: 'ico', style: tone ? { background: tone.bg, color: tone.fg } : {} }, h('span', { html: icon(iconName) })),
    h('div', { class: 'grow' }, h('div', { class: 't' }, title), desc ? h('div', { class: 'd' }, desc) : null),
    h('span', { class: 'chev' }, h('span', { html: icon('chevronRight') }))
  );

  const wrap = h('div', { class: 'list', style: { boxShadow: 'none', border: '0' } },
    item('swap', 'Record substitution', 'Another faculty takes a class', () => { handle.close(); pickSlotThen(date, openSubstitution); }),
    item('clock', 'Add extra class', 'Class outside regular hours', () => openExtraClass({ date, onSaved: onChanged })),
    item(isHoliday ? 'flag' : 'ban', isHoliday ? `Remove ${hs[0].type || 'holiday'}` : 'Mark holiday / event', isHoliday ? `Currently: ${hs[0].label || hs[0].type}` : 'Whole day excluded from missed hours', async () => {
      if (isHoliday) {
        handle.close();
        if (await confirmDialog({ title: 'Remove holiday?', message: 'Regular classes will count again on this date.', confirmText: 'Remove', danger: true })) {
          deleteRows('Holidays', [hs[0].id]).then(() => { toast('Holiday removed', 'ok'); onChanged?.(); }).catch((e) => toast(e.message, 'err'));
        }
      } else openHoliday({ date, onSaved: onChanged });
    }, isHoliday ? { bg: 'var(--warn-soft)', fg: 'var(--warn)' } : { bg: 'var(--danger-soft)', fg: 'var(--danger)' }),
    item('grid', 'Edit this day', 'Change individual periods', () => { handle.close(); onOpenTimetable?.(); })
  );

  const handle = openSheet({ title: fmtDateMed(date), body: wrap });
}

function pickSlotThen(date, fn) {
  const slots = buildSlots(state.settings);
  const wd = weekdayOf(date);
  const rows = slots.map((s) => {
    const d = dailyRowFor(date, s.i);
    const tpl = defaultRowFor(wd, s.i);
    const src = (d && d.type === 'override' ? d : null) || (d && d.type === 'cancel' ? null : tpl);
    const sub = substitutionFor(date, s.i);
    const name = src ? subjectName(src.subjectId) : 'Free';
    const fac = src ? facultyName(sub ? sub.substituteFacultyId : src.facultyId) : '';
    return h('button', {
      class: 'list-item', disabled: !src, onClick: () => { handle.close(); fn({ date, slotIndex: s.i }); },
    },
      h('span', { class: 'small mono muted', style: { width: '58px', flex: 'none' } }, fmtTime(s.start)),
      h('div', { class: 'grow' }, h('div', { class: 't' }, name), h('div', { class: 'd' }, fac || 'No class')),
      h('span', { class: 'chev' }, h('span', { html: icon('chevronRight') }))
    );
  });
  const handle = openSheet({ title: 'Which class?', body: h('div', { class: 'list', style: { border: '0', boxShadow: 'none' } }, rows) });
}

/* --------------------------------------------------------------------------
   Faculty form
-------------------------------------------------------------------------- */
export function openFacultyForm({ id = null, onSaved } = {}) {
  const f = id ? faculty(id) : null;
  const name = inputEl({ value: f?.name || '', placeholder: 'Full name', maxlength: 80 });
  const short = inputEl({ value: f?.short || '', placeholder: 'Initials (optional)', maxlength: 8 });
  const color = colorField(f?.color || PALETTE[state.data.Faculty.length % PALETTE.length]);
  const maxH = inputEl({ type: 'number', min: 0, max: 60, value: f?.maxWeeklyHours ?? '', placeholder: 'e.g. 18' });

  const body = frag(
    field('Name', name),
    h('div', { class: 'grid2' }, field('Short code', short), field('Max weekly hours', maxH, 'Optional')),
    field('Colour', color.el)
  );

  const saveBtn = h('button', { class: 'btn primary' }, f ? 'Save changes' : 'Add faculty');
  const delBtn = f ? h('button', { class: 'btn danger' }, 'Delete') : h('button', { class: 'btn ghost' }, 'Cancel');
  const handle = openSheet({ title: f ? 'Edit faculty' : 'Add faculty', body, foot: frag(delBtn, saveBtn) });

  saveBtn.addEventListener('click', () => {
    const nm = name.value.trim();
    if (!nm) return toast('Enter a name', 'err');
    const row = {
      id: f?.id || uid('fac'),
      name: nm,
      short: short.value.trim() || nm.split(/\s+/).map((w) => w[0]).join('').slice(0, 3).toUpperCase(),
      color: color.get(),
      maxWeeklyHours: maxH.value === '' ? '' : Number(maxH.value),
      active: true,
    };
    busyBtn(saveBtn, saveRows('Faculty', [row]), 'Saving…')
      .then(() => { toast('Faculty saved', 'ok'); handle.close(true); onSaved?.(); })
      .catch((e) => toast(e.message, 'err'));
  });

  delBtn.addEventListener('click', async () => {
    if (!f) { handle.close(); return; }
    const used = (
      state.data.Default_Timetable.some((r) => r.facultyId === f.id) ||
      state.data.Daily_Timetable.some((r) => r.facultyId === f.id) ||
      state.data.Substitutions.some((r) => r.originalFacultyId === f.id || r.substituteFacultyId === f.id) ||
      state.data.Extra_Classes.some((r) => r.facultyId === f.id) ||
      state.data.Units.some((r) => r.facultyId === f.id)
    );
    const ok = await confirmDialog({
      title: used ? 'Deactivate faculty?' : 'Delete faculty?',
      message: used
        ? 'This faculty member appears in the timetable or records. They will be hidden from pickers but history stays intact.'
        : 'This cannot be undone.',
      confirmText: used ? 'Deactivate' : 'Delete',
      danger: true,
    });
    if (!ok) return;
    busyBtn(delBtn, used ? saveRows('Faculty', [{ ...f, active: false }]) : deleteRows('Faculty', [f.id]), 'Working…')
      .then(() => { toast(used ? 'Faculty deactivated' : 'Faculty deleted', 'ok'); handle.close(true); onSaved?.(); })
      .catch((e) => toast(e.message, 'err'));
  });
}

/* --------------------------------------------------------------------------
   Subject form
-------------------------------------------------------------------------- */
export function openSubjectForm({ id = null, onSaved } = {}) {
  const s = id ? subject(id) : null;
  const name = inputEl({ value: s?.name || '', placeholder: 'Subject name', maxlength: 100 });
  const code = inputEl({ value: s?.code || '', placeholder: 'Code (optional)', maxlength: 20 });
  const color = colorField(s?.color || PALETTE[(state.data.Subjects.length + 4) % PALETTE.length]);

  const body = frag(
    field('Subject name', name),
    field('Code', code),
    field('Colour', color.el)
  );

  const saveBtn = h('button', { class: 'btn primary' }, s ? 'Save changes' : 'Add subject');
  const delBtn = s ? h('button', { class: 'btn danger' }, 'Delete') : h('button', { class: 'btn ghost' }, 'Cancel');
  const handle = openSheet({ title: s ? 'Edit subject' : 'Add subject', body, foot: frag(delBtn, saveBtn) });

  saveBtn.addEventListener('click', () => {
    const nm = name.value.trim();
    if (!nm) return toast('Enter a subject name', 'err');
    busyBtn(saveBtn, saveRows('Subjects', [{
      id: s?.id || uid('sub'), name: nm, code: code.value.trim(), color: color.get(), active: true,
    }]), 'Saving…')
      .then(() => { toast('Subject saved', 'ok'); handle.close(true); onSaved?.(); })
      .catch((e) => toast(e.message, 'err'));
  });

  delBtn.addEventListener('click', async () => {
    if (!s) { handle.close(); return; }
    const units = state.data.Units.filter((u) => u.subjectId === s.id);
    const used = state.data.Default_Timetable.some((r) => r.subjectId === s.id) ||
      state.data.Daily_Timetable.some((r) => r.subjectId === s.id) ||
      state.data.Extra_Classes.some((r) => r.subjectId === s.id);
    if (used || units.length) {
      const ok = await confirmDialog({
        title: 'Deactivate subject?', message: 'It appears in the timetable or has units. It will be hidden from pickers but records stay intact.', confirmText: 'Deactivate', danger: true,
      });
      if (!ok) return;
      busyBtn(delBtn, saveRows('Subjects', [{ ...s, active: false }]), 'Working…')
        .then(() => { toast('Subject deactivated', 'ok'); handle.close(true); onSaved?.(); })
        .catch((e) => toast(e.message, 'err'));
    } else {
      if (!(await confirmDialog({ title: 'Delete subject?', message: 'This cannot be undone.', confirmText: 'Delete', danger: true }))) return;
      busyBtn(delBtn, deleteRows('Subjects', [s.id]), 'Working…')
        .then(() => { toast('Subject deleted', 'ok'); handle.close(true); onSaved?.(); })
        .catch((e) => toast(e.message, 'err'));
    }
  });
}

/* --------------------------------------------------------------------------
   Unit form
-------------------------------------------------------------------------- */
export function openUnitForm({ id = null, subjectId = '', parentUnitId = '', onSaved } = {}) {
  const u = id ? unit(id) : null;
  const hasChildren = !!(u && state.data.Units.some((x) => String(x.parentUnitId) === String(u.id)));
  const subjSel = selectEl(
    [{ value: '', label: 'Select subject…' }, ...activeSubjects().map((s) => ({ value: s.id, label: s.name }))],
    u?.subjectId || subjectId
  );
  const name = inputEl({ value: u?.name || '', placeholder: 'e.g. Unit 1 — Introduction / Part A', maxlength: 100 });

  const parentSel = h('select', { class: 'input' });
  function fillParents() {
    const list = topLevelUnits(subjSel.value).filter((x) => !u || String(x.id) !== String(u.id));
    parentSel.innerHTML = '';
    const none = document.createElement('option');
    none.value = '';
    none.textContent = 'None — top-level unit';
    parentSel.appendChild(none);
    list.forEach((x) => {
      const o = document.createElement('option');
      o.value = x.id;
      o.textContent = x.name;
      parentSel.appendChild(o);
    });
    const wanted = parentUnitId || u?.parentUnitId || '';
    if (wanted && list.some((x) => String(x.id) === String(wanted))) parentSel.value = wanted;
  }
  fillParents();
  subjSel.addEventListener('change', fillParents);

  const facSel = selectEl(
    [{ value: '', label: 'Unassigned' }, ...activeFaculty().map((f) => ({ value: f.id, label: f.name }))],
    u?.facultyId || ''
  );
  const sort = inputEl({ type: 'number', value: u?.sort ?? '', placeholder: 'Order' });

  const body = frag(
    field('Subject', subjSel),
    field('Parent unit', parentSel, hasChildren
      ? 'This unit has sub-units, so it must stay top-level.'
      : 'Leave as “None” for a normal unit, or choose a parent to make this a sub-unit.'),
    field('Unit name', name),
    field('Assigned faculty', facSel, 'A sub-unit can have a different faculty from its parent.'),
    field('Display order', sort, 'Optional, lower numbers appear first')
  );

  if (hasChildren) { parentSel.disabled = true; parentSel.value = ''; }

  const saveBtn = h('button', { class: 'btn primary' }, u ? 'Save changes' : 'Add unit');
  const delBtn = u ? h('button', { class: 'btn danger' }, 'Delete') : h('button', { class: 'btn ghost' }, 'Cancel');
  const handle = openSheet({ title: u ? 'Edit unit' : 'Add unit', body, foot: frag(delBtn, saveBtn) });

  saveBtn.addEventListener('click', () => {
    if (!subjSel.value) return toast('Choose a subject', 'err');
    const nm = name.value.trim();
    if (!nm) return toast('Enter a unit name', 'err');
    if (parentSel.value && state.backendVersion && compareVersions(state.backendVersion, '1.2.0') < 0) {
      return toast(`Apps Script v${state.backendVersion} is deployed. Update Code.gs to v1.2.0 before adding sub-units.`, 'err', 6000);
    }
    busyBtn(saveBtn, saveRows('Units', [{
      id: u?.id || uid('unit'), subjectId: subjSel.value, name: nm,
      facultyId: facSel.value, parentUnitId: parentSel.value || '',
      sort: sort.value === '' ? '' : Number(sort.value), active: true,
    }]), 'Saving…')
      .then(() => { toast('Unit saved', 'ok'); handle.close(true); onSaved?.(); })
      .catch((e) => toast(e.message, 'err'));
  });

  delBtn.addEventListener('click', async () => {
    if (!u) { handle.close(); return; }
    const children = state.data.Units.filter((x) => String(x.parentUnitId) === String(u.id));
    const used = children.length > 0 ||
      state.data.Default_Timetable.some((r) => r.unitId === u.id || r.subUnitId === u.id) ||
      state.data.Daily_Timetable.some((r) => r.unitId === u.id || r.subUnitId === u.id) ||
      state.data.Extra_Classes.some((r) => r.unitId === u.id || r.subUnitId === u.id);
    if (used) {
      const ok = await confirmDialog({
        title: 'Deactivate unit?',
        message: children.length
          ? 'This unit has sub-units. Deactivating it hides it from pickers; the sub-units stay in the records.'
          : 'It is used in the timetable. It will be hidden from pickers but records stay intact.',
        confirmText: 'Deactivate', danger: true,
      });
      if (!ok) return;
      busyBtn(delBtn, saveRows('Units', [{ ...u, active: false }]), 'Working…')
        .then(() => { toast('Unit deactivated', 'ok'); handle.close(true); onSaved?.(); })
        .catch((e) => toast(e.message, 'err'));
    } else {
      if (!(await confirmDialog({ title: 'Delete unit?', message: 'This cannot be undone.', confirmText: 'Delete', danger: true }))) return;
      busyBtn(delBtn, deleteRows('Units', [u.id]), 'Working…')
        .then(() => { toast('Unit deleted', 'ok'); handle.close(true); onSaved?.(); })
        .catch((e) => toast(e.message, 'err'));
    }
  });
}

/* --------------------------------------------------------------------------
   Academic period
-------------------------------------------------------------------------- */
export function openPeriodForm({ onSaved } = {}) {
  const p = period() || {};
  const label = inputEl({ value: p.label || 'Academic Year', maxlength: 60 });
  const ys = inputEl({ type: 'date', value: p.yearStart || '' });
  const ms = inputEl({ type: 'date', value: p.midsem || '' });
  const ye = inputEl({ type: 'date', value: p.yearEnd || '' });

  const body = frag(
    h('div', { class: 'banner info' },
      h('span', { html: icon('info') }),
      h('div', { class: 'grow' }, 'All statistics are split into before midsem, after midsem and overall.')),
    field('Label', label),
    field('Academic year starts', ys),
    field('Mid-semester date', ms, 'Dates before this are "Before Midsem".'),
    field('Academic year ends', ye)
  );

  const saveBtn = h('button', { class: 'btn primary' }, 'Save period');
  const handle = openSheet({ title: 'Academic period', body, foot: frag(saveBtn) });

  saveBtn.addEventListener('click', () => {
    if (!ys.value || !ye.value || !ms.value) return toast('All three dates are required', 'err');
    if (!(ys.value < ms.value && ms.value <= ye.value)) return toast('Dates must be in order: start < midsem ≤ end', 'err');
    busyBtn(saveBtn, saveRows('Academic_Periods', [{
      id: p.id || 'period_main', label: label.value.trim() || 'Academic Year',
      yearStart: ys.value, midsem: ms.value, yearEnd: ye.value,
    }]), 'Saving…')
      .then(() => { toast('Period saved', 'ok'); handle.close(true); onSaved?.(); })
      .catch((e) => toast(e.message, 'err'));
  });
}

/* --------------------------------------------------------------------------
   Working hours / lunch / slot length
-------------------------------------------------------------------------- */
export function openScheduleSettings({ onSaved } = {}) {
  const s = state.settings;
  const dayStart = inputEl({ type: 'time', value: s.dayStart || '09:00' });
  const dayEnd = inputEl({ type: 'time', value: s.dayEnd || '17:00' });
  const lunchStart = inputEl({ type: 'time', value: s.lunchStart || '13:00' });
  const lunchEnd = inputEl({ type: 'time', value: s.lunchEnd || '14:00' });
  const slotLen = selectEl([
    { value: 30, label: '30 minutes' }, { value: 45, label: '45 minutes' },
    { value: 60, label: '60 minutes' }, { value: 90, label: '90 minutes' },
  ], String(s.slotMinutes || 60));
  const dayToggles = DAY_NAMES.map((name, i) => {
    const cb = h('input', { type: 'checkbox' });
    cb.checked = (s.workingDays || []).includes(i);
    cb.dataset.day = i;
    return h('label', { class: 'row', style: { gap: '8px', padding: '5px 0', fontSize: '13.5px' } },
      h('span', { class: 'toggle sm' },
        cb,
        h('span', {})
      ),
      name
    );
  });

  const body = frag(
    h('div', { class: 'section-title' }, 'Working hours'),
    h('div', { class: 'grid2' }, field('Start', dayStart), field('End', dayEnd)),
    h('div', { class: 'grid2' }, field('Lunch starts', lunchStart), field('Lunch ends', lunchEnd)),
    field('Period length', slotLen),
    h('div', { class: 'hint' }, 'Lunch is always excluded from teaching hours.'),
    h('div', { class: 'section-title' }, 'Working days'),
    h('div', {}, dayToggles),
    h('div', { class: 'banner warn', style: { marginTop: '10px' } },
      h('span', { html: icon('alert') }),
      h('div', { class: 'grow' }, 'Changing the period length or hours changes the slot grid. Existing timetable entries stay in their slot index, so review the timetable after saving.'))
  );

  const saveBtn = h('button', { class: 'btn primary' }, 'Save schedule');
  const handle = openSheet({ title: 'Working schedule', body, foot: frag(saveBtn) });

  saveBtn.addEventListener('click', async () => {
    const ds = parseHM(dayStart.value); const de = parseHM(dayEnd.value);
    const ls = parseHM(lunchStart.value); const le = parseHM(lunchEnd.value);
    if (!(de > ds)) return toast('End time must be after start time', 'err');
    if (!(le > ls)) return toast('Lunch end must be after lunch start', 'err');
    if (ls < ds || le > de) return toast('Lunch must be inside working hours', 'err');
    const days = dayToggles.map((l) => l.querySelector('input')).filter((c) => c.checked).map((c) => Number(c.dataset.day));
    if (!days.length) return toast('Select at least one working day', 'err');

    if (hasPending()) {
      const ok = await confirmDialog({
        title: 'Push queued changes first?',
        message: `You have ${pendingCount()} local change(s). Changing the period grid can misalign timetable entries that are still waiting in the queue, so push them before saving the new schedule.`,
        confirmText: 'Push, then save',
        cancelText: 'Cancel',
      });
      if (!ok) return;
      try {
        await busyBtn(saveBtn, pushPending(), 'Pushing…');
        toast('Queued changes pushed', 'ok');
      } catch (e) {
        toast(e.message || 'Could not push', 'err');
        return;
      }
    }

    busyBtn(saveBtn, saveSettings({
      workingDays: days, dayStart: dayStart.value, dayEnd: dayEnd.value,
      lunchStart: lunchStart.value, lunchEnd: lunchEnd.value, slotMinutes: Number(slotLen.value),
    }), 'Saving…')
      .then(() => { toast('Schedule saved locally', 'ok'); handle.close(true); onSaved?.(); })
      .catch((e) => toast(e.message, 'err'));
  });
}

/* --------------------------------------------------------------------------
   Connection settings
-------------------------------------------------------------------------- */
export function openConnection({ onDone } = {}) {
  const endpointVal = localStorage.getItem('tt.endpoint') || '';
  const keyVal = localStorage.getItem('tt.key') || '';
  const endpoint = inputEl({ value: endpointVal, placeholder: 'https://script.google.com/macros/s/…/exec', autocapitalize: 'off', spellcheck: false });
  const key = inputEl({ value: keyVal, placeholder: 'Optional access key', autocapitalize: 'off', spellcheck: false });
  const status = h('div', { class: 'banner info', style: { display: 'none' } });

  const setStatus = (msg, type = 'info') => {
    status.className = `banner ${type}`;
    status.innerHTML = '';
    status.append(h('span', { html: icon(type === 'err' ? 'alert' : type === 'ok' ? 'checkCircle' : 'info') }), h('div', { class: 'grow' }, msg));
    status.style.display = '';
  };

  const testBtn = h('button', { class: 'btn sm' }, 'Test connection');

  const body = frag(
    h('p', { class: 'small muted', style: { marginBottom: '12px' } },
      'Paste the Apps Script Web App URL (it ends with ', h('b', {}, '/exec'), '). Each device stores its own connection, so you can point this app at a different Google Sheet or account at any time.'),
    field('Web App URL', endpoint),
    field('Access key', key, 'Only needed if you set one in the Apps Script properties.'),
    status,
    h('div', { class: 'row', style: { gap: '8px', marginTop: '4px' } }, testBtn)
  );

  const saveBtn = h('button', { class: 'btn primary' }, 'Save & sync');
  const handle = openSheet({ title: 'Connection', body, foot: frag(saveBtn) });

  testBtn.addEventListener('click', async () => {
    const prevEndpoint = localStorage.getItem('tt.endpoint');
    const prevKey = localStorage.getItem('tt.key');
    try {
      localStorage.setItem('tt.endpoint', normalizeEndpoint(endpoint.value));
      localStorage.setItem('tt.key', key.value.trim());
      const { call } = await import('./api.js');
      const res = await call('ping');
      setStatus(`Connected${res.version ? ` · API v${res.version}` : ''}.${res.sheets ? ` ${res.sheets} sheets found.` : ''}`, 'ok');
    } catch (err) {
      if (prevEndpoint) localStorage.setItem('tt.endpoint', prevEndpoint); else localStorage.removeItem('tt.endpoint');
      if (prevKey) localStorage.setItem('tt.key', prevKey); else localStorage.removeItem('tt.key');
      setStatus(err.message || 'Connection failed', 'err');
    }
  });

  saveBtn.addEventListener('click', async () => {
    const raw = normalizeEndpoint(endpoint.value);
    const previous = getEndpoint();
    if (!raw) {
      if (hasPending()) {
        const ok = await confirmDialog({
          title: 'Discard local changes?',
          message: `${pendingCount()} change(s) have not been pushed to the current sheet. Disconnecting will discard them.`,
          confirmText: 'Discard and disconnect',
          danger: true,
        });
        if (!ok) return;
        clearPending();
      }
      localStorage.removeItem('tt.endpoint');
      onDone?.();
      handle.close(true);
      return;
    }
    if (!/^https:\/\//.test(raw)) return toast('URL must start with https://', 'err');
    if (looksLikeSheetUrl(raw)) return toast('That is the spreadsheet link. Use the Apps Script Web App URL that ends with /exec.', 'err');

    if (hasPending() && raw !== previous) {
      const ok = await confirmDialog({
        title: 'Unpushed changes for the current sheet',
        message: `${pendingCount()} local change(s) belong to the sheet you are leaving. They cannot be pushed to the new sheet, so they will be discarded.`,
        confirmText: 'Switch and discard',
        danger: true,
      });
      if (!ok) return;
      clearPending();
    }

    busyBtn(saveBtn, (async () => {
      localStorage.setItem('tt.endpoint', raw);
      localStorage.setItem('tt.key', key.value.trim());
      const { sync, clearCache } = await import('./store.js');
      clearCache();
      await sync();
    })(), 'Connecting…')
      .then(() => { toast('Connected', 'ok'); handle.close(true); onDone?.(); })
      .catch((err) => toast(err.message || 'Connection failed', 'err'));
  });
}
