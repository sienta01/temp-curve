// Wires the patient form, the grid, the chart, storage, and the exports together.
(() => {
  'use strict';

  const $ = (id) => document.getElementById(id);
  let undoStack = [];
  let redoStack = [];
  let chart = null;

  const prefs = () => Store.prefs;
  const patient = () => Store.find(prefs().activeId);
  const sortedPatients = () => [...Store.patients].sort(Model.byRoom);

  // ---- changes ------------------------------------------------------------

  // The table and the daily scores. A restore from a backup also takes back the patient
  // details, so that it can be undone as a whole.
  const TABLE = ['start', 'dayCount', 'step', 'extra', 'readings', 'pelod', 'candida'];
  const RECORD = ['nama', 'ruangan', 'rm', 'lahir', ...TABLE];
  const snapshot = (p, keys) => JSON.stringify(Object.fromEntries(keys.map((k) => [k, p[k]])));

  // Every change to the table and the daily scores goes through here, so every change can
  // be undone.
  function write(mutate, keys = TABLE) {
    const p = patient();
    const before = snapshot(p, keys);
    mutate(p);
    if (snapshot(p, keys) === before) return;
    undoStack.push(before);
    if (undoStack.length > 200) undoStack.shift();
    redoStack = [];
    Store.changed(p);
    if (keys === TABLE) renderTable();
    else renderAll();
  }

  function restoreFrom(from, to) {
    grid.commit();
    if (!from.length) return;
    const p = patient();
    const state = JSON.parse(from.pop());
    to.push(snapshot(p, Object.keys(state)));
    Object.assign(p, state);
    Store.changed(p);
    renderAll();
  }
  const undo = () => restoreFrom(undoStack, redoStack);
  const redo = () => restoreFrom(redoStack, undoStack);

  function forgetHistory() {
    undoStack = [];
    redoStack = [];
  }

  function openPatient(id) {
    if (!Store.patients.length) Store.add(Model.newPatient());
    prefs().activeId = Store.find(id) ? id : sortedPatients()[0].id;
    Store.savePrefs();
    forgetHistory();
    grid.reset();
    renderAll();
  }

  // ---- rendering ----------------------------------------------------------

  const grid = createGrid({
    root: $('grid'),
    read: patient,
    write,
    onUndo: undo,
    onRedo: redo,
    onNotice: toast,
    onActive(key) {
      renderCellBar(key);
      if (chart) Chart.setCursor(chart, key);
    },
  });

  const pelod = createScoreTable({
    root: $('pelod'),
    notice: $('pelod-notice'),
    reference: $('pelod-reference'),
    def: Pelod,
    read: patient,
    write,
  });

  const candida = createScoreTable({
    root: $('candida'),
    notice: $('candida-notice'),
    def: Candida,
    read: patient,
    write,
  });

  function setValue(input, value) {
    if (input.value !== value) input.value = value; // leaves the caret alone while typing
  }

  function renderAll() {
    const p = patient();
    setValue($('nama'), p.nama);
    setValue($('ruangan'), p.ruangan);
    setValue($('rm'), p.rm);
    setValue($('lahir'), p.lahir);
    $('show-values').checked = prefs().showValues;
    renderPicker();
    renderTable();
  }

  function renderTable() {
    const p = patient();
    setValue($('start'), p.start);
    $('step').value = String(p.step);
    $('per-row').value = String(prefs().perRow[Model.chartStep(p.step)]);
    $('undo').disabled = !undoStack.length;
    $('redo').disabled = !redoStack.length;
    const full = p.dayCount >= Model.MAX_DAYS;
    $('day-before').disabled = full;
    $('day-after').disabled = full;
    $('day-remove-first').disabled = p.dayCount <= 1;
    $('day-remove').disabled = p.dayCount <= 1;
    $('time-clean').disabled = !Model.emptyExtras(p).length;
    grid.refresh();
    renderChart();
    pelod.refresh();
    candida.refresh();
  }

  function patientLabel(p) {
    const parts = [p.nama.trim() || 'Tanpa nama', p.ruangan.trim(), p.rm.trim() && `RM ${p.rm.trim()}`];
    return parts.filter(Boolean).join(' · ');
  }

  function renderPicker() {
    $('patient').replaceChildren(
      ...sortedPatients().map((p) => new Option(patientLabel(p), p.id, false, p.id === prefs().activeId))
    );
  }

  const when = (key, style) => `${Model.formatDate(Model.dateOf(key), style)}, ${Model.timeOf(key)}`;

  function renderCellBar(key) {
    const raw = patient().readings[key] ?? '';
    const t = Model.parseTemp(raw);
    const text = {
      empty: '',
      bad: `“${raw}” ${t.reason}, tidak digambar`,
      ok: `${t.kind === 'ok' ? Model.formatTemp(t.value) : ''} °C${t.low ? `, di bawah ${Model.FLOOR} °C, ditandai ▼ di kurva` : ''}`,
    };
    $('cell-time').textContent = when(key, 'full');
    $('cell-value').textContent = text[t.kind];
    $('cell-value').classList.toggle('bad', t.kind === 'bad');
  }

  function chartOptions() {
    const step = Model.chartStep(patient().step);
    return { step, perRow: prefs().perRow[step], showValues: prefs().showValues };
  }

  function renderChart() {
    const p = patient();
    chart = Chart.build(p, chartOptions());
    const { svg } = chart;
    const natural = +svg.getAttribute('width');
    // Enlarge short charts, shrink long ones, but keep them legible on a phone.
    svg.setAttribute('width', Math.round(natural * 1.3));
    svg.removeAttribute('height');
    svg.style.maxWidth = '100%';
    svg.style.minWidth = Math.round(natural * 0.7) + 'px';
    $('sheet').replaceChildren(svg);
    Chart.setCursor(chart, grid.activeKey());
    hideTip();

    const bad = Model.badCells(p);
    $('bad-cells').hidden = !bad.length;
    if (bad.length) {
      const list = bad.slice(0, 3).map((b) => `${when(b.key, 'row')} (“${b.raw}”)`);
      const more = bad.length > 3 ? `, dan ${bad.length - 3} lainnya` : '';
      $('bad-cells').textContent = `${bad.length} sel tidak valid dan tidak digambar: ${list.join('; ')}${more}.`;
    }
  }

  const STATUS = {
    local: ['Tersimpan di browser ini', false],
    'local-failed': ['Tidak tersimpan', true],
    saved: ['Tersimpan di server', false],
    saving: ['Menyimpan…', false],
    offline: ['Server tidak terhubung', true],
    unsaved: ['Belum tersimpan, mencoba lagi…', true],
  };
  function renderStatus(state) {
    const [text, alarm] = STATUS[state];
    if ($('status').textContent !== text) $('status').textContent = text;
    $('status').classList.toggle('alarm', alarm);
    $('storage-warning').hidden = state !== 'local-failed';
  }

  // ---- changes from another device or tab -----------------------------------

  function onRemote(id, what) {
    if (what === 'deleted' && id === prefs().activeId) {
      toast('Pasien ini baru saja dihapus dari perangkat lain.');
      return openPatient('');
    }
    if (id === null && !patient()) return openPatient('');
    if (id !== null && id !== prefs().activeId) return renderPicker();
    forgetHistory();
    renderAll();
  }

  // ---- chart hover and click ----------------------------------------------

  function hideTip() {
    $('tip').hidden = true;
  }

  $('sheet').addEventListener('pointermove', (e) => {
    const hit = e.target.closest?.('.hit');
    if (!hit) return hideTip();
    const at = Chart.locate(chart, hit, e.clientX);
    const tip = $('tip');
    tip.firstElementChild.textContent = at.point ? `${Model.formatTemp(at.point.value)} °C` : 'Belum diisi';
    tip.lastElementChild.textContent = when(at.key, 'row');
    tip.hidden = false;
    const half = tip.offsetWidth / 2 + 4;
    tip.style.left = Math.max(half, Math.min(at.clientX, window.innerWidth - half)) + 'px';
    tip.style.top = (at.clientY ?? e.clientY) + 'px';
  });
  $('sheet').addEventListener('pointerleave', hideTip);
  window.addEventListener('scroll', hideTip, { passive: true });

  $('sheet').addEventListener('click', (e) => {
    const hit = e.target.closest?.('.hit');
    if (hit) grid.selectKey(Chart.locate(chart, hit, e.clientX).key);
  });

  // ---- patients -----------------------------------------------------------

  for (const field of ['nama', 'ruangan', 'rm']) {
    $(field).addEventListener('input', () => {
      const p = patient();
      p[field] = $(field).value;
      Store.changed(p);
      renderPicker();
      renderChart();
    });
  }

  // The age limits of PELOD-2 follow the date of birth.
  $('lahir').addEventListener('change', () => {
    const value = $('lahir').value;
    const p = patient();
    if (value && !Model.isDate(value)) return;
    p.lahir = value;
    Store.changed(p);
    pelod.refresh();
  });

  $('start').addEventListener('change', () => {
    const value = $('start').value;
    if (Model.isDate(value)) write((p) => Model.setStart(p, value));
    $('start').value = patient().start;
  });

  $('patient').addEventListener('change', () => openPatient($('patient').value));

  $('add-patient').addEventListener('click', () => {
    const p = Model.newPatient();
    Store.add(p);
    openPatient(p.id);
    $('nama').focus();
  });

  $('del-patient').addEventListener('click', () => {
    const p = patient();
    const where = Store.mode === 'server' ? ' Data di server ikut terhapus untuk semua perangkat.' : '';
    $('confirm-text').textContent =
      `Hapus ${patientLabel(p)} beserta ${Model.readings(p).length} data suhu?${where} Tindakan ini tidak bisa diurungkan.`;
    $('confirm').returnValue = '';
    $('confirm').showModal();
  });

  $('confirm').addEventListener('close', async () => {
    if ($('confirm').returnValue !== 'yes') return;
    try {
      const done = await Store.remove(prefs().activeId);
      if (!done) return toast('Data pasien ini baru diubah dari perangkat lain. Periksa dulu, lalu hapus lagi.');
      openPatient('');
    } catch (err) {
      console.error(err);
      toast('Pasien gagal dihapus. Periksa koneksi ke server.');
    }
  });

  // ---- table tools --------------------------------------------------------

  $('undo').addEventListener('click', undo);
  $('redo').addEventListener('click', redo);
  $('step').addEventListener('change', () => write((p) => Model.setStep(p, Model.STEPS.find((s) => String(s) === $('step').value))));
  $('time-clean').addEventListener('click', () => write(Model.removeEmptyTimes));
  $('day-before').addEventListener('click', () => write(Model.addDayBefore));
  $('day-after').addEventListener('click', () => {
    write((p) => { p.dayCount++; });
    const p = patient();
    grid.selectKey(Model.keyAt(Model.addDays(p.start, p.dayCount - 1), Model.sheet(p).times[0]));
  });

  // Deleting a day takes its readings and scores along, so say so when there were any.
  function removeDay(remove, date) {
    grid.commit();
    const p = patient();
    const before = Object.keys(p.readings).length;
    const scores = Object.values(Model.DAILY).filter((def) => p[def.STORE][date]).map((def) => `data ${def.TITLE}`);
    write(remove);
    const gone = before - Object.keys(p.readings).length;
    const what = [gone && `${gone} data suhu`, ...scores].filter(Boolean);
    if (what.length) toast(`${Model.formatDate(date, 'row')} dihapus bersama ${what.join(' dan ')}. Klik Urungkan untuk mengembalikan.`);
  }
  $('day-remove-first').addEventListener('click', () => removeDay(Model.removeFirstDay, patient().start));
  $('day-remove').addEventListener('click', () => {
    const p = patient();
    removeDay(Model.removeLastDay, Model.addDays(p.start, p.dayCount - 1));
  });

  // ---- add times ------------------------------------------------------------

  // The times described by the dialog: one time, or a series. Null while incomplete.
  function dialogTimes() {
    const from = Model.parseTime($('time-from').value);
    const toText = $('time-to').value.trim();
    const to = toText ? Model.parseTime(toText) : from;
    if (!from || !to) return null;
    return Model.timeSeries(from, to, Number($('time-every').value));
  }

  function previewTimes() {
    const times = dialogTimes();
    const existing = new Set(Model.sheet(patient()).times);
    const fresh = times?.filter((t) => !existing.has(t)) ?? [];
    $('time-ok').disabled = !fresh.length;
    $('time-preview').textContent = !times
      ? 'Isi “Sampai” hanya untuk deret, misalnya 07:00 sampai 09:00 setiap 15 menit.'
      : fresh.length
        ? `${fresh.length} kolom baru: ${fresh.slice(0, 8).join(', ')}${fresh.length > 8 ? ', …' : ''}`
        : 'Jam ini sudah ada di tabel.';
  }

  $('time-add').addEventListener('click', () => {
    $('time-form').reset();
    previewTimes();
    $('time-dialog').showModal();
    $('time-from').focus();
  });
  $('time-form').addEventListener('input', previewTimes);
  $('time-cancel').addEventListener('click', () => $('time-dialog').close());
  $('time-form').addEventListener('submit', (e) => {
    const times = dialogTimes();
    if (!times || $('time-ok').disabled) return e.preventDefault();
    const day = Model.wardDate(grid.activeKey());
    write((p) => Model.addTimes(p, times));
    // After the dialog has handed focus back.
    setTimeout(() => grid.selectKey(Model.keyAt(day, times[0])));
  });

  // ---- export -------------------------------------------------------------

  $('per-row').addEventListener('change', () => {
    prefs().perRow[Model.chartStep(patient().step)] = Number($('per-row').value);
    Store.savePrefs();
    renderChart();
  });
  $('show-values').addEventListener('change', () => {
    prefs().showValues = $('show-values').checked;
    Store.savePrefs();
    renderChart();
  });

  function fileName(ext) {
    const p = patient();
    const parts = ['kurva-suhu', p.rm, p.nama, p.start]
      .map((s) => s.trim().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, ''))
      .filter(Boolean);
    return parts.join('_') + '.' + ext;
  }

  function download(blob, name) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  }

  const renderPNG = () => Chart.toPNG(Chart.buildForExport(patient(), chartOptions()));

  $('png').addEventListener('click', async () => {
    grid.commit();
    try {
      download(await renderPNG(), fileName('png'));
    } catch (err) {
      console.error(err);
      toast('Gambar gagal dibuat. Coba Cetak / PDF.');
    }
  });

  // Browsers offer the image clipboard only over HTTPS, localhost, or a local file.
  if (!navigator.clipboard?.write || !window.ClipboardItem) $('copy').hidden = true;
  $('copy').addEventListener('click', async () => {
    grid.commit();
    try {
      // Safari needs the promise handed over inside the click itself.
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': renderPNG() })]);
      toast('Gambar disalin.');
    } catch (err) {
      console.error(err);
      toast('Gambar gagal disalin. Gunakan Unduh PNG.');
    }
  });

  // The PDF takes its file name from the page title.
  const pageTitle = document.title;
  window.addEventListener('beforeprint', () => { document.title = fileName('pdf').slice(0, -4); });
  window.addEventListener('afterprint', () => { document.title = pageTitle; });
  $('print').addEventListener('click', () => {
    grid.commit();
    window.print();
  });

  $('csv').addEventListener('click', () => {
    grid.commit();
    download(new Blob(['﻿' + toCSV(patient())], { type: 'text/csv;charset=utf-8' }), fileName('csv'));
  });

  // One line per filled cell with its real calendar date. Excel expects semicolons
  // wherever the comma is the decimal mark.
  function toCSV(p) {
    const sep = Model.DECIMAL === ',' ? ';' : ',';
    const cell = (v) => {
      let s = String(v);
      if (/^[=+\-@\t]/.test(s)) s = "'" + s; // never let Excel run it as a formula
      return /["\n\r,;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const rows = [['Nama', p.nama], ['Ruangan', p.ruangan], ['No RM', p.rm], [], ['Tanggal', 'Jam', 'Suhu (°C)']];
    for (const key of Object.keys(p.readings).sort()) {
      rows.push([Model.dateOf(key), Model.timeOf(key), Model.display(p.readings[key])]);
    }
    return rows.map((row) => row.map(cell).join(sep)).join('\r\n') + '\r\n';
  }

  // ---- backup ---------------------------------------------------------------

  function saveBackup(suffix = '') {
    const data = { app: 'temp-curve', version: 2, patients: Store.patients };
    const name = `kurva-suhu_cadangan_${Model.currentWardDay()}${suffix}.json`;
    download(new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' }), name);
  }

  $('backup').addEventListener('click', () => {
    grid.commit();
    saveBackup();
  });

  let restoring = null; // the patients of the backup in the restore dialog

  $('restore').addEventListener('click', () => $('restore-file').click());
  $('restore-file').addEventListener('change', async () => {
    const file = $('restore-file').files[0];
    $('restore-file').value = '';
    if (!file) return;
    let data;
    try {
      data = JSON.parse(await file.text());
    } catch {
      // handled below
    }
    if (data?.app !== 'temp-curve' || !Array.isArray(data.patients)) return toast('Berkas ini bukan cadangan Kurva Suhu.');
    grid.commit();
    restoring = data.patients.map(Model.cleanPatient).filter((p) => p.nama || p.ruangan || p.rm || hasData(p));
    if (!restoring.length) return toast('Cadangan ini tidak berisi data pasien.');
    const active = restoring.some((p) => p.id === prefs().activeId) ? prefs().activeId : null;
    $('restore-patient').replaceChildren(
      ...restoring.sort(Model.byRoom).map((p) => {
        const label = patientLabel(p) + (Store.find(p.id) ? '' : ' (tidak ada sekarang)');
        return new Option(label, p.id, false, p.id === active);
      })
    );
    picks = new Map();
    $('restore-name').textContent = file.name;
    $('resolve-file').textContent = `Cadangan: ${file.name}`;
    $('restore-fill').checked = true;
    previewRestore();
    $('restore-dialog').returnValue = '';
    $('restore-dialog').showModal();
  });

  function previewRestore() {
    const replace = $('restore-replace').checked;
    const all = $('restore-all').checked;
    $('restore-patient').disabled = !replace;
    $('restore-choose').disabled = !all;
    let text = '';
    let nothing = false;
    if (replace) {
      const from = restoring.find((p) => p.id === $('restore-patient').value);
      const now = Store.find(from.id);
      const changes = now ? differences(now, from) : null;
      nothing = Boolean(now && !changes.length);
      text = !now
        ? 'Pasien ini tidak ada sekarang dan akan ditambahkan.'
        : changes.length
          ? `Yang berubah: ${changes.join(', ')}. Bisa dibatalkan dengan Urungkan.`
          : 'Data pasien ini sama dengan isi cadangan.';
    } else if (all) {
      const pairs = pairsOf(restoring);
      const n = (kind, pick) => pairs.filter((pair) => pair.kind === kind && pair.pick === pick).length;
      const kept = n('changed', 'now');
      const what = [
        n('changed', 'backup') && `${n('changed', 'backup')} pasien diganti`,
        n('backup', 'backup') && `${n('backup', 'backup')} ditambahkan`,
        n('now', 'none') && `${n('now', 'none')} dihapus`,
      ].filter(Boolean);
      nothing = !what.length;
      text = pairs.every((pair) => pair.kind === 'same')
        ? 'Semua pasien sama dengan isi cadangan.'
        : nothing
          ? 'Dengan pilihan ini tidak ada yang berubah.'
          : `${what.join(', ')}${kept ? `, ${kept} tetap seperti sekarang` : ''}. ` +
            'Urungkan tidak bisa membatalkan ini, jadi data sekarang diunduh dulu sebagai cadangan.';
    }
    $('restore-ok').disabled = nothing;
    $('restore-summary').textContent = text;
  }

  $('restore-form').addEventListener('change', previewRestore);

  $('restore-dialog').addEventListener('close', () => {
    const backup = restoring;
    restoring = null;
    if ($('restore-dialog').returnValue !== 'yes') return;
    if ($('restore-replace').checked) replacePatient(backup.find((p) => p.id === $('restore-patient').value));
    else if ($('restore-all').checked) restoreAll(backup);
    else fillAll(backup);
  });

  // ---- restore: choosing patients --------------------------------------------
  // Every patient lined up as it is now and as it is in the backup. `picks` holds the side
  // chosen for a patient, by id: 'now', 'backup', or 'none' for neither. Unpicked, the
  // backup is used, and patients the backup does not have are kept.

  let picks = new Map();
  const DEFAULT_PICK = { changed: 'backup', now: 'now', backup: 'backup' };

  // kind: 'same', 'changed', 'now' (only now) or 'backup' (only in the backup).
  function pairsOf(backup) {
    const ids = new Set([...Store.patients, ...backup].map((p) => p.id));
    return [...ids]
      .map((id) => {
        const now = Store.find(id);
        const from = backup.find((p) => p.id === id);
        const changes = now && from ? differences(now, from) : [];
        const kind = !from ? 'now' : !now ? 'backup' : changes.length ? 'changed' : 'same';
        return { id, now, backup: from, kind, changes, pick: kind === 'same' ? 'same' : picks.get(id) ?? DEFAULT_PICK[kind] };
      })
      .sort((a, b) => Model.byRoom(a.now ?? a.backup, b.now ?? b.backup));
  }

  // Kembali or Escape leaves the picks as they were when the list was opened.
  let picksBefore = null;
  $('restore-choose').addEventListener('click', () => {
    picksBefore = new Map(picks);
    renderResolver();
    $('resolve-dialog').returnValue = '';
    $('resolve-dialog').showModal();
  });
  $('resolve-dialog').addEventListener('close', () => {
    if ($('resolve-dialog').returnValue !== 'done') picks = picksBefore;
    previewRestore();
  });

  function renderResolver() {
    const pairs = pairsOf(restoring);
    const differ = pairs.filter((pair) => pair.kind !== 'same').length;
    $('resolve-count').textContent = `${differ} berbeda, ${pairs.length - differ} sama`;
    $('resolve-list').replaceChildren(...pairs.map(pairRow));
  }

  function pairRow(pair) {
    const row = document.createElement('div');
    row.className = `pair ${pair.kind}`;
    Object.assign(row.dataset, { id: pair.id, kind: pair.kind, pick: pair.pick });
    row.append(sideOf(pair, 'now'), sideOf(pair, 'backup'));
    if (pair.kind === 'changed') row.append(diffOf(pair));
    showPick(row);
    return row;
  }

  function sideOf(pair, which) {
    const p = pair[which];
    const side = document.createElement(p ? 'label' : 'div');
    side.className = `side ${which}${p ? '' : ' empty'}`;
    if (!p) {
      side.textContent = which === 'now' ? 'Tidak ada sekarang' : 'Tidak ada di cadangan';
      return side;
    }
    const input = document.createElement('input');
    input.type = pair.kind === 'changed' ? 'radio' : 'checkbox';
    input.name = `pick-${pair.id}`;
    input.value = which;
    input.checked = pair.kind === 'same' || pair.pick === which;
    input.disabled = pair.kind === 'same';
    const name = document.createElement('b');
    name.textContent = patientLabel(p);
    const text = document.createElement('span');
    text.append(name, document.createElement('small'));
    side.append(input, text);
    return side;
  }

  // The line under each side saying what will happen to it.
  function showPick(row) {
    const { kind, pick } = row.dataset;
    const [left, right] = {
      same: ['Sama', 'Sama'],
      changed: pick === 'now' ? ['Dipakai', 'Tidak dipakai'] : ['Tidak dipakai', 'Dipakai'],
      now: [pick === 'now' ? 'Tetap disimpan' : 'Dihapus', ''],
      backup: ['', pick === 'backup' ? 'Ditambahkan' : 'Tidak ditambahkan'],
    }[kind];
    const say = (which, text) => {
      const small = row.querySelector(`.side.${which} small`);
      if (small) small.textContent = text;
    };
    say('now', left);
    say('backup', right);
  }

  $('resolve-list').addEventListener('change', (e) => {
    const row = e.target.closest('.pair');
    const pick = e.target.checked ? e.target.value : 'none';
    picks.set(row.dataset.id, pick);
    row.dataset.pick = pick;
    showPick(row);
  });

  // Take one side for every patient that differs.
  function pickAll(which) {
    for (const pair of pairsOf(restoring)) if (pair.kind !== 'same') picks.set(pair.id, pair[which] ? which : 'none');
    renderResolver();
  }
  $('resolve-now').addEventListener('click', () => pickAll('now'));
  $('resolve-backup').addEventListener('click', () => pickAll('backup'));

  const MAX_LINES = 60;

  function diffOf(pair) {
    const details = document.createElement('details');
    details.className = 'diff';
    details.open = true;
    const summary = document.createElement('summary');
    summary.textContent = `Berbeda: ${pair.changes.join(', ')}`;
    const lines = document.createElement('div');
    lines.className = 'lines';
    const all = diffLines(pair.now, pair.backup);
    for (const line of all.slice(0, MAX_LINES)) lines.append(diffCell('now', line), diffCell('backup', line));
    if (all.length > MAX_LINES) {
      const more = document.createElement('p');
      more.className = 'more';
      more.textContent = `… dan ${all.length - MAX_LINES} perbedaan lainnya`;
      lines.append(more);
    }
    details.append(summary, lines);
    return details;
  }

  function diffCell(which, line) {
    const cell = document.createElement('div');
    cell.className = `cell ${which}`;
    const label = document.createElement('span');
    label.textContent = line.label;
    const value = document.createElement('b');
    value.textContent = line[which] || '—';
    cell.append(label, value);
    return cell;
  }

  const stepLabel = (step) => [...$('step').options].find((o) => o.value === String(step))?.textContent ?? String(step);
  const scoreText = (def, field, raw) => (def.FIELDS[field]?.kind === 'check' ? 'ya' : def.display(field, raw) || raw);

  // Every value that differs between two versions of a patient, one line each.
  function diffLines(a, b) {
    const out = [];
    const line = (label, x, y, show = (v) => v) => {
      if ((x ?? '') !== (y ?? '')) out.push({ label, now: x ? show(x) : '', backup: y ? show(y) : '' });
    };
    const day = (date) => Model.formatDate(date, 'day');
    line('Nama', a.nama, b.nama);
    line('Ruangan', a.ruangan, b.ruangan);
    line('No RM', a.rm, b.rm);
    line('Tanggal lahir', a.lahir, b.lahir, day);
    line('Tanggal mulai', a.start, b.start, day);
    line('Jumlah hari', String(a.dayCount), String(b.dayCount));
    line('Kolom', String(a.step), String(b.step), stepLabel);
    line('Jam tambahan', a.extra.join(', '), b.extra.join(', '));
    for (const key of [...new Set([...Object.keys(a.readings), ...Object.keys(b.readings)])].sort()) {
      line(`Suhu ${when(key, 'row')}`, a.readings[key], b.readings[key], Model.display);
    }
    for (const def of Object.values(Model.DAILY)) {
      const [x, y] = [a[def.STORE], b[def.STORE]];
      for (const date of [...new Set([...Object.keys(x), ...Object.keys(y)])].sort()) {
        for (const field of def.STORED) {
          const label = `${def.TITLE} ${Model.formatDate(date, 'row')} · ${def.FIELDS[field]?.label ?? field}`;
          line(label, x[date]?.[field], y[date]?.[field], (v) => scoreText(def, field, v));
        }
      }
    }
    return out;
  }

  // What replacing `now` with `from` would change, in words.
  function differences(now, from) {
    const out = [];
    const details = { nama: 'nama', ruangan: 'ruangan', rm: 'no RM', lahir: 'tanggal lahir' };
    for (const [f, label] of Object.entries(details)) if (now[f] !== from[f]) out.push(label);
    if (snapshot(now, ['start', 'dayCount', 'step', 'extra']) !== snapshot(from, ['start', 'dayCount', 'step', 'extra'])) {
      out.push('tanggal dan kolom tabel');
    }
    const count = (a, b) => new Set([...Object.keys(a), ...Object.keys(b)].filter((k) => a[k] !== b[k])).size;
    const readings = count(now.readings, from.readings);
    if (readings) out.push(`${readings} data suhu`);
    for (const def of Object.values(Model.DAILY)) {
      let n = 0;
      for (const date of new Set([...Object.keys(now[def.STORE]), ...Object.keys(from[def.STORE])])) {
        n += count(now[def.STORE][date] ?? {}, from[def.STORE][date] ?? {});
      }
      if (n) out.push(`${n} nilai ${def.TITLE}`);
    }
    return out;
  }

  // One patient back the way the backup has it, values changed since included.
  function replacePatient(from) {
    if (!Store.find(from.id)) {
      Store.add(from);
      Store.changed(from);
      openPatient(from.id);
      return toast(`${patientLabel(from)} ditambahkan dari cadangan.`);
    }
    if (prefs().activeId !== from.id) openPatient(from.id);
    write((p) => { for (const k of RECORD) p[k] = from[k]; }, RECORD);
    toast(`${patientLabel(from)} dikembalikan ke isi cadangan. Klik Urungkan untuk membatalkan.`);
  }

  // Every patient as picked: the backup's version, the current one, or neither. Too much
  // for Urungkan, so the data as it is now is downloaded first.
  async function restoreAll(backup) {
    const pairs = pairsOf(backup);
    saveBackup('_sebelum-pulihkan');
    let replaced = 0;
    let added = 0;
    let removed = 0;
    let kept = 0;
    for (const { kind, pick, now, backup: from } of pairs) {
      if (pick !== 'backup') continue;
      if (kind === 'backup') {
        Store.add(from);
        Store.changed(from);
        added++;
      } else if (kind === 'changed') {
        for (const k of RECORD) now[k] = from[k];
        Store.changed(now);
        replaced++;
      }
    }
    for (const { kind, pick, id } of pairs) {
      if (kind !== 'now' || pick !== 'none') continue;
      try {
        if (!Store.find(id) || (await Store.remove(id))) removed++;
        else kept++; // changed on another device meanwhile
      } catch (err) {
        console.error(err);
        kept++;
      }
    }
    openPatient(prefs().activeId);
    const failed = kept ? ` ${kept} pasien gagal dihapus; periksa lalu hapus sendiri.` : '';
    toast(`${replaced} pasien dikembalikan, ${added} ditambahkan, ${removed} dihapus. Data sebelumnya sudah diunduh.${failed}`);
  }

  // Every patient: add what is missing, never overwrite.
  function fillAll(patients) {
    let added = 0;
    let filled = 0;
    let last = null;
    for (const incoming of patients) {
      const p = Store.find(incoming.id);
      if (p) filled += fillGaps(p, incoming);
      else {
        Store.add(incoming);
        Store.changed(incoming);
        last = incoming.id;
        added++;
      }
    }
    openPatient(last ?? prefs().activeId);
    toast(`${added} pasien ditambahkan, ${filled} data suhu dilengkapi. Data yang sudah ada tidak diubah.`);
  }

  const hasData = (p) => [p.readings, ...Object.keys(Model.DAILY).map((store) => p[store])].some((o) => Object.keys(o).length);

  // Add what is missing from a backup; never overwrite.
  function fillGaps(p, from) {
    let n = 0;
    for (const f of ['nama', 'ruangan', 'rm', 'lahir']) p[f] ||= from[f];
    for (const [key, raw] of Object.entries(from.readings)) {
      if (p.readings[key] !== undefined) continue;
      Model.put(p, key, raw);
      n++;
    }
    for (const store of Object.keys(Model.DAILY)) {
      for (const [date, day] of Object.entries(from[store])) {
        for (const [field, raw] of Object.entries(day)) if (p[store][date]?.[field] === undefined) Model.putDaily(p, store, date, field, raw);
      }
    }
    Model.normalise(p);
    Store.changed(p);
    return n;
  }

  // ---- misc ---------------------------------------------------------------

  let toastTimer;
  function toast(text) {
    $('toast').textContent = text;
    $('toast').classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => $('toast').classList.remove('show'), 5000);
  }

  $('sample').textContent = Model.formatTemp(36.8);
  $('reload').addEventListener('click', () => location.reload());

  Store.init({ onStatus: renderStatus, onRemote }).then(
    () => openPatient(prefs().activeId),
    (err) => {
      console.error(err);
      $('status').textContent = 'Gagal memuat';
      $('status').classList.add('alarm');
      $('load-error').hidden = false;
      document.querySelector('main').hidden = true;
      document.querySelector('.picker').hidden = true;
    }
  );
})();
