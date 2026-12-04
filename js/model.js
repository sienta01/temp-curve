// Data model: patients, temperature parsing, times, columns, and merging.
// A reading is stored under its real calendar time ("2026-11-24T07:15"), as the text of
// its cell, so a mistyped value stays visible (and flagged) instead of disappearing.
const Model = (() => {
  'use strict';

  // One table row is one ward day: 04:30 until 04:29 the next morning. 00:00-04:29 is
  // therefore the next calendar date, like the 02, 00 and 03 columns.
  const DAY = 1440;
  const DAY_START = 270;
  const FIRST_HOUR = 360;
  // Standard columns, stored as the patient's `step`: the ward's default times, every
  // 3 hours, or every hour. The ward times are drawn on the 3-hour chart.
  const WARD = 'ward';
  const WARD_TIMES = ['06:00', '09:00', '12:00', '15:00', '18:00', '22:00', '02:00'];
  const STEPS = [WARD, 180, 60];
  const chartStep = (step) => (step === WARD ? 180 : step);

  const FEVER = 38;
  const FLOOR = 35; // bottom line of the chart; lower readings are marked off-scale
  const MIN_TEMP = 25; // outside MIN-MAX is treated as a typing mistake
  const MAX_TEMP = 45;

  // Scores kept per ward day, by the patient field that holds them: p.pelod[date][key].
  const DAILY = { pelod: Pelod, candida: Candida };
  const STORES = Object.keys(DAILY);

  const MAX_DAYS = 120;
  const FIELDS = ['nama', 'ruangan', 'rm', 'lahir', 'start', 'dayCount', 'step'];

  // Follow the browser's number format so copy/paste with Excel round-trips.
  const DECIMAL = (1.5).toLocaleString().includes(',') ? ',' : '.';

  const pad = (n) => String(n).padStart(2, '0');
  const clone = (x) => JSON.parse(JSON.stringify(x));

  // ---- temperatures -------------------------------------------------------

  // Accepts 36.8, 36,8, "36.8 °C", and the shorthand 368 / 3685.
  function parseTemp(raw) {
    let s = String(raw ?? '').trim();
    if (!s) return { kind: 'empty' };
    s = s.replace(/\s*°?\s*c$/i, '').replace(',', '.');
    if (/^\d{3,4}$/.test(s)) s = s.slice(0, 2) + '.' + s.slice(2);
    if (!/^\d+(\.\d*)?$/.test(s)) return { kind: 'bad', reason: 'bukan angka' };
    const value = Number(Number(s).toFixed(2));
    if (value < MIN_TEMP || value > MAX_TEMP) {
      return { kind: 'bad', reason: `di luar ${MIN_TEMP}–${MAX_TEMP} °C` };
    }
    return { kind: 'ok', value, low: value < FLOOR };
  }

  function plain(value) {
    const s = String(value);
    return s.includes('.') ? s : s + '.0';
  }

  const formatTemp = (value) => plain(value).replace('.', DECIMAL);

  // What gets stored: "36.8" for a valid reading, the raw text otherwise.
  function canonical(raw) {
    const t = parseTemp(raw);
    if (t.kind === 'ok') return plain(t.value);
    return String(raw ?? '').trim().slice(0, 16);
  }

  function display(raw) {
    const t = parseTemp(raw);
    return t.kind === 'ok' ? formatTemp(t.value) : String(raw ?? '');
  }

  // ---- dates and times (arithmetic in UTC so DST can never shift anything) --

  // Minutes since 1970 for a reading key, and back.
  const toMinutes = (key) => Date.parse(key + ':00Z') / 60000;
  const toKey = (minutes) => new Date(minutes * 60000).toISOString().slice(0, 16);

  function isDate(s) {
    return /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s)) && addDays(s, 0) === s;
  }

  const isTime = (s) => /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
  const isKey = (s) => isDate(s.slice(0, 10)) && s[10] === 'T' && isTime(s.slice(11));

  function addDays(date, n) {
    return new Date(Date.parse(date + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
  }

  const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);

  const FORMATS = {
    row: { weekday: 'short', day: 'numeric', month: 'short' },
    day: { day: 'numeric', month: 'short', year: 'numeric' },
    full: { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' },
  };
  const formatters = {};
  function formatDate(date, style) {
    formatters[style] ??= new Intl.DateTimeFormat('id-ID', { ...FORMATS[style], timeZone: 'UTC' });
    return formatters[style].format(new Date(date + 'T00:00:00Z'));
  }

  const timeOf = (key) => key.slice(11);
  const dateOf = (key) => key.slice(0, 10);
  const hhmm = (minutes) => `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;
  const minutesOf = (time) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
  const isNextDay = (time) => minutesOf(time) < DAY_START;

  // Position of a time within the ward day, 0 at 04:30.
  const order = (time) => (minutesOf(time) - DAY_START + DAY) % DAY;

  // The date of the table row a reading belongs to.
  const wardDate = (key) => dateOf(toKey(toMinutes(key) - DAY_START));
  const dayStart = (date) => toMinutes(date + 'T00:00') + DAY_START;

  // Completed months from birth to `date`, or null when unknown or not yet born.
  function ageInMonths(birth, date) {
    if (!isDate(birth ?? '') || date < birth) return null;
    const [y1, m1, d1] = birth.split('-').map(Number);
    const [y2, m2, d2] = date.split('-').map(Number);
    return (y2 - y1) * 12 + (m2 - m1) - (d2 < d1 ? 1 : 0);
  }

  function ageText(months) {
    if (months < 24) return `${months} bln`;
    const y = Math.floor(months / 12);
    return months % 12 ? `${y} thn ${months % 12} bln` : `${y} thn`;
  }

  function currentWardDay(now = new Date()) {
    const t = new Date(now.getTime() - DAY_START * 60000);
    return `${t.getFullYear()}-${pad(t.getMonth() + 1)}-${pad(t.getDate())}`;
  }

  // "7", "715", "07.15", "7:15" -> "07:15"; null when it is not a time.
  function parseTime(text) {
    const s = String(text).trim();
    const m = /^(\d{1,2})[:.,\s](\d{1,2})$/.exec(s) ?? /^(\d{1,2}?)(\d{2})?$/.exec(s);
    if (!m) return null;
    const time = `${pad(m[1])}:${pad(m[2] ?? 0)}`;
    return isTime(time) ? time : null;
  }

  // Every `every` minutes from one time to another, crossing midnight if needed.
  function timeSeries(from, to, every) {
    const span = (minutesOf(to) - minutesOf(from) + DAY) % DAY;
    const out = [];
    for (let m = 0; m <= span; m += every) out.push(hhmm((minutesOf(from) + m) % DAY));
    return out;
  }

  // ---- patients -----------------------------------------------------------

  function newPatient() {
    return {
      id: Date.now().toString(36) + Math.random().toString(36).slice(2, 8),
      nama: '',
      ruangan: '',
      rm: '',
      lahir: '', // date of birth, for the age limits of PELOD-2
      start: currentWardDay(),
      dayCount: 1, // one row, today: no rows past the day the patient is added
      step: STEPS[0],
      extra: [], // added times that are not standard columns
      readings: {}, // key -> cell text
      pelod: {}, // ward date -> { variable -> text }, see pelod.js
      candida: {}, // the same for the Candida score, see candida.js
    };
  }

  // Patient list order: by room ("Melati 2" before "Melati 10"), then name, then record
  // number. Patients without a room come last.
  const collator = new Intl.Collator('id', { numeric: true, sensitivity: 'base' });
  function byRoom(a, b) {
    const room = (p) => p.ruangan.trim();
    return (
      !room(a) - !room(b) ||
      collator.compare(room(a), room(b)) ||
      collator.compare(a.nama.trim(), b.nama.trim()) ||
      collator.compare(a.rm.trim(), b.rm.trim())
    );
  }

  // Calendar key for a time in the table row of `date`.
  const keyAt = (date, time) => `${addDays(date, isNextDay(time) ? 1 : 0)}T${time}`;

  function put(p, key, raw) {
    const value = canonical(raw);
    if (value) p.readings[key] = value;
    else delete p.readings[key];
  }

  // One variable of a daily score (`store`: 'pelod' or 'candida') on one ward day. An empty
  // day is dropped.
  function putDaily(p, store, date, field, raw) {
    const day = { ...p[store][date] };
    const value = DAILY[store].canonical(field, raw);
    if (value) day[field] = value;
    else delete day[field];
    DAILY[store].tidy?.(day);
    if (Object.keys(day).length) p[store][date] = day;
    else delete p[store][date];
  }

  function standardTimes(step) {
    if (step === WARD) return [...WARD_TIMES];
    const out = [];
    for (let m = 0; m < DAY; m += step) out.push(hhmm((FIRST_HOUR + m) % DAY));
    return out;
  }

  // The table as rows and columns. A time that holds a reading always has a column,
  // whatever the column settings, so data can never be hidden. The result is a snapshot:
  // it keeps describing the old table after the patient changes.
  function sheet(p) {
    const { start, dayCount } = p;
    const used = Object.keys(p.readings).map(timeOf);
    const times = [...new Set([...standardTimes(p.step), ...p.extra, ...used])].sort((a, b) => order(a) - order(b));
    const columnOf = new Map(times.map((t, c) => [t, c]));
    const date = (r) => addDays(start, r);
    return {
      rows: dayCount,
      times,
      date,
      key: (r, c) => keyAt(date(r), times[c]),
      find(key) {
        const r = daysBetween(start, wardDate(key));
        const c = columnOf.get(timeOf(key));
        return c !== undefined && r >= 0 && r < dayCount ? { r, c } : null;
      },
    };
  }

  // Added columns without a single reading in them.
  function emptyExtras(p) {
    const used = new Set(Object.keys(p.readings).map(timeOf));
    const standard = new Set(standardTimes(p.step));
    return p.extra.filter((t) => !used.has(t) && !standard.has(t));
  }

  // Grow the date range and the columns so that every reading, and every day with score
  // values, has a lasting cell.
  function normalise(p) {
    const cover = (date) => {
      const r = daysBetween(p.start, date);
      if (r < 0) {
        p.start = addDays(p.start, r);
        p.dayCount -= r;
      } else if (r >= p.dayCount) p.dayCount = r + 1;
    };
    const known = new Set([...standardTimes(p.step), ...p.extra]);
    for (const key of Object.keys(p.readings)) {
      if (!known.has(timeOf(key))) {
        known.add(timeOf(key));
        p.extra.push(timeOf(key));
      }
      cover(wardDate(key));
    }
    for (const store of STORES) for (const date of Object.keys(p[store])) cover(date);
    return p;
  }

  function setStep(p, step) {
    p.step = step;
    normalise(p);
  }

  function addTimes(p, times) {
    p.extra = [...new Set([...p.extra, ...times])];
  }

  function removeEmptyTimes(p) {
    const empty = new Set(emptyExtras(p));
    p.extra = p.extra.filter((t) => !empty.has(t));
  }

  function shiftDates(p, newStart) {
    const n = daysBetween(p.start, newStart);
    const moved = {};
    for (const [key, raw] of Object.entries(p.readings)) moved[`${addDays(dateOf(key), n)}T${timeOf(key)}`] = raw;
    p.readings = moved;
    for (const store of STORES) {
      const days = {};
      for (const [date, day] of Object.entries(p[store])) days[addDays(date, n)] = day;
      p[store] = days;
    }
    p.start = newStart;
  }

  // True while a patient has no readings and no score values.
  const isEmpty = (p) => !Object.keys(p.readings).length && STORES.every((store) => !Object.keys(p[store]).length);

  // A new patient's table runs from the start date up to today, never past it. Once there
  // is data, a new start date moves every row instead, readings and scores along with it.
  function setStart(p, newStart) {
    if (!isEmpty(p)) return shiftDates(p, newStart);
    p.start = newStart;
    p.dayCount = Math.min(Math.max(daysBetween(newStart, currentWardDay()) + 1, 1), MAX_DAYS);
  }

  function addDayBefore(p) {
    p.start = addDays(p.start, -1);
    p.dayCount++;
  }

  function clearDay(p, date) {
    for (const key of Object.keys(p.readings)) if (wardDate(key) === date) delete p.readings[key];
    for (const store of STORES) delete p[store][date];
  }

  function removeFirstDay(p) {
    clearDay(p, p.start);
    p.start = addDays(p.start, 1);
    p.dayCount--;
  }

  function removeLastDay(p) {
    clearDay(p, addDays(p.start, p.dayCount - 1));
    p.dayCount--;
  }

  // Valid readings in time order.
  function readings(p) {
    return Object.entries(p.readings)
      .map(([key, raw]) => ({ key, t: toMinutes(key), ...parseTemp(raw) }))
      .filter((x) => x.kind === 'ok')
      .sort((a, b) => a.t - b.t);
  }

  function badCells(p) {
    return Object.entries(p.readings)
      .map(([key, raw]) => ({ key, raw, ...parseTemp(raw) }))
      .filter((x) => x.kind === 'bad')
      .sort((a, b) => toMinutes(a.key) - toMinutes(b.key));
  }

  // ---- saved data ---------------------------------------------------------

  // Rebuild a patient from untrusted JSON, including the first version's format
  // (an array of days with eight fixed 3-hour cells each).
  function cleanPatient(p) {
    const base = newPatient();
    const text = (v) => (typeof v === 'string' ? v : '');
    const out = {
      ...base,
      id: /^[a-z0-9]{6,40}$/.test(text(p?.id)) ? p.id : base.id,
      nama: text(p?.nama),
      ruangan: text(p?.ruangan),
      rm: text(p?.rm),
      lahir: isDate(text(p?.lahir)) ? p.lahir : '',
      start: isDate(text(p?.start)) ? p.start : base.start,
      dayCount: Number.isInteger(p?.dayCount) && p.dayCount > 0 ? Math.min(p.dayCount, MAX_DAYS) : base.dayCount,
      step: STEPS.includes(p?.step) ? p.step : base.step,
      extra: Array.isArray(p?.extra) ? [...new Set(p.extra.filter((t) => isTime(text(t))))] : [],
    };
    if (Array.isArray(p?.days)) {
      out.dayCount = Math.max(1, Math.min(p.days.length, MAX_DAYS));
      out.step = 180;
      const { key } = sheet(out);
      p.days.slice(0, MAX_DAYS).forEach((day, r) => {
        if (Array.isArray(day)) day.slice(0, 8).forEach((raw, c) => put(out, key(r, c), text(raw)));
      });
    } else {
      for (const [key, raw] of Object.entries(p?.readings ?? {})) if (isKey(key)) put(out, key, text(raw));
    }
    for (const store of STORES) {
      const days = p?.[store] && typeof p[store] === 'object' ? p[store] : {};
      for (const [date, day] of Object.entries(days)) {
        if (!isDate(date) || !day || typeof day !== 'object') continue;
        for (const field of DAILY[store].STORED) putDaily(out, store, date, field, text(day[field]));
      }
    }
    return normalise(out);
  }

  // Three-way merge for two devices editing the same patient: whatever changed here
  // since `base` wins, everything else comes from the other device.
  function merge(base, mine, theirs) {
    const out = clone(theirs);
    for (const f of FIELDS) if (mine[f] !== base[f]) out[f] = mine[f];
    out.extra = [...new Set([...mine.extra, ...theirs.extra])].filter((t) => {
      const here = mine.extra.includes(t);
      return here !== base.extra.includes(t) ? here : theirs.extra.includes(t);
    });
    for (const key of new Set([...Object.keys(base.readings), ...Object.keys(mine.readings)])) {
      if (mine.readings[key] === base.readings[key]) continue;
      if (mine.readings[key] === undefined) delete out.readings[key];
      else out.readings[key] = mine.readings[key];
    }
    // Score values merge the same way, one variable on one day at a time.
    for (const store of STORES) {
      for (const date of new Set([...Object.keys(base[store]), ...Object.keys(mine[store])])) {
        const was = base[store][date] ?? {};
        const now = mine[store][date] ?? {};
        for (const field of new Set([...Object.keys(was), ...Object.keys(now)])) {
          if (now[field] !== was[field]) putDaily(out, store, date, field, now[field] ?? '');
        }
      }
    }
    return normalise(out);
  }

  return {
    STEPS, chartStep, FEVER, FLOOR, MAX_DAYS, DAY, DECIMAL,
    parseTemp, formatTemp, canonical, display,
    isDate, addDays, formatDate, toMinutes, toKey, timeOf, dateOf, hhmm, isNextDay, dayStart, wardDate, currentWardDay,
    parseTime, timeSeries, pad, clone,
    DAILY, ageInMonths, ageText,
    newPatient, byRoom, keyAt, put, putDaily, sheet, standardTimes, emptyExtras, normalise, setStep, addTimes, removeEmptyTimes, shiftDates, setStart, addDayBefore, removeFirstDay, removeLastDay,
    readings, badCells, cleanPatient, merge,
  };
})();
