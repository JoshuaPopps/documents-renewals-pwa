# documents-renewals-pwa

A tracker for documents and renewals — as a phone app you install
from the browser. No app store, no account, no server.

Registration, insurance, licenses, warranties, titles, and anything
else with a date on it. Each document carries its type, its bike (or
no bike — a driver license, household papers), its expiry or renewal
date, its renewal cost, and its notes, and the app computes whether
it is overdue, due soon, current, or has no expiry at all.

> All bikes, names, dates, and numbers below are examples only.

## What it does

- **Documents tab** — every document, worst first (overdue, then
  due soon, then current, then no expiry), with search (name or
  notes), a bike filter, a type filter, and a status filter. Each
  row shows the document, its type, its bike, its expiry date and
  status (with days), its renewal cost, and its notes, with Edit and
  Delete. The add form takes a name as the only required field —
  type, bike, expiry date, renewal cost, and notes are all optional.
  The same form edits: tap Edit on a row and it fills in, with a
  Cancel edit button.
- **Summary tab** — per-bike totals and all-bikes totals: documents
  by status, renewal costs entered, and the next renewal. A
  document with no cost entered has no cost in the totals — the
  summary counts it as unpriced instead of guessing a price.
- **Start with your bike** — first run picks a bike (or "All bikes —
  browse everything") and the app scopes to it: lists, forms, summary,
  and per-bike export follow the pick, and the redundant bike
  dropdowns hide. The choice is stored per app, so this app works
  standalone.
- **Bikes tab** — your Pocket Garage roster. A fresh install seeds
  ONE demo bike — a generic 1995 Harley-Davidson Fat Boy, labelled
  demo and removable; no other demo profiles. Add your own bike and
  the app scopes to it. Bikes live in the `pocket-garage-bikes` key
  via the vendored `bike-profile.js`, no second bike model.
- **Backup tab** — export the whole file as JSON, export one bike as
  JSON or readable text, import (replaces the file), load example
  data, and delete all documents. Delete clears this app's documents
  only — your bike roster is not touched.

## The status rule (read this before trusting a badge)

- **Overdue** — the expiry date is before today.
- **Due soon** — the expiry date falls within the next 30 days (the
  same 30-day due-soon window the bike log uses).
- **Current** — the expiry date is further out.
- **No expiry** — the document has no expiry date (a title, a bill
  of sale). It is kept on file and the app never invents a renewal
  date for it.

## The honesty rule (read this before trusting a number)

Every date and renewal cost on screen is one you typed in, or
computed from numbers you typed in by the formulas printed right
next to them. Nothing is invented: no renewal cost or date is ever
suggested.

- A document with no cost entered has no cost in the totals. The
  summary says how many documents are unpriced instead of guessing.
- A document with no expiry date has status "No expiry" — the app
  never invents a renewal date for paper that has none.
- A document can belong to a bike or to no bike at all ("General
  (no bike)" — a driver license, household papers). The rider names
  the vehicle in the document title or notes; this app holds no
  vehicle roster of its own.

## Files

- `index.html` — the four tabs (Documents / Summary / Bikes / Backup).
- `app.js` — pure logic (Node-testable) + the DOM layer. No build
  step, no dependencies.
- `styles.css` — 1990 Treatment (live dyno `styles.css` is the
  reference): gloss tank black #070709, chrome, purple #9d6bff,
  UnifrakturCook headings, Archivo Narrow body. Buttons have no hover
  transform — the house hover shift breaks Playwright stability
  checks and sticks after a tap on touch.
- `sw.js` — app-shell cache `documents-renewals-v8`; every file
  `index.html` loads is precached. `sw-update.js` is the shared
  update-button module (vendored verbatim, md5
  `dca37625a13049e7eb021d5a25c649d3`).
- `bike-profile.js` — the shared bike roster module (vendored
  verbatim, md5 `5a0344b665defaf7c7611ffa25e5deff`).
- `manifest.webmanifest`, `icons/` — PWA install files. Icons are
  Pillow-drawn from `make_icons.py` (chrome document page, folded
  corner, purple header bar, DOCS label — the 512 icon was read back
  and reads clearly as a document).
- `LICENSE` — MIT (see the file). `NOTICE.md` — third-party
  notices (the embedded OFL fonts).
- `test.js` — Node suite, 109 checks. `test_ui.py` — Playwright UI
  smoke (see TESTING.md).

## Publish

Existing repo on GitHub Pages (already live; updates push to the
same repo). Push paths: every file in this directory except
`make_icons.py` — the app files `sw.js` precaches or `index.html`
loads, plus `LICENSE`, `NOTICE.md`, `README.md`, and the repo-only
test files `test.js`, `test_ui.py`, and `TESTING.md`.

## Disclaimer

Independent project. Not affiliated with or endorsed by Harley-Davidson, S&S Cycle, Keihin, or Clymer. All trademarks belong to their owners.
