/**
 * Department Timetable — Google Apps Script backend
 * -------------------------------------------------
 * Bound to a Google Sheet. Deploy as a Web App:
 *   Execute as: Me   |   Who has access: Anyone
 *
 * First run:  setupDatabase()   (or use the "Timetable" menu in the sheet)
 *
 * The frontend never talks to the sheet directly. Every request is a single
 * JSON POST with text/plain content type and a JSON response.
 *
 * Actions
 *   ping       { }                          -> version + sheet counts
 *   getAll     { }                          -> every sheet as JSON
 *   upsert     { sheet, rows: [...] }       -> create/update by id (Settings: key)
 *   delete     { sheet, ids: [...] }        -> remove records
 *   replaceAll { data: { Sheet: [...] } }   -> full restore from a backup
 *
 * Optional protection: set the property API_KEY (File > Project properties >
 * Script properties) and the frontend will send it as `key` on every request.
 */

var APP_VERSION = '1.2.0';
var API_KEY_PROPERTY = 'API_KEY';
var LOCK_TIMEOUT_MS = 30000;

var SCHEMA = {
  Settings: ['key', 'value', 'updatedAt'],
  Faculty: ['id', 'name', 'short', 'color', 'maxWeeklyHours', 'active', 'createdAt', 'updatedAt'],
  Subjects: ['id', 'name', 'code', 'color', 'active', 'createdAt', 'updatedAt'],
  Units: ['id', 'subjectId', 'name', 'facultyId', 'sort', 'active', 'createdAt', 'updatedAt', 'parentUnitId'],
  Default_Timetable: ['id', 'day', 'slotIndex', 'start', 'end', 'subjectId', 'unitId', 'facultyId', 'createdAt', 'updatedAt', 'subUnitId'],
  Daily_Timetable: ['id', 'date', 'slotIndex', 'start', 'end', 'type', 'subjectId', 'unitId', 'facultyId', 'note', 'createdAt', 'updatedAt', 'subUnitId'],
  Substitutions: ['id', 'date', 'slotIndex', 'start', 'end', 'hours', 'originalFacultyId', 'substituteFacultyId', 'subjectId', 'unitId', 'reason', 'createdAt', 'updatedAt', 'subUnitId'],
  Extra_Classes: ['id', 'date', 'start', 'end', 'hours', 'facultyId', 'subjectId', 'unitId', 'note', 'createdAt', 'updatedAt', 'subUnitId'],
  Holidays: ['id', 'dateStart', 'dateEnd', 'type', 'label', 'createdAt', 'updatedAt'],
  Academic_Periods: ['id', 'label', 'yearStart', 'midsem', 'yearEnd', 'createdAt', 'updatedAt']
};

var DATE_FIELDS = ['date', 'dateStart', 'dateEnd', 'yearStart', 'midsem', 'yearEnd'];
var NUMBER_FIELDS = ['slotIndex', 'day', 'sort', 'hours', 'maxWeeklyHours'];
var BOOLEAN_FIELDS = ['active'];

var DEFAULT_SETTINGS = [
  ['orgName', 'Department Timetable'],
  ['workingDays', '[1,2,3,4,5,6]'],
  ['dayStart', '09:00'],
  ['dayEnd', '17:00'],
  ['lunchStart', '13:00'],
  ['lunchEnd', '14:00'],
  ['slotMinutes', '60'],
  ['use12Hour', 'true'],
  ['colorMode', 'faculty'],
  ['unrecordedMode', 'conducted']
];

/* ==========================================================================
   Entry points
   ========================================================================== */

function doGet(e) {
  var action = e && e.parameter && e.parameter.action;
  if (action) {
    try {
      var payload = { action: action };
      if (e.parameter.key) payload.key = e.parameter.key;
      var out = handle(payload);
      return jsonOut(out);
    } catch (err) {
      return jsonOut({ ok: false, error: err.message, code: err.code || 'ERROR' });
    }
  }
  return HtmlService.createHtmlOutput(
    '<div style="font-family:system-ui;padding:32px;max-width:560px;margin:0 auto">' +
    '<h2 style="margin:0 0 8px">Department Timetable API</h2>' +
    '<p style="color:#555">Version ' + APP_VERSION + ' is running.</p>' +
    '<p style="color:#555">POST JSON actions: ping, getAll, upsert, delete, replaceAll.</p>' +
    '<p style="color:#888;font-size:13px">If you can read this, the deployment is working. Paste this /exec URL into the app.</p>' +
    '</div>'
  ).setTitle('Timetable API');
}

function doPost(e) {
  var payload;
  try {
    payload = JSON.parse((e && e.postData && e.postData.contents) || '{}');
  } catch (err) {
    return jsonOut({ ok: false, error: 'Request body is not valid JSON', code: 'BAD_JSON' });
  }
  try {
    return jsonOut(handle(payload));
  } catch (err) {
    return jsonOut({
      ok: false,
      error: err && err.message ? err.message : 'Unknown server error',
      code: (err && err.code) || 'ERROR'
    });
  }
}

function handle(payload) {
  var action = String(payload.action || '').trim();
  var db = readAll();

  checkKey(payload, db);

  switch (action) {
    case 'ping':
      return { ok: true, version: APP_VERSION, sheets: countSheets(db), now: new Date().toISOString() };

    case 'getAll':
      return { ok: true, data: db, meta: { version: APP_VERSION, now: new Date().toISOString() } };

    case 'upsert':
      return upsertAction(payload, db);

    case 'delete':
      return deleteAction(payload, db);

    case 'batch':
      return batchAction(payload, db);

    case 'replaceAll':
      return replaceAllAction(payload);

    default:
      throw apiError('Unknown action: ' + action, 'BAD_ACTION');
  }
}

/* ==========================================================================
   Actions
   ========================================================================== */

function upsertAction(payload, db) {
  var sheet = String(payload.sheet || '');
  var rows = payload.rows;
  if (!SCHEMA[sheet]) throw apiError('Unknown sheet: ' + sheet, 'BAD_SHEET');
  if (!rows) throw apiError('No rows supplied', 'BAD_INPUT');
  if (!Array.isArray(rows)) rows = [rows];
  if (!rows.length) throw apiError('No rows supplied', 'BAD_INPUT');

  var created = 0;
  var updated = 0;
  var now = new Date().toISOString();

  return withLock(function () {
    // Re-read inside the lock so concurrent writers cannot clobber each other.
    var fresh = readSheet(sheet);
    var index = indexRows(sheet, fresh);
    var errors = [];

    rows.forEach(function (raw, i) {
      var row = sanitizeRow(sheet, raw);
      var key = primaryKey(sheet, row);
      if (!key) { errors.push('Row ' + (i + 1) + ': missing ' + primaryField(sheet)); return; }

      validateRow(sheet, row, db, errors, i);
      if (errors.length) return;

      var existing = index[key];
      if (existing) {
        row.createdAt = existing.createdAt || now;
        row.updatedAt = now;
        updated++;
      } else {
        row.createdAt = now;
        row.updatedAt = now;
        created++;
      }
      index[key] = row;
    });

    if (errors.length) throw apiError(errors.join('\n'), 'VALIDATION');

    // Prevent duplicate unique records (date+slot collisions created by hand).
    assertUnique(sheet, index);

    var ordered = Object.keys(index).map(function (k) { return index[k]; });
    writeSheet(sheet, ordered);

    var freshDb = readAll();
    return {
      ok: true,
      saved: rows.length,
      created: created,
      updated: updated,
      data: freshDb,
      meta: { version: APP_VERSION, now: now }
    };
  });
}

function deleteAction(payload, db) {
  var sheet = String(payload.sheet || '');
  if (!SCHEMA[sheet]) throw apiError('Unknown sheet: ' + sheet, 'BAD_SHEET');
  var ids = payload.ids;
  if (ids === undefined || ids === null) throw apiError('No ids supplied', 'BAD_INPUT');
  if (!Array.isArray(ids)) ids = [ids];
  var lookup = {};
  ids.forEach(function (id) { lookup[String(id)] = true; });

  return withLock(function () {
    var fresh = readSheet(sheet);
    var kept = fresh.filter(function (row) { return !lookup[String(row[primaryField(sheet)])]; });
    writeSheet(sheet, kept);
    return {
      ok: true,
      deleted: fresh.length - kept.length,
      data: readAll(),
      meta: { version: APP_VERSION, now: new Date().toISOString() }
    };
  });
}

/* One request, many changes. Ops are applied in order to one in-memory copy of
   the database, validated against the evolving data, then the touched sheets
   are written once. All-or-nothing: nothing is written if any op is invalid. */
function batchAction(payload, db) {
  var ops = payload.ops;
  if (!Array.isArray(ops) || !ops.length) throw apiError('No operations supplied', 'BAD_INPUT');

  return withLock(function () {
    var live = readAll();
    var touched = {};
    var errors = [];
    var applied = 0;
    var deleted = 0;
    var now = new Date().toISOString();

    ops.forEach(function (op, oi) {
      var sheet = String((op && op.sheet) || '');
      var kind = String((op && op.op) || (op && op.ids ? 'delete' : 'upsert'));
      var label = 'Operation ' + (oi + 1) + ' (' + (sheet || 'none') + '): ';
      if (!SCHEMA[sheet]) { errors.push(label + 'unknown sheet'); return; }

      if (kind === 'upsert') {
        var rows = Array.isArray(op.row) ? op.row : [op.row];
        rows.forEach(function (raw) {
          if (!raw) { errors.push(label + 'missing row'); return; }
          var row = sanitizeRow(sheet, raw);
          var key = primaryKey(sheet, row);
          if (!key) { errors.push(label + 'missing ' + primaryField(sheet)); return; }

          var before = errors.length;
          validateRow(sheet, row, live, errors, oi);
          if (errors.length > before) {
            for (var e = before; e < errors.length; e++) errors[e] = label + errors[e];
            return;
          }

          var field = primaryField(sheet);
          var index = -1;
          for (var i = 0; i < live[sheet].length; i++) {
            if (String(live[sheet][i][field]) === key) { index = i; break; }
          }
          if (index >= 0) row.createdAt = live[sheet][index].createdAt || now;
          else row.createdAt = now;
          row.updatedAt = now;

          if (index >= 0) live[sheet][index] = row;
          else live[sheet].push(row);

          touched[sheet] = true;
          applied++;
        });
      } else if (kind === 'delete') {
        var ids = [].concat(op.ids || []);
        var lookup = {};
        ids.forEach(function (id) { lookup[String(id)] = true; });
        var idField = primaryField(sheet);
        var kept = [];
        for (var j = 0; j < live[sheet].length; j++) {
          var record = live[sheet][j];
          if (lookup[String(record[idField])]) deleted++;
          else kept.push(record);
        }
        live[sheet] = kept;
        touched[sheet] = true;
      } else {
        errors.push(label + 'unknown operation ' + kind);
      }
    });

    if (errors.length) throw apiError(errors.join('\n'), 'VALIDATION');

    Object.keys(touched).forEach(function (sheet) {
      assertUnique(sheet, indexRows(sheet, live[sheet]));
      writeSheet(sheet, live[sheet]);
    });

    return {
      ok: true,
      applied: applied,
      deleted: deleted,
      sheets: Object.keys(touched),
      data: live,
      meta: { version: APP_VERSION, now: now }
    };
  });
}

function replaceAllAction(payload) {  var data = payload.data;
  if (!data || typeof data !== 'object') throw apiError('No data supplied', 'BAD_INPUT');

  return withLock(function () {
    Object.keys(SCHEMA).forEach(function (sheet) {
      var rows = data[sheet];
      if (!Array.isArray(rows)) return;
      var cleaned = rows.map(function (row) { return sanitizeRow(sheet, row); });
      cleaned.forEach(function (row) {
        if (!primaryKey(sheet, row)) throw apiError(sheet + ': a row is missing ' + primaryField(sheet), 'VALIDATION');
      });
      writeSheet(sheet, cleaned);
    });
    return {
      ok: true,
      data: readAll(),
      meta: { version: APP_VERSION, now: new Date().toISOString() }
    };
  });
}

/* ==========================================================================
   Validation
   ========================================================================== */

function primaryField(sheet) { return sheet === 'Settings' ? 'key' : 'id'; }

function primaryKey(sheet, row) { return row ? String(row[primaryField(sheet)] || '') : ''; }

function sanitizeRow(sheet, raw) {
  var row = {};
  SCHEMA[sheet].forEach(function (field) {
    var v = raw ? raw[field] : undefined;
    if (v === undefined || v === null) { row[field] = ''; return; }
    if (BOOLEAN_FIELDS.indexOf(field) !== -1) {
      row[field] = (v === true || v === 'true' || v === 'TRUE' || v === 1 || v === '1');
      return;
    }
    if (NUMBER_FIELDS.indexOf(field) !== -1) {
      if (v === '') { row[field] = ''; return; }
      var n = Number(v);
      row[field] = isNaN(n) ? String(v) : n;
      return;
    }
    if (field === 'value' && typeof v === 'object') {
      row[field] = JSON.stringify(v);
      return;
    }
    row[field] = String(v);
  });
  return row;
}

function validateRow(sheet, row, db, errors, index) {
  var key = primaryKey(sheet, row);
  var prefix = sheet + '[' + key + ']: ';

  if (row.id === '' && sheet !== 'Settings') errors.push(prefix + 'id is required');
  if (key.length > 160) errors.push(prefix + 'id is too long');

  DATE_FIELDS.forEach(function (f) {
    if (row[f] && !/^\d{4}-\d{2}-\d{2}$/.test(String(row[f]))) {
      errors.push(prefix + f + ' must be YYYY-MM-DD');
    }
  });

  var requireField = function (field, label) {
    if (row[field] === '' || row[field] === undefined) errors.push(prefix + (label || field) + ' is required');
  };

  switch (sheet) {
    case 'Settings':
      requireField('key', 'Setting key');
      break;

    case 'Faculty':
      requireField('name');
      if (row.color && !isHexColor(row.color)) errors.push(prefix + 'colour must be #RRGGBB');
      break;

    case 'Subjects':
      requireField('name');
      if (row.color && !isHexColor(row.color)) errors.push(prefix + 'colour must be #RRGGBB');
      break;

    case 'Units':
      requireField('subjectId', 'subject');
      if (row.subjectId && !findById(db.Subjects, row.subjectId)) errors.push(prefix + 'subject does not exist');
      if (row.facultyId && !findById(db.Faculty, row.facultyId)) errors.push(prefix + 'faculty does not exist');
      if (row.parentUnitId) {
        var parent = findById(db.Units, row.parentUnitId);
        if (!parent) errors.push(prefix + 'parent unit does not exist');
        else {
          if (String(parent.id) === String(row.id)) errors.push(prefix + 'a unit cannot be its own parent');
          if (parent.parentUnitId) errors.push(prefix + 'units can only be nested one level deep');
          if (parent.subjectId && row.subjectId && String(parent.subjectId) !== String(row.subjectId)) errors.push(prefix + 'a sub-unit must belong to the same subject as its parent');
        }
        var children = db.Units.filter(function (u) { return String(u.parentUnitId) === String(row.id); });
        if (children.length) errors.push(prefix + 'a unit with sub-units cannot itself become a sub-unit');
      }
      break;

    case 'Default_Timetable':
      validateSlotFields(row, errors, prefix);
      requireField('subjectId', 'subject');
      requireField('unitId', 'unit');
      requireField('facultyId', 'faculty');
      if (row.subjectId && !findById(db.Subjects, row.subjectId)) errors.push(prefix + 'subject does not exist');
      if (row.unitId && !findById(db.Units, row.unitId)) errors.push(prefix + 'unit does not exist');
      if (row.facultyId && !findById(db.Faculty, row.facultyId)) errors.push(prefix + 'faculty does not exist');
      validateUnitSubject(row, db, errors, prefix);
      validateSubUnit(row, db, errors, prefix);
      break;

    case 'Daily_Timetable':
      if (!/^\d{4}-\d{2}-\d{2}$/.test(row.date)) errors.push(prefix + 'date is required');
      if (row.type && ['override', 'cancel'].indexOf(row.type) === -1) errors.push(prefix + 'type must be override or cancel');
      if (row.slotIndex === '') errors.push(prefix + 'slotIndex is required');
      if (row.subjectId && !findById(db.Subjects, row.subjectId)) errors.push(prefix + 'subject does not exist');
      if (row.unitId && !findById(db.Units, row.unitId)) errors.push(prefix + 'unit does not exist');
      if (row.facultyId && !findById(db.Faculty, row.facultyId)) errors.push(prefix + 'faculty does not exist');
      validateUnitSubject(row, db, errors, prefix);
      validateSubUnit(row, db, errors, prefix);
      break;

    case 'Substitutions':
      if (!/^\d{4}-\d{2}-\d{2}$/.test(row.date)) errors.push(prefix + 'date is required');
      requireField('originalFacultyId', 'original faculty');
      requireField('substituteFacultyId', 'substitute faculty');
      if (row.originalFacultyId === row.substituteFacultyId) errors.push(prefix + 'substitute must differ from original faculty');
      if (row.hours !== '' && Number(row.hours) <= 0) errors.push(prefix + 'hours must be greater than zero');
      if (row.originalFacultyId && !findById(db.Faculty, row.originalFacultyId)) errors.push(prefix + 'original faculty does not exist');
      if (row.substituteFacultyId && !findById(db.Faculty, row.substituteFacultyId)) errors.push(prefix + 'substitute faculty does not exist');
      validateUnitSubject(row, db, errors, prefix);
      validateSubUnit(row, db, errors, prefix);
      break;

    case 'Extra_Classes':
      if (!/^\d{4}-\d{2}-\d{2}$/.test(row.date)) errors.push(prefix + 'date is required');
      requireField('facultyId', 'faculty');
      requireField('subjectId', 'subject');
      if (row.hours !== '' && Number(row.hours) <= 0) errors.push(prefix + 'hours must be greater than zero');
      if (row.facultyId && !findById(db.Faculty, row.facultyId)) errors.push(prefix + 'faculty does not exist');
      if (row.subjectId && !findById(db.Subjects, row.subjectId)) errors.push(prefix + 'subject does not exist');
      if (row.unitId && !findById(db.Units, row.unitId)) errors.push(prefix + 'unit does not exist');
      validateUnitSubject(row, db, errors, prefix);
      validateSubUnit(row, db, errors, prefix);
      break;

    case 'Holidays':
      if (!/^\d{4}-\d{2}-\d{2}$/.test(row.dateStart)) errors.push(prefix + 'start date is required');
      if (row.dateEnd && row.dateEnd < row.dateStart) errors.push(prefix + 'end date cannot be before start date');
      requireField('type');
      break;

    case 'Academic_Periods':
      requireField('yearStart', 'academic year start');
      requireField('midsem', 'midsem date');
      requireField('yearEnd', 'academic year end');
      if (row.yearStart && row.midsem && !(row.yearStart < row.midsem)) errors.push(prefix + 'midsem must be after the year start');
      if (row.midsem && row.yearEnd && !(row.midsem <= row.yearEnd)) errors.push(prefix + 'year end must be after midsem');
      break;
  }
}

function validateSlotFields(row, errors, prefix) {
  var day = Number(row.day);
  if (isNaN(day) || day < 0 || day > 6) errors.push(prefix + 'day must be 0–6 (0 = Sunday)');
  if (row.slotIndex === '' || isNaN(Number(row.slotIndex)) || Number(row.slotIndex) < 0) errors.push(prefix + 'slotIndex is required');
  if (row.start && !/^\d{1,2}:\d{2}$/.test(row.start)) errors.push(prefix + 'start must be HH:MM');
  if (row.end && !/^\d{1,2}:\d{2}$/.test(row.end)) errors.push(prefix + 'end must be HH:MM');
}

function validateUnitSubject(row, db, errors, prefix) {
  if (!row.unitId) return;
  var u = findById(db.Units, row.unitId);
  if (u && row.subjectId && String(u.subjectId) !== String(row.subjectId)) {
    errors.push(prefix + 'unit does not belong to the selected subject');
  }
}

function validateSubUnit(row, db, errors, prefix) {
  if (!row.subUnitId) return;
  var su = findById(db.Units, row.subUnitId);
  if (!su) { errors.push(prefix + 'sub-unit does not exist'); return; }
  if (!su.parentUnitId) { errors.push(prefix + 'subUnitId must point to a sub-unit'); return; }
  if (row.unitId && String(su.parentUnitId) !== String(row.unitId)) {
    errors.push(prefix + 'sub-unit does not belong to the selected unit');
  }
}

function assertUnique(sheet, index) {
  var seen = {};
  Object.keys(index).forEach(function (k) {
    var row = index[k];
    var uniq = null;
    if (sheet === 'Default_Timetable') uniq = row.day + '|' + row.slotIndex;
    else if (sheet === 'Daily_Timetable') uniq = row.date + '|' + row.slotIndex;
    else if (sheet === 'Substitutions') uniq = row.date + '|' + row.slotIndex;
    else if (sheet === 'Academic_Periods') uniq = 'period';
    if (!uniq) return;
    if (seen[uniq]) {
      throw apiError('Duplicate ' + sheet + ' record for ' + uniq.replace('|', ' slot '), 'DUPLICATE');
    }
    seen[uniq] = true;
  });
}

function isHexColor(v) { return /^#[0-9a-fA-F]{6}$/.test(String(v)); }

function findById(list, id) {
  for (var i = 0; i < list.length; i++) if (String(list[i].id) === String(id)) return list[i];
  return null;
}

/* ==========================================================================
   Storage
   ========================================================================== */

function spreadsheet() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) throw apiError('This script is not bound to a spreadsheet. Create it from Extensions > Apps Script inside your sheet.', 'NO_SHEET');
  return ss;
}

function getSheet(name) {
  var ss = spreadsheet();
  var sh = ss.getSheetByName(name);
  if (!sh) throw apiError('Worksheet "' + name + '" is missing. Run setupDatabase().', 'NO_WORKSHEET');
  return sh;
}

function readSheet(name) {
  var sh = getSheet(name);
  var range = sh.getDataRange();
  var values = range.getValues();
  var headers = SCHEMA[name];
  if (!values.length) return [];

  var actualHeaders = values[0].map(function (v) { return String(v).trim(); });
  var out = [];
  for (var r = 1; r < values.length; r++) {
    var raw = values[r];
    if (raw.join('') === '') continue;
    var row = {};
    var any = false;
    for (var c = 0; c < headers.length; c++) {
      var idx = actualHeaders.indexOf(headers[c]);
      var v = idx === -1 ? '' : raw[idx];
      if (v instanceof Date) v = formatCellDate(v, headers[c]);
      row[headers[c]] = v === null ? '' : v;
      if (v !== '' && v !== null && v !== undefined) any = true;
    }
    if (any) {
      normalizeRow(name, row);
      out.push(row);
    }
  }
  return out;
}

function normalizeRow(sheet, row) {
  BOOLEAN_FIELDS.forEach(function (f) {
    if (!(f in row)) return;
    var v = row[f];
    if (v === '' || v === null || v === undefined) { row[f] = true; return; }
    row[f] = (v === true || v === 'TRUE' || v === 'true' || v === 1 || v === '1');
  });
  NUMBER_FIELDS.forEach(function (f) {
    if (!(f in row)) return;
    var v = row[f];
    if (v === '' || v === null || v === undefined) { row[f] = ''; return; }
    var n = Number(v);
    row[f] = isNaN(n) ? v : n;
  });
  return row;
}

function formatCellDate(d, field) {
  if (field === 'createdAt' || field === 'updatedAt') return d.toISOString();
  var tz = Session.getScriptTimeZone() || 'GMT';
  return Utilities.formatDate(d, tz, 'yyyy-MM-dd');
}

function readAll() {
  var db = {};
  Object.keys(SCHEMA).forEach(function (name) { db[name] = readSheet(name); });
  return db;
}

function writeSheet(name, rows) {
  var sh = getSheet(name);
  var headers = SCHEMA[name];
  var values = [headers];
  rows.forEach(function (row) {
    values.push(headers.map(function (h) {
      var v = row[h];
      if (v === undefined || v === null) return '';
      if (typeof v === 'boolean') return v;
      return v;
    }));
  });
  sh.clearContents();
  sh.getRange(1, 1, values.length, headers.length).setValues(values);
  // Keep IDs, dates and times as plain text so Sheets never re-interprets them.
  sh.getRange(1, 1, sh.getMaxRows(), headers.length).setNumberFormat('@');
}

function indexRows(sheet, rows) {
  var index = {};
  rows.forEach(function (row) {
    var k = primaryKey(sheet, row);
    if (k) index[k] = row;
  });
  return index;
}

function countSheets(db) {
  var out = {};
  Object.keys(db).forEach(function (k) { out[k] = db[k].length; });
  return out;
}

/* ==========================================================================
   Security & helpers
   ========================================================================== */

function checkKey(payload, db) {
  var configured = PropertiesService.getScriptProperties().getProperty(API_KEY_PROPERTY);
  if (!configured) return;
  if (String(payload.key || '') !== String(configured)) {
    throw apiError('Invalid access key', 'AUTH');
  }
}

function withLock(fn) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(LOCK_TIMEOUT_MS)) {
    throw apiError('The sheet is busy with another save. Please try again.', 'BUSY');
  }
  try {
    return fn();
  } finally {
    lock.releaseLock();
  }
}

function apiError(message, code) {
  var err = new Error(message);
  err.code = code || 'ERROR';
  return err;
}

function jsonOut(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

/* ==========================================================================
   Setup
   ========================================================================== */

function setupDatabase() {
  var ss = spreadsheet();
  var created = [];
  var migrated = [];

  Object.keys(SCHEMA).forEach(function (name) {
    var sh = ss.getSheetByName(name);
    if (!sh) {
      sh = ss.insertSheet(name);
      created.push(name);
    }
    if (migrateSheet(sh, name)) migrated.push(name);
  });

  // Seed default settings only when a key is absent.
  var sh = ss.getSheetByName('Settings');
  var existing = readSheet('Settings');
  var have = {};
  existing.forEach(function (r) { have[String(r.key)] = true; });
  var now = new Date().toISOString();
  DEFAULT_SETTINGS.forEach(function (pair) {
    if (!have[pair[0]]) {
      sh.appendRow([pair[0], pair[1], now]);
    }
  });

  var periods = readSheet('Academic_Periods');
  if (!periods.length) {
    var y = new Date().getFullYear();
    ss.getSheetByName('Academic_Periods').appendRow([
      'period_main',
      'Academic Year ' + y + '–' + (y + 1),
      y + '-06-01',
      y + '-10-01',
      (y + 1) + '-05-31',
      now, now
    ]);
  }

  // Plain text everywhere so dates, times and IDs stay literal.
  Object.keys(SCHEMA).forEach(function (name) {
    var sheet = ss.getSheetByName(name);
    sheet.getRange(1, 1, sheet.getMaxRows(), SCHEMA[name].length).setNumberFormat('@');
    sheet.setFrozenRows(1);
  });

  if (created.length || migrated.length) {
    try {
      SpreadsheetApp.getUi().alert(
        'Database ready.' +
        (created.length ? '\nCreated: ' + created.join(', ') : '') +
        (migrated.length ? '\nUpgraded (new columns added): ' + migrated.join(', ') : '')
      );
    } catch (e) { /* not interactive */ }
  }
  return { ok: true, created: created, migrated: migrated };
}

function ensureHeaders(sh, headers) {
  var lastCol = Math.max(sh.getLastColumn(), 1);
  var current = sh.getRange(1, 1, 1, lastCol).getValues()[0].map(function (v) { return String(v).trim(); });
  var needsWrite = false;
  for (var i = 0; i < headers.length; i++) {
    if (current[i] !== headers[i]) { needsWrite = true; break; }
  }
  if (needsWrite) {
    sh.getRange(1, 1, 1, headers.length).setValues([headers]);
  }
}

/**
 * Brings an existing worksheet up to the current schema without losing rows.
 * New columns are appended at the end of SCHEMA, so a migration is a remap by
 * header name; missing fields simply become blank.
 */
function migrateSheet(sh, name) {
  var headers = SCHEMA[name];
  var values = sh.getDataRange().getValues();
  if (!values.length) { ensureHeaders(sh, headers); return false; }

  var current = values[0].map(function (v) { return String(v).trim(); });
  var missing = false;
  for (var i = 0; i < headers.length; i++) {
    if (current.indexOf(headers[i]) === -1) { missing = true; break; }
  }
  if (!missing) return false;

  var rows = [];
  for (var r = 1; r < values.length; r++) {
    var raw = values[r];
    var obj = {};
    var any = false;
    for (var c = 0; c < current.length; c++) {
      if (!current[c]) continue;
      obj[current[c]] = raw[c];
      if (raw[c] !== '' && raw[c] !== null && raw[c] !== undefined) any = true;
    }
    if (any) rows.push(obj);
  }
  writeSheet(name, rows);
  return true;
}

function resetDatabase() {
  var ui = SpreadsheetApp.getUi();
  var res = ui.alert('Reset database?', 'This deletes every record (not the worksheets themselves).', ui.ButtonSet.YES_NO);
  if (res !== ui.Button.YES) return;
  Object.keys(SCHEMA).forEach(function (name) {
    var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(name);
    if (sh) { sh.clearContents(); ensureHeaders(sh, SCHEMA[name]); }
  });
  setupDatabase();
  ui.alert('Database reset.');
}

function showWebAppUrl() {
  var url = ScriptApp.getService().getUrl();
  SpreadsheetApp.getUi().alert(
    'Web App URL\n\n' + (url || 'Not deployed yet.\nDeploy > New deployment > Web app') +
    '\n\nPaste this into the app under Settings > Connection.'
  );
}

function onOpen() {
  try {
    SpreadsheetApp.getUi()
      .createMenu('Timetable')
      .addItem('Set up / repair database', 'setupDatabase')
      .addItem('Show Web App URL', 'showWebAppUrl')
      .addSeparator()
      .addItem('Reset all data (danger)', 'resetDatabase')
      .addToUi();
  } catch (e) { /* no UI context */ }
}
