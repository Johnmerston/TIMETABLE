import { call, getEndpoint, ApiError } from './api.js';
import { buildSlots, todayKey, ts } from './time.js';

export const SHEETS = {
  Settings: ['key', 'value', 'updatedAt'],
  Faculty: ['id', 'name', 'short', 'color', 'maxWeeklyHours', 'active', 'createdAt', 'updatedAt'],
  Subjects: ['id', 'name', 'code', 'color', 'active', 'createdAt', 'updatedAt'],
  Units: ['id', 'subjectId', 'name', 'facultyId', 'sort', 'active', 'createdAt', 'updatedAt'],
  Default_Timetable: ['id', 'day', 'slotIndex', 'start', 'end', 'subjectId', 'unitId', 'facultyId', 'createdAt', 'updatedAt'],
  Daily_Timetable: ['id', 'date', 'slotIndex', 'start', 'end', 'type', 'subjectId', 'unitId', 'facultyId', 'note', 'createdAt', 'updatedAt'],
  Substitutions: ['id', 'date', 'slotIndex', 'start', 'end', 'hours', 'originalFacultyId', 'substituteFacultyId', 'subjectId', 'unitId', 'reason', 'createdAt', 'updatedAt'],
  Extra_Classes: ['id', 'date', 'start', 'end', 'hours', 'facultyId', 'subjectId', 'unitId', 'note', 'createdAt', 'updatedAt'],
  Holidays: ['id', 'dateStart', 'dateEnd', 'type', 'label', 'createdAt', 'updatedAt'],
  Academic_Periods: ['id', 'label', 'yearStart', 'midsem', 'yearEnd', 'createdAt', 'updatedAt'],
};

export const DEFAULT_SETTINGS = {
  orgName: 'Department Timetable',
  workingDays: [1, 2, 3, 4, 5, 6],
  dayStart: '09:00',
  dayEnd: '17:00',
  lunchStart: '13:00',
  lunchEnd: '14:00',
  slotMinutes: 60,
  use12Hour: true,
  colorMode: 'faculty',
  unrecordedMode: 'conducted',
  defaultMaxWeeklyHours: 0,
  assumeConducted: true,
};

const LS_CACHE = 'tt.cache.v1';

export function emptyData() {
  return {
    Settings: [],
    Faculty: [],
    Subjects: [],
    Units: [],
    Default_Timetable: [],
    Daily_Timetable: [],
    Substitutions: [],
    Extra_Classes: [],
    Holidays: [],
    Academic_Periods: [],
  };
}

export const state = {
  data: emptyData(),
  settings: { ...DEFAULT_SETTINGS },
  loaded: false,
  offline: false,
  syncing: false,
  error: '',
  cacheAt: 0,
  endpoint: '',
};

const listeners = new Set();
export function subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); }
export function notify() { listeners.forEach((fn) => { try { fn(state); } catch (e) { console.error(e); } }); }

function parseSettings(rows) {
  const out = { ...DEFAULT_SETTINGS };
  (rows || []).forEach((r) => {
    if (!r || !r.key) return;
    let v = r.value;
    if (typeof v === 'string') {
      const s = v.trim();
      if (s === 'true') v = true;
      else if (s === 'false') v = false;
      else if (s !== '' && !Number.isNaN(Number(s)) && /^-?\d+(\.\d+)?$/.test(s)) v = Number(s);
      else if (s.startsWith('[') || s.startsWith('{')) { try { v = JSON.parse(s); } catch { /* keep string */ } }
    }
    out[r.key] = v;
  });
  if (!Array.isArray(out.workingDays) || !out.workingDays.length) out.workingDays = [...DEFAULT_SETTINGS.workingDays];
  out.workingDays = out.workingDays.map(Number).filter((d) => d >= 0 && d <= 6);
  return out;
}

export function applyData(data) {
  state.data = { ...emptyData(), ...(data || {}) };
  Object.keys(SHEETS).forEach((k) => { if (!Array.isArray(state.data[k])) state.data[k] = []; });
  state.settings = parseSettings(state.data.Settings);
  state.loaded = true;
  state.offline = false;
  state.error = '';
  state.cacheAt = Date.now();
  state.endpoint = getEndpoint();
  writeCache();
  notify();
}

function writeCache() {
  try {
    localStorage.setItem(LS_CACHE, JSON.stringify({
      at: state.cacheAt,
      endpoint: getEndpoint(),
      data: state.data,
    }));
  } catch { /* storage full — not fatal */ }
}

export function readCache() {
  try {
    const raw = localStorage.getItem(LS_CACHE);
    if (!raw) return false;
    const parsed = JSON.parse(raw);
    if (!parsed || !parsed.data) return false;
    if (parsed.endpoint && parsed.endpoint !== getEndpoint()) return false;
    state.data = { ...emptyData(), ...parsed.data };
    Object.keys(SHEETS).forEach((k) => { if (!Array.isArray(state.data[k])) state.data[k] = []; });
    state.settings = parseSettings(state.data.Settings);
    state.cacheAt = parsed.at || 0;
    state.loaded = true;
    state.offline = true;
    return true;
  } catch {
    return false;
  }
}

export function clearCache() {
  localStorage.removeItem(LS_CACHE);
}

export async function sync({ silent = false } = {}) {
  if (!getEndpoint()) return null;
  if (state.syncing) return null;
  state.syncing = true;
  if (!silent) notify();
  try {
    const res = await call('getAll');
    state.syncing = false;
    applyData(res.data);
    return res;
  } catch (err) {
    state.syncing = false;
    state.offline = true;
    state.error = err.message || 'Sync failed';
    notify();
    throw err;
  }
}

/* --------------------------------------------------------------------------
   Mutations. The Apps Script responds with the full dataset after every
   write, so the UI is never stale and no second round-trip is needed.
-------------------------------------------------------------------------- */
async function write(action, payload) {
  if (!getEndpoint()) throw new ApiError('Connect a Google Sheet first.', 'NO_ENDPOINT');
  const res = await call(action, payload);
  if (res && res.data) applyData(res.data);
  else await sync();
  return res;
}

export function uid(prefix) {
  return `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
}

export async function saveRows(sheet, rows) {
  if (!SHEETS[sheet]) throw new Error(`Unknown sheet ${sheet}`);
  return write('upsert', { sheet, rows });
}

export async function deleteRows(sheet, ids) {
  return write('delete', { sheet, ids: [].concat(ids) });
}

export async function saveSettings(patch) {
  const rows = Object.entries(patch).map(([key, value]) => ({
    key,
    value: typeof value === 'object' ? JSON.stringify(value) : String(value),
  }));
  const res = await write('upsert', { sheet: 'Settings', rows });
  state.settings = { ...state.settings, ...patch };
  notify();
  return res;
}

/* --------------------------------------------------------------------------
   Lookups
-------------------------------------------------------------------------- */
export const byId = (list, id) => (list || []).find((x) => x.id === id);

export function faculty(id) { return byId(state.data.Faculty, id); }
export function subject(id) { return byId(state.data.Subjects, id); }
export function unit(id) { return byId(state.data.Units, id); }
export function activeFaculty() { return state.data.Faculty.filter((f) => f.active !== false && f.active !== 'FALSE' && f.active !== 'false'); }
export function activeSubjects() { return state.data.Subjects.filter((s) => s.active !== false && s.active !== 'FALSE' && s.active !== 'false'); }
export function activeUnits(subjectId) {
  return state.data.Units.filter((u) => (u.active !== false && u.active !== 'FALSE' && u.active !== 'false') && (!subjectId || u.subjectId === subjectId));
}
export function facultyName(id) { const f = faculty(id); return f ? f.name : 'Unassigned'; }
export function subjectName(id) { const s = subject(id); return s ? s.name : 'No subject'; }
export function unitName(id) { const u = unit(id); return u ? u.name : ''; }
export function facultyColor(id) {
  const f = faculty(id);
  return (f && f.color) || '#94a3b8';
}
export function subjectColor(id) {
  const s = subject(id);
  return (s && s.color) || '#94a3b8';
}
export function period() {
  const p = state.data.Academic_Periods[0];
  return p || null;
}
export function slots() { return buildSlots(state.settings); }

export function isConfigured() {
  const d = state.data;
  return d.Faculty.length > 0 && d.Subjects.length > 0 && d.Units.length > 0;
}

export function holidaysOn(date) {
  return state.data.Holidays.filter((h) => h.dateStart <= date && (!h.dateEnd || h.dateEnd >= date));
}

export function dayStatus(date) {
  const hs = holidaysOn(date);
  if (!hs.length) return null;
  const h = hs[0];
  return { type: h.type || 'Holiday', label: h.label || h.type || 'Holiday', id: h.id, records: hs };
}

export function currentPeriodRow() {
  return state.data.Academic_Periods[0] || null;
}

export function ensurePeriod() {
  return period() || {
    id: 'period_main',
    label: 'Academic Year',
    yearStart: `${new Date().getFullYear()}-06-01`,
    midsem: `${new Date().getFullYear()}-10-01`,
    yearEnd: `${new Date().getFullYear() + 1}-05-31`,
  };
}

export { todayKey, ts };
