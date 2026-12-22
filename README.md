# Lifestype

A tiny always-on-top **capture widget** plus a **read-only dashboard**, in one
Tauri 2 app sharing one local SQLite database. Every morning at **05:45** the
widget locks to the top-right corner and asks you to score *yesterday* (and last
night's sleep). Once every field is answered it collapses to a small pill until
the next morning.

The widget is a **friction device, not a lock** — it hides the close affordances,
stays on top, and swallows the close event while locked, but it never fights the
OS. You can always kill the process; that's intended.

## Installation (Windows)

Lifestype is Windows-only in practice: the desktop panel and backups use the
Windows API. There is no prebuilt download, so you build the installer yourself.

### 1. Install the prerequisites

| Tool | Notes |
| --- | --- |
| [Git](https://git-scm.com/download/win) | To clone the repo |
| [Node.js](https://nodejs.org) 20 or newer | Includes npm |
| [Microsoft C++ Build Tools](https://visualstudio.microsoft.com/visual-cpp-build-tools/) | Select the **Desktop development with C++** workload |
| [Rust](https://rustup.rs) | Keep the default **MSVC** toolchain |
| [WebView2](https://developer.microsoft.com/microsoft-edge/webview2/) | Already included in Windows 11 |

Open a **new** terminal afterwards and check that everything is found:

```bash
git --version
node --version
cargo --version
```

### 2. Get the code

```bash
git clone https://github.com/k3lp3r-sh/lifestype.git
cd lifestype
npm install
```

### 3. Build the installer

```bash
npm run tauri build
```

The first build compiles every Rust dependency, so it is much slower than later ones.

### 4. Install and launch

Run the installer it produced:

```
src-tauri/target/release/bundle/nsis/Lifestype_0.1.0_x64-setup.exe
```

The installer is unsigned, so Windows SmartScreen may warn about it. Choose
**More info → Run anyway** if you built it yourself.

Then open **Lifestype** from the Start menu once. That first launch creates the
database and registers the app to start when you log in to Windows. The tray icon
has **Open Dashboard** and **Quit Lifestype**.

### 5. Add your habits

Lifestype starts empty. In the dashboard, click **Add habits** (or **⚙** at any
time) and add each habit with a name, a type and a category:

| Type | Records | Counts toward its streak when |
| --- | --- | --- |
| **Yes / No** | Did you do it? | Yes |
| **Count** | A whole number | At or above the goal, or above 0 without one |
| **Hours** | Time spent | At or above the goal, or above 0 without one |
| **Sleep** | Last night's sleep | Any recorded value; also powers the Sleep tab |

Tracking starts the day you add a habit, so the widget first asks about it the
next morning. You can rename, hide or re-target habits later; hiding one keeps
its history.

### Updating

Quit Lifestype from the tray, then:

```bash
git pull
npm install
npm run tauri build
```

Run the new installer over the old one. Your data lives outside the install folder.

### Uninstalling

Use **Settings → Apps → Installed apps → Lifestype → Uninstall**. To remove your
data as well, delete `%APPDATA%\com.lifestype.app` (this includes the backups).

## Development

```bash
npm run tauri dev      # Vite on port 1420 + the Tauri shell, with hot reload
npm run build          # type-check and build the frontend only
```

Quit the installed app from the tray first. Only one instance can run at a time,
so otherwise the dev build just brings up the installed one. Both use the
**same database**, so anything you log in dev is real data.

### Troubleshooting

- **`link.exe` not found**: the C++ workload from step 1 is missing.
- **`cargo` not found**: open a new terminal after installing Rust.
- **Port 1420 is already in use**: stop the other dev server; the port is fixed.
- **"localhost refused to connect"**: you opened a debug binary directly. Use
  `npm run tauri dev` or the installed app.

## How it works

- **05:45 scheduler** — an in-app timer arms the widget at 05:45 local time. If
  the scheduled time passed while the app was off, it locks on next launch
  (missed-fire catch-up). The laptop being left on overnight is assumed.
- **Retrospective entry** — the 05:45 session scores the *previous* calendar day,
  so every field is truthfully answerable at fill time. The row's `date` is the
  day being scored.
- **Completion = answered, not all-yes.** A boolean must be explicitly Yes or No;
  a number must have a value (including 0). Logging a failure is a valid
  completion — data honesty depends on it.
- **Skip hatch** — press `Ctrl+Alt+S` (or click the faint `·` in the footer) to
  mark the day skipped. Skipped days are gaps: excluded from streaks and
  averages, never counted as zeros.
- **Autostart** — only the **installed (release) build** registers itself to
  launch on Windows login, and it starts silently (passing `--autostart`, so the
  dashboard stays hidden and only the widget arms). Dev builds never register
  autostart: the debug binary loads its UI from the Vite dev server, so
  autostarting it would fail with "localhost refused to connect". Run the
  installed app once after installing so it registers itself.

## Data

Everything stays on your machine, in a SQLite file `lifestype.db` in the OS
app-data dir (`%APPDATA%\com.lifestype.app`, WAL mode on). One wide `daily_log`
table holds one row per scored day, and each habit you add becomes a column — see
`src/shared/db.ts`. The schema is intentionally simple so other local tools could
read it later. The life clock's birth date is kept in the app's local storage.

## Desktop panel

An always-on insights board pinned **into the Windows desktop** (a child of the
desktop window, like a Rainmeter widget) on the right 40% of the primary
screen. It never appears over other apps and survives Win+D. See
`src-tauri/src/desktop.rs` and `src/panel/`.

- **On-target ring** (7 days, vs last week), today's ticks, days logged, sleep, and your first hours habit.
- **Today's focus** — the 3 habits most worth doing today, with the reason
  (streak at risk, weekly target needs today, restart).
- **Live check-off** — tick habits as you do them (✓ / ✕, or −/+ for hours and
  counts). These write today's row; the 05:45 widget then opens **pre-filled**
  and you just confirm.
- **Alerts** — broken streaks, and habits off track for 2+ weeks.
- **What the data says** — week-over-week moves, records, weekday weak spots,
  and links between habits (same-day association, not cause).
- Charts and a habit board (14-day dots, this week vs target, 30-day rate, streaks).

## Targets

Each habit has a target: **daily**, **N× per week**, or **just log it**
(set in Manage habits ⚙). New habits are daily. Log-only habits are recorded and
shown as counts, but never scored, streak-judged or alerted. Daily habits streak in days; weekly ones in Mon–Sun
weeks on target. Skipped days and days before a habit existed lower that
week's target. Scores ("on target") are the mean share of each habit's target hit.

## Notifications

Windows notifications from the panel: new alerts (batched), a **13:00** focus
nudge, a **21:00** "streaks at risk tonight" warning, a **Sunday 20:00** week
review, and a cheer when a tick completes a weekly target. Each fires at most
once a day (`src/panel/reminders.ts`).

## Backups & export

A snapshot of the database is copied into `%APPDATA%\com.lifestype.app\backups`
at every startup (once per day, newest 30 automatic ones kept; manual backups
are never pruned). Review → *Your data* has **Export CSV** (to Downloads),
**Back up now**, and **Open backups**.

## Dashboard

Separate resizable window (hidden at startup; open it from the tray). Tabs:
**Overview** (completion rate, per-field streaks, calendar
heatmap), **Review** (habits × 12 weeks heatmap of target attainment, weekly
report card, data tools), **Trends** (per-metric time series), **Patterns** (day-of-week
breakdown), **Correlations** (any two metrics, scatter + Pearson r), **Sleep**
(duration over time plus last-night / weekly / monthly / lifetime averages). A
global week/month/all range filter applies to every tab.

## Project layout

```
src/
  shared/      fields, dates, db access, streaks, seed  (used by both windows)
  widget/      the locked capture widget + scheduler
  dashboard/   the analytics window + sections
  panel/       the desktop insights panel: insights/alerts/focus, reminders, notifications
src-tauri/
  src/lib.rs   plugins, tray + commands
  src/desktop.rs  pins the panel into the Windows desktop layer
  src/backup.rs   daily / manual DB snapshots
  tauri.conf.json   window config
  capabilities/     permission grants
```
