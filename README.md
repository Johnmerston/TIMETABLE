# Department Timetable

A mobile-first web app for running a department's teaching timetable: weekly templates, date-specific changes, faculty substitutions with an exchange ledger, extra and missed class tracking, and workload analytics — all stored in **your own Google Sheet** through a Google Apps Script web app.

No framework, no build step, no server to pay for. The whole front end is static files, designed to be installed on a phone home screen.

**Live app:** <https://johnmerston.github.io/TIMETABLE/>  
**Demo (no sheet needed):** <https://johnmerston.github.io/TIMETABLE/?mock=1>

---

## What it does

| Area | Capability |
| --- | --- |
| **Today** | Current/next class, swipeable dates, quick actions for edits, substitutions, holidays, extra classes and **pasting a day's schedule** |
| **Timetable** | Weekly template (Mon–Sat), date view with per-date overrides, faculty/subject colour modes, colour legend |
| **Trackers** | Faculty, subject and unit statistics split into Before Midsem / After Midsem / Overall, plus the substitution ledger |
| **Settings** | Working days and hours, lunch break, period length, academic period, faculty, subjects, units, holidays, extra classes, backup and restore |

Data model highlights:

- **Subjects → units → optional sub-units.** A sub-unit can be assigned to a different faculty from its parent. Units are nested one level deep.
- **Faculty first.** When editing a class you pick the faculty member, then only the units they handle appear. If they handle exactly one unit it is selected automatically. A sub-unit field is always present when a unit has sub-units and stays **blank by default** — record it per day when you want the detail.
- The weekly timetable is a **template**. Any change made on a date is stored separately and never mutates the template.
- Lunch is always excluded from teaching hours.
- A substitution moves hours **out of** the original faculty and **into** the substitute (never double-counted).
- Holidays, institutional events and "no classes" days are excluded from missed-hour calculations.
- Extra classes (outside regular hours) are tracked separately from regular hours.

---

## Edits are local until you push

Apps Script round trips take a few seconds each. To avoid paying that cost for every tap, the app stages changes on the device:

- Every edit (slot, substitution, holiday, extra class, faculty, settings) applies **instantly** and updates the trackers immediately.
- A bar above the tab bar shows **“N local changes not in sheet”** with **Push** and **Discard**.
- **Push** sends all queued changes in **one request** using the backend’s `batch` action. One 5–10 second wait, however many edits you made.
- The queue survives closing the app. It is stored in `localStorage`, bound to the current Web App URL, and is never overwritten by a background refresh.
- While changes are queued, automatic sync is paused so a pull cannot erase your edits.
- A failed push (offline or validation) keeps the queue intact; fix the record and push again.
- If the deployed script is older than v1.1.0, the app falls back to sending changes one at a time and tells you to redeploy.

The queue is per device: another phone sees your changes only after you push.

---

## Pasting a day's schedule

Class reps circulate the day's timetable as text. Instead of editing every hour, tap **Paste schedule** on the Today screen (or in Timetable → Date view) and paste it exactly as received:

```
11th December (Friday)
Lecture schedule

09:00 am - 11:00 am
Dr. Pranav Vyas Sir
(MB-BT)

11:00 am - 12:00 am
Dr. Devarshi ma'am
(MB-BT-BSc)
```

The app:

- ignores everything in brackets (batch codes) and WhatsApp bold markers,
- reads both `09:00 am - 11:00 am` and `9 – 11` styles, and treats `12:00 am` after an am start as noon,
- detects the date from the first line and offers to apply there,
- matches names after dropping `Dr./Prof.` and `Sir/ma'am`, including partial names and initials,
- shows a preview with a faculty picker, the subject/unit for whoever teaches, an optional **blank** sub-unit, and per-entry signs of trouble (unknown name, ambiguous match, times that do not line up with your period grid),
- writes everything as daily overrides for that date, staged locally, so you still push once.

Names not in your faculty list can be created on the spot from the preview. Slots on that date not covered by the paste can optionally be cleared (they then count as missed).

---

## Repository layout

```
index.html                 app shell
css/app.css                design system (mobile-first, light/dark)
js/app.js                  routing, boot, sync lifecycle
js/api.js                  Apps Script client (changeable endpoint)
js/store.js                cached state + mutations
js/stats.js                analytics engine (all tracker maths)
js/time.js                 dates, times, slot grid
js/ui.js                   DOM helpers, icons, bottom sheets, toasts
js/dialogs.js              every editor: slots, substitution, holiday, extra class, forms
js/schedule-import.js      parser + faculty matcher for pasted day schedules
js/paste-schedule.js       paste/preview/apply dialog
js/views/                  Today, Timetable, Trackers, Settings
js/mock.js                 optional demo backend (?mock=1)
apps-script/Code.gs        the complete backend to paste into Apps Script
sw.js                      service worker (offline shell)
manifest.webmanifest       PWA manifest
DEPLOYMENT.md              click-by-click deployment + troubleshooting
```

---

## Quick start

1. **Deploy the backend** — follow [DEPLOYMENT.md](DEPLOYMENT.md). It takes about five minutes.
2. **Open the site**, tap **Connect Sheet**, paste the `/exec` URL, tap **Save & sync**.
3. In **Settings**, set the academic period, then add faculty, subjects and units.
4. Open **Timetable → Weekly template** and tap slots to build the week.
5. Use **Today** for daily changes.

### Try it without a sheet

Open `index.html?mock=1` (or `…/?mock=1` on Pages). A demo department is created in the browser only. Nothing is sent anywhere.

---

## Connecting a different account or sheet

The Web App URL is **stored per device**, not in the code. Open **Settings → Connection → Change**, paste the new `/exec` URL, and save. The app clears its cache and loads the new sheet. This is how you switch between different Google accounts, different sheets, or a backup copy.

If you enabled the optional API key, the key field is stored on the device too.

---

## How statistics are counted

For each date in the academic period (start → today, or the whole period with the full-range toggle):

- **Scheduled** — hours a faculty/subject/unit was planned to teach, counted for every working day that is not a holiday. Future dates are only included when computing "remaining" figures.
- **Taught (own)** — a past class with no substitution and no cancellation.
- **Substituted in / out** — the substitute gains the hours, the original faculty loses them. Net balance = in − out.
- **Missed** — a class explicitly cancelled, or any unrecorded past class if you choose *"Count as missed"* in Settings. The default is *"Assume conducted"*, because marking every class daily is unrealistic; use the class card's **Cancel this class** action to record a real miss.
- **Extra** — extra classes and classes added to a date outside the template.
- **Sub-unit hours** — when a daily record carries a sub-unit, its hours roll into the parent unit and also appear as a sub-unit breakdown in the Unit tracker. Sub-units are optional and blank unless you record one.

The engine lives in `js/stats.js`; `apps-script/Code.gs` only stores records, so every tracker is consistent with the same source data.

---

## Local development

Any static server works:

```powershell
# from the repository root
python -m http.server 8080
# or
npx serve .
```

Then open `http://localhost:8080/`. ES modules require HTTP, so opening `index.html` directly from disk will not work.

---

## Data safety

- Google Sheets is the source of truth. The app keeps a **read cache** in `localStorage` so the timetable still opens offline.
- Edits are staged locally until you press **Push**. The queue is persisted on the device, survives reloads, and is never touched by background sync.
- Pushing is all-or-nothing on the server: if one queued record is invalid, nothing is written and the queue stays intact.
- **Settings → Export backup** downloads every sheet as JSON (including local edits). **Restore backup** replaces the sheet contents and is blocked while a queue exists.
- Deletes are soft where it matters: faculty, subjects and units used by records are deactivated instead of removed, so historical hours keep their names and colours.
- Switching the Apps Script URL discards the queue for the previous sheet, after a confirmation.
