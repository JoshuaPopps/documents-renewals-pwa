/* Documents & Renewals PWA — every paper with a date on it, and
 * when it comes due. Registration, insurance, licenses, warranties,
 * titles, and anything else with a date on it.
 *
 * No build step, no dependencies, no account, no server. Documents
 * live in this device's localStorage and move as one plain JSON file.
 *
 * Bikes live in the Pocket Garage roster (the "pocket-garage-bikes"
 * key, via the vendored bike-profile.js). A fresh install seeds ONE
 * demo bike — a generic 1995 Harley-Davidson Fat Boy, labelled demo
 * and removable; no other demo profiles, no personal specifics.
 * This app never invents a second bike model: a document points at
 * a roster key, or at "" for a general document that belongs to no
 * bike in particular (a driver license, household papers).
 * Bike-profile-first: first run picks a bike (or All bikes) and the
 * app scopes to it; the choice is stored per app so this app works
 * standalone.
 *
 * User-entered figures only, stated plainly wherever a number
 * appears: every date and renewal cost is one the rider typed in.
 * Nothing is invented, and no renewal cost or date is ever
 * suggested. A document with no cost entered carries no cost in the
 * totals — the summary says how many are unpriced instead of
 * guessing. A document with no expiry date (a title, a bill of
 * sale) is kept on file with status "No expiry" — the app never
 * invents a renewal date for paper that has none.
 *
 * The status rule (printed on the Documents tab, in the text export,
 * and here): a document is OVERDUE when its expiry date is before
 * today; DUE SOON when it falls within the next 30 days (the same
 * 30-day due-soon window the bike log uses — SOON_DAYS there); and
 * CURRENT when it is further out. Days are counted in whole days,
 * from today's date, ignoring time of day.
 */
'use strict';

/* ------------------------------------------------------------------ */
/* Constants                                                           */
/* ------------------------------------------------------------------ */
var STORAGE_KEY = 'documents-renewals-v1';
var VERSION = 1;
/* Per-app bike choice: a roster key, 'all', or absent (first run). */
var SELECTED_BIKE_KEY = 'documents-renewals-selected-bike';

/* Due-soon window, days — the same 30 days the bike log uses for its
 * due-soon window (SOON_DAYS in bike-maintenance-log-pwa/app.js). */
var SOON_DAYS = 30;

/* The only document types the app knows. These are the app's own
 * filing labels, not facts about a document — a document's type is
 * picked by the rider from this list. */
var TYPES = ['Registration', 'Insurance', 'License', 'Warranty', 'Title', 'Other'];

/* ------------------------------------------------------------------ */
/* Small pure helpers                                                  */
/* ------------------------------------------------------------------ */
function round2(x) { return Math.round(x * 100) / 100; }

function isDateISO(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  var d = new Date(s + 'T00:00:00Z');
  return !isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

function todayISO() {
  var d = new Date();
  var m = '' + (d.getMonth() + 1);
  var day = '' + d.getDate();
  return d.getFullYear() + '-' + (m.length < 2 ? '0' + m : m) + '-' + (day.length < 2 ? '0' + day : day);
}

/* Whole days from a to b (b - a), ignoring time of day. Negative when
 * b is before a. */
function daysBetween(a, b) {
  var da = new Date(a + 'T00:00:00Z').getTime();
  var db = new Date(b + 'T00:00:00Z').getTime();
  return Math.round((db - da) / 86400000);
}

/* ISO date n days from the given ISO date (n may be negative). */
function addDaysISO(iso, n) {
  var d = new Date(iso + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

function fmtMoney(x) {
  if (x === null || x === undefined) return '—';
  return '$' + (Math.round(x * 100) / 100).toFixed(2);
}

function slugify(name) {
  var s = String(name || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  return s || 'bike';
}

function escapeHtml(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}

/* ------------------------------------------------------------------ */
/* Status                                                              */
/* ------------------------------------------------------------------ */
/* Status of one document against a "today" (defaults to the real
 * today; tests pass a fixed date so results never drift).
 * Returns { status, days } where days is whole days until expiry —
 * negative when overdue, null when the document has no expiry date.
 *   no expiry date        -> 'no-expiry'
 *   expiry before today   -> 'overdue'
 *   expiry within 30 days -> 'due-soon'  (today counts: 0 days left)
 *   expiry further out    -> 'current'                                   */
function docStatus(doc, today) {
  today = today || todayISO();
  if (!doc.expiry_date) return { status: 'no-expiry', days: null };
  var days = daysBetween(today, doc.expiry_date);
  if (days < 0) return { status: 'overdue', days: days };
  if (days <= SOON_DAYS) return { status: 'due-soon', days: days };
  return { status: 'current', days: days };
}

function statusText(doc, today) {
  var st = docStatus(doc, today);
  if (st.status === 'no-expiry') return 'No expiry — kept on file';
  if (st.status === 'overdue') return 'Overdue by ' + (-st.days) + (st.days === -1 ? ' day' : ' days');
  if (st.status === 'due-soon') return st.days === 0 ? 'Due today' : 'Due in ' + st.days + (st.days === 1 ? ' day' : ' days');
  return 'Current — due in ' + st.days + (st.days === 1 ? ' day' : ' days');
}

/* ------------------------------------------------------------------ */
/* Store                                                               */
/* ------------------------------------------------------------------ */
function emptyStore() {
  return { version: VERSION, documents: [], next_id: 1 };
}

/* Corrupt-store quarantine: when the saved value cannot be parsed or
 * validated, keep the raw bytes under "<key>.corrupt" (with a timestamp
 * suffix if a different quarantine already exists) instead of silently
 * wiping them. The next save writes only STORAGE_KEY, so it can never
 * destroy the quarantine. Returns the quarantine key, or null. */
function quarantineCorruptValue(storage, key, raw) {
  if (!storage || raw === null || raw === undefined) return null;
  var qkey = key + '.corrupt';
  try {
    var existing = storage.getItem(qkey);
    if (existing !== null && existing !== raw) {
      var stamp = new Date().toISOString().replace(/[^0-9]/g, '').slice(0, 14);
      var base = qkey + '.' + stamp;
      qkey = base;
      var n = 2;
      while (true) {
        var cur = storage.getItem(qkey);
        if (cur === null || cur === raw) break;
        qkey = base + '-' + n;
        n++;
      }
    }
    if (storage.getItem(qkey) !== raw) storage.setItem(qkey, raw);
    return qkey;
  } catch (e) { return null; }
}

/* Load the saved store from a storage adapter. On any parse or
 * validation failure the raw value is quarantined (above) and an
 * empty store is returned with the error, so the caller can warn —
 * the corrupt bytes are never silently overwritten. */
function loadStoreFrom(storage) {
  var raw = null;
  try {
    raw = storage.getItem(STORAGE_KEY);
    if (!raw) return { store: emptyStore(), corruptKey: null, error: null };
    return { store: validateImport(JSON.parse(raw)), corruptKey: null, error: null };
  } catch (e) {
    return { store: emptyStore(),
             corruptKey: quarantineCorruptValue(storage, STORAGE_KEY, raw),
             error: e };
  }
}

/* A document, validated. Throws with a plain message on bad input.
 * name is required (a document with no name is unfindable). type is
 * one of the six labels, defaulting to 'Other' when not given or
 * unknown. bike_key is '' for a general document, or a roster key.
 * expiry_date is optional: blank means the paper has no expiry (a
 * title, a bill of sale) and the status is 'no-expiry' — the app
 * never invents a renewal date. renewal_cost is optional: blank
 * means unknown (null), and the document carries no cost in the
 * totals; $0 is a real price (a free renewal). notes are free text,
 * trimmed. */
function validateDocFields(p) {
  if (!p || typeof p !== 'object') throw new Error('document must be an object');
  var name = typeof p.name === 'string' ? p.name.trim() : '';
  if (!name) throw new Error('document needs a name');
  if (typeof p.bike_key !== 'string') throw new Error('document needs a bike (or none)');
  var type = typeof p.type === 'string' ? p.type.trim() : 'Other';
  if (TYPES.indexOf(type) < 0) type = 'Other';
  var expiry = null;
  if (p.expiry_date !== '' && p.expiry_date !== null && p.expiry_date !== undefined) {
    if (!isDateISO(p.expiry_date)) throw new Error('expiry date must be a real date (YYYY-MM-DD) or left blank');
    expiry = p.expiry_date;
  }
  var cost = null;
  if (p.renewal_cost !== '' && p.renewal_cost !== null && p.renewal_cost !== undefined) {
    cost = Number(p.renewal_cost);
    if (isNaN(cost) || cost < 0) throw new Error('renewal cost must be $0 or more, or left blank');
    cost = round2(cost);
  }
  return {
    bike_key: p.bike_key,
    name: name,
    type: type,
    expiry_date: expiry,
    renewal_cost: cost,
    notes: typeof p.notes === 'string' ? p.notes.trim() : ''
  };
}

/* Ids mint as d1, d2, ... from the persisted next_id counter (see
 * emptyStore): deleting the highest document never reuses its id. */
function nextDocId(store) {
  var max = 0;
  store.documents.forEach(function (d) {
    var m = /^d(\d+)$/.exec(d.id || '');
    if (m && +m[1] > max) max = +m[1];
  });
  /* Monotonic: the persisted next_id counter never goes backward,
   * so deleting the highest record does not reuse its id. Stores
   * saved before the counter existed fall back to highest + 1. */
  var counter = (typeof store.next_id === 'number' && isFinite(store.next_id) &&
                 Math.floor(store.next_id) === store.next_id && store.next_id > 0)
    ? store.next_id : 1;
  return 'd' + Math.max(max + 1, counter);
}

function addDoc(store, fields) {
  var doc = validateDocFields(fields);
  doc.id = nextDocId(store);
  store.next_id = Number(doc.id.slice(1)) + 1;
  store.documents.push(doc);
  return doc;
}

function updateDoc(store, id, fields) {
  var cur = getDoc(store, id);
  if (!cur) return null;
  var merged = validateDocFields({
    bike_key: fields.bike_key !== undefined ? fields.bike_key : cur.bike_key,
    name: fields.name !== undefined ? fields.name : cur.name,
    type: fields.type !== undefined ? fields.type : cur.type,
    expiry_date: fields.expiry_date !== undefined ? fields.expiry_date : cur.expiry_date,
    renewal_cost: fields.renewal_cost !== undefined ? fields.renewal_cost : cur.renewal_cost,
    notes: fields.notes !== undefined ? fields.notes : cur.notes
  });
  merged.id = id;
  var i = store.documents.indexOf(cur);
  store.documents[i] = merged;
  return merged;
}

function deleteDoc(store, id) {
  var i = -1;
  store.documents.forEach(function (d, n) { if (d.id === id) i = n; });
  if (i < 0) return false;
  store.documents.splice(i, 1);
  return true;
}

function getDoc(store, id) {
  for (var i = 0; i < store.documents.length; i++) {
    if (store.documents[i].id === id) return store.documents[i];
  }
  return null;
}

/* Same bike + name + type, matched case-insensitively, is the
 * duplicate test. The sample loader uses this so tapping "Load
 * example data" twice never doubles the file. */
function hasDoc(store, bikeKey, name, type) {
  var n = String(name || '').trim().toLowerCase();
  var t = String(type || '').trim().toLowerCase();
  return store.documents.some(function (d) {
    return d.bike_key === bikeKey &&
      String(d.name).toLowerCase() === n &&
      String(d.type).toLowerCase() === t;
  });
}

/* ------------------------------------------------------------------ */
/* Search / filter / sort                                              */
/* ------------------------------------------------------------------ */
/* filters: { query, type, bike, status } — all optional.
 * query matches name or notes, case-insensitive substring. type is
 * exact (case-insensitive). bike is a roster key, '' for general-
 * only, or 'all'. status is one of 'overdue' / 'due-soon' /
 * 'current' / 'no-expiry' / 'all'.
 * Results sort worst first: overdue (most overdue first), then
 * due-soon (soonest first), then current (soonest first), then
 * no-expiry (name-sorted). Within a status, by expiry date, then
 * name. */
function filterDocs(store, filters, today) {
  filters = filters || {};
  today = today || todayISO();
  var q = typeof filters.query === 'string' ? filters.query.trim().toLowerCase() : '';
  var type = typeof filters.type === 'string' ? filters.type.trim().toLowerCase() : '';
  var bike = filters.bike === undefined ? 'all' : filters.bike;
  var status = filters.status === undefined ? 'all' : filters.status;
  var order = { 'overdue': 0, 'due-soon': 1, 'current': 2, 'no-expiry': 3 };
  return store.documents.filter(function (d) {
    if (q && String(d.name).toLowerCase().indexOf(q) < 0 &&
        String(d.notes || '').toLowerCase().indexOf(q) < 0) return false;
    if (type && type !== 'all' && String(d.type).toLowerCase() !== type) return false;
    if (bike !== 'all') {
      if (bike === '') { if (d.bike_key !== '') return false; }
      else if (d.bike_key !== bike) return false;
    }
    if (status && status !== 'all' && docStatus(d, today).status !== status) return false;
    return true;
  }).sort(function (a, b) {
    var sa = docStatus(a, today), sb = docStatus(b, today);
    if (order[sa.status] !== order[sb.status]) return order[sa.status] - order[sb.status];
    if (sa.days === null && sb.days === null) return String(a.name).localeCompare(String(b.name));
    if (sa.days === null) return 1;
    if (sb.days === null) return -1;
    if (sa.days !== sb.days) return sa.days - sb.days;
    return String(a.name).localeCompare(String(b.name));
  });
}

function typesInUse(store) {
  var seen = {};
  store.documents.forEach(function (d) { if (d.type) seen[d.type] = true; });
  return TYPES.filter(function (t) { return seen[t]; });
}

/* ------------------------------------------------------------------ */
/* Totals                                                              */
/* ------------------------------------------------------------------ */
/* Stats for one bike (or '' for general documents): counts by status,
 * how many carry a renewal cost, the total renewal cost of the
 * priced ones, and the next renewal — the soonest document with an
 * expiry date on or after today, or null when there is none. */
function docStats(store, bikeKey, today) {
  today = today || todayISO();
  var docs = store.documents.filter(function (d) { return d.bike_key === bikeKey; });
  var st = { total: docs.length, overdue: 0, dueSoon: 0, current: 0, noExpiry: 0,
             priced: 0, unpriced: 0, totalCost: 0, nextRenewal: null };
  var nextDays = null;
  docs.forEach(function (d) {
    var s = docStatus(d, today);
    if (s.status === 'overdue') st.overdue++;
    else if (s.status === 'due-soon') st.dueSoon++;
    else if (s.status === 'current') st.current++;
    else st.noExpiry++;
    if (d.renewal_cost === null || d.renewal_cost === undefined) st.unpriced++;
    else { st.priced++; st.totalCost = round2(st.totalCost + d.renewal_cost); }
    if (s.days !== null && s.days >= 0 && (nextDays === null || s.days < nextDays)) {
      nextDays = s.days;
      st.nextRenewal = d;
    }
  });
  return st;
}

function allDocStats(store, today) {
  today = today || todayISO();
  var st = { total: store.documents.length, overdue: 0, dueSoon: 0, current: 0, noExpiry: 0,
             priced: 0, unpriced: 0, totalCost: 0, nextRenewal: null };
  var nextDays = null;
  store.documents.forEach(function (d) {
    var s = docStatus(d, today);
    if (s.status === 'overdue') st.overdue++;
    else if (s.status === 'due-soon') st.dueSoon++;
    else if (s.status === 'current') st.current++;
    else st.noExpiry++;
    if (d.renewal_cost === null || d.renewal_cost === undefined) st.unpriced++;
    else { st.priced++; st.totalCost = round2(st.totalCost + d.renewal_cost); }
    if (s.days !== null && s.days >= 0 && (nextDays === null || s.days < nextDays)) {
      nextDays = s.days;
      st.nextRenewal = d;
    }
  });
  return st;
}

/* ------------------------------------------------------------------ */
/* Import / export                                                     */
/* ------------------------------------------------------------------ */
function validateImport(data) {
  if (!data || typeof data !== 'object' || !Array.isArray(data.documents))
    throw new Error('import needs a documents array');
  var store = emptyStore();
  data.documents.forEach(function (raw) {
    var doc = validateDocFields(raw);
    doc.id = nextDocId(store);
    store.next_id = Number(doc.id.slice(1)) + 1;
    store.documents.push(doc);
  });
  /* A full backup carries its id counter; keep it so ids minted
   * before the backup are never reused after a restore. */
  if (typeof data.next_id === 'number' && isFinite(data.next_id) &&
      Math.floor(data.next_id) === data.next_id && data.next_id > store.next_id)
    store.next_id = data.next_id;
  return store;
}

/* One bike's documents as JSON: stats + documents, worst first. */
function bikeDocsExport(store, bikeKey, today) {
  today = today || todayISO();
  var docs = filterDocs(store, { bike: bikeKey }, today);
  return {
    bike_key: bikeKey,
    exported: today,
    stats: docStats(store, bikeKey, today),
    documents: docs.map(function (d) {
      return { id: d.id, bike_key: d.bike_key, name: d.name, type: d.type, expiry_date: d.expiry_date,
               renewal_cost: d.renewal_cost, status: docStatus(d, today).status,
               status_text: statusText(d, today), notes: d.notes || '' };
    })
  };
}

/* One bike's documents as readable plain text. bikeKey 'all' covers
 * every bike plus general documents; nameFn, when given, resolves a
 * roster key to a bike name for the per-line label. */
function bikeDocsText(store, bikeKey, bikeName, today, nameFn) {
  today = today || todayISO();
  var ex = bikeKey === 'all'
    ? { stats: allDocStats(store, today),
        documents: filterDocs(store, {}, today).map(function (d) {
          return { id: d.id, bike_key: d.bike_key, name: d.name, type: d.type,
                   expiry_date: d.expiry_date, renewal_cost: d.renewal_cost,
                   status: docStatus(d, today).status,
                   status_text: statusText(d, today), notes: d.notes || '' };
        }) }
    : bikeDocsExport(store, bikeKey, today);
  var lines = [];
  lines.push('Documents & Renewals — ' + bikeName);
  lines.push('Exported ' + today + '. Every date and cost below was typed in by the rider — nothing invented.');
  lines.push('');
  var s = ex.stats;
  lines.push(s.total + ' document' + (s.total === 1 ? '' : 's') + ': ' +
    s.overdue + ' overdue, ' + s.dueSoon + ' due soon, ' + s.current + ' current, ' +
    s.noExpiry + ' no expiry. Renewal costs entered: ' + fmtMoney(s.totalCost) +
    ' across ' + s.priced + ' priced document' + (s.priced === 1 ? '' : 's') +
    ' (' + s.unpriced + ' unpriced).');
  if (s.nextRenewal) {
    lines.push('Next renewal: ' + s.nextRenewal.name + ' — ' + s.nextRenewal.expiry_date +
      ' (' + statusText(s.nextRenewal, today) + ').');
  }
  lines.push('');
  if (!ex.documents.length) lines.push('(No documents for this bike yet.)');
  ex.documents.forEach(function (d) {
    var who = '';
    if (bikeKey === 'all') {
      who = ' [' + (nameFn ? nameFn(d.bike_key) : (d.bike_key || 'General')) + ']';
    }
    lines.push('- ' + d.name + who + ' [' + d.type + '] — ' +
      (d.expiry_date || 'no expiry date') + ' — ' + d.status_text +
      ' — renewal cost ' + fmtMoney(d.renewal_cost) +
      (d.notes ? ' — ' + d.notes : ''));
  });
  lines.push('');
  lines.push('Status rule: overdue is past its date; due soon is within 30 days; current is further out; no expiry is paper that has no renewal date.');
  return lines.join('\n');
}

function exportFilename(bikeName, ext) {
  return 'documents-' + slugify(bikeName) + '.' + ext;
}

/* ------------------------------------------------------------------ */
/* Sample data                                                         */
/* ------------------------------------------------------------------ */
/* Example documents for the demo Fat Boy — dates are relative to
 * today so the OVERDUE / DUE SOON / CURRENT / NO EXPIRY statuses
 * always show, whenever the sample is loaded. Every cost is an
 * example price only; real dates and costs are not in the app
 * until the rider types them in. */
function sampleStore() {
  var t = todayISO();
  var s = emptyStore();
  var rows = [
    { bike_key: 'b1', name: '1995 Fat Boy — registration', type: 'Registration', expiry_date: addDaysISO(t, 18), renewal_cost: 20.50, notes: 'example cost only' },
    { bike_key: 'b1', name: '1995 Fat Boy — insurance', type: 'Insurance', expiry_date: addDaysISO(t, -9), renewal_cost: 132.00, notes: 'example premium only' },
    { bike_key: 'b1', name: '1995 Fat Boy — state inspection', type: 'Other', expiry_date: addDaysISO(t, 120), renewal_cost: 20.50, notes: 'example record' },
    { bike_key: 'b1', name: '1995 Fat Boy — battery warranty', type: 'Warranty', expiry_date: addDaysISO(t, 200), renewal_cost: null, notes: '' },
    { bike_key: 'b1', name: '1995 Fat Boy — title', type: 'Title', expiry_date: null, renewal_cost: null, notes: 'example record' },
    { bike_key: '', name: 'Driver license (example)', type: 'License', expiry_date: addDaysISO(t, 45), renewal_cost: null, notes: 'example record — cost not entered' }
  ];
  rows.forEach(function (r) { addDoc(s, r); });
  return s;
}

/* ------------------------------------------------------------------ */
/* DOM layer — browser only. The pure logic above runs in Node tests. */
/* ------------------------------------------------------------------ */
if (typeof document !== 'undefined') {
  var BikeProfile = (typeof window !== 'undefined' && window.PG_BikeProfile) ? window.PG_BikeProfile : null;
  var SWUpdate = (typeof window !== 'undefined' && window.PG_SWUpdate) ? window.PG_SWUpdate : null;

  var storage = (function () {
    try {
      if (typeof localStorage !== 'undefined') { localStorage.getItem('__docs_probe__'); return localStorage; }
    } catch (e) { /* private mode / blocked storage: memory only */ }
    var mem = {};
    return {
      getItem: function (k) { return mem.hasOwnProperty(k) ? mem[k] : null; },
      setItem: function (k, v) { mem[k] = String(v); },
      removeItem: function (k) { delete mem[k]; }
    };
  })();

  var profile = BikeProfile ? BikeProfile.create(storage) : null;
  var store = emptyStore();
  var editingId = null;

  var corruptWarning = null;
  var quotaWarned = false;
  function loadStore() {
    var loaded = loadStoreFrom(storage);
    store = loaded.store;
    if (loaded.error) {
      corruptWarning = 'Saved data could not be read (' + loaded.error.message + '). ' +
        (loaded.corruptKey
          ? 'The original was kept under "' + loaded.corruptKey + '" in this browser — nothing was overwritten.'
          : 'It could not be quarantined.');
      if (typeof console !== 'undefined' && console.warn) console.warn(corruptWarning, loaded.error);
      toast(corruptWarning);
    }
  }
  function saveStore() {
    try {
      storage.setItem(STORAGE_KEY, JSON.stringify(store));
      quotaWarned = false;
      return true;
    } catch (e) {
      /* Quota/blocked storage: warn once per failure streak instead
       * of silently losing the save on reload. The in-memory copy
       * keeps working; a later successful save re-arms the warning. */
      if (!quotaWarned) {
        quotaWarned = true;
        var msg = 'Could not save — browser storage is full or blocked. Changes are only in memory until a save succeeds; export a backup.';
        if (typeof console !== 'undefined' && console.warn) console.warn(msg, e);
        toast(msg);
      }
      return false;
    }
  }

  function el(id) { return document.getElementById(id); }
  function toast(msg) {
    var t = el('toast');
    t.textContent = msg;
    t.classList.add('show');
    setTimeout(function () { t.classList.remove('show'); }, 2600);
  }

  function bikeName(key) {
    if (!key) return 'General (no bike)';
    var b = profile ? profile.getBike(key) : null;
    return b ? b.name : key;
  }
  function bikes() {
    if (!profile) return [];
    try { return profile.listBikes(); } catch (e) { return []; }
  }
  /* --- bike-profile-first (Dec 20, 2026) ---
   * First run starts with the bike: pick one and the app scopes to
   * it (lists, forms, summary, per-bike export; the redundant bike
   * dropdowns hide). "All bikes" browses everything — profile-first,
   * never profile-locked. The choice is stored per app
   * (SELECTED_BIKE_KEY) so this app works standalone; whether the
   * roster itself is shared across installed apps on a phone is
   * unverified (localStorage isolation probe still open), so no
   * cross-app claim is made in the UI. */
  var selectedBike = null; /* null = not chosen yet, 'all', or a roster key */
  var pickerExpanded = false; /* chosen state collapses to one bar */
  try { selectedBike = storage.getItem(SELECTED_BIKE_KEY); } catch (e) { selectedBike = null; }
  function scopedKey() {
    if (!selectedBike || selectedBike === 'all' || !profile) return null;
    return profile.getBike(selectedBike) ? selectedBike : null;
  }
  function setSelectedBike(v) {
    selectedBike = v;
    pickerExpanded = false;
    try { storage.setItem(SELECTED_BIKE_KEY, v); } catch (e) { /* memory only */ }
    renderAll();
  }
  function isDemoBike(b) { return /\(demo\)\s*$/.test(b.name || ''); }
  function renderPicker() {
    var host = el('bike-choices');
    if (!host) return;
    if (selectedBike && selectedBike !== 'all' && !scopedKey()) selectedBike = null;
    var key = scopedKey();
    el('bike-picker-heading').textContent = selectedBike ? 'Your bike' : 'Start with your bike';
    el('bike-picker-note').textContent = key
      ? 'Showing ' + bikeName(key) + ' only. Tap All bikes to browse everything.'
      : (selectedBike === 'all'
        ? 'Browsing everything. Tap a bike to scope this app to it.'
        : 'Pick your bike and this app is just for that bike. No bike of your own yet? Add yours — or browse everything.');
    if (selectedBike && !pickerExpanded) {
      el('bike-picker-note').textContent = key ? 'This app is set to this bike.' : 'Browsing everything.';
      host.innerHTML = '<button type="button" class="bike-choice selected" data-change-bike="1">' +
        escapeHtml(key ? bikeName(key) : 'All bikes — browse everything') +
        '<span class="demo-tag">CHANGE</span></button>';
      host.querySelector('[data-change-bike]').addEventListener('click', function () {
        pickerExpanded = true; renderPicker();
      });
      return;
    }
    var html = '';
    bikes().forEach(function (b) {
      html += '<button type="button" class="bike-choice' + (key === b.key ? ' selected' : '') +
        '" data-pick-bike="' + escapeHtml(b.key) + '" aria-pressed="' + (key === b.key) + '">' +
        escapeHtml(b.name) + (isDemoBike(b) ? '<span class="demo-tag">DEMO</span>' : '') + '</button>';
    });
    html += '<button type="button" class="bike-choice' + (selectedBike === 'all' ? ' selected' : '') +
      '" data-pick-bike="all" aria-pressed="' + (selectedBike === 'all') + '">All bikes — browse everything</button>';
    html += '<button type="button" class="bike-choice" data-add-bike="1">Add your bike</button>';
    host.innerHTML = html;
    host.querySelectorAll('[data-pick-bike]').forEach(function (btn) {
      btn.addEventListener('click', function () { setSelectedBike(btn.getAttribute('data-pick-bike')); });
    });
    var addBtn = host.querySelector('[data-add-bike]');
    if (addBtn) addBtn.addEventListener('click', function () {
      showView('bikes');
      var n = el('bike-name'); if (n) n.focus();
    });
  }
  function applyScope() {
    var key = scopedKey();
    var content = el('scoped-content');
    if (content) content.style.display = selectedBike ? '' : 'none';
    document.querySelectorAll('.bike-select-wrap').forEach(function (w) {
      w.style.display = key ? 'none' : '';
    });
    return key;
  }
  function removeBike(key) {
    var b = profile ? profile.getBike(key) : null;
    if (!b) return;
    if (!window.confirm('Remove "' + b.name + '" from your bikes? Its records in this app are NOT deleted — they stay in your backup, under the bike\u2019s key.')) return;
    profile.removeBike(key);
    if (selectedBike === key) {
      selectedBike = null;
      try { storage.removeItem(SELECTED_BIKE_KEY); } catch (e) { /* memory only */ }
    }
    renderAll();
    toast('Removed ' + b.name + '.');
  }
  function wireRemoveButtons(host) {
    host.querySelectorAll('[data-remove-bike]').forEach(function (btn) {
      btn.addEventListener('click', function () { removeBike(btn.getAttribute('data-remove-bike')); });
    });
  }


  function bikeOptions(select, includeAll, includeGeneral) {
    var bikes = profile ? profile.listBikes() : [];
    var html = '';
    if (includeAll) html += '<option value="all">All bikes</option>';
    if (includeGeneral) html += '<option value="">General (no bike)</option>';
    bikes.forEach(function (b) {
      html += '<option value="' + escapeHtml(b.key) + '">' + escapeHtml(b.name) + '</option>';
    });
    select.innerHTML = html;
  }

  function statusBadge(doc) {
    var st = docStatus(doc);
    if (st.status === 'overdue') return '<span class="badge overdue">OVERDUE</span>';
    if (st.status === 'due-soon') return '<span class="badge soon">DUE SOON</span>';
    if (st.status === 'current') return '<span class="badge ok">CURRENT</span>';
    return '<span class="badge">NO EXPIRY</span>';
  }

  function renderDocs() {
    var filters = {
      query: el('docs-search').value,
      type: el('docs-type').value,
      bike: el('docs-bike').value,
      status: el('docs-status').value
    };
    var docs = filterDocs(store, filters);
    var list = el('docs-list');
    if (!docs.length) {
      list.innerHTML = '<p class="muted">No documents match' + (scopedKey() ? ' for ' + escapeHtml(bikeName(scopedKey())) : '') + ' — add one below, or load the example data from the Backup tab to see how it looks.</p>';
      return;
    }
    var html = '';
    docs.forEach(function (d) {
      html += '<div class="card"><p><strong>' + escapeHtml(d.name) + '</strong> ' +
        '<span class="badge">' + escapeHtml(d.type) + '</span> ' + statusBadge(d) + '</p>' +
        '<p class="muted">' + escapeHtml(bikeName(d.bike_key)) + ' &middot; ' +
        (d.expiry_date ? escapeHtml(d.expiry_date) + ' &middot; ' + escapeHtml(statusText(d)) : 'No expiry date — kept on file') +
        ' &middot; renewal cost ' + fmtMoney(d.renewal_cost) + '</p>' +
        (d.notes ? '<p>' + escapeHtml(d.notes) + '</p>' : '') +
        '<button type="button" class="secondary" data-edit="' + d.id + '">Edit</button> ' +
        '<button type="button" class="danger" data-del="' + d.id + '">Delete</button></div>';
    });
    list.innerHTML = html;
    list.querySelectorAll('[data-del]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var doc = getDoc(store, btn.getAttribute('data-del'));
        if (doc && confirm('Delete "' + doc.name + '"?')) {
          deleteDoc(store, doc.id);
          saveStore(); renderAll();
          toast('Deleted ' + doc.name);
        }
      });
    });
    list.querySelectorAll('[data-edit]').forEach(function (btn) {
      btn.addEventListener('click', function () { startEdit(btn.getAttribute('data-edit')); });
    });
  }

  function renderSummary() {
    var key = el('summary-bike').value;
    var st = key === 'all' ? allDocStats(store) : docStats(store, key);
    var label = key === 'all' ? 'All bikes' : bikeName(key);
    var html = '<div class="card"><p><strong>' + escapeHtml(label) + '</strong></p>' +
      '<p>' + st.total + ' document' + (st.total === 1 ? '' : 's') + ': ' +
      st.overdue + ' overdue, ' + st.dueSoon + ' due soon, ' + st.current + ' current, ' +
      st.noExpiry + ' no expiry.</p>' +
      '<p>Renewal costs entered: <strong>' + fmtMoney(st.totalCost) + '</strong> across ' +
      st.priced + ' priced document' + (st.priced === 1 ? '' : 's') +
      ' (' + st.unpriced + ' unpriced — no cost entered, not guessed).</p>';
    if (st.nextRenewal) {
      html += '<p>Next renewal: <strong>' + escapeHtml(st.nextRenewal.name) + '</strong> — ' +
        escapeHtml(st.nextRenewal.expiry_date) + ' (' + escapeHtml(statusText(st.nextRenewal)) + ').</p>';
    } else {
      html += '<p class="muted">No upcoming renewal with a date.</p>';
    }
    html += '</div>';
    el('summary-cards').innerHTML = html;
  }

  function renderBikes() {
    var bikes = profile ? profile.listBikes() : [];
    var html = '<ul class="bike-list">';
    bikes.forEach(function (b) {
      var n = store.documents.filter(function (d) { return d.bike_key === b.key; }).length;
      html += '<li><strong>' + escapeHtml(b.name) + '</strong>' +
        (b.year ? ' (' + escapeHtml(String(b.year)) + ')' : '') +
        ' — ' + n + ' document' + (n === 1 ? '' : 's') +
        '<button type="button" class="mini danger" data-remove-bike="' + escapeHtml(b.key) + '">Remove</button></li>';
    });
    html += '</ul>';
    el('bikes-list').innerHTML = html;
    wireRemoveButtons(el('bikes-list'));
  }

  function renderData() {
    var st = allDocStats(store);
    el('data-counts').textContent = st.total + ' documents on file: ' +
      st.overdue + ' overdue, ' + st.dueSoon + ' due soon, ' + st.current + ' current, ' +
      st.noExpiry + ' no expiry.';
  }

  function fillFilters() {
    /* Keep/restore every select's value across the rebuild (the
     * pattern the sibling apps use), so filtering by one bike/type
     * survives an add/edit/delete re-render. A select with no options
     * yet is on first fill: leave it on its first option instead of
     * "restoring" the empty string, which is also the real General
     * choice once options exist. */
    var ids = ['docs-bike', 'summary-bike', 'd-bike', 'export-bike', 'docs-type'];
    var keep = {};
    ids.forEach(function (id) {
      var sel = el(id);
      if (sel && sel.options.length) keep[id] = sel.value;
    });
    bikeOptions(el('docs-bike'), true, true);
    bikeOptions(el('summary-bike'), true, false);
    bikeOptions(el('d-bike'), false, true);
    bikeOptions(el('export-bike'), true, true);
    var types = typesInUse(store);
    var opts = '<option value="all">All types</option>';
    TYPES.forEach(function (t) {
      if (types.indexOf(t) >= 0) opts += '<option value="' + escapeHtml(t) + '">' + escapeHtml(t) + '</option>';
    });
    el('docs-type').innerHTML = opts;
    ids.forEach(function (id) {
      if (!keep.hasOwnProperty(id)) return;
      var sel = el(id);
      var exists = Array.prototype.some.call(sel.options, function (o) { return o.value === keep[id]; });
      if (exists) sel.value = keep[id];
    });
  }

  function renderAll() {
    fillFilters();
    renderPicker();
    var key = applyScope();
    el('docs-filter-summary').textContent = key ? 'Filter by type or status' : 'Filter by bike, type, or status';
    if (key) {
      el('docs-bike').value = key;
      if (!editingId) el('d-bike').value = key;
      el('summary-bike').value = key;
      el('export-bike').value = key;
    } else if (selectedBike === 'all') {
      el('docs-bike').value = 'all';
      el('summary-bike').value = 'all';
    }
    renderDocs();
    renderSummary();
    renderBikes();
    renderData();
  }

  function showView(name) {
    document.querySelectorAll('.view').forEach(function (v) { v.classList.remove('active'); });
    el('view-' + name).classList.add('active');
    document.querySelectorAll('.navbtn').forEach(function (b) {
      b.classList.toggle('active', b.getAttribute('data-view') === name);
    });
    if (name === 'summary') renderSummary();
    if (name === 'data') renderData();
  }

  function resetForm() {
    editingId = null;
    el('doc-form').reset();
    el('form-heading').textContent = 'Add a document';
    el('doc-submit').textContent = 'Add document';
    el('doc-cancel').style.display = 'none';
    var key = applyScope();
    if (key) el('d-bike').value = key;
  }

  function startEdit(id) {
    var d = getDoc(store, id);
    if (!d) return;
    editingId = id;
    el('d-name').value = d.name;
    el('d-type').value = d.type;
    el('d-bike').value = d.bike_key;
    el('d-expiry').value = d.expiry_date || '';
    el('d-cost').value = d.renewal_cost === null ? '' : d.renewal_cost;
    el('d-notes').value = d.notes || '';
    el('form-heading').textContent = 'Edit document';
    document.querySelectorAll('.bike-select-wrap').forEach(function (w) { w.style.display = ''; });
    var moreOpts = document.querySelector('#doc-form details.more');
    if (moreOpts) moreOpts.open = true; /* editing: show every field */
    el('doc-submit').textContent = 'Save changes';
    el('doc-cancel').style.display = '';
    el('form-heading').scrollIntoView();
  }

  function download(filename, text, mime) {
    var blob = new Blob([text], { type: mime || 'application/json' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }

  function init() {
    loadStore();
    document.querySelectorAll('.navbtn').forEach(function (b) {
      b.addEventListener('click', function () { showView(b.getAttribute('data-view')); });
    });
    ['docs-search', 'docs-type', 'docs-bike', 'docs-status'].forEach(function (id) {
      el(id).addEventListener('input', renderDocs);
      el(id).addEventListener('change', renderDocs);
    });
    el('summary-bike').addEventListener('change', renderSummary);

    el('doc-form').addEventListener('submit', function (e) {
      e.preventDefault();
      var fields = {
        bike_key: el('d-bike').value,
        name: el('d-name').value,
        type: el('d-type').value,
        expiry_date: el('d-expiry').value || null,
        renewal_cost: el('d-cost').value === '' ? null : Number(el('d-cost').value),
        notes: el('d-notes').value
      };
      try {
        if (editingId) {
          updateDoc(store, editingId, fields);
          toast('Saved ' + fields.name);
        } else {
          addDoc(store, fields);
          toast('Added ' + fields.name);
        }
      } catch (err) { alert(err.message); return; }
      saveStore();
      resetForm();
      renderAll();
    });
    el('doc-cancel').addEventListener('click', function () { resetForm(); });

    el('bike-form').addEventListener('submit', function (e) {
      e.preventDefault();
      if (!profile) { alert('The bike roster is not available in this browser.'); return; }
      var year = el('bike-year').value.trim();
      var key = profile.addBike({
        name: el('bike-name').value.trim(),
        year: year === '' ? null : Number(year),
        model: el('bike-model').value.trim(),
        notes: el('bike-notes').value.trim()
      });
      el('bike-form').reset();
      setSelectedBike(key);
      showView('docs');
      toast('Bike added — documents are set to your new bike.');
    });

    el('export-btn').addEventListener('click', function () {
      download('documents-renewals-backup.json', JSON.stringify(store, null, 2));
      toast('Backup downloaded');
    });
    el('copy-export-btn').addEventListener('click', function () {
      var txt = JSON.stringify(store, null, 2);
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(txt).then(function () { toast('Backup copied'); });
      } else { alert('Clipboard is not available in this browser.'); }
    });
    el('export-json-btn').addEventListener('click', function () {
      var key = el('export-bike').value;
      var name = key === 'all' ? 'all-bikes' : bikeName(key);
      var data = key === 'all'
        ? { bike_key: 'all', exported: todayISO(), stats: allDocStats(store),
            documents: filterDocs(store, {}).map(function (d) {
              return { id: d.id, bike_key: d.bike_key, name: d.name, type: d.type,
                       expiry_date: d.expiry_date, renewal_cost: d.renewal_cost,
                       status: docStatus(d).status, status_text: statusText(d), notes: d.notes || '' };
            }) }
        : bikeDocsExport(store, key);
      download(exportFilename(name, 'json'), JSON.stringify(data, null, 2));
      toast('Exported ' + name);
    });
    el('export-text-btn').addEventListener('click', function () {
      var key = el('export-bike').value;
      var name = key === 'all' ? 'all-bikes' : bikeName(key);
      var text = key === 'all'
        ? bikeDocsText(store, 'all', 'All bikes', todayISO(), bikeName)
        : bikeDocsText(store, key, bikeName(key));
      download(exportFilename(name, 'txt'), text, 'text/plain');
      toast('Exported ' + name);
    });
    el('copy-text-btn').addEventListener('click', function () {
      var key = el('export-bike').value;
      var text = key === 'all'
        ? bikeDocsText(store, 'all', 'All bikes', todayISO(), bikeName)
        : bikeDocsText(store, key, bikeName(key));
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(function () { toast('Text copied'); });
      } else { alert('Clipboard is not available in this browser.'); }
    });
    el('import-btn').addEventListener('click', function () {
      var file = el('import-file').files && el('import-file').files[0];
      var pasted = el('import-text').value.trim();
      function doImport(text) {
        try {
          var data = JSON.parse(text);
          store = validateImport(data);
          saveStore();
          resetForm();
          renderAll();
          toast('Imported ' + store.documents.length + ' documents');
        } catch (err) { alert(err.message); }
      }
      if (file) {
        var reader = new FileReader();
        reader.onload = function () { doImport(String(reader.result)); };
        reader.readAsText(file);
      } else if (pasted) {
        doImport(pasted);
      } else {
        alert('Pick a JSON file or paste JSON first.');
      }
    });
    el('sample-btn').addEventListener('click', function () {
      var sample = sampleStore();
      var added = 0;
      sample.documents.forEach(function (d) {
        if (!hasDoc(store, d.bike_key, d.name, d.type)) {
          try { addDoc(store, d); added++; } catch (e) { /* a sample row that collides is skipped, not forced */ }
        }
      });
      saveStore();
      renderAll();
      toast(added ? 'Loaded ' + added + ' example documents' : 'Example documents already here');
    });
    el('clear-btn').addEventListener('click', function () {
      if (confirm('Delete ALL documents? Your bike roster is not touched.')) {
        var keepNextId = store.next_id;
        store = emptyStore();
        if (keepNextId) store.next_id = keepNextId;
        saveStore();
        resetForm();
        renderAll();
        toast('All documents deleted');
      }
    });

    if (SWUpdate && SWUpdate.init) SWUpdate.init();
    renderAll();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
}

/* Node exports for test.js. */
if (typeof module !== 'undefined' && module.exports) {
  var BikeProfileModule = null;
  try { BikeProfileModule = require('./bike-profile.js'); } catch (e) { BikeProfileModule = null; }
  module.exports = {
    STORAGE_KEY: STORAGE_KEY, VERSION: VERSION, SELECTED_BIKE_KEY: SELECTED_BIKE_KEY, SOON_DAYS: SOON_DAYS, TYPES: TYPES,
    round2: round2, isDateISO: isDateISO, todayISO: todayISO, daysBetween: daysBetween,
    addDaysISO: addDaysISO, fmtMoney: fmtMoney, slugify: slugify, escapeHtml: escapeHtml,
    docStatus: docStatus, statusText: statusText,
    emptyStore: emptyStore, quarantineCorruptValue: quarantineCorruptValue,
    loadStoreFrom: loadStoreFrom, validateDocFields: validateDocFields,
    nextDocId: nextDocId, addDoc: addDoc, updateDoc: updateDoc, deleteDoc: deleteDoc,
    getDoc: getDoc, hasDoc: hasDoc, filterDocs: filterDocs, typesInUse: typesInUse,
    docStats: docStats, allDocStats: allDocStats,
    validateImport: validateImport, bikeDocsExport: bikeDocsExport, bikeDocsText: bikeDocsText,
    exportFilename: exportFilename, sampleStore: sampleStore,
    BikeProfile: BikeProfileModule
  };
}
