// PELOD-2 (Leteurtre et al., Crit Care Med 2013): organ dysfunction score for children in
// intensive care. One score per ward day, from the worst value of each variable that day;
// a variable that was not measured counts as normal.
//
// Creatinine is entered in mg/dL. The published limits are in µmol/L; they are divided by
// 88.4 and rounded to two decimals, which keeps every two-decimal value on the same side
// of the limit as its value in whole µmol/L.
//
// Values are kept as the text that was typed, like temperatures, so a mistyped value stays
// visible (and flagged) instead of disappearing. No DOM and no other modules here; the
// table in score-table.js shows it, like the Candida score.
const Pelod = (() => {
  'use strict';

  const STORE = 'pelod'; // where a patient keeps the values: p.pelod[ward date][key]
  const TITLE = 'PELOD-2';
  const USES_AGE = true;
  const DECIMAL = (1.5).toLocaleString().includes(',') ? ',' : '.';
  const UMOL_PER_MGDL = 88.4;

  // Age groups for MAP and creatinine, by completed months.
  const AGE_GROUPS = ['0–<1 bln', '1–11 bln', '12–23 bln', '24–59 bln', '60–143 bln', '≥144 bln'];
  const AGE_LIMITS = [1, 12, 24, 60, 144];
  const ageGroup = (months) => AGE_LIMITS.filter((m) => months >= m).length;

  // MAP (mmHg) per age group: the lowest value that scores 0, 2 and 3 points.
  // Anything lower scores 6.
  const MAP = [[46, 31, 17], [55, 39, 25], [60, 44, 31], [62, 46, 32], [65, 49, 36], [67, 52, 38]];
  // Creatinine (µmol/L, as published) per age group: the lowest value that scores 2 points.
  const CREATININE_UMOL = [70, 23, 35, 51, 59, 93];
  const creatinineLimit = (g) => Math.round((CREATININE_UMOL[g] / UMOL_PER_MGDL) * 100);

  const always = (bands) => () => bands;

  // Bands hold inclusive (lo, hi) or exclusive (gt, lt) bounds, compared after rounding
  // the value to `digits` decimals. `pts` is the score for the band.
  const FIELDS = {
    gcs: {
      label: 'GCS', unit: '', kind: 'number', min: 3, max: 15, integer: true, digits: 0,
      bands: always([{ pts: 0, lo: 11 }, { pts: 1, lo: 5, hi: 10 }, { pts: 4, lo: 3, hi: 4 }]),
    },
    pupils: {
      label: 'Pupil tidak bereaksi', unit: 'keduanya, > 3 mm', kind: 'check', refLabel: 'Refleks pupil',
      bands: always([{ pts: 0, text: 'Bereaksi' }, { pts: 5, text: 'Keduanya tidak bereaksi' }]),
    },
    lactate: {
      label: 'Laktat', unit: 'mmol/L', kind: 'number', min: 0, max: 50, digits: 1,
      bands: always([{ pts: 0, lt: 5 }, { pts: 1, lo: 5, hi: 10.9 }, { pts: 4, lo: 11 }]),
    },
    sbp: { label: 'TD sistolik', unit: 'mmHg', kind: 'number', min: 20, max: 300 },
    dbp: { label: 'TD diastolik', unit: 'mmHg', kind: 'number', min: 5, max: 250 },
    // Calculated, but an earlier version had it typed in; min and max check such a value.
    map: {
      label: 'MAP', unit: 'dihitung: (S + 2D) / 3', kind: 'derived', min: 10, max: 300, digits: 0, byAge: true, refLabel: 'MAP (mmHg)',
      bands: (g) => {
        const [a, b, c] = MAP[g];
        return [{ pts: 0, lo: a }, { pts: 2, lo: b, hi: a - 1 }, { pts: 3, lo: c, hi: b - 1 }, { pts: 6, hi: c - 1 }];
      },
    },
    creatinine: {
      label: 'Kreatinin', unit: 'mg/dL', kind: 'number', min: 0, max: 30, digits: 2, byAge: true,
      bands: (g) => {
        const limit = creatinineLimit(g);
        return [{ pts: 0, hi: (limit - 1) / 100 }, { pts: 2, lo: limit / 100 }];
      },
    },
    pao2: { label: 'PaO₂', unit: 'mmHg', kind: 'number', min: 10, max: 800 },
    fio2: { label: 'FiO₂', unit: '% atau 0,21–1', kind: 'fio2' },
    pf: {
      label: 'PaO₂/FiO₂', unit: 'dihitung', kind: 'derived', digits: 0, refLabel: 'PaO₂ (mmHg)/FiO₂',
      bands: always([{ pts: 0, lo: 61 }, { pts: 2, hi: 60 }]),
    },
    paco2: {
      label: 'PaCO₂', unit: 'mmHg', kind: 'number', min: 5, max: 250, digits: 0,
      bands: always([{ pts: 0, hi: 58 }, { pts: 1, lo: 59, hi: 94 }, { pts: 3, lo: 95 }]),
    },
    ventilated: {
      label: 'Ventilasi invasif', unit: '', kind: 'check', refLabel: 'Ventilasi invasif',
      bands: always([{ pts: 0, text: 'Tidak' }, { pts: 3, text: 'Ya' }]),
    },
    wbc: {
      label: 'Leukosit', unit: '×10⁹/L', kind: 'number', min: 0, max: 500,
      bands: always([{ pts: 0, gt: 2 }, { pts: 2, hi: 2 }]),
    },
    platelets: {
      label: 'Trombosit', unit: '×10⁹/L', kind: 'number', min: 0, max: 5000, digits: 0,
      bands: always([{ pts: 0, lo: 142 }, { pts: 1, lo: 77, hi: 141 }, { pts: 2, hi: 76 }]),
    },
    // Not part of PELOD-2: a row under the score, marked when at or above the normal limit.
    pct: {
      label: 'Prokalsitonin', unit: 'ng/mL', note: 'ng/mL · normal < 0,05', kind: 'number', min: 0, max: 1000,
      normalBelow: 0.05, normalText: '< 0,05 ng/mL',
    },
  };

  // Rows in the order of the paper form.
  const GROUPS = [
    { label: 'Neurologi', keys: ['gcs', 'pupils'] },
    { label: 'Kardiovaskular', keys: ['lactate', 'sbp', 'dbp', 'map'] },
    { label: 'Ginjal', keys: ['creatinine'] },
    { label: 'Pernapasan', keys: ['pao2', 'fio2', 'pf', 'paco2', 'ventilated'] },
    { label: 'Hematologi', keys: ['wbc', 'platelets'] },
  ];
  // Rows under the score and the mortality: entered per day, kept with the day, not scored.
  const EXTRA = ['pct'];
  const INPUTS = Object.keys(FIELDS).filter((k) => FIELDS[k].kind !== 'derived');
  // What a day can hold: the inputs, and a MAP typed in under an earlier version. That MAP
  // is scored until a blood pressure is entered, which replaces it (see tidy).
  const STORED = [...INPUTS, 'map'];
  const SCORED = Object.keys(FIELDS).filter((k) => FIELDS[k].bands);
  const POINTS = [0, 1, 2, 3, 4, 5, 6];

  // ---- values ---------------------------------------------------------------

  const round = (v, digits) => (digits === undefined ? v : Math.round(v * 10 ** digits) / 10 ** digits);
  const formatNumber = (v, digits) => (digits === undefined ? String(v) : v.toFixed(digits)).replace('.', DECIMAL);

  // 0,5 and 0.5 are both accepted. A dot followed by three digits reads as a decimal mark,
  // so 150.000 (platelets per µL, written the Indonesian way) becomes 150 ×10⁹/L.
  function parseNumber(s) {
    s = s.replace(',', '.');
    if (!/^(\d+(\.\d*)?|\.\d+)$/.test(s)) return { kind: 'bad', reason: 'bukan angka' };
    return { kind: 'ok', value: Number(s) };
  }

  // { kind: 'empty' | 'ok' | 'bad', value, reason }. FiO₂ comes back as a fraction.
  function parse(key, raw) {
    const f = FIELDS[key];
    const s = String(raw ?? '').trim();
    if (f.kind === 'check') return s === '1' ? { kind: 'ok', value: true } : { kind: 'empty' };
    if (!s) return { kind: 'empty' };
    const n = parseNumber(s);
    if (n.kind === 'bad') return n;
    if (f.kind === 'fio2') {
      if (n.value >= 0.21 && n.value <= 1) return n;
      if (n.value >= 21 && n.value <= 100) return { kind: 'ok', value: n.value / 100 };
      return { kind: 'bad', reason: 'di luar 21–100 % atau 0,21–1' };
    }
    if (f.integer && !Number.isInteger(n.value)) return { kind: 'bad', reason: 'harus bilangan bulat' };
    if (n.value < f.min || n.value > f.max) {
      return { kind: 'bad', reason: `di luar ${formatNumber(f.min)}–${formatNumber(f.max)}${f.unit ? ' ' + f.unit : ''}` };
    }
    return n;
  }

  // What gets stored: "0.5" for a valid number, "1" for a ticked box, the raw text otherwise.
  // A typed-in MAP is kept only when valid, since it cannot be corrected in the table.
  function canonical(key, raw) {
    const t = parse(key, raw);
    if (FIELDS[key].kind === 'check') return t.kind === 'ok' ? '1' : '';
    if (FIELDS[key].kind === 'derived') return t.kind === 'ok' ? String(t.value) : '';
    if (t.kind === 'ok') return String(parseNumber(String(raw).trim()).value);
    return String(raw ?? '').trim().slice(0, 16);
  }

  // Applied to a day after every change: a blood pressure replaces a typed-in MAP.
  function tidy(day) {
    if (day.sbp || day.dbp) delete day.map;
  }

  function display(key, raw) {
    const t = parse(key, raw);
    if (t.kind !== 'ok' || FIELDS[key].kind === 'check') return String(raw ?? '');
    return String(parseNumber(String(raw).trim()).value).replace('.', DECIMAL);
  }

  // ---- scoring --------------------------------------------------------------

  const inBand = (b, v) =>
    (b.lo === undefined || v >= b.lo) && (b.hi === undefined || v <= b.hi) &&
    (b.gt === undefined || v > b.gt) && (b.lt === undefined || v < b.lt);

  function bandText(key, b) {
    if (b.text) return b.text;
    const f = (n) => formatNumber(n, FIELDS[key].digits ?? 0);
    if (b.lo !== undefined && b.hi !== undefined) return `${f(b.lo)}–${f(b.hi)}`;
    if (b.lo !== undefined) return `≥ ${f(b.lo)}`;
    if (b.hi !== undefined) return `≤ ${f(b.hi)}`;
    if (b.gt !== undefined) return `> ${f(b.gt)}`;
    return `< ${f(b.lt)}`;
  }

  function pointsFor(key, value, group) {
    const v = round(value, FIELDS[key].digits);
    return FIELDS[key].bands(group).find((b) => inBand(b, v)).pts;
  }

  const mortality = (score) => 1 / (1 + Math.exp(-(-6.61 + 0.47 * score)));

  const pending = (why, reason, value) => ({ state: 'pending', pts: null, why, reason, value });
  const noAge = (value) => pending('age', 'tanggal lahir belum diisi', value);

  // One day's score. `day` maps input keys to their text; `months` is the age that day,
  // or null when unknown. Each scored item gets
  //   state 'empty'   not filled in: normal, 0 points
  //         'bad'     not a valid value: counted as normal, 0 points
  //         'ok'      scored: `pts`, and `value` for a calculated row (MAP, PaO₂/FiO₂)
  //         'pending' filled in but not scorable yet (`reason`, and `why`: 'age', 'bp' or
  //                   'fio2'), left out of the total
  // A MAP scored from a typed-in value also has `why` 'typed' and a `note`.
  function score(day = {}, months = null) {
    const group = months === null ? null : ageGroup(months);
    const items = {};
    for (const key of SCORED) {
      const f = FIELDS[key];
      if (f.kind === 'derived') {
        items[key] = DERIVED[key](day, group);
        continue;
      }
      const t = parse(key, day[key]);
      if (t.kind !== 'ok') items[key] = { state: t.kind, pts: 0 };
      else if (f.kind === 'check') items[key] = { state: 'ok', pts: f.bands()[1].pts };
      else if (f.byAge && group === null) items[key] = noAge();
      else items[key] = { state: 'ok', pts: pointsFor(key, t.value, group) };
    }
    const total = SCORED.reduce((sum, k) => sum + (items[k].pts ?? 0), 0);
    return {
      items,
      total,
      mortality: mortality(total),
      filled: STORED.some((k) => !EXTRA.includes(k) && String(day[k] ?? '').trim()),
      pending: SCORED.filter((k) => items[k].state === 'pending'),
      group,
    };
  }

  // MAP from the blood pressure, (systolic + 2 × diastolic) / 3, scored by age. It is not
  // scored from half a pair, or from a pair the wrong way round. Without any blood pressure,
  // a typed-in MAP is scored as it is.
  function meanPressure(day, group) {
    const sbp = parse('sbp', day.sbp);
    const dbp = parse('dbp', day.dbp);
    if (sbp.kind === 'empty' && dbp.kind === 'empty') return typedMap(day, group);
    if (sbp.kind !== 'ok' && dbp.kind !== 'ok') return { state: 'empty', pts: 0 };
    const missing = (t, name) => `TD ${name} ${t.kind === 'bad' ? 'tidak valid' : 'belum diisi'}`;
    if (sbp.kind !== 'ok') return pending('bp', missing(sbp, 'sistolik'));
    if (dbp.kind !== 'ok') return pending('bp', missing(dbp, 'diastolik'));
    if (dbp.value >= sbp.value) return pending('bp', 'TD diastolik tidak lebih kecil dari sistolik');
    const value = (sbp.value + 2 * dbp.value) / 3;
    if (group === null) return noAge(value);
    return { state: 'ok', pts: pointsFor('map', value, group), value };
  }

  function typedMap(day, group) {
    const t = parse('map', day.map);
    if (t.kind !== 'ok') return { state: 'empty', pts: 0 };
    if (group === null) return noAge(t.value);
    const note = 'MAP dari data lama, tanpa tekanan darah. Isi TD untuk menghitungnya ulang.';
    return { state: 'ok', pts: pointsFor('map', t.value, group), value: t.value, why: 'typed', note };
  }

  function ratio(day) {
    const pao2 = parse('pao2', day.pao2);
    const fio2 = parse('fio2', day.fio2);
    if (pao2.kind !== 'ok') return { state: 'empty', pts: 0 };
    if (fio2.kind === 'empty') return pending('fio2', 'FiO₂ belum diisi');
    if (fio2.kind === 'bad') return pending('fio2', 'FiO₂ tidak valid');
    const value = pao2.value / fio2.value;
    return { state: 'ok', pts: pointsFor('pf', value, null), value };
  }

  const DERIVED = { map: meanPressure, pf: ratio };

  // Rows under the variables: the score, then the predicted mortality.
  const FOOTER = [
    { kind: 'total', label: 'Skor PELOD-2', text: (s) => String(s.total) },
    { kind: 'risk', label: 'Prediksi mortalitas', text: (s) => `${formatNumber(s.mortality * 100, 1)} %` },
  ];

  // A row under the score that is at or above its normal limit: { text, title }, else null.
  function flag(key, raw) {
    const f = FIELDS[key];
    const t = parse(key, raw);
    if (t.kind !== 'ok' || t.value < f.normalBelow) return null;
    return { text: '↑', title: `Di atas normal (normal ${f.normalText})` };
  }

  // Why some values are not scored yet, or are scored from a typed-in MAP. `waiting` lists
  // { day, key, why } in date order, from the saved values; `list` shortens a list of days
  // for display.
  function notices(waiting, p, list) {
    const days = (why) => [...new Set(waiting.filter((x) => x.why === why).map((x) => x.day))];
    const out = [];
    const age = days('age');
    if (age.length) {
      out.push(
        p.lahir
          ? `Tanggal lahir jatuh setelah ${list(age)}, jadi MAP dan kreatinin hari itu belum dinilai.`
          : 'Isi tanggal lahir di Identitas: batas MAP dan kreatinin bergantung pada usia. Sampai diisi, keduanya belum dinilai (?).'
      );
    }
    const bp = days('bp');
    if (bp.length) out.push(`Tekanan darah belum lengkap atau terbalik (${list(bp)}): MAP belum dinilai.`);
    const typed = days('typed');
    if (typed.length) out.push(`MAP dari data lama dinilai apa adanya (${list(typed)}). Isi TD sistolik dan diastolik untuk menggantinya dengan MAP hitungan.`);
    const pf = days('fio2');
    if (pf.length) out.push(`PaO₂ tanpa FiO₂ yang valid (${list(pf)}): rasio PaO₂/FiO₂ belum dinilai.`);
    return out;
  }

  return {
    STORE, TITLE, USES_AGE, FIELDS, GROUPS, EXTRA, INPUTS, STORED, SCORED, POINTS, AGE_GROUPS, FOOTER,
    parse, canonical, tidy, display, score, flag, notices, mortality, ageGroup, bandText, formatNumber,
  };
})();
