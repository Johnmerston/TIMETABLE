/* Parses the day-schedule text that class reps circulate (usually WhatsApp):
 *
 *   11th December (Friday)
 *   Lecture schedule
 *
 *   09:00 am - 11:00 am
 *   Dr. Pranav Vyas Sir
 *   (MB-BT)
 *   ...
 *
 * The bracketed batch code is ignored. Names are cleaned of titles and
 * honorifics before matching against the faculty list.
 */

const MONTHS = {
  jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4,
  may: 5, jun: 6, june: 6, jul: 7, july: 7, aug: 8, august: 8,
  sep: 9, sept: 9, september: 9, oct: 10, october: 10, nov: 11, november: 11, dec: 12, december: 12,
};

const WEEKDAYS = {
  sunday: 0, monday: 1, tuesday: 2, wednesday: 3, thursday: 4, friday: 5, saturday: 6,
};

const pad = (n) => String(n).padStart(2, '0');

const TITLE_RE = /^\s*(?:(?:dr|prof|professor|mr|mrs|ms|shri|smt|sri)\.?\s*)+/i;
const HONORIFIC_RE = /\s*[,.]?\s*(?:sir|madam|ma'?am|maam|mam)\s*\.?\s*$/i;

const RANGE_RE = /(\d{1,2})(?:\s*[:.]\s*(\d{2}))?\s*(a\.?m\.?|p\.?m\.?)?\s*(?:-|–|—|to)\s*(\d{1,2})(?:\s*[:.]\s*(\d{2}))?\s*(a\.?m\.?|p\.?m\.?)?/i;

const IGNORE_RE = /^(lecture\s*schedule|time\s*table|timetable|schedule|class\s*schedule|day\s*schedule|lunch\s*(break)?|break|holiday|no\s*class(es)?)$/i;

function stripFormatting(text) {
  return String(text || '')
    .replace(/\u00a0/g, ' ')
    .replace(/[\u200b-\u200d\ufeff]/g, '')
    .replace(/[*_~]/g, ' ')
    .replace(/[“”"]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function stripBrackets(text) {
  return String(text || '').replace(/\([^)]*\)/g, ' ').replace(/\[[^\]]*\]/g, ' ');
}

/* Display form: titles kept, trailing sir/ma'am and bracketed batch removed. */
export function cleanFacultyName(raw) {
  let s = stripFormatting(raw);
  s = stripBrackets(s);
  s = s.replace(HONORIFIC_RE, ' ');
  s = s.replace(/^[•\-–—*]+/, ' ');
  s = s.replace(/\s+/g, ' ').replace(/^[\s.,;:-]+|[\s.,;:-]+$/g, '');
  return s;
}

/* Matching form: no titles, no honorifics, no punctuation, lower case. */
export function normalizePersonName(raw) {
  let s = stripFormatting(raw);
  s = stripBrackets(s);
  s = s.replace(TITLE_RE, ' ');
  s = s.replace(HONORIFIC_RE, ' ');
  s = s.replace(/[.,'’`]/g, ' ');
  s = s.replace(/[^a-z0-9\s]/gi, ' ');
  return s.replace(/\s+/g, ' ').trim().toLowerCase();
}

function toMinutes(h, m, mer) {
  let hour = Number(h);
  const mins = m ? Number(m) : 0;
  if (mer) {
    const pm = /^p/i.test(mer);
    if (hour === 12) hour = pm ? 12 : 0;
    else if (pm) hour += 12;
  } else if (hour <= 7) {
    // No meridiem and a small number: almost certainly an afternoon class.
    hour += 12;
  }
  return hour * 60 + mins;
}

export function parseHeaderDate(line, fallbackYear) {
  const text = stripFormatting(line);
  const m = text.match(/(\d{1,2})\s*(?:st|nd|rd|th)?\s+([A-Za-z]+)(?:\s+(\d{4}))?/);
  if (!m) return null;
  const month = MONTHS[m[2].toLowerCase().replace(/\.$/, '')];
  if (!month) return null;
  const day = Number(m[1]);
  if (day < 1 || day > 31) return null;
  const year = m[3] ? Number(m[3]) : (fallbackYear || new Date().getFullYear());
  const wd = text.match(/\(([A-Za-z]+)\)/);
  return {
    date: `${year}-${pad(month)}-${pad(day)}`,
    weekdayName: wd ? wd[1] : '',
    weekday: wd ? (WEEKDAYS[wd[1].toLowerCase()] ?? null) : null,
  };
}

/**
 * @param {string} text   pasted schedule
 * @param {object} opts   { year }
 * @returns {{header, entries, warnings}}
 */
export function parseSchedule(text, { year } = {}) {
  const lines = String(text || '')
    .split(/\r?\n/)
    .map((l) => stripFormatting(l))
    .filter((l) => l.length > 0);

  let header = null;
  const entries = [];
  const warnings = [];
  let current = null;

  const finalize = () => {
    if (!current) return;
    if (!current.rawName) {
      warnings.push(`No faculty name found for ${current.timeLabel}`);
      current.status = 'missing-name';
    }
    entries.push(current);
    current = null;
  };

  for (const rawLine of lines) {
    const line = stripBrackets(rawLine).trim();
    const bracketOnly = stripBrackets(rawLine).trim() === '';

    // Header date (before any entry).
    if (!entries.length && !current) {
      const head = parseHeaderDate(rawLine, year);
      if (head) { header = head; continue; }
    }

    if (!line || bracketOnly) continue;
    if (IGNORE_RE.test(line)) {
      if (current && !current.rawName && /^(lunch|break)\b/i.test(line)) current = null;
      continue;
    }
    if (/schedule$/i.test(line) && line.split(/\s+/).length <= 4) continue;

    const range = line.match(RANGE_RE);
    if (range) {
      finalize();
      const start = toMinutes(range[1], range[2], range[3]);
      let end = toMinutes(range[4], range[5], range[6]);
      if (end <= start) end += 12 * 60; // "11:00 am - 12:00 am" means noon
      if (end <= start) {
        warnings.push(`Could not read the end time for “${rawLine}”`);
        continue;
      }
      const rest = line.slice(range.index + range[0].length).trim();
      current = {
        timeLabel: `${label(start)} – ${label(end)}`,
        start,
        end,
        rawName: '',
        source: rawLine,
      };
      if (rest && !/^[-–—:•]*$/.test(rest)) {
        current.rawName = rest;
        finalize();
      }
      continue;
    }

    if (current && !current.rawName) {
      // The first non-bracket line after the time range is the faculty name.
      current.rawName = line;
      finalize();
    }
  }
  finalize();

  return {
    header,
    entries: entries
      .filter((e) => e.start != null)
      .map((e) => {
        const name = cleanFacultyName(e.rawName || '');
        return {
          start: e.start,
          end: e.end,
          timeLabel: e.timeLabel,
          rawName: e.rawName,
          name,
          source: e.source,
          status: name ? 'pending' : 'missing-name',
        };
      }),
    warnings,
  };
}

function label(mins) {
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return `${pad(h)}:${pad(m)}`;
}

/* --------------------------------------------------------------------------
   Matching against the stored faculty list
-------------------------------------------------------------------------- */
function levenshtein(a, b) {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  const prev = new Array(b.length + 1);
  for (let j = 0; j <= b.length; j++) prev[j] = j;
  for (let i = 1; i <= a.length; i++) {
    let cur = prev[0];
    prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = prev[j];
      prev[j] = Math.min(
        prev[j] + 1,
        prev[j - 1] + 1,
        cur + (a[i - 1] === b[j - 1] ? 0 : 1)
      );
      cur = tmp;
    }
  }
  return prev[b.length];
}

/**
 * @param {string} rawName
 * @param {Array<{id,name}>} faculty
 * @returns {{status:'matched'|'ambiguous'|'none', facultyId?:string, confidence?:string, candidates:Array}}
 */
export function matchFaculty(rawName, faculty) {
  const key = normalizePersonName(rawName);
  const list = (faculty || []).map((f) => ({
    id: f.id,
    name: f.name,
    key: normalizePersonName(f.name),
  })).filter((f) => f.key);

  if (!key) return { status: 'none', candidates: [] };

  const exact = list.filter((f) => f.key === key);
  if (exact.length === 1) {
    return { status: 'matched', facultyId: exact[0].id, confidence: 'exact', candidates: exact };
  }
  if (exact.length > 1) {
    return { status: 'ambiguous', confidence: 'exact', candidates: exact };
  }

  const pastedTokens = key.split(' ').filter(Boolean);
  const subset = list.filter((f) => {
    const storedTokens = f.key.split(' ');
    return pastedTokens.every((t) => storedTokens.includes(t));
  });
  if (subset.length === 1) {
    return { status: 'matched', facultyId: subset[0].id, confidence: 'partial', candidates: subset };
  }

  const scored = list
    .map((f) => {
      const storedTokens = f.key.split(' ');
      const overlap = pastedTokens.filter((t) => storedTokens.some((s) => s === t || s.startsWith(t) || t.startsWith(s))).length;
      const ratio = overlap / Math.max(pastedTokens.length, storedTokens.length);
      const dist = levenshtein(key, f.key);
      const score = Math.max(ratio, dist <= 2 ? 0.8 : 0, dist <= 3 ? 0.55 : 0);
      return { ...f, score };
    })
    .filter((f) => f.score >= 0.5)
    .sort((a, b) => b.score - a.score);

  if (scored.length === 1 && scored[0].score >= 0.75) {
    return { status: 'matched', facultyId: scored[0].id, confidence: 'fuzzy', candidates: scored };
  }
  if (scored.length && scored[0].score >= 0.75 && (!scored[1] || scored[0].score - scored[1].score >= 0.15)) {
    return { status: 'matched', facultyId: scored[0].id, confidence: 'fuzzy', candidates: scored };
  }
  if (scored.length) {
    return {
      status: scored.length === 1 && scored[0].score >= 0.6 ? 'matched' : 'ambiguous',
      facultyId: scored.length === 1 && scored[0].score >= 0.6 ? scored[0].id : undefined,
      confidence: 'fuzzy',
      candidates: scored.slice(0, 5),
    };
  }
  return { status: 'none', candidates: [] };
}
