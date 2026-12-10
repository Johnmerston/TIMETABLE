/* Paste-a-day-schedule. Text from the class reps is parsed, matched against
   the faculty list, previewed, then written as daily overrides in one go.
   Sub-units are intentionally left blank — they are recorded by hand later. */

import {
  h, frag, icon, openSheet, confirmDialog, toast, field, inputEl, selectEl,
  PALETTE, fmtHours, alpha, inkOn,
} from './ui.js';
import {
  state, saveRows, uid, activeFaculty, unit, subjectName, facultyName,
  topLevelUnits, subUnitsOf, unitsForFaculty, unitPath, facultyColor,
  hasPending, pendingCount, pushPending, clearPending,
} from './store.js';
import {
  buildSlots, weekdayOf, toHM, fmtTime, fmtDateLong, fmtTime as _ft, DAY_NAMES, todayKey, durationLabel,
} from './time.js';
import { defaultRowFor, dailyRowFor } from './stats.js';
import { normalizeEndpoint, looksLikeSheetUrl, getEndpoint } from './api.js';
import { parseSchedule, matchFaculty, cleanFacultyName } from './schedule-import.js';
import { compareVersions } from './store.js';

/* -------------------------------------------------------------------------- */
export function openPasteSchedule({ date = todayKey(), onApplied } = {}) {
  const slots = buildSlots(state.settings);
  const input = h('textarea', {
    class: 'input',
    rows: 6,
    spellcheck: false,
    placeholder: 'Paste the schedule here, e.g.\n\n11th December (Friday)\n09:00 am - 11:00 am\nDr. Pranav Vyas Sir\n(MB-BT)',
    style: { fontFamily: 'inherit', minHeight: '110px' },
  });
  const preview = h('div', { class: 'stack', style: { gap: '9px', marginTop: '10px' } });
  const info = h('div', { class: 'tiny muted', style: { margin: '8px 2px 0' } });
  const clearChk = h('input', { type: 'checkbox' });
  const clearRow = h('label', { class: 'row', style: { gap: '8px', fontSize: '12.5px', marginTop: '10px', display: 'none' } },
    clearChk, h('span', { class: 'grow' }, ''));
  const applyBtn = h('button', { class: 'btn primary', disabled: true }, 'Apply');

  let entries = [];
  let targetDate = date;
  let clearCount = 0;
  let scheduleWarnings = [];

  const handle = openSheet({
    title: 'Paste schedule',
    body: frag(
      h('div', { class: 'banner info', style: { marginBottom: '10px' } },
        h('span', { html: icon('info') }),
        h('div', { class: 'grow' }, 'Paste the circulated schedule. Names are matched automatically; anything in brackets is ignored.')),
      input,
      info,
      preview,
      clearRow
    ),
    foot: frag(
      h('button', { class: 'btn', onClick: () => handle.close() }, 'Cancel'),
      applyBtn
    ),
  });

  const rerender = () => renderPreview();
  const scheduleParse = debounce(() => {
    const text = input.value;
    if (!text.trim()) {
      entries = [];
      preview.replaceChildren();
      info.textContent = '';
      clearRow.style.display = 'none';
      applyBtn.disabled = true;
      return;
    }
    const p = parseSchedule(text, { year: (date || todayKey()).slice(0, 4) });
    const previous = new Map(entries.map((e) => [`${e.timeLabel}|${e.name}`, e]));
    entries = p.entries.map((e) => {
      const old = previous.get(`${e.timeLabel}|${e.name}`);
      return old ? { ...old, ...e, facultyId: old.facultyId, unitId: old.unitId, subUnitId: old.subUnitId, skipped: old.skipped } : e;
    });
    targetDate = p.header?.date || date;
    scheduleWarnings = p.warnings;
    renderPreview();
  }, 350);

  input.addEventListener('input', scheduleParse);

  function coverage(entry) {
    const covered = slots.filter((s) => s.start >= entry.start && s.end <= entry.end);
    const aligned = covered.length > 0
      && covered[0].start === entry.start
      && covered[covered.length - 1].end === entry.end;
    const inRange = entry.start >= (slots[0]?.start ?? 0)
      && entry.end <= (slots[slots.length - 1]?.end ?? 0);
    return { covered, aligned, inRange };
  }

  function resolveDefaults() {
    const list = activeFaculty();
    entries.forEach((e) => {
      const cov = coverage(e);
      e.covered = cov.covered;
      e.aligned = cov.aligned;
      if (e.facultyId === undefined) {
        const m = matchFaculty(e.name, list);
        e.match = m;
        if (m.status === 'matched') e.facultyId = m.facultyId;
        else if (m.status === 'ambiguous' && m.candidates?.length) e.facultyId = m.candidates[0].id;
        else e.facultyId = '__new__';
      }
      if (!e.facultyId || e.facultyId === '__new__') return;
      const opts = unitsForFaculty(e.facultyId);
      if (e.unitId === undefined) {
        if (opts.length === 1) e.unitId = opts[0].id;
        else {
          const tpl = defaultRowFor(weekdayOf(targetDate), cov.covered[0]?.i);
          e.unitId = tpl?.unitId && opts.some((u) => String(u.id) === String(tpl.unitId)) ? tpl.unitId : '';
        }
      }
      if (e.subUnitId === undefined) e.subUnitId = '';
    });
  }

  function renderPreview() {
    resolveDefaults();
    preview.replaceChildren();
    const day = weekdayOf(targetDate);
    const dayName = DAY_NAMES[day];

    const coveredSet = new Set();
    entries.forEach((e) => {
      if (!e.skipped && e.aligned) e.covered.forEach((s) => coveredSet.add(s.i));
    });
    const templateRows = slots.map((s) => defaultRowFor(day, s.i)).filter(Boolean);
    clearCount = templateRows.filter((t) => !coveredSet.has(Number(t.slotIndex))).length;

    info.textContent = entries.length
      ? `${entries.length} entr${entries.length === 1 ? 'y' : 'ies'} · applying to ${fmtDateLong(targetDate)}`
      : 'No time ranges found. Check the format.';

    if (targetDate !== date) {
      info.appendChild(h('span', { style: { color: 'var(--brand)' } }, ` · detected in the paste`));
    }

    scheduleWarnings.forEach((w) => {
      preview.appendChild(h('div', { class: 'banner warn', style: { padding: '8px 10px' } },
        h('span', { html: icon('alert') }), h('div', { class: 'grow' }, w)));
    });

    entries.forEach((e, index) => preview.appendChild(entryCard(e, index)));

    if (clearCount > 0) {
      clearRow.style.display = '';
      clearRow.querySelector('.grow').textContent =
        `${clearCount} template class${clearCount === 1 ? '' : 'es'} on this date ${clearCount === 1 ? 'is' : 'are'} not in the paste. Clear ${clearCount === 1 ? 'it' : 'them'} (counts as missed).`;
    } else {
      clearRow.style.display = 'none';
    }

    const unresolved = entries.filter((e) => !e.skipped && (
      !e.facultyId || !e.unitId || !e.aligned || (e.facultyId === '__new__' && !e.name)
    ));
    applyBtn.disabled = !entries.length || unresolved.length > 0;
    applyBtn.textContent = entries.length
      ? (unresolved.length ? `Resolve ${unresolved.length} entr${unresolved.length === 1 ? 'y' : 'ies'}` : `Apply ${entries.filter((e) => !e.skipped).length} entr${entries.filter((e) => !e.skipped).length === 1 ? 'y' : 'ies'}`)
      : 'Apply';
  }

  function facultySelect(e) {
    const el = h('select', { class: 'input' });
    const none = document.createElement('option');
    none.value = '';
    none.textContent = 'Choose faculty…';
    el.appendChild(none);

    const newOpt = document.createElement('option');
    newOpt.value = '__new__';
    newOpt.textContent = `➕ Create “${e.name || 'new faculty'}”`;
    el.appendChild(newOpt);

    activeFaculty().forEach((f) => {
      const o = document.createElement('option');
      o.value = f.id;
      o.textContent = f.name;
      el.appendChild(o);
    });
    el.value = e.facultyId || '';
    el.addEventListener('change', () => {
      e.facultyId = el.value;
      e.unitId = undefined;
      e.subUnitId = '';
      renderPreview();
    });
    return el;
  }

  function unitSelect(e) {
    const list = e.facultyId && e.facultyId !== '__new__' ? unitsForFaculty(e.facultyId) : [];
    const any = list.length ? list : topLevelUnits();
    const el = h('select', { class: 'input' });
    const none = document.createElement('option');
    none.value = '';
    none.textContent = any.length ? 'Choose unit…' : 'No units — add one in Settings';
    el.appendChild(none);

    const groups = new Map();
    any.forEach((u) => {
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
        if (String(u.id) === String(e.unitId)) o.selected = true;
        og.appendChild(o);
      });
      el.appendChild(og);
    });
    if (e.unitId) el.value = e.unitId;
    el.addEventListener('change', () => {
      e.unitId = el.value;
      e.subUnitId = '';
      renderPreview();
    });
    return el;
  }

  function subUnitSelect(e) {
    const children = subUnitsOf(e.unitId);
    if (!children.length) return null;
    const el = h('select', { class: 'input' });
    const blank = document.createElement('option');
    blank.value = '';
    blank.textContent = '— (leave blank)';
    el.appendChild(blank);
    children.forEach((su) => {
      const o = document.createElement('option');
      o.value = su.id;
      o.textContent = su.name;
      if (String(su.id) === String(e.subUnitId)) o.selected = true;
      el.appendChild(o);
    });
    el.addEventListener('change', () => { e.subUnitId = el.value; });
    return el;
  }

  function entryCard(e) {
    const cov = coverage(e);
    const status = [];
    if (e.skipped) status.push(h('span', { class: 'chip' }, 'Skipped'));
    else if (!e.aligned) status.push(h('span', { class: 'chip danger' }, 'Not aligned to periods'));
    else status.push(h('span', { class: 'chip ok' }, `${cov.covered.length} period${cov.covered.length === 1 ? '' : 's'}`));

    if (e.match?.status === 'ambiguous' && !e.skipped) status.push(h('span', { class: 'chip warn' }, 'Multiple matches'));
    if (e.facultyId === '__new__' && !e.skipped) status.push(h('span', { class: 'chip warn' }, 'New faculty'));

    const card = h('div', { class: 'card', style: { padding: '11px', opacity: e.skipped ? '.55' : '1' } },
      h('div', { class: 'row between', style: { gap: '6px' } },
        h('div', { class: 'row', style: { gap: '6px', minWidth: 0 } },
          h('span', { class: 'small mono strong' }, e.timeLabel),
          h('span', { class: 'tiny muted' }, e.end > e.start ? durationLabel((e.end - e.start) / 60 * 60) : '')),
        h('button', {
          class: 'btn sm ghost', style: { padding: '2px 8px' },
          onClick: () => { e.skipped = !e.skipped; renderPreview(); },
        }, e.skipped ? 'Include' : 'Skip')),
      h('div', { class: 'tiny', style: { marginTop: '2px' } },
        h('span', { class: 'strong' }, e.name || '(no name)'),
        e.name ? h('span', { class: 'muted' }, e.match?.confidence === 'fuzzy' ? ' · fuzzy match' : '') : null),
      h('div', { class: 'wrap', style: { marginTop: '6px' } }, status),
      h('div', { style: { marginTop: '8px', display: 'grid', gap: '7px' } },
        field('Faculty', facultySelect(e)),
        e.facultyId ? field('Subject & unit', unitSelect(e)) : null,
        e.unitId ? subUnitSelect(e) : null
      )
    );
    return card;
  }

  applyBtn.addEventListener('click', async () => {
    const valid = entries.filter((e) => !e.skipped);
    if (!valid.length) return toast('Nothing to apply', 'err');
    if (valid.some((e) => e.subUnitId) && state.backendVersion && compareVersions(state.backendVersion, '1.2.0') < 0) {
      return toast(`Apps Script v${state.backendVersion} is deployed. Update Code.gs to v1.2.0 to store sub-units.`, 'err', 6000);
    }
    if (valid.some((e) => !e.aligned)) return toast('Some entries do not line up with the period grid', 'err');
    if (valid.some((e) => !e.facultyId || !e.unitId || (e.facultyId === '__new__' && !e.name))) return toast('Resolve every entry first', 'err');

    const day = weekdayOf(targetDate);
    const newFaculty = [];
    const createdByKey = new Map();
    const dailyRows = [];
    const coveredSet = new Set();

    valid.forEach((e) => {
      let facId = e.facultyId;
      if (facId === '__new__') {
        const key = (e.name || '').toLowerCase();
        if (!createdByKey.has(key)) {
          const id = uid('fac');
          createdByKey.set(key, id);
          newFaculty.push({
            id,
            name: e.name,
            short: e.name.split(/\s+/).slice(-2).map((w) => w[0]).join('').toUpperCase(),
            color: PALETTE[(state.data.Faculty.length + newFaculty.length) % PALETTE.length],
            maxWeeklyHours: '',
            active: true,
          });
        }
        facId = createdByKey.get(key);
      }
      const u = unit(e.unitId);
      if (!u) return;
      e.covered.forEach((s) => {
        coveredSet.add(s.i);
        const existing = dailyRowFor(targetDate, s.i);
        const tpl = defaultRowFor(day, s.i);
        const current = existing && existing.type === 'override' ? existing : (!existing ? tpl : null);
        const same = current
          && String(current.subjectId) === String(u.subjectId)
          && String(current.unitId) === String(e.unitId)
          && String(current.facultyId) === String(facId)
          && String(current.subUnitId || '') === String(e.subUnitId || '');
        if (same) return;
        dailyRows.push({
          id: `dly_${targetDate}_${s.i}`, date: targetDate, slotIndex: s.i,
          start: toHM(s.start), end: toHM(s.end), type: 'override',
          subjectId: u.subjectId, unitId: e.unitId, subUnitId: e.subUnitId || '',
          facultyId: facId, note: 'Pasted schedule',
        });
      });
    });

    if (clearChk.checked) {
      slots.forEach((s) => {
        if (coveredSet.has(s.i)) return;
        const tpl = defaultRowFor(day, s.i);
        if (!tpl) return;
        const existing = dailyRowFor(targetDate, s.i);
        if (existing && existing.type === 'cancel') return;
        dailyRows.push({
          id: `dly_${targetDate}_${s.i}`, date: targetDate, slotIndex: s.i,
          start: toHM(s.start), end: toHM(s.end), type: 'cancel',
          subjectId: tpl.subjectId, unitId: tpl.unitId, subUnitId: tpl.subUnitId || '',
          facultyId: tpl.facultyId, note: 'Cleared by pasted schedule',
        });
      });
    }

    try {
      if (newFaculty.length) await saveRows('Faculty', newFaculty);
      if (dailyRows.length) await saveRows('Daily_Timetable', dailyRows);
      toast(`${valid.length} entr${valid.length === 1 ? 'y' : 'ies'} applied locally · push to save`, 'ok', 4200);
      handle.close(true);
      onApplied?.(targetDate);
    } catch (err) {
      toast(err.message || 'Could not apply the schedule', 'err');
    }
  });

  setTimeout(() => input.focus(), 250);
}

function debounce(fn, ms) {
  let t = null;
  return (...args) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...args), ms);
  };
}

function initials(name) {
  return String(name || '').split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
}
