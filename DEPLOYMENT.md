# Deployment

Two parts, both free: **Apps Script** (backend + database in your Google Sheet) and **GitHub Pages** (the static site).

---

## Part 1 — Google Sheet + Apps Script

### 1. Create the spreadsheet

1. Go to <https://sheets.new> while signed in to the Google account you want to own the data.
2. Name it something like **Department Timetable DB**.

### 2. Open the script editor

In the spreadsheet: **Extensions → Apps Script**.
A new tab opens with a file called `Code.gs` containing `function myFunction() {}`.

### 3. Paste the backend

1. Select everything in the editor and delete it.
2. Open [`apps-script/Code.gs`](apps-script/Code.gs) from this repository, copy all of it, and paste it in.
3. Press **Ctrl + S** (or the save icon).

### 4. Create the worksheets

1. In the function dropdown at the top of the editor, choose **setupDatabase**.
2. Press **Run**.
3. Google asks for authorisation the first time:
   *Choose your account → Advanced → Go to … (unsafe) → Allow.*
   This warning is normal for personal scripts; the script only touches this spreadsheet.
4. Switch back to the spreadsheet. Ten worksheets now exist:

   `Settings`, `Faculty`, `Subjects`, `Units`, `Default_Timetable`, `Daily_Timetable`, `Substitutions`, `Extra_Classes`, `Holidays`, `Academic_Periods`

   A **Timetable** menu also appears in the sheet (reload the sheet tab if not).

### 5. Deploy as a web app

1. In the Apps Script editor: **Deploy → New deployment**.
2. Click the gear icon → **Web app**.
3. Fill in:
   - **Description:** `Timetable API v1`
   - **Execute as:** `Me (your@email)`
   - **Who has access:** `Anyone`
4. Click **Deploy**.
5. Copy the **Web app URL**. It ends with `/exec`.

> “Anyone” is required: the app calls the API from the browser with no Google login. The URL itself is the password — treat it like one.

### 6. Connect the app

1. Open the site (GitHub Pages URL, or `?mock=1` to look around first).
2. Tap **Connect Sheet**.
3. Paste the `/exec` URL → **Save & sync**.
4. If you see the timetable screen, you are done.

### 7. Optional: protect the API with a key

Without a key, anyone holding the URL can read and write the sheet.

1. In the Apps Script editor: **Project Settings** (gear) → **Script properties** → **Add script property**.
2. Property `API_KEY`, value = a long random string.
3. In the app: **Settings → Connection**, paste the same value into **Access key**, save.

Every request then carries the key; requests without it are rejected.

---

## Part 2 — GitHub Pages

The repository already contains only static files, so Pages works from the branch root.

1. On GitHub: **Settings → Pages**.
2. **Source:** Deploy from a branch.
3. **Branch:** `main`, **Folder:** `/ (root)` → **Save**.
4. Wait a minute. The site appears at `https://<username>.github.io/TIMETABLE/`.

### Install on a phone

- **Android / Chrome:** open the URL → menu → **Add to Home screen**.
- **iPhone / Safari:** open the URL → Share → **Add to Home Screen**.

It then opens full-screen like an app, and the cached shell loads instantly even on a weak connection.

---

## Changing the sheet or account later

1. Deploy a new web app from the other sheet (repeat Part 1).
2. In the app: **Settings → Connection → Change**.
3. Paste the new `/exec` URL → **Save & sync**.

The app wipes its local cache and loads the new sheet. Nothing is hard-coded, so two devices can even point at two different sheets.

**Tip:** if you simply edit the existing deployment's code, the URL stays the same — use **Deploy → Manage deployments → pencil icon → Version: New version → Deploy**.

---

## Pushing queued changes (v1.1.0)

The app now keeps edits on the device and sends them to the sheet in one request when you press **Push**. This needs the `batch` action in the deployed script.

1. Open the sheet → **Extensions → Apps Script**.
2. Replace the whole file with the current [`Code.gs`](apps-script/Code.gs).
3. **Deploy → Manage deployments → pencil icon → Version: New version → Deploy.**
   The `/exec` URL does not change.
4. Reload the app. **Settings → About** should show *Apps Script v1.1.0*.

If you skip this step the app still works: it detects the older API and sends each queued change separately, and the pending bar tells you the deployment is outdated.

---

## Upgrading to sub-units (v1.2.0)

Sub-units add three columns: `parentUnitId` on `Units` and `subUnitId` on `Default_Timetable`, `Daily_Timetable`, `Substitutions` and `Extra_Classes`.

1. Replace `Code.gs` with the current version.
2. In the editor, run **`setupDatabase`** once. New columns are **appended**, and existing rows are kept — it reports “Upgraded (new columns added)”.
3. **Deploy → Manage deployments → pencil → Version: New version → Deploy.**
4. Reload the app.

Nothing else is required. Records written before the upgrade simply have a blank sub-unit.

---

## Real-world use in the sheet

The **Timetable** menu in the spreadsheet offers:

- **Set up / repair database** — recreates missing worksheets and headers, never deletes data.
- **Show Web App URL** — recover the `/exec` link.
- **Reset all data (danger)** — clears every worksheet (asks for confirmation).

You can also edit rows by hand, but the app is the safer way: it validates references and adds timestamps.

---

## Troubleshooting

| Symptom in the app | Cause | Fix |
| --- | --- | --- |
| “Unexpected response from Apps Script” | Deployment access is not **Anyone**, or you used the `/dev` URL | Re-deploy with *Who has access: Anyone*; use the `/exec` URL |
| Redirected to a Google login page | Same as above | Same as above |
| Push sends changes one at a time / takes very long | Deployed Code.gs is older than v1.1.0 | Paste the new `Code.gs`, redeploy as a **new version** of the same deployment |
| “Worksheet "Settings" is missing” | `setupDatabase()` has not run | Run it from the editor or the sheet menu |
| “The sheet is busy with another save” | Two devices saved at the same moment | Wait a second and retry; the lock is automatic |
| “Invalid access key” | A key is set in Script properties but not in the app | Enter the same key in Settings → Connection |
| Dates shift by a day | Spreadsheet locale/timezone | Set the spreadsheet time zone: **File → Settings → Time zone** |
| Timetable shows old data | Local cache | Settings → **Reload from server** |
| Nothing loads on GitHub Pages | Asset paths or Pages not built yet | Check Actions/Pages tab, hard-refresh |

### Checking the backend quickly

Open the `/exec` URL in a browser. You should see a small **“Department Timetable API”** page with the version. If you see a login page or an error, the deployment settings are wrong.
