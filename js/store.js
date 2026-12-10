import { call, getEndpoint, ApiError } from './api.js';
import { buildSlots, todayKey, ts, setTimeFormat } from './time.js';

export const SHEETS = {
  Settings: ['key', 'value', 'updatedAt'],
  Faculty: ['id', 'name', 'short', 'color', 'maxWeeklyHours', 'active', 'createdAt', 'updatedAt'],
  Subjects: ['id', 'name', 'code', 'color', 'active', 'createdAt', 'updatedAt'],
  Units: ['id', 'subjectId', 'name', 'facultyId', 'sort', 'active', 'createdAt', 'updatedAt', 'parentUnitId'],
  Default_Timetable: ['id', 'day', 'slotIndex', 'start', 'end', 'subjectId', 'unitId', 'facultyId', 'createdAt', 'updatedAt', 'subUnitId'],
  Daily_Timetable: ['id', 'date', 'slotIndex', 'start', 'end', 'type', 'subjectId', 'unitId', 'facultyId', 'note', 'createdAt', 'updatedAt', 'subUnitId'],
  Substitutions: ['id', 'date', 'slotIndex', 'start', 'end', 'hours', 'originalFacultyId', 'substituteFacultyId', 'subjectId', 'unitId', 'reason', 'createdAt', 'updatedAt', 'subUnitId'],
  Extra_Classes: ['id', 'date', 'start', 'end', 'hours', 'facultyId', 'subjectId', 'unitId', 'note', 'createdAt', 'updatedAt', 'subUnitId'],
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
const LS_PENDING = 'tt.pending.v1';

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
  pushing: false,
  pushError: '',
  error: '',
  cacheAt: 0,
  endpoint: '',
  backendVersion: '',
};

/* --------------------------------------------------------------------------
   Pending (local) changes
-------------------------------------------------------------------------- */
let pending = [];
let pendingSeq = 0;
let pendingLoaded = false;

const keyField = (sheet) => (sheet === 'Settings' ? 'key' : 'id');
const rowKeyOf = (sheet, row) => `${sheet}|${row ? row[keyField(sheet)] : ''}`;

function loadPending() {
  if (pendingLoaded) return;
  pendingLoaded = true;
  try {
    const raw = localStorage.getItem(LS_PENDING);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    if (!parsed || !Array.isArray(parsed.ops)) return;
    if (parsed.endpoint !== getEndpoint()) {
      // The queue belongs to a different sheet. Keep it only if no sheet is
      // connected at all (e.g. the endpoint was cleared by mistake).
      if (getEndpoint()) localStorage.removeItem(LS_PENDING);
      return;
    }
    pending = parsed.ops.map((op) => ({ ...op, seq: ++pendingSeq }));
  } catch {
    pending = [];
  }
}

function persistPending() {
  try {
    if (!pending.length) {
      localStorage.removeItem(LS_PENDING);
      return;
    }
    localStorage.setItem(LS_PENDING, JSON.stringify({
      endpoint: getEndpoint(),
      savedAt: new Date().toISOString(),
      ops: pending.map(({ seq, ...rest }) => rest),
    }));
  } catch {
    /* storage full — the in-memory queue still works for this session */
  }
}

export function pendingCount() { loadPending(); return pending.length; }
export function hasPending() { return pendingCount() > 0; }
export function pendingSheets() {
  loadPending();
  const out = {};
  pending.forEach((op) => { out[op.sheet] = (out[op.sheet] || 0) + 1; });
  return out;
}
export function pendingSummary() {
  return Object.entries(pendingSheets())
    .map(([sheet, n]) => `${String(sheet).replace(/_/g, ' ')}: ${n}`)
    .join(' · ');
}
export function clearPending() {
  pending = [];
  state.pushError = '';
  persistPending();
  notify();
}

function applyUpsert(sheet, raw) {
  const list = state.data[sheet];
  if (!list) return;
  const field = keyField(sheet);
  const key = String(raw[field]);
  const now = new Date().toISOString();
  const i = list.findIndex((r) => String(r[field]) === key);
  if (i >= 0) list[i] = { ...list[i], ...raw, createdAt: list[i].createdAt || now, updatedAt: now };
  else list.push({ ...raw, createdAt: now, updatedAt: now });
}

function applyDelete(sheet, id) {
  const list = state.data[sheet];
  if (!list) return;
  const field = keyField(sheet);
  state.data[sheet] = list.filter((r) => String(r[field]) !== String(id));
}

function queueUpsert(sheet, rows) {
  const list = [].concat(rows);
  const now = new Date().toISOString();
  list.forEach((raw) => {
    if (!raw) return;
    const key = rowKeyOf(sheet, raw);
    applyUpsert(sheet, raw);
    pending = pending.filter((p) => p.key !== key);
    pending.push({ key, seq: ++pendingSeq, sheet, op: 'upsert', row: { ...raw }, ts: now });
  });
  if (sheet === 'Settings') refreshSettings();
  persistPending();
}

function queueDelete(sheet, ids) {
  const list = [].concat(ids);
  list.forEach((id) => {
    const key = `${sheet}|${id}`;
    pending = pending.filter((p) => p.key !== key);
    applyDelete(sheet, id);
    // Always queue the delete: a delete of a row that never reached the sheet
    // is a harmless no-op, while skipping it could lose a real deletion.
    pending.push({ key, seq: ++pendingSeq, sheet, op: 'delete', ids: [String(id)], ts: new Date().toISOString() });
  });
  if (sheet === 'Settings') refreshSettings();
  persistPending();
}

function replayPending() {
  loadPending();
  if (!pending.length) return;
  pending.slice().sort((a, b) => a.seq - b.seq).forEach((op) => {
    if (op.op === 'upsert' && op.row) applyUpsert(op.sheet, op.row);
    else if (op.op === 'delete' && op.ids) op.ids.forEach((id) => applyDelete(op.sheet, id));
  });
  refreshSettings();
}

/* --------------------------------------------------------------------------
   State plumbing
-------------------------------------------------------------------------- */
const listeners = new Set();
export function subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); }
export function notify() { listeners.forEach((fn) => { try { fn(state); } catch (e) { console.error(e); } }); }

function refreshSettings() {
  state.settings = parseSettings(state.data.Settings);
  setTimeFormat(state.settings.use12Hour);
}

function parseSettings(rows) {
  const out = { ...DEFAULT_SETTINGS };  (rows || []).forEach((r) => {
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
  refreshSettings();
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

export function readCache({ markOffline = true } = {}) {
  try {
    loadPending();
    const raw = localStorage.getItem(LS_CACHE);
    if (!raw) return false;
    const parsed = JSON.parse(raw);
    if (!parsed || !parsed.data) return false;
    if (parsed.endpoint && parsed.endpoint !== getEndpoint()) return false;
    state.data = { ...emptyData(), ...parsed.data };
    Object.keys(SHEETS).forEach((k) => { if (!Array.isArray(state.data[k])) state.data[k] = []; });
    refreshSettings();
    replayPending();
    state.cacheAt = parsed.at || 0;
    state.loaded = true;
    if (markOffline) state.offline = true;
    return true;
  } catch {
    return false;
  }
}

export function clearCache() {
  localStorage.removeItem(LS_CACHE);
}

export async function sync({ silent = false, allowPending = false } = {}) {
  if (!getEndpoint()) return null;
  if (state.syncing) return null;
  loadPending();
  if (pending.length && !allowPending) {
    throw new ApiError('You have unpushed changes. Push or discard them before refreshing from the sheet.', 'PENDING');
  }
  state.syncing = true;
  if (!silent) notify();
  try {
    const res = await call('getAll');
    state.syncing = false;
    if (res && res.meta && res.meta.version) state.backendVersion = res.meta.version;
    applyData(res.data);
    if (allowPending) { replayPending(); notify(); }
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
   Mutations — applied locally and queued, then pushed in one request.
-------------------------------------------------------------------------- */
export function saveRows(sheet, rows) {
  if (!SHEETS[sheet]) throw new Error(`Unknown sheet ${sheet}`);
  queueUpsert(sheet, rows);
  notify();
  return Promise.resolve({ queued: true });
}

export function deleteRows(sheet, ids) {
  if (!SHEETS[sheet]) throw new Error(`Unknown sheet ${sheet}`);
  queueDelete(sheet, ids);
  notify();
  return Promise.resolve({ queued: true });
}

export async function saveSettings(patch, { push = false } = {}) {
  const rows = Object.entries(patch).map(([key, value]) => ({
    key,
    value: typeof value === 'object' ? JSON.stringify(value) : String(value),
  }));
  queueUpsert('Settings', rows);
  state.settings = { ...state.settings, ...patch };
  notify();
  if (push) await pushPending();
  return { queued: true };
}

export async function pushPending() {
  loadPending();
  if (!pending.length) return { pushed: 0 };
  if (!getEndpoint()) throw new ApiError('Connect a Google Sheet before pushing.', 'NO_ENDPOINT');
  if (state.pushing) return { pushed: 0 };

  const sending = pending.slice();
  state.pushing = true;
  state.pushError = '';
  notify();

  let result;
  try {
    const ops = sending.map((op) => (op.op === 'upsert'
      ? { sheet: op.sheet, op: 'upsert', row: op.row }
      : { sheet: op.sheet, op: 'delete', ids: op.ids }));
    let res;
    let outdated = false;
    try {
      res = await call('batch', { ops }, { timeout: 45000 });
    } catch (err) {
      if (err.code === 'BAD_ACTION') {
        // Older Apps Script deployment: push one at a time instead.
        outdated = true;
        res = await pushOneByOne(sending);
      } else {
        throw err;
      }
    }

    if (!res || !res.data) {
      throw new ApiError('The Apps Script did not return the sheet contents. Redeploy the latest Code.gs.', 'BAD_RESPONSE');
    }
    pending = pending.filter((p) => !sending.includes(p));
    persistPending();
    state.pushing = false;
    if (res.meta && res.meta.version) state.backendVersion = res.meta.version;
    applyData(res.data);
    if (pending.length) { replayPending(); notify(); }
    result = {
      pushed: sending.length,
      outdated,
      remaining: pending.length,
      applied: res.applied || sending.length,
    };
    return result;
  } catch (err) {
    state.pushing = false;
    state.pushError = err.message || 'Push failed';
    notify();
    throw err;
  }
}

async function pushOneByOne(ops) {
  let last = null;
  for (const op of ops) {
    if (op.op === 'upsert') {
      last = await call('upsert', { sheet: op.sheet, rows: [op.row] }, { timeout: 45000 });
    } else {
      last = await call('delete', { sheet: op.sheet, ids: op.ids }, { timeout: 45000 });
    }
  }
  return last;
}

export function discardPending() {
  pending = [];
  state.pushError = '';
  persistPending();
  const hadCache = readCache({ markOffline: !navigator.onLine });
  if (!hadCache) state.data = emptyData();
  refreshSettings();
  state.offline = !navigator.onLine;
  notify();
  return hadCache;
}

export function compareVersions(a, b) {
  const pa = String(a || '0').split('.').map(Number);
  const pb = String(b || '0').split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d) return d;
  }
  return 0;
}

export function uid(prefix) {
  return `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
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
const isActiveRow = (r) => !(r.active === false || r.active === 'FALSE' || r.active === 'false');
const bySort = (a, b) => (Number(a.sort) || 999) - (Number(b.sort) || 999) || String(a.name).localeCompare(String(b.name));

export function activeUnits(subjectId) {
  return state.data.Units.filter((u) => isActiveRow(u) && (!subjectId || u.subjectId === subjectId));
}

/* Units can be nested one level: a top-level unit and its sub-units. */
export function topLevelUnits(subjectId) {
  return state.data.Units
    .filter((u) => isActiveRow(u) && !u.parentUnitId && (!subjectId || u.subjectId === subjectId))
    .sort(bySort);
}

export function subUnitsOf(unitId) {
  return state.data.Units
    .filter((u) => isActiveRow(u) && String(u.parentUnitId) === String(unitId))
    .sort(bySort);
}

export function isSubUnit(u) { return !!(u && u.parentUnitId); }

export function unitPath(id) {
  const u = unit(id);
  if (!u) return '';
  const parent = u.parentUnitId ? unit(u.parentUnitId) : null;
  return parent ? `${parent.name} › ${u.name}` : u.name;
}

export function unitLabel(id) { return unitPath(id); }

/* "Unit 1 › Part A" when a sub-unit is recorded, otherwise just the unit. */
export function unitDisplay(unitId, subUnitId) {
  if (subUnitId) return unitPath(subUnitId);
  return unitPath(unitId);
}

/* Units a faculty member is responsible for. A sub-unit assignment implies
   responsibility for its parent unit. */
export function unitsForFaculty(facultyId) {  return topLevelUnits().filter((u) => String(u.facultyId) === String(facultyId)
    || subUnitsOf(u.id).some((su) => String(su.facultyId) === String(facultyId)));
}

export function facultyTeachesUnit(facultyId, unitId) {
  const u = unit(unitId);
  if (!u) return false;
  if (String(u.facultyId) === String(facultyId)) return true;
  const parentId = u.parentUnitId || u.id;
  const parent = unit(parentId);
  if (parent && String(parent.facultyId) === String(facultyId)) return true;
  return subUnitsOf(parentId).some((su) => String(su.facultyId) === String(facultyId));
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
