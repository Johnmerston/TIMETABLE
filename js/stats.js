/* Analytics engine.
   Everything is computed from the raw records in the sheet; the Apps Script
   side only stores data. A full academic year is ~260 teaching days x 7 slots,
   so a complete recomputation is cheap and always consistent. */

import { state, period, dayStatus } from './store.js';
import { buildSlots, todayKey, weekdayOf, addDays, parseKey } from './time.js';

const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);

export function acc() {
  return {
    scheduled: 0,   // planned hours assigned to this faculty / subject / unit
    own: 0,         // taught their own scheduled class
    subIn: 0,       // taught someone else's class
    subOut: 0,      // their class taught by someone else
    missed: 0,      // scheduled but neither they nor a substitute taught
    extra: 0,       // classes outside the timetable / added on a date
    cancelled: 0,   // explicitly cancelled slots
  };
}

function sumAcc(a, b) {
  const out = acc();
  for (const k of Object.keys(out)) out[k] = (a?.[k] || 0) + (b?.[k] || 0);
  return out;
}

function addTo(map, id, bucket, field, hours) {
  if (!id) return;
  let e = map.get(id);
  if (!e) { e = { before: acc(), after: acc(), all: acc() }; map.set(id, e); }
  e[bucket][field] += hours;
  e.all[field] += hours;
}

/* Hours actually taught, split by subject and the faculty who taught them. */
function addToSubjFac(map, subjectId, facultyId, bucket, hours) {
  if (!subjectId || !facultyId) return;
  const key = `${subjectId}|${facultyId}`;
  let e = map.get(key);
  if (!e) { e = { subjectId, facultyId, before: 0, after: 0, all: 0 }; map.set(key, e); }
  e[bucket] += hours;
  e.all += hours;
}

export function slotHours(slots) {
  if (!slots.length) return 1;
  return (slots[0].end - slots[0].start) / 60;
}

/* --------------------------------------------------------------------------
   Date range
-------------------------------------------------------------------------- */
export function statsRange(includeFuture = false) {
  const p = period() || {};
  const today = todayKey();
  const start = p.yearStart || `${new Date().getFullYear()}-01-01`;
  let end = p.yearEnd || `${new Date().getFullYear()}-12-31`;
  if (!includeFuture && today < end) end = today;
  return { start, end, today, midsem: p.midsem || '', configured: !!(p.yearStart && p.yearEnd && p.midsem) };
}

function bucketFor(date, midsem) {
  if (!midsem) return 'after';
  return date < midsem ? 'before' : 'after';
}

function holidayFor(date) {
  const hs = state.data.Holidays;
  for (let i = 0; i < hs.length; i++) {
    const h = hs[i];
    if (h.dateStart <= date && (!h.dateEnd || h.dateEnd >= date)) return h;
  }
  return null;
}

/* --------------------------------------------------------------------------
   Day resolution — one date, every slot.
-------------------------------------------------------------------------- */
export function resolveDay(date) {
  const settings = state.settings;
  const slots = buildSlots(settings);
  const wd = weekdayOf(date);
  const today = todayKey();
  const holiday = holidayFor(date);
  const isWorkingDay = state.settings.workingDays.includes(wd);

  const tplBySlot = new Map();
  state.data.Default_Timetable.forEach((r) => {
    if (Number(r.day) === wd) tplBySlot.set(Number(r.slotIndex), r);
  });
  const dailyBySlot = new Map();
  state.data.Daily_Timetable.forEach((r) => {
    if (r.date === date) dailyBySlot.set(Number(r.slotIndex), r);
  });
  const subBySlot = new Map();
  state.data.Substitutions.forEach((r) => {
    if (r.date === date) subBySlot.set(Number(r.slotIndex), r);
  });

  const items = slots.map((s) => {
    const d = dailyBySlot.get(s.i);
    const tpl = tplBySlot.get(s.i);
    const sub = subBySlot.get(s.i);
    const time = { start: s.start, end: s.end, index: s.i };

    if (holiday || !isWorkingDay) {
      return { ...time, status: 'holiday', slot: s, assignment: null, daily: d, sub: null, holiday };
    }
    if (d && d.type === 'cancel') {
      return {
        ...time, status: 'cancelled', slot: s, daily: d, sub,
        assignment: {
          subjectId: d.subjectId || tpl?.subjectId,
          unitId: d.unitId || tpl?.unitId,
          subUnitId: d.subUnitId || tpl?.subUnitId || '',
          facultyId: d.facultyId || tpl?.facultyId,
          note: d.note,
        },
      };
    }
    const src = d && d.type === 'override' ? d : (d ? null : tpl);
    if (!src) return { ...time, status: 'free', slot: s, assignment: null, daily: d, sub: null };

    const assignment = {
      subjectId: src.subjectId,
      unitId: src.unitId,
      subUnitId: src.subUnitId || '',
      facultyId: src.facultyId,
      note: src.note || '',
      added: !tpl && !!d,
    };
    let status = 'scheduled';
    if (assignment.added) status = 'added';
    else if (sub) status = 'substituted';
    else if (date < today && (settings.unrecordedMode || 'conducted') === 'missed') status = 'missed';
    else if (date < today) status = 'conducted';

    return { ...time, status, slot: s, assignment, daily: d, sub: sub || null, holiday: null };
  });

  const extras = state.data.Extra_Classes.filter((r) => r.date === date);
  const dayHoliday = holiday || !isWorkingDay ? (holiday || { type: 'Non-working day', label: 'Non-working day' }) : null;

  return { date, weekday: wd, isWorkingDay, holiday: dayHoliday, items, extras, slots };
}

/* --------------------------------------------------------------------------
   Full computation
-------------------------------------------------------------------------- */
export function computeStats({ includeFuture = false, from, to } = {}) {
  const settings = state.settings;
  const slots = buildSlots(settings);
  const hrs = slotHours(slots);
  const range = statsRange(includeFuture);
  const start = from || range.start;
  const end = to || range.end;
  const midsem = range.midsem;
  const today = todayKey();
  const workingDays = settings.workingDays;
  const unrecordedMissed = (settings.unrecordedMode || 'conducted') === 'missed';

  const faculty = new Map();
  const subjects = new Map();
  const units = new Map();
  const subUnits = new Map();
  const pairs = new Map();
  const subjectFaculty = new Map();
  const days = [];
  let teachingDays = 0;
  let holidayCount = 0;

  const addUnitHours = (unitId, subUnitId, bucket, field, h) => {
    addTo(units, unitId, bucket, field, h);
    if (subUnitId) addTo(subUnits, subUnitId, bucket, field, h);
  };

  const tplByDaySlot = new Map();
  state.data.Default_Timetable.forEach((r) => tplByDaySlot.set(`${Number(r.day)}:${Number(r.slotIndex)}`, r));

  const dailyByDate = new Map();
  state.data.Daily_Timetable.forEach((r) => {
    if (!dailyByDate.has(r.date)) dailyByDate.set(r.date, new Map());
    dailyByDate.get(r.date).set(Number(r.slotIndex), r);
  });

  const subByDateSlot = new Map();
  state.data.Substitutions.forEach((r) => subByDateSlot.set(`${r.date}:${Number(r.slotIndex)}`, r));

  const extrasByDate = new Map();
  state.data.Extra_Classes.forEach((r) => {
    if (!extrasByDate.has(r.date)) extrasByDate.set(r.date, []);
    extrasByDate.get(r.date).push(r);
  });

  if (start <= end) {
    let date = start;
    let guard = 0;
    while (date <= end && guard++ < 1200) {
      const wd = weekdayOf(date);
      const past = date <= today;
      const bucket = bucketFor(date, midsem);

      // Extra classes are counted on any date, including weekends and holidays.
      let extraHours = 0;
      const exs = extrasByDate.get(date) || [];
      if (past) {
        for (const ex of exs) {
          const exH = num(ex.hours) || 1;
          extraHours += exH;
          addTo(faculty, ex.facultyId, bucket, 'extra', exH);
          addTo(subjects, ex.subjectId, bucket, 'extra', exH);
          addUnitHours(ex.unitId, ex.subUnitId, bucket, 'extra', exH);
          addToSubjFac(subjectFaculty, ex.subjectId, ex.facultyId, bucket, exH);
        }
      }

      if (workingDays.includes(wd)) {
        const hol = holidayFor(date);
        if (hol) {
          holidayCount++;
          days.push({ date, holiday: true, type: hol.type, label: hol.label, scheduled: 0, missed: 0, sub: 0, extra: extraHours, teaching: 0 });
        } else {
          teachingDays++;
          const overrides = dailyByDate.get(date);
          let daySched = 0; let dayMissed = 0; let daySub = 0; let dayExtra = extraHours;

          for (const s of slots) {
            const d = overrides ? overrides.get(s.i) : undefined;
            const tpl = tplByDaySlot.get(`${wd}:${s.i}`);
            const sub = subByDateSlot.get(`${date}:${s.i}`);

            if (d && d.type === 'cancel') {
              const fac = d.facultyId || tpl?.facultyId;
              const subj = d.subjectId || tpl?.subjectId;
              const un = d.unitId || tpl?.unitId;
              const subUn = d.subUnitId || tpl?.subUnitId || '';
              if (fac || subj) {
                daySched += hrs;
                addTo(faculty, fac, bucket, 'scheduled', hrs);
                addTo(subjects, subj, bucket, 'scheduled', hrs);
                addUnitHours(un, subUn, bucket, 'scheduled', hrs);
                if (past) {
                  dayMissed += hrs;
                  addTo(faculty, fac, bucket, 'missed', hrs);
                  addTo(subjects, subj, bucket, 'missed', hrs);
                  addUnitHours(un, subUn, bucket, 'missed', hrs);
                  addTo(faculty, fac, bucket, 'cancelled', hrs);
                }
              }
              continue;
            }

            const src = d && d.type === 'override' ? d : (!d ? tpl : null);
            if (!src) continue;

            const plannedFac = src.facultyId;
            const subj = src.subjectId;
            const un = src.unitId;
            const subUn = src.subUnitId || '';
            const added = !tpl && !!d;

            if (added) {
              if (past) {
                dayExtra += hrs;
                addTo(faculty, plannedFac, bucket, 'extra', hrs);
                addTo(subjects, subj, bucket, 'extra', hrs);
                addUnitHours(un, subUn, bucket, 'extra', hrs);
                addToSubjFac(subjectFaculty, subj, plannedFac, bucket, hrs);
              }
              continue;
            }

            daySched += hrs;
            addTo(faculty, plannedFac, bucket, 'scheduled', hrs);
            addTo(subjects, subj, bucket, 'scheduled', hrs);
            addUnitHours(un, subUn, bucket, 'scheduled', hrs);
            if (!past) continue;

            if (sub) {
              const subFac = sub.substituteFacultyId;
              daySub += hrs;
              addTo(faculty, plannedFac, bucket, 'subOut', hrs);
              addTo(faculty, subFac, bucket, 'subIn', hrs);
              addTo(subjects, subj, bucket, 'own', hrs);
              addUnitHours(un, sub.subUnitId || subUn, bucket, 'own', hrs);
              addToSubjFac(subjectFaculty, subj, subFac, bucket, hrs);
              const key = [plannedFac, subFac].sort().join('|');
              let p = pairs.get(key);
              if (!p) { p = { a: null, b: null, ab: 0, ba: 0 }; pairs.set(key, p); }
              const s0 = [plannedFac, subFac].sort();
              p.a = s0[0]; p.b = s0[1];
              // ab = hours A taught for B (B was scheduled, A covered).
              if (plannedFac === s0[0]) p.ba += hrs; else p.ab += hrs;
            } else if (unrecordedMissed) {
              dayMissed += hrs;
              addTo(faculty, plannedFac, bucket, 'missed', hrs);
              addTo(subjects, subj, bucket, 'missed', hrs);
              addUnitHours(un, subUn, bucket, 'missed', hrs);
            } else {
              addTo(faculty, plannedFac, bucket, 'own', hrs);
              addTo(subjects, subj, bucket, 'own', hrs);
              addUnitHours(un, subUn, bucket, 'own', hrs);
              addToSubjFac(subjectFaculty, subj, plannedFac, bucket, hrs);
            }
          }

          days.push({ date, holiday: false, scheduled: daySched, missed: dayMissed, sub: daySub, extra: dayExtra });
        }
      }
      date = addDays(date, 1);
    }
  }

  const finalize = (map) => {
    const out = new Map();
    map.forEach((e, id) => {
      const all = sumAcc(e.before, e.after);
      out.set(id, { before: e.before, after: e.after, all });
    });
    return out;
  };

  const facultyOut = finalize(faculty);
  const subjectsOut = finalize(subjects);
  const unitsOut = finalize(units);
  const subUnitsOut = finalize(subUnits);
  // Pair ledger with both directions.
  const pairList = [];
  pairs.forEach((p, key) => {
    const [a, b] = key.split('|');
    pairList.push({ a, b, aToB: p.ab, bToA: p.ba });
  });

  const totalsAll = acc();
  facultyOut.forEach((e) => { for (const k of Object.keys(totalsAll)) totalsAll[k] += e.all[k]; });

  return {
    range: { start, end, today, midsem, includeFuture, teachingDays, holidayCount },
    hrs,
    slots,
    faculty: facultyOut,
    subjects: subjectsOut,
    units: unitsOut,
    subUnits: subUnitsOut,
    subjectFaculty: Array.from(subjectFaculty.values()),
    pairs: pairList,
    days,
    totals: totalsAll,
  };
}

/* Convenience projections -------------------------------------------------- */
export function facultyTotals(s) {
  const b = s.all;
  return {
    scheduled: b.scheduled,
    conducted: b.own + b.subIn + b.extra,
    own: b.own,
    subIn: b.subIn,
    subOut: b.subOut,
    missed: b.missed,
    extra: b.extra,
    net: b.subIn - b.subOut,
    balance: b.subIn - b.subOut,
  };
}

export function subjectTotals(s) {
  const b = s.all;
  return {
    scheduled: b.scheduled,
    completed: b.own + b.extra,
    missed: b.missed,
    extra: b.extra,
    remaining: Math.max(0, b.scheduled - b.own),
  };
}

export function unitTotals(s) {
  const b = s.all;
  return {
    scheduled: b.scheduled,
    completed: b.own + b.extra,
    missed: b.missed,
    remaining: Math.max(0, b.scheduled - b.own),
  };
}

/* --------------------------------------------------------------------------
   Substitution lookup used by the UI
-------------------------------------------------------------------------- */
export function substitutionFor(date, slotIndex) {
  return state.data.Substitutions.find((r) => r.date === date && Number(r.slotIndex) === Number(slotIndex)) || null;
}

export function dailyRowFor(date, slotIndex) {
  return state.data.Daily_Timetable.find((r) => r.date === date && Number(r.slotIndex) === Number(slotIndex)) || null;
}

export function defaultRowFor(day, slotIndex) {
  return state.data.Default_Timetable.find((r) => Number(r.day) === Number(day) && Number(r.slotIndex) === Number(slotIndex)) || null;
}

export function extraFor(date) {
  return state.data.Extra_Classes.filter((r) => r.date === date);
}

/* Merge consecutive periods that share the same subject, unit and teacher.
   Display only — storage stays per slot, so substitutions and edits remain
   precise. */
export function groupDayItems(items) {
  const groups = [];
  let cur = null;
  for (const it of items) {
    const a = it.assignment;
    const fac = it.sub ? it.sub.substituteFacultyId : a?.facultyId;
    const key = a ? [a.subjectId, a.unitId || '', a.subUnitId || '', fac || '', it.status].join('|') : null;
    if (cur && key && key === cur.key && it.start === cur.end) {
      cur.end = it.end;
      cur.hours += (it.end - it.start) / 60;
      cur.items.push(it);
    } else {
      cur = { key, first: it, start: it.start, end: it.end, hours: (it.end - it.start) / 60, items: [it] };
      groups.push(cur);
    }
  }
  return groups;
}

/* Weekly template as a compact per-day array (used by the Timetable screen) */
export function weeklyTemplate() {
  const slots = buildSlots(state.settings);
  const out = new Map();
  state.settings.workingDays.forEach((d) => {
    const row = [];
    for (const s of slots) row.push(defaultRowFor(d, s.i) || null);
    out.set(d, row);
  });
  return out;
}

export function upcomingSubstitutionCount() {
  const today = todayKey();
  return state.data.Substitutions.filter((r) => r.date >= today).length;
}

export function parseDateLoose(v) {
  if (!v) return '';
  if (typeof v === 'string') return v.slice(0, 10);
  return '';
}

export { parseKey };
