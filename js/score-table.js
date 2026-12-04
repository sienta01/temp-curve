// Day-by-day score table, for PELOD-2 and the Candida score: one column per ward day, the
// variables down the side as on the paper forms, the score underneath. A value is saved
// when its field is left or Enter is pressed; the points and the score follow the typing.
// `def` is the score (pelod.js, candida.js): its fields, how to read and score them, the
// rows under the variables, and the patient field that holds the values.
'use strict';

function createScoreTable({ root, notice, reference, def, read, write }) {
  const table = document.createElement('table');
  table.className = 'days';
  root.append(table);

  let dates = [];
  let builtFor = '';
  let building = false;
  let inputs = new Map(); // "date key" -> input
  let cols = new Map(); // date -> elements of that column

  const idOf = (date, key) => `${date} ${key}`;
  const saved = (p, date) => p[def.STORE][date] ?? {};

  function el(name, attrs = {}, ...children) {
    const node = document.createElement(name);
    for (const [k, v] of Object.entries(attrs)) {
      if (k === 'class') node.className = v;
      else if (k in node) node[k] = v;
      else node.setAttribute(k, v);
    }
    node.append(...children);
    return node;
  }

  function rowLabel(key) {
    const f = def.FIELDS[key];
    const sub = f.note ?? f.unit;
    return el('th', { scope: 'row' }, f.label, sub ? el('small', {}, sub) : '');
  }

  // ---- building -------------------------------------------------------------

  // The columns: every day of the table, newest first.
  const columns = (p) => Array.from({ length: p.dayCount }, (_, i) => Model.addDays(p.start, p.dayCount - 1 - i));

  function build(days) {
    dates = days;
    inputs = new Map();
    cols = new Map(dates.map((d) => [d, { pts: {}, derived: {}, foot: [] }]));

    const head = el('tr', {}, el('th', { scope: 'col', class: 'corner' }, 'Variabel'));
    for (const date of dates) {
      const age = el('small');
      cols.get(date).age = age;
      head.append(el('th', { scope: 'col' }, Model.formatDate(date, 'row'), age));
    }

    const body = [];
    for (const group of def.GROUPS) {
      if (group.label) {
        body.push(el('tr', { class: 'group' }, el('th', { scope: 'rowgroup' }, group.label), el('td', { colSpan: dates.length })));
      }
      for (const key of group.keys) {
        const tr = el('tr', {}, rowLabel(key));
        for (const date of dates) tr.append(el('td', {}, cell(date, key)));
        body.push(tr);
      }
    }

    const foot = def.FOOTER.map((row) => {
      const tr = el('tr', { class: row.kind }, el('th', { scope: 'row' }, row.label));
      for (const date of dates) {
        const td = el('td');
        cols.get(date).foot.push(td);
        tr.append(td);
      }
      return tr;
    });

    // Values kept with the day but not scored (procalcitonin), under the score.
    const extra = (def.EXTRA ?? []).map((key) => {
      const tr = el('tr', { class: 'extra' }, rowLabel(key));
      for (const date of dates) tr.append(el('td', {}, cell(date, key)));
      return tr;
    });

    table.replaceChildren(el('thead', {}, head), el('tbody', {}, ...body), el('tfoot', {}, ...foot, ...extra));
  }

  function cell(date, key) {
    const f = def.FIELDS[key];
    const col = cols.get(date);
    const pts = el('span', { class: 'pts' });
    if (def.SCORED.includes(key) || def.EXTRA?.includes(key)) col.pts[key] = pts;
    if (f.kind === 'derived') {
      col.derived[key] = el('output');
      return el('div', { class: 'cell' }, col.derived[key], pts);
    }
    const input = el('input', {
      type: f.kind === 'check' ? 'checkbox' : 'text',
      'aria-label': `${f.label}, ${Model.formatDate(date, 'full')}`,
    });
    input.dataset.date = date;
    input.dataset.key = key;
    if (input.type === 'text') {
      input.inputMode = 'decimal';
      input.autocomplete = 'off';
      input.spellcheck = false;
      input.enterKeyHint = 'next';
    }
    inputs.set(idOf(date, key), input);
    return el(f.kind === 'check' ? 'label' : 'div', { class: 'cell' }, input, pts);
  }

  // ---- showing values -------------------------------------------------------

  function refresh() {
    const p = read();
    if (!p) return; // between deleting a patient and opening the next
    const days = columns(p);
    const shape = [p.id, ...days].join();
    if (shape !== builtFor) {
      // Keep the field being typed in, unless it belonged to another patient.
      const keep = builtFor.startsWith(p.id + ',') ? focused() : null;
      building = true;
      build(days);
      building = false;
      builtFor = shape;
      restore(keep);
    }
    const active = editing();
    const waiting = []; // values with something to explain, see notices in pelod.js
    const bad = [];

    for (const date of dates) {
      const col = cols.get(date);
      const stored = saved(p, date);
      const day = Model.formatDate(date, 'row');
      const months = def.USES_AGE ? Model.ageInMonths(p.lahir, date) : null;
      col.age.textContent = months === null ? '' : Model.ageText(months);

      // The field being typed in counts with what is on screen, before it is saved.
      const live = active?.dataset.date === date ? { ...stored, [active.dataset.key]: active.value } : stored;
      const s = def.score(live, months);

      for (const key of def.INPUTS) {
        const input = inputs.get(idOf(date, key));
        if (input.type === 'checkbox') input.checked = stored[key] === '1';
        else if (input !== active && input.value !== def.display(key, stored[key])) input.value = def.display(key, stored[key]);
        const t = def.parse(key, stored[key]);
        const wrong = t.kind === 'bad' && input !== active;
        input.classList.toggle('bad', wrong);
        input.title = wrong ? `Dianggap normal: ${t.reason}` : '';
        if (t.kind === 'bad') bad.push(`${day} ${def.FIELDS[key].label} (“${stored[key]}”)`);
      }

      for (const key of def.SCORED) paintPoints(col.pts[key], s.items[key]);
      for (const key of def.EXTRA ?? []) paintFlag(col.pts[key], def.flag(key, live[key]));
      for (const [key, out] of Object.entries(col.derived)) {
        const item = s.items[key];
        out.textContent = item.value !== undefined ? def.formatNumber(item.value, def.FIELDS[key].digits) : item.state === 'pending' ? '–' : '';
        out.title = item.reason ?? item.note ?? '';
        out.classList.toggle('noted', Boolean(item.note));
      }

      def.FOOTER.forEach((row, i) => {
        const td = col.foot[i];
        td.textContent = s.filled ? row.text(s) : '';
        td.className = (s.filled && row.tone?.(s)) || '';
        if (row.kind !== 'total') return;
        td.classList.toggle('partial', s.filled && s.pending.length > 0);
        td.title = s.pending.length ? `Belum termasuk ${s.pending.map((k) => def.FIELDS[k].label).join(' dan ')}` : '';
      });

      const kept = def.score(stored, months);
      for (const key of def.SCORED) if (kept.items[key].why) waiting.push({ day, key, why: kept.items[key].why });
    }

    const lines = def.notices(waiting, p, list);
    if (bad.length) lines.push(`${bad.length} isian tidak valid dan dianggap normal: ${list(bad)}.`);
    notice.hidden = !lines.length;
    notice.textContent = lines.join('\n');
  }

  function paintPoints(node, item) {
    const shown = { empty: '', bad: '', ok: String(item.pts), pending: '?' }[item.state];
    if (node.textContent !== shown) node.textContent = shown;
    node.className = 'pts' + (item.state === 'ok' ? (item.pts ? ' hit' : ' zero') : item.state === 'pending' ? ' pending' : '');
    node.title = item.state === 'pending' ? `Belum dinilai: ${item.reason}` : item.state === 'ok' ? `${item.pts} poin` : '';
  }

  function paintFlag(node, flag) {
    const shown = flag?.text ?? '';
    if (node.textContent !== shown) node.textContent = shown;
    node.className = 'pts' + (flag ? ' hit' : '');
    node.title = flag?.title ?? '';
  }

  const list = (days) => days.slice(0, 3).join('; ') + (days.length > 3 ? `, dan ${days.length - 3} lainnya` : '');

  // ---- editing --------------------------------------------------------------

  const editing = () => {
    const a = document.activeElement;
    return a?.type === 'text' && a.dataset.key && table.contains(a) ? a : null;
  };

  function commit(input) {
    if (building) return; // a field removed while rebuilding; its text is put back after
    const { date, key } = input.dataset;
    const value = input.type === 'checkbox' ? (input.checked ? '1' : '') : input.value;
    write((p) => Model.putDaily(p, def.STORE, date, key, value));
    if (input.type === 'text') input.value = def.display(key, saved(read(), date)[key]);
  }

  // Enter goes down the day, then on to the top of the next column: the day before.
  function move(input, dir) {
    const order = def.INPUTS;
    let d = dates.indexOf(input.dataset.date);
    let k = order.indexOf(input.dataset.key) + dir;
    if (k < 0 || k >= order.length) {
      d += dir;
      k = dir > 0 ? 0 : order.length - 1;
    }
    const next = dates[d] && inputs.get(idOf(dates[d], order[k]));
    if (!next) return;
    next.focus();
    if (next.type === 'text') next.select();
    next.closest('td').scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  table.addEventListener('input', (e) => {
    if (e.target.type === 'text') refresh();
  });
  table.addEventListener('change', (e) => {
    if (e.target.dataset.key) commit(e.target);
  });
  table.addEventListener('keydown', (e) => {
    const input = e.target;
    if (!input.dataset.key || e.isComposing) return;
    if (e.key === 'Enter') {
      e.preventDefault();
      if (input.type === 'text') commit(input);
      move(input, e.shiftKey ? -1 : 1);
    } else if (e.key === 'Escape' && input.type === 'text') {
      input.value = def.display(input.dataset.key, saved(read(), input.dataset.date)[input.dataset.key]);
      refresh();
    }
  });
  // Leaving a field without changing it still has to drop its typing preview.
  table.addEventListener('focusout', () => setTimeout(refresh));

  function focused() {
    const a = document.activeElement;
    if (!a?.dataset?.key || !table.contains(a)) return null;
    return { id: idOf(a.dataset.date, a.dataset.key), text: a.type === 'text', value: a.value, start: a.selectionStart, end: a.selectionEnd };
  }

  function restore(keep) {
    const input = keep && inputs.get(keep.id);
    if (!input) return;
    if (keep.text) input.value = keep.value;
    input.focus({ preventScroll: true });
    if (keep.text) input.setSelectionRange(keep.start, keep.end);
  }

  // ---- point table, like the paper form (for a score with bands: PELOD-2) ----

  function buildReference() {
    const head = el('tr', {}, el('th', { scope: 'col' }, 'Variabel'), ...def.POINTS.map((n) => el('th', { scope: 'col' }, String(n))));
    const span = def.POINTS.length + 1;
    const rows = [];
    const bandRow = (label, key, group) => {
      const bands = def.FIELDS[key].bands(group);
      return el('tr', {}, label, ...def.POINTS.map((n) => {
        const band = bands.find((b) => b.pts === n);
        return el('td', {}, band ? def.bandText(key, band) : '');
      }));
    };
    for (const group of def.GROUPS) {
      rows.push(el('tr', { class: 'group' }, el('th', { scope: 'rowgroup', colSpan: span }, group.label)));
      for (const key of group.keys) {
        const f = def.FIELDS[key];
        if (!f.bands) continue;
        const label = f.refLabel ?? `${f.label}${f.unit ? ` (${f.unit})` : ''}`;
        if (!f.byAge) {
          rows.push(bandRow(el('th', { scope: 'row' }, label), key, null));
          continue;
        }
        rows.push(el('tr', {}, el('th', { scope: 'row', colSpan: span }, label)));
        def.AGE_GROUPS.forEach((age, g) => rows.push(bandRow(el('th', { scope: 'row', class: 'age' }, age), key, g)));
      }
    }
    reference.replaceChildren(el('thead', {}, head), el('tbody', {}, ...rows));
  }

  if (reference) buildReference();

  return { refresh };
}
