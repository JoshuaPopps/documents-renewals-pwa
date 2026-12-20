/* Core-logic tests for documents-renewals-pwa. No dependencies.
 * Run: node test.js   (from this directory)
 * The DOM layer is browser-only; these tests cover the pure logic
 * that the UI calls, with fixed dates so results never drift. */
'use strict';
var app = require('./app.js');

var passed = 0, failed = 0;
function check(name, cond) {
  if (cond) { passed++; console.log('ok   - ' + name); }
  else { failed++; console.log('FAIL - ' + name); }
}
function throws(name, fn) {
  try { fn(); check(name, false); }
  catch (e) { check(name + ' (' + e.message + ')', true); }
}

function memAdapter() {
  var d = {};
  return {
    getItem: function (k) { return d.hasOwnProperty(k) ? d[k] : null; },
    setItem: function (k, v) { d[k] = String(v); },
    removeItem: function (k) { delete d[k]; }
  };
}

/* Fixed "today" for every status test: 2026-11-26. */
var TODAY = '2026-11-26';

/* --- dates + rounding + money --- */
check('isDateISO accepts a real date', app.isDateISO('2026-11-24') === true);
check('isDateISO rejects Feb 30', app.isDateISO('2026-02-30') === false);
check('isDateISO rejects garbage', app.isDateISO('not a date') === false);
check('round2 rounds half cents up (10.999 -> 11.00)', app.round2(10.999) === 11);
check('round2 keeps exact cents', app.round2(20.50) === 20.5);
check('fmtMoney shows two decimals', app.fmtMoney(20.5) === '$20.50');
check('fmtMoney shows a dash for an unknown cost', app.fmtMoney(null) === '—');
check('todayISO returns a real ISO date', app.isDateISO(app.todayISO()) === true);
check('daysBetween counts forward days', app.daysBetween('2026-11-26', '2026-12-14') === 18);
check('daysBetween counts backward days', app.daysBetween('2026-11-26', '2026-11-17') === -9);
check('daysBetween is zero on the same day', app.daysBetween('2026-11-26', '2026-11-26') === 0);
check('addDaysISO adds forward', app.addDaysISO('2026-11-26', 18) === '2026-12-14');
check('addDaysISO adds backward', app.addDaysISO('2026-11-26', -9) === '2026-11-17');
check('SOON_DAYS is 30, same as the bike log', app.SOON_DAYS === 30);

/* --- status --- */
(function () {
  check('no expiry date -> no-expiry', app.docStatus({ expiry_date: null }, TODAY).status === 'no-expiry');
  check('no-expiry has null days', app.docStatus({ expiry_date: null }, TODAY).days === null);
  check('yesterday -> overdue by 1', (function () {
    var s = app.docStatus({ expiry_date: '2026-11-25' }, TODAY);
    return s.status === 'overdue' && s.days === -1;
  })());
  check('today -> due-soon, 0 days', (function () {
    var s = app.docStatus({ expiry_date: '2026-11-26' }, TODAY);
    return s.status === 'due-soon' && s.days === 0;
  })());
  check('tomorrow -> due-soon, 1 day', (function () {
    var s = app.docStatus({ expiry_date: '2026-11-27' }, TODAY);
    return s.status === 'due-soon' && s.days === 1;
  })());
  check('30 days out -> due-soon (boundary)', (function () {
    var s = app.docStatus({ expiry_date: '2026-12-26' }, TODAY);
    return s.status === 'due-soon' && s.days === 30;
  })());
  check('31 days out -> current (boundary)', (function () {
    var s = app.docStatus({ expiry_date: '2026-12-27' }, TODAY);
    return s.status === 'current' && s.days === 31;
  })());
  check('statusText overdue', app.statusText({ expiry_date: '2026-11-17' }, TODAY) === 'Overdue by 9 days');
  check('statusText overdue singular', app.statusText({ expiry_date: '2026-11-25' }, TODAY) === 'Overdue by 1 day');
  check('statusText due today', app.statusText({ expiry_date: '2026-11-26' }, TODAY) === 'Due today');
  check('statusText due soon', app.statusText({ expiry_date: '2026-12-14' }, TODAY) === 'Due in 18 days');
  check('statusText current', app.statusText({ expiry_date: '2027-03-26' }, TODAY) === 'Current — due in 120 days');
  check('statusText no expiry', app.statusText({ expiry_date: null }, TODAY) === 'No expiry — kept on file');
})();

/* --- validation --- */
(function () {
  var s = app.emptyStore();
  throws('document with no name rejected', function () {
    app.addDoc(s, { bike_key: 'b1', name: '   ', type: 'Registration', expiry_date: '2026-12-14' });
  });
  throws('document with a missing name rejected', function () {
    app.addDoc(s, { bike_key: 'b1', type: 'Registration' });
  });
  throws('document with no bike key rejected', function () {
    app.addDoc(s, { name: 'Registration', type: 'Registration' });
  });
  throws('bad expiry date rejected', function () {
    app.addDoc(s, { bike_key: 'b1', name: 'Registration', type: 'Registration', expiry_date: '2026-02-30' });
  });
  throws('negative renewal cost rejected', function () {
    app.addDoc(s, { bike_key: 'b1', name: 'Registration', type: 'Registration', renewal_cost: -5 });
  });
  var d = app.addDoc(s, { bike_key: 'b1', name: '1995 Fat Boy — registration', type: 'Registration', expiry_date: '2026-12-14', renewal_cost: 20.50, notes: 'example' });
  check('add mints d1', d.id === 'd1');
  check('name is trimmed, cost kept', d.name === '1995 Fat Boy — registration' && d.renewal_cost === 20.5);
  var noExp = app.addDoc(s, { bike_key: 'b1', name: '1995 Fat Boy — title', type: 'Title' });
  check('expiry date is optional (title has none)', noExp.expiry_date === null);
  check('cost blank means unknown, not zero', noExp.renewal_cost === null);
  check('type defaults to Other when not given', app.addDoc(s, { bike_key: '', name: 'Receipt' }).type === 'Other');
  check('an unknown type falls back to Other', app.addDoc(s, { bike_key: '', name: 'Odd paper', type: 'Diploma' }).type === 'Other');
  var free = app.addDoc(s, { bike_key: '', name: 'Free renewal', type: 'Other', renewal_cost: 0 });
  check('a $0 cost is a price, not unknown', free.renewal_cost === 0);
})();

/* --- add / edit / delete / get --- */
(function () {
  var s = app.emptyStore();
  var a = app.addDoc(s, { bike_key: 'b1', name: 'Registration', type: 'Registration', expiry_date: '2026-12-14', renewal_cost: 20.50 });
  check('getDoc finds the document', app.getDoc(s, a.id) === a);
  check('getDoc returns null for an unknown id', app.getDoc(s, 'd99') === null);
  var edited = app.updateDoc(s, a.id, { renewal_cost: 25.00 });
  check('edit changes only the named field', edited.renewal_cost === 25 && edited.name === 'Registration' && edited.id === a.id);
  check('edit of an unknown id returns null', app.updateDoc(s, 'd99', { name: 'Nope' }) === null);
  check('delete of an unknown id returns false', app.deleteDoc(s, 'd99') === false);
  check('delete removes it', app.deleteDoc(s, a.id) === true && app.getDoc(s, a.id) === null);
})();

/* --- ids --- */
(function () {
  var s = app.emptyStore();
  app.addDoc(s, { bike_key: 'b1', name: 'One', type: 'Other' });
  app.addDoc(s, { bike_key: 'b1', name: 'Two', type: 'Other' });
  app.addDoc(s, { bike_key: 'b1', name: 'Three', type: 'Other' });
  check('ids mint in sequence', s.documents.map(function (d) { return d.id; }).join(',') === 'd1,d2,d3');
  app.deleteDoc(s, 'd3');
  check('delete the highest, the next mint does not reuse it', app.addDoc(s, { bike_key: 'b1', name: 'Four', type: 'Other' }).id === 'd4');
  app.deleteDoc(s, 'd1');
  check('delete the lowest, the counter still moves forward', app.addDoc(s, { bike_key: 'b1', name: 'Five', type: 'Other' }).id === 'd5');
})();

/* --- duplicate detection --- */
(function () {
  var s = app.emptyStore();
  app.addDoc(s, { bike_key: 'b1', name: 'Registration', type: 'Registration' });
  check('same bike + name + type is a duplicate', app.hasDoc(s, 'b1', 'registration', 'Registration') === true);
  check('a different bike is not a duplicate', app.hasDoc(s, 'b2', 'Registration', 'Registration') === false);
  check('a different type is not a duplicate', app.hasDoc(s, 'b1', 'Registration', 'Insurance') === false);
})();

/* --- search / filter / sort --- */
(function () {
  var s = app.emptyStore();
  app.addDoc(s, { bike_key: 'b1', name: '1995 Fat Boy — registration', type: 'Registration', expiry_date: '2026-12-14', renewal_cost: 20.50 });
  app.addDoc(s, { bike_key: 'b4', name: 'Second bike — insurance', type: 'Insurance', expiry_date: '2026-11-17', renewal_cost: 132.00, notes: 'ABC123 is the household car, not this one' });
  app.addDoc(s, { bike_key: 'b1', name: '1995 Fat Boy — title', type: 'Title' });
  app.addDoc(s, { bike_key: '', name: 'Household car — registration (ABC123)', type: 'Registration', expiry_date: '2027-01-10', notes: 'plate ABC123' });
  check('query matches name', app.filterDocs(s, { query: 'insurance' }, TODAY).length === 1);
  check('query matches notes', app.filterDocs(s, { query: 'ABC123' }, TODAY).length === 2);
  check('query is case-insensitive', app.filterDocs(s, { query: 'REGISTRATION' }, TODAY).length === 2);
  check('type filter is exact', app.filterDocs(s, { type: 'Title' }, TODAY).length === 1);
  check('bike filter covers one bike', app.filterDocs(s, { bike: 'b1' }, TODAY).length === 2);
  check('bike filter covers general-only', app.filterDocs(s, { bike: '' }, TODAY).length === 1);
  check('status filter covers overdue', app.filterDocs(s, { status: 'overdue' }, TODAY).length === 1);
  check('status filter covers no-expiry', app.filterDocs(s, { status: 'no-expiry' }, TODAY).length === 1);
  check('filters combine', app.filterDocs(s, { bike: 'b1', status: 'due-soon' }, TODAY).length === 1);
  var sorted = app.filterDocs(s, {}, TODAY).map(function (d) { return d.name; });
  check('sort is worst first: overdue, due-soon, current, no-expiry',
    sorted[0].indexOf('insurance') >= 0 &&
    sorted[1].indexOf('1995 Fat Boy') >= 0 &&
    sorted[2].indexOf('Household car') >= 0 &&
    sorted[3].indexOf('title') >= 0);
  check('typesInUse lists only types on file', app.typesInUse(s).join(',') === 'Registration,Insurance,Title');
})();

/* --- totals --- */
(function () {
  var s = app.emptyStore();
  app.addDoc(s, { bike_key: 'b1', name: 'Registration', type: 'Registration', expiry_date: '2026-12-14', renewal_cost: 20.50 });
  app.addDoc(s, { bike_key: 'b1', name: 'Insurance', type: 'Insurance', expiry_date: '2026-11-17', renewal_cost: 132.00 });
  app.addDoc(s, { bike_key: 'b1', name: 'Title', type: 'Title' });
  var st = app.docStats(s, 'b1', TODAY);
  check('stats count by status', st.total === 3 && st.overdue === 1 && st.dueSoon === 1 && st.current === 0 && st.noExpiry === 1);
  check('stats total the priced costs only', st.totalCost === 152.50 && st.priced === 2 && st.unpriced === 1);
  check('next renewal is the soonest upcoming', st.nextRenewal && st.nextRenewal.name === 'Registration');
  var empty = app.docStats(s, 'b2', TODAY);
  check('a bike with no documents is zero, not an error', empty.total === 0 && empty.nextRenewal === null);
  var all = app.allDocStats(s, TODAY);
  check('all-bikes stats match the per-bike ones here', all.total === 3 && all.overdue === 1 && all.totalCost === 152.50);
})();

/* --- import --- */
(function () {
  var s = app.emptyStore();
  app.addDoc(s, { bike_key: 'b1', name: 'Registration', type: 'Registration', expiry_date: '2026-12-14', renewal_cost: 20.50 });
  var good = app.validateImport(JSON.parse(JSON.stringify(s)));
  check('a good export validates', good.documents.length === 1 && good.documents[0].name === 'Registration');
  throws('garbage refuses', function () { app.validateImport('nope'); });
  throws('a non-array refuses', function () { app.validateImport({ documents: 'nope' }); });
  throws('a nameless document refuses', function () {
    app.validateImport({ documents: [{ bike_key: 'b1', type: 'Registration' }] });
  });
  throws('a bad date refuses', function () {
    app.validateImport({ documents: [{ bike_key: 'b1', name: 'X', type: 'Other', expiry_date: '2026-02-30' }] });
  });
  throws('a negative cost refuses', function () {
    app.validateImport({ documents: [{ bike_key: 'b1', name: 'X', type: 'Other', renewal_cost: -1 }] });
  });
  var foreign = app.validateImport({ documents: [{ bike_key: 'b9', name: 'Future bike paper', type: 'Other' }] });
  check('a document pointing at an unknown bike still imports', foreign.documents.length === 1);
  check('import re-mints ids in sequence', foreign.documents[0].id === 'd1');
})();

/* --- sample store --- */
(function () {
  var s = app.sampleStore();
  check('sample has 6 documents', s.documents.length === 6);
  var st = app.allDocStats(s, app.todayISO());
  check('sample is 1 overdue / 1 due soon / 3 current / 1 no expiry',
    st.overdue === 1 && st.dueSoon === 1 && st.current === 3 && st.noExpiry === 1);
  check('sample totals $173.00 across 3 priced, 3 unpriced',
    st.totalCost === 173 && st.priced === 3 && st.unpriced === 3);
  check('sample has exactly one general document',
    s.documents.filter(function (d) { return d.bike_key === ''; }).length === 1);
  check('sample has exactly one document with no expiry date',
    s.documents.filter(function (d) { return !d.expiry_date; }).length === 1);
  var b1 = app.docStats(s, 'b1', app.todayISO());
  check('sample demo bike is 5 documents, $173.00, 1 overdue', b1.total === 5 && b1.totalCost === 173 && b1.overdue === 1);
  check('sample documents are demo-bike or general only',
    s.documents.every(function (x) { return x.bike_key === 'b1' || x.bike_key === ''; }));
})();

/* --- export --- */
(function () {
  var s = app.sampleStore();
  var t = app.todayISO();
  var ex = app.bikeDocsExport(s, 'b1', t);
  check('per-bike JSON carries stats + documents', ex.stats.total === 5 && ex.documents.length === 5);
  check('per-bike JSON marks statuses', ex.documents.some(function (d) { return d.status === 'due-soon'; }));
  var text = app.bikeDocsText(s, 'b1', '1995 Fat Boy', t);
  check('text export names the bike', text.indexOf('1995 Fat Boy') >= 0);
  check('text export shows the summary line', text.indexOf('5 documents') >= 0);
  check('text export states the no-invention rule', text.indexOf('nothing invented') >= 0);
  check('text export states the status rule', text.indexOf('within 30 days') >= 0);
  var allText = app.bikeDocsText(s, 'all', 'All bikes', t, function (k) { return k || 'General'; });
  check('all-bikes text export covers every document', (allText.match(/^- /gm) || []).length === 6);
  check('filenames slug the bike name', app.exportFilename('1995 Fat Boy', 'json') === 'documents-1995-fat-boy.json');
})();

/* --- bike-profile-first: ONE demo Fat Boy, removable, no other
 * demo profiles; picker is data-driven off the roster --- */
(function () {
  var mem = memAdapter();
  var prof = app.BikeProfile.create(mem);
  var list = prof.listBikes();
  check('roster seeds exactly one bike: the demo Fat Boy', list.length === 1 &&
    list[0].key === 'b1' && list[0].name === '1995 Harley-Davidson Fat Boy (demo)');
  check('demo is labelled demo and carries generic cited carb baseline',
    /\(demo\)$/.test(list[0].name) && list[0].carb === 'Keihin CV40' &&
    list[0].carbFacts.mainJet === '170' && list[0].carbFacts.pilotJet === '42');
  check('unknown roster key returns null, never a wrong bike',
    prof.getBike('b99') === null);
  var key = prof.addBike({ name: '2020 Test Bike', year: 2020, model: 'Test' });
  check('adding a bike mints b4 (b2/b3 stay spent), never reuses', key === 'b4');
  check('demo is removable', prof.removeBike('b1') === true &&
    prof.listBikes().length === 1 && prof.getBike('b1') === null);
  var prof2 = app.BikeProfile.create(mem);
  check('removed demo does not reseed on reload', prof2.listBikes().length === 1 &&
    prof2.getBike('b1') === null);
  var fs = require('fs');
  var html = fs.readFileSync(__dirname + '/index.html', 'utf8');
  var js = fs.readFileSync(__dirname + '/app.js', 'utf8');
  check('first screen starts with the bike picker + browse-all path',
    html.indexOf('id="bike-picker"') >= 0 && html.indexOf('Start with your bike') >= 0 &&
    js.indexOf('All bikes — browse everything') >= 0 &&
    js.indexOf('SELECTED_BIKE_KEY') >= 0);
  check('no other demo profiles in app or page copy',
    !/Softail|Knucklehead|Challenger/.test(html) && !/Softail|Knucklehead|Challenger/.test(js));
})();


/* --- sweep regressions: per-bike export round-trip, corrupt-store
 * quarantine, monotonic ids, SW cache scope --- */
(function () {
  var sample = app.sampleStore();
  var exp = app.bikeDocsExport(sample, 'b1');
  var restored = app.validateImport(JSON.parse(JSON.stringify(exp)));
  check('per-bike export re-imports with bike_key on every item',
    restored.documents.length === exp.documents.length && restored.documents.length > 0 &&
    restored.documents.every(function (x) { return x.bike_key === 'b1'; }));
  var gexp = app.bikeDocsExport(sample, '');
  check('general export carries bike_key "" (never "general")',
    gexp.documents.length > 0 &&
    gexp.documents.every(function (x) { return x.bike_key === ''; }));
  restored = app.validateImport(JSON.parse(JSON.stringify(gexp)));
  check('general export re-imports into the General view',
    app.filterDocs(restored, { bike: '' }).length === 1 &&
    restored.documents.every(function (x) { return x.bike_key === ''; }));
  var mem = memAdapter();
  mem.setItem(app.STORAGE_KEY, '{corrupt');
  var loaded = app.loadStoreFrom(mem);
  check('corrupt store is quarantined, not silently wiped',
    !!loaded.error && loaded.corruptKey === app.STORAGE_KEY + '.corrupt' &&
    mem.getItem(loaded.corruptKey) === '{corrupt' && loaded.store.documents.length === 0);
  mem.setItem(app.STORAGE_KEY, JSON.stringify(loaded.store));
  check('the next save does not destroy the quarantine',
    mem.getItem(app.STORAGE_KEY + '.corrupt') === '{corrupt');
  mem.setItem(app.STORAGE_KEY, JSON.stringify({ documents: [{ bike_key: 'b1', type: 'Other' }] }));
  var loaded2 = app.loadStoreFrom(mem);
  check('a second, different corrupt value quarantines under a timestamp suffix',
    !!loaded2.error && loaded2.corruptKey.indexOf(app.STORAGE_KEY + '.corrupt.') === 0 &&
    mem.getItem(app.STORAGE_KEY + '.corrupt') === '{corrupt' &&
    mem.getItem(loaded2.corruptKey) === JSON.stringify({ documents: [{ bike_key: 'b1', type: 'Other' }] }));
  var s2 = app.sampleStore();
  app.deleteDoc(s2, 'd6');
  var backup = app.validateImport(JSON.parse(JSON.stringify(s2)));
  check('id counter survives a backup round-trip (no reuse after delete)',
    backup.next_id === 7 && app.nextDocId(backup) === 'd7');
  var sw = require('fs').readFileSync(__dirname + '/sw.js', 'utf8');
  check('service worker deletes only its own cache prefix (v14)',
    sw.indexOf("CACHE_PREFIX + 'v14'") >= 0 &&
    sw.indexOf('k.indexOf(CACHE_PREFIX) === 0 && k !== CACHE') >= 0);
  check('LICENSE, NOTICE.md, and non-affiliation disclaimer ship',
    require('fs').readFileSync(__dirname + '/LICENSE', 'utf8').indexOf('MIT License') === 0 &&
    require('fs').readFileSync(__dirname + '/NOTICE.md', 'utf8').indexOf('SIL Open Font License 1.1') >= 0 &&
    require('fs').readFileSync(__dirname + '/index.html', 'utf8')
      .indexOf('Not affiliated with or endorsed by Harley-Davidson') >= 0);
  check('styles.css embeds self-hosted fonts (precached with shell)',
    (require('fs').readFileSync(__dirname + '/styles.css', 'utf8')
      .match(/data:font\/woff2;base64,/g) || []).length === 2 &&
    sw.indexOf("'./styles.css'") >= 0);
  check('no Google Fonts request (self-hosted)',
    require('fs').readFileSync(__dirname + '/index.html', 'utf8')
      .indexOf('fonts.googleapis.com') < 0 &&
    require('fs').readFileSync(__dirname + '/index.html', 'utf8')
      .indexOf('fonts.gstatic.com') < 0);
})();

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
