# Kurva Suhu

Patient temperature log with a spreadsheet and a printable temperature chart. The interface
is in Indonesian.

![The app: patient details, temperature table, and chart](docs/screenshots/app.png)

The patients in these screenshots are invented.

## Features

- **Spreadsheet entry.** One row per ward day, with columns at 06, 09, 12, 15, 18, 22 and 02,
  every 3 hours, or every hour. A new patient gets one row, today. Set **Tanggal mulai** to an
  earlier day and the rows run from that day up to today, never past it.
  Type `368` for 36.8, press Enter for the next time, paste from Excel, undo and redo.
- **Any time.** **+ Jam** adds columns for other times, for example 07:15 or every 15 minutes.
- **Chart like the paper form.** Red double line at 38 °C, fever in red in the table. Readings
  below 35 °C get their own band, and readings taken close together get an enlarged strip.
- **Mistakes stay visible.** A mistyped value is marked in the table and left off the chart.
- **PELOD-2 every day.** One column per ward day for GCS, pupils, lactate, systolic and
  diastolic blood pressure, creatinine, PaO₂ and FiO₂, PaCO₂, ventilation, leukocytes and
  platelets. MAP is calculated as (systolic + 2 × diastolic) / 3. A MAP typed in under an
  earlier version is kept and scored, marked with *, until a blood pressure is entered for
  that day. Each value shows its points, and each day its total and predicted mortality. Creatinine is entered in mg/dL. MAP and
  creatinine use the age limits, so they need the date of birth. The point table is under
  **Tabel poin dan keterangan**. Under the score, a procalcitonin row (ng/mL, not scored)
  marks values at or above the normal limit of 0.05 with ↑.
- **Candida score every day.** Tick severe sepsis or septic shock (2 points), total parenteral
  nutrition, surgery on ICU admission, and multifocal Candida colonisation (1 point each). Each
  day shows its score and risk: 0–2 low, 3 moderate to high, 4–5 high.
- **Export.** PNG, print or PDF (A4 landscape), CSV, or copy the image. Copying needs HTTPS,
  localhost, or the file version.
- **Several devices.** Patients are shared through the server. Edits to the same patient are
  merged cell by cell.
- **Backups.** The server saves all patients once a day and keeps the last 30. **Cadangkan**
  saves them to a file at any time. **Pulihkan** reads either kind back, filling in what is
  missing or putting one patient or all of them back as they were.
- **No dependencies and no build step.** Plain HTML, CSS, and JavaScript, and one Node.js file.

| Exported chart | On a phone |
| --- | --- |
| <img src="docs/screenshots/chart.png" width="520" alt="Exported chart with a reading below 35 °C and an enlarged strip of readings every 15 minutes"> | <img src="docs/screenshots/phone.png" width="220" alt="The app on a phone"> |

## Run on a server with Docker

Needs Docker with the Compose plugin. Clone this repository on the server, then in its folder:

```bash
cp .env.example .env
```

Set `APP_PASSWORD` in `.env`, then:

```bash
docker compose up -d --build
```

Open `http://<server-ip>:8080` from any device on the network. The browser asks for a
user name (anything) and the password. If a firewall is on, allow the port, for example
`sudo ufw allow from 192.168.0.0/16 to any port 8080 proto tcp`.

Traffic is plain HTTP, so the password and patient data are readable to anyone who can
capture traffic on the network. Do not expose the port to the internet; put it behind an
HTTPS reverse proxy or a VPN for that.

### Data

Patients are stored on the server in the Docker volume `temp-curve-data`, one JSON file
each, unencrypted. They survive restarts and rebuilds. `docker compose down -v` deletes them.

**Daily backups.** Once a day, shortly after midnight UTC, the server saves all patients as
one file in `backups/` in the same volume and keeps the 30 newest. A day without changes
adds no file. Set `BACKUP_KEEP` in `.env` to keep a different number, or `0` to turn them
off. A patient added and deleted on the same day is in no backup.

To restore, list the backups, copy one out of the container, and open it with **Pulihkan**
in the app:

```bash
docker compose exec temp-curve ls /data/backups
```

```bash
docker compose cp temp-curve:/data/backups/kurva-suhu_cadangan_2026-12-03.json .
```

The daily backups are on the same disk as the patients. To keep a copy elsewhere, save the
whole volume:

```bash
docker run --rm -v temp-curve-data:/data -v "$PWD":/backup alpine tar czf /backup/temp-curve-backup.tar.gz -C /data .
```

**Cadangkan** in the app saves all patients as one file. **Pulihkan** reads a backup from
either source and asks how to restore it:

- **Lengkapi semua pasien** adds missing patients and values and never overwrites. It
  brings back deleted patients and cleared values, but not a value that was changed since.
  Use it to move data from the file version to the server.
- **Kembalikan satu pasien** puts one patient back exactly as in the backup: details,
  dates, temperatures and scores, including values changed since. The dialog lists what
  will change first, and **Urungkan** takes it back.
- **Kembalikan semua pasien** does the same for every patient in the backup and keeps
  patients the backup does not have. **Pilih pasien…** lines up every patient as it is now
  (left) and in the backup (right), ticks both sides where they are the same, and shows each
  value that differs. Tick the side to keep for each patient; a patient ticked on neither
  side is deleted, or not added. **Semua sekarang** and **Semua cadangan** pick one side for
  all of them. **Urungkan** cannot take this back, so the data as it was is downloaded
  first as `kurva-suhu_cadangan_<date>_sebelum-pulihkan.json`.

Backups and exports contain patient data. `.gitignore` covers their default names; do not
commit them under another name.

### Update

Run `git pull`, then `docker compose up -d --build` again.

## Run on a server without Docker

Needs Node.js. The Docker image uses version 24.

```bash
APP_PASSWORD=choose-a-password node server/server.js
```

Patients are stored in `data/patients/` in this folder, and the daily backups in
`data/backups/`, dated by the server's clock. Set `DATA_DIR`, `PORT` and `BACKUP_KEEP` to
change the folder, the port, and the number of backups kept. Without `APP_PASSWORD` anyone on the network can read and change the data.

## Run without a server

Open `index.html` in a browser. Data then stays in that browser only.

## Files

| Path | Contents |
| --- | --- |
| `index.html`, `style.css` | The page |
| `js/model.js` | Patients, temperatures, dates, merging |
| `js/pelod.js` | PELOD-2 points, totals, and mortality |
| `js/candida.js` | Candida score points and risk |
| `js/score-table.js` | The day-by-day tables for both scores |
| `js/grid.js` | The spreadsheet |
| `js/chart.js` | The chart, drawn as SVG |
| `js/store.js` | Saving to the server or the browser |
| `js/app.js` | Connects the parts; exports and backup |
| `server/server.js` | Serves the page, stores patients, and makes the daily backups |
