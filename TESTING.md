# Test notes — documents-renewals-pwa v1

Tested 2026-11-26. The app is plain JavaScript — `index.html` +
`app.js` (logic + UI) + `styles.css` + service worker + the vendored
shared modules (`sw-update.js`, `bike-profile.js`). No dependencies,
no runtime download, no network.

## Logic tests — `node test.js` (95 passed, 0 failed)

Run from the app directory; no dependencies, Node 18+:

- **Dates + rounding + money** — `isDateISO` rejects Feb 30 and
  garbage; `round2` behaves; money formats to two decimals, and to
  a dash for an unknown cost; `daysBetween` counts forward, backward,
  and zero; `addDaysISO` adds forward and backward. `SOON_DAYS` is
  30, the same as the bike log.
- **Status** — no expiry date → no-expiry (null days); yesterday →
  overdue by 1; today → due-soon, 0 days; 30 days out → due-soon
  (boundary); 31 days out → current (boundary). `statusText` covers
  every status including the singular "1 day" forms.
- **Validation** — no name, a missing name, a missing bike key, a
  bad expiry date, and a negative cost all refuse with plain
  messages. Expiry date is optional (a title has none); a blank cost
  means unknown (null), not zero; a $0 cost is a price. Type
  defaults to Other and an unknown type falls back to Other.
- **Add / edit / delete** — add mints d1; edit changes only the
  named fields and keeps the id; edit/delete of an unknown id return
  null/false; `getDoc` returns null for an unknown id.
- **Ids** — highest suffix in use + 1, same rule as the bike log
  (delete the highest, the next mint reuses it; delete the lowest,
  the next mint is highest + 1).
- **Duplicate detection** — same bike + name + type, matched
  case-insensitively, is how the sample loader avoids doubling the
  file on a second tap.
- **Search / filter / sort** — query matches name or notes,
  case-insensitive, substring; type is exact (case-insensitive);
  bike filter covers one bike and general-only; status filter covers
  each status; filters combine; results sort worst first (overdue,
  then due-soon, then current, then no-expiry).
- **Totals** — counts by status, priced vs unpriced, total renewal
  cost of the priced ones only, next renewal is the soonest upcoming
  with a date; a bike with no documents is zero, not an error.
- **Import** — a good export validates; garbage, a non-array, a
  nameless document, a bad date, and a negative cost all refuse.
  A document pointing at a bike the bike roster doesn't have yet
  still imports — the roster lives outside this store, so rejecting
  it would break export/import across devices. Ids are re-minted in
  sequence on import.
- **Sample store** — 6 documents: 1 overdue / 1 due soon / 3
  current / 1 no expiry; $173.00 across 3 priced, 3 unpriced;
  exactly one general document, exactly one with no expiry date.
  b1 is 2 documents / $20.50; b2 is 1 document, overdue, $132.00;
  b3 is 2 documents, 1 current + 1 no expiry. Sample dates are
  relative to today, so the statuses hold whenever it is loaded.
- **Export** — per-bike JSON carries stats + documents with their
  status; text export names the bike, shows the summary line, states
  the no-invention rule and the status rule; all-bikes text export
  covers every document; filenames slug the bike name.
- **Shared roster** — `PG_BikeProfile` seeds ONE demo bike (1995 Harley-Davidson Fat Boy, labelled demo, removable), unknown keys return null (never a wrong bike), adding a bike
  mints b4, and the sample documents resolve through the profile.
  No second bike model anywhere in the app.

## UI tests — `python3 test_ui.py` (passed)

Playwright + headless Chromium (`/tmp/pw3` venv). Serves the app dir
on localhost and drives the real page:

- Bike-profile-first: one demo Fat Boy in the picker; tapping it scopes the app, plus General (no bike).
- Sample data renders 6 rows with all four statuses (OVERDUE, DUE
  SOON, CURRENT, NO EXPIRY) and the general driver-license example record; tapping sample a second
  time never doubles the file. (The sample button lives on the Data
  tab — the test navigates there first; clicking a button on a hidden
  tab times out in Playwright.)
- Summary shows 6 documents / 1 overdue / 1 due soon / $173.00 /
  3 unpriced, with a next renewal.
- Status filter shows only the overdue row; clearing it shows all 6.
- Search filters by name ("example" → 1 row) and by notes; clearing
  it shows all 6 again.
- The form adds a document (7 rows); Edit fills the form and
  changing cost $15.00 → $18.00 saves; Delete removes it (back to
  6 rows).
- A bad import refuses plainly ("import needs a documents array")
  and leaves the file untouched.
- Bikes tab lists the roster; adding a bike puts it in the list and
  in the picker (bike roster).
- Backup tab counts 6 documents.
- No page errors, no failed requests (Google Fonts failures
  tolerated — progressive enhancement, every font stack falls back
  to system fonts).

One test-harness fix during the run: the first version registered
two dialog handlers (one for the delete confirm, one for the bad-
import alert) and the second `accept()` failed with "Cannot accept
dialog which is already handled". The test now registers one dialog
handler for the whole run that records the message and accepts.
The app was fine — the harness was wrong.

## Service worker

`sw.js` precaches 8 assets (`./`, `index.html`, `styles.css`,
`app.js`, `sw-update.js`, `bike-profile.js`, `manifest.webmanifest`,
`icons/icon-192.png`, `icons/icon-512.png`) — verified against disk:
every asset exists, and every local file `index.html` loads is in the
precache list. Cache name `documents-renewals-v1`. The offline
install itself is proven by the no-signal harness at publish time
(same as the other apps).
