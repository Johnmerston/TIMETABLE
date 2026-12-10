/* Optional demo backend.
   Loaded only when the URL contains ?mock=1. It answers the same JSON actions
   as the Apps Script web app and stores everything in localStorage, so the UI
   can be explored without a Google Sheet. The real app never loads this file. */

const KEY = 'tt.mock.data';

const COLORS = ['#2563eb', '#7c3aed', '#059669', '#dc2626', '#d97706', '#0891b2'];

function todayKey() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
function addDays(key, n) {
  const [y, m, d] = key.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + n);
  const p = (x) => String(x).padStart(2, '0');
  return `${dt.getFullYear()}-${p(dt.getMonth() + 1)}-${p(dt.getDate())}`;
}

function seed() {
  const year = new Date().getFullYear();
  const now = new Date().toISOString();

  const faculty = [
    ['Dr. Anitha Raman', '#2563eb'],
    ['Prof. Suresh Kumar', '#7c3aed'],
    ['Dr. Meera Nair', '#059669'],
    ['Prof. Karthik Subramani', '#dc2626'],
    ['Dr. Lakshmi Priya', '#d97706'],
    ['Prof. Ravi Shankar', '#0891b2'],
  ].map(([name, color], i) => ({
    id: `fac_${i + 1}`, name, color, short: name.replace(/^(Dr\.|Prof\.)\s*/, '').split(' ').map((w) => w[0]).join(''),
    maxWeeklyHours: 18, active: true, createdAt: now, updatedAt: now,
  }));

  const subjectDefs = [
    ['Data Structures', 'CS301', '#2563eb', 3],
    ['Operating Systems', 'CS302', '#7c3aed', 3],
    ['Database Management', 'CS303', '#059669', 2],
    ['Computer Networks', 'CS304', '#d97706', 3],
    ['Software Engineering', 'CS305', '#0891b2', 2],
  ];
  const subjects = [];
  const units = [];
  subjectDefs.forEach(([name, code, color, n], si) => {
    const id = `sub_${si + 1}`;
    subjects.push({ id, name, code, color, active: true, createdAt: now, updatedAt: now });
    for (let u = 0; u < n; u++) {
      // Different units of the same subject are handled by different faculty.
      const fac = faculty[(si * 2 + u) % faculty.length];
      units.push({
        id: `unit_${si + 1}_${u + 1}`, subjectId: id, name: `Unit ${u + 1}`, parentUnitId: '',
        facultyId: fac.id, sort: u + 1, active: true, createdAt: now, updatedAt: now,
      });
    }
  });

  // Demo of sub-units handled by a different faculty from the parent unit.
  units.push({
    id: 'unit_1_1_a', subjectId: subjects[0].id, parentUnitId: 'unit_1_1', name: 'Part A',
    facultyId: faculty[1].id, sort: 1, active: true, createdAt: now, updatedAt: now,
  });
  units.push({
    id: 'unit_1_1_b', subjectId: subjects[0].id, parentUnitId: 'unit_1_1', name: 'Part B',
    facultyId: faculty[0].id, sort: 2, active: true, createdAt: now, updatedAt: now,
  });

  const slots = [
    ['09:00', '10:00'], ['10:00', '11:00'], ['11:00', '12:00'], ['12:00', '13:00'],
    ['14:00', '15:00'], ['15:00', '16:00'], ['16:00', '17:00'],
  ];
  const template = [];
  for (let day = 1; day <= 6; day++) {
    slots.forEach(([start, end], si) => {
      const subjIndex = (day * 3 + si) % subjects.length;
      const subj = subjects[subjIndex];
      const list = units.filter((u) => u.subjectId === subj.id && !u.parentUnitId);
      const un = list[(day + si) % list.length];
      template.push({
        id: `tpl_${day}_${si}`, day, slotIndex: si, start, end,
        subjectId: subj.id, unitId: un.id, facultyId: un.facultyId,
        createdAt: now, updatedAt: now,
      });
    });
  }

  // Make Wednesday periods 3 and 4 a merged 2-hour block for demo purposes.
  const wed2 = template.find((t) => t.day === 3 && t.slotIndex === 2);
  const wed3 = template.find((t) => t.day === 3 && t.slotIndex === 3);
  if (wed2 && wed3) {
    wed3.subjectId = wed2.subjectId;
    wed3.unitId = wed2.unitId;
    wed3.facultyId = wed2.facultyId;
  }

  const today = todayKey();

  // Record substitutions against the actual template slots for those dates.
  const tplAt = (key, slot) => {
    const [y, m, d] = key.split('-').map(Number);
    const wd = new Date(y, m - 1, d).getDay();
    return template.find((t) => t.day === wd && t.slotIndex === slot);
  };
  const d1 = addDays(today, -2);
  const t1 = tplAt(d1, 1);
  const d2 = addDays(today, -5);
  const t2 = tplAt(d2, 3);
  const other = (id) => faculty.filter((f) => f.id !== id)[2].id;

  const subs = [
    d1 && t1 ? {
      id: `subs_${d1}_1`, date: d1, slotIndex: 1, start: '10:00', end: '11:00',
      hours: 1, originalFacultyId: t1.facultyId, substituteFacultyId: other(t1.facultyId),
      subjectId: t1.subjectId, unitId: t1.unitId, reason: 'Medical leave', createdAt: now, updatedAt: now,
    } : null,
    d2 && t2 ? {
      id: `subs_${d2}_3`, date: d2, slotIndex: 3, start: '12:00', end: '13:00',
      hours: 1, originalFacultyId: t2.facultyId, substituteFacultyId: other(t2.facultyId),
      subjectId: t2.subjectId, unitId: t2.unitId, reason: '', createdAt: now, updatedAt: now,
    } : null,
  ].filter(Boolean);

  const holidays = [
    {
      id: 'hol_1', dateStart: addDays(today, 6), dateEnd: addDays(today, 6),
      type: 'Institutional Event', label: 'Department Symposium', createdAt: now, updatedAt: now,
    },
  ];

  const extras = [
    {
      id: 'ext_1', date: addDays(today, -1), start: '17:00', end: '18:00', hours: 1,
      facultyId: 'fac_3', subjectId: 'sub_4', unitId: 'unit_4_1', note: 'Revision session',
      createdAt: now, updatedAt: now,
    },
  ];

  const d3 = addDays(today, -3);
  const t3 = tplAt(d3, 2);
  const daily = t3 ? [{
    id: `dly_${d3}_2`, date: d3, slotIndex: 2, start: '11:00', end: '12:00',
    type: 'cancel', subjectId: t3.subjectId, unitId: t3.unitId, facultyId: t3.facultyId, note: '',
    createdAt: now, updatedAt: now,
  }] : [];

  return {
    Settings: [
      ['orgName', 'Department Timetable'], ['workingDays', '[1,2,3,4,5,6]'],
      ['dayStart', '09:00'], ['dayEnd', '17:00'], ['lunchStart', '13:00'], ['lunchEnd', '14:00'],
      ['slotMinutes', '60'], ['use12Hour', 'true'], ['colorMode', 'faculty'],
      ['unrecordedMode', 'conducted'],
    ].map(([key, value]) => ({ key, value, updatedAt: now })),
    Faculty: faculty,
    Subjects: subjects,
    Units: units,
    Default_Timetable: template,
    Daily_Timetable: daily,
    Substitutions: subs,
    Extra_Classes: extras,
    Holidays: holidays,
    Academic_Periods: [{
      id: 'period_main', label: `Academic Year ${year}–${year + 1}`,
      yearStart: `${year}-06-01`, midsem: `${year}-10-01`, yearEnd: `${year + 1}-05-31`,
      createdAt: now, updatedAt: now,
    }],
  };
}

function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return JSON.parse(raw);
  } catch { /* fall through */ }
  const data = seed();
  save(data);
  return data;
}
function save(data) {
  try { localStorage.setItem(KEY, JSON.stringify(data)); } catch { /* ignore */ }
}

function reply(obj) {
  return Promise.resolve(new Response(JSON.stringify(obj), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  }));
}

export function resetMock() {
  localStorage.removeItem(KEY);
}

const originalFetch = window.fetch;

window.fetch = function (url, opts) {
  const u = typeof url === 'string' ? url : (url && url.url) || '';
  if (!/mock:\/\/|mock-backend/.test(u)) return originalFetch.apply(this, arguments);

  let body = {};
  try { body = JSON.parse(opts && opts.body ? opts.body : '{}'); } catch { /* empty */ }
  const data = load();
  const now = new Date().toISOString();
  const action = body.action;

  if (action === 'ping') {
    return reply({ ok: true, version: 'mock', sheets: Object.keys(data).length, now });
  }

  if (action === 'getAll') return reply({ ok: true, data, now });

  if (action === 'upsert') {
    const sheet = body.sheet;
    const rows = Array.isArray(body.rows) ? body.rows : [body.rows];
    if (!data[sheet]) return reply({ ok: false, error: `Unknown sheet ${sheet}` });
    const keyField = sheet === 'Settings' ? 'key' : 'id';
    rows.forEach((raw) => {
      const existing = data[sheet].find((r) => String(r[keyField]) === String(raw[keyField]));
      const row = { ...(existing || {}), ...raw, createdAt: existing?.createdAt || now, updatedAt: now };
      if (existing) Object.assign(existing, row);
      else data[sheet].push(row);
    });
    save(data);
    return reply({ ok: true, data, now });
  }

  if (action === 'delete') {
    const sheet = body.sheet;
    const ids = [].concat(body.ids || []).map(String);
    if (!data[sheet]) return reply({ ok: false, error: `Unknown sheet ${sheet}` });
    const keyField = sheet === 'Settings' ? 'key' : 'id';
    data[sheet] = data[sheet].filter((r) => !ids.includes(String(r[keyField])));
    save(data);
    return reply({ ok: true, data, now });
  }

  if (action === 'batch') {
    const ops = Array.isArray(body.ops) ? body.ops : [];
    for (const o of ops) {
      const sheet = o.sheet;
      if (!data[sheet]) return reply({ ok: false, error: `Unknown sheet ${sheet}` });
      const keyField = sheet === 'Settings' ? 'key' : 'id';
      if (o.op === 'delete') {
        const ids = [].concat(o.ids || []).map(String);
        data[sheet] = data[sheet].filter((r) => !ids.includes(String(r[keyField])));
      } else {
        const rows = Array.isArray(o.row) ? o.row : [o.row];
        rows.forEach((raw) => {
          const existing = data[sheet].find((r) => String(r[keyField]) === String(raw[keyField]));
          const row = { ...(existing || {}), ...raw, createdAt: existing?.createdAt || now, updatedAt: now };
          if (existing) Object.assign(existing, row);
          else data[sheet].push(row);
        });
      }
    }
    save(data);
    return reply({ ok: true, data, applied: ops.length, now });
  }

  if (action === 'replaceAll') {
    const incoming = body.data || {};
    Object.keys(data).forEach((k) => { if (Array.isArray(incoming[k])) data[k] = incoming[k]; });
    save(data);
    return reply({ ok: true, data, now });
  }

  return reply({ ok: false, error: `Unknown action ${action}` });
};

if (!localStorage.getItem('tt.endpoint')) {
  localStorage.setItem('tt.endpoint', 'mock://local');
}

export const MOCK_NOTICE = 'Demo mode — changes are stored in this browser only.';
