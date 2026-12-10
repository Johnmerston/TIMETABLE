/* Time, date and slot-grid helpers. All times are minutes from midnight,
   all dates are local 'YYYY-MM-DD' strings. */

export const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const DAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

const pad = (n) => String(n).padStart(2, '0');

let USE_12H = true;
export function setTimeFormat(v) { USE_12H = v !== false; }

export function parseHM(hm) {
  if (typeof hm !== 'string') return 0;
  const m = hm.match(/^(\d{1,2}):(\d{2})/);
  if (!m) return 0;
  return Number(m[1]) * 60 + Number(m[2]);
}

export function toHM(mins) {
  const m = Math.max(0, Math.round(mins));
  return `${pad(Math.floor(m / 60) % 24)}:${pad(m % 60)}`;
}

export function fmtTime(mins, use12) {
  const show = use12 === undefined ? USE_12H : use12;
  if (!show) return toHM(mins);
  let h = Math.floor(mins / 60);
  const m = Math.round(mins % 60);
  const ap = h >= 12 ? 'PM' : 'AM';
  h = h % 12 || 12;
  return m === 0 ? `${h} ${ap}` : `${h}:${pad(m)} ${ap}`;
}

export function fmtRange(start, end, use12) {
  return `${fmtTime(start, use12)} – ${fmtTime(end, use12)}`;
}

export function durationLabel(mins) {
  const h = mins / 60;
  if (Number.isInteger(h)) return `${h} h`;
  return `${h.toFixed(1)} h`;
}

export function dateKey(d = new Date()) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function todayKey() { return dateKey(new Date()); }

export function parseKey(key) {
  const [y, m, d] = String(key).split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1, 12, 0, 0, 0);
}

export function addDays(key, n) {
  const d = parseKey(key);
  d.setDate(d.getDate() + n);
  return dateKey(d);
}

export function weekdayOf(key) { return parseKey(key).getDay(); }

export function startOfWeek(key) {
  const wd = weekdayOf(key);
  const back = wd === 0 ? -6 : 1 - wd; // Monday start
  return addDays(key, back);
}

export function weekDates(mondayKey) {
  const out = [];
  for (let i = 0; i < 6; i++) out.push(addDays(mondayKey, i));
  return out;
}

export function fmtDateLong(key) {
  const d = parseKey(key);
  return `${DAY_NAMES[d.getDay()]}, ${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}
export function fmtDateMed(key) {
  const d = parseKey(key);
  return `${DAY_SHORT[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()].slice(0, 3)}`;
}
export function fmtDateShort(key) {
  const d = parseKey(key);
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}`;
}

export function daysBetween(a, b) {
  return Math.round((parseKey(b) - parseKey(a)) / 86400000);
}

export function isToday(key) { return key === todayKey(); }

export function nowMinutes() {
  const d = new Date();
  return d.getHours() * 60 + d.getMinutes();
}

/* ---------------------------------------------------------------------------
   Slot grid. Built from settings; lunch is always excluded.
--------------------------------------------------------------------------- */
export function buildSlots(settings, dayStart, dayEnd) {
  const start = dayStart ?? parseHM(settings.dayStart || '09:00');
  const end = dayEnd ?? parseHM(settings.dayEnd || '17:00');
  const len = Math.max(5, Number(settings.slotMinutes) || 60);
  const lunchStart = settings.lunchStart ? parseHM(settings.lunchStart) : null;
  const lunchEnd = settings.lunchEnd ? parseHM(settings.lunchEnd) : null;
  const hasLunch = lunchStart != null && lunchEnd != null && lunchEnd > lunchStart;

  const slots = [];
  let t = start;
  let guard = 0;
  while (t + len <= end + 0.001 && guard++ < 200) {
    if (hasLunch && t < lunchEnd && t + len > lunchStart) {
      t = lunchEnd;
      continue;
    }
    slots.push({ i: slots.length, start: t, end: t + len });
    t += len;
  }
  return slots;
}

export function effectiveDayBounds(settings) {
  return {
    start: parseHM(settings.dayStart || '09:00'),
    end: parseHM(settings.dayEnd || '17:00'),
    lunchStart: parseHM(settings.lunchStart || '13:00'),
    lunchEnd: parseHM(settings.lunchEnd || '14:00'),
  };
}

export function teachingHoursPerDay(settings) {
  return buildSlots(settings).length * ((Number(settings.slotMinutes) || 60) / 60);
}

export function slotIndexAt(slots, mins) {
  return slots.findIndex((s) => mins >= s.start && mins < s.end);
}

export function ts() { return new Date().toISOString(); }
