// Candida score (León et al., Crit Care Med 2006): risk of invasive candidiasis in
// non-neutropenic adults in intensive care, from four yes/no factors. The weights of the
// original logistic regression are rounded to whole points for bedside use; above 2.5,
// so 3 or more, is the published cut-off. One score per ward day, like PELOD-2, with the
// same shape as Pelod so that one table serves both (see score-table.js).
const Candida = (() => {
  'use strict';

  const STORE = 'candida';
  const TITLE = 'Candida score';
  const USES_AGE = false;

  const check = (label, note, pts) => ({ label, unit: [note, `${pts} poin`].filter(Boolean).join(' · '), kind: 'check', pts });
  const FIELDS = {
    sepsis: check('Sepsis berat / syok septik', 'atau SOFA ≥ 2', 2),
    tpn: check('Nutrisi parenteral total', '', 1),
    surgery: check('Operasi saat masuk ICU', 'terutama abdomen', 1),
    colonization: check('Kolonisasi Candida multifokal', '≥ 2 lokasi tidak bersebelahan', 1),
  };
  const GROUPS = [{ label: '', keys: Object.keys(FIELDS) }];
  const INPUTS = Object.keys(FIELDS);
  const SCORED = INPUTS;

  const RISKS = [
    { from: 4, text: 'Tinggi', tone: 'high' },
    { from: 3, text: 'Sedang–tinggi', tone: 'mid' },
    { from: 0, text: 'Rendah', tone: '' },
  ];

  const parse = (key, raw) => (String(raw ?? '').trim() === '1' ? { kind: 'ok', value: true } : { kind: 'empty' });
  const canonical = (key, raw) => (parse(key, raw).kind === 'ok' ? '1' : '');
  const display = () => '';

  // Same result shape as Pelod.score. Nothing ticked reads as not assessed, not as 0.
  function score(day = {}) {
    const items = {};
    for (const key of SCORED) {
      items[key] = parse(key, day[key]).kind === 'ok' ? { state: 'ok', pts: FIELDS[key].pts } : { state: 'empty', pts: 0 };
    }
    const total = SCORED.reduce((sum, k) => sum + items[k].pts, 0);
    return { items, total, risk: RISKS.find((r) => total >= r.from), filled: total > 0, pending: [] };
  }

  const FOOTER = [
    { kind: 'total', label: 'Candida score', text: (s) => String(s.total) },
    { kind: 'risk', label: 'Risiko kandidiasis invasif', text: (s) => s.risk.text, tone: (s) => s.risk.tone },
  ];

  const notices = () => [];

  return { STORE, TITLE, USES_AGE, FIELDS, GROUPS, INPUTS, STORED: INPUTS, SCORED, FOOTER, parse, canonical, display, score, notices };
})();
