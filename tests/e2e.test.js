/* global test, assert */
// End-to-end tests: drive the real app (../index.html?ns=e2e) inside an iframe.
// The "e2e" namespace keeps this data apart from the real board on the same origin.
var NS = 'e2e';
var KEY = 'qlcv:v1:' + NS;
var frame = document.getElementById('app');
var W, D;
var appErrors = []; // uncaught errors and CSP violations seen inside the app

var pad = function (n) { return (n < 10 ? '0' : '') + n; };
var dayKey = function (offset) {
  var d = new Date();
  d.setDate(d.getDate() + offset);
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
};
var sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
async function waitFor(fn, what, timeout) {
  var t0 = Date.now();
  for (;;) {
    try { var v = fn(); if (v) return v; } catch (e) { /* keep waiting */ }
    if (Date.now() - t0 > (timeout || 4000)) throw new Error('timed out waiting for ' + what);
    await sleep(20);
  }
}

var seq = 0;
var T = function (o) {
  seq++;
  return Object.assign({
    id: 't' + seq, title: 'Việc ' + seq, notes: '', status: 'todo', priority: 0, due: null, tags: [],
    checklist: [], order: seq, createdAt: 1, updatedAt: 1, completedAt: null
  }, o);
};
function seed(tasks, prefs) {
  localStorage.setItem(KEY, JSON.stringify({
    version: 1,
    tasks: tasks,
    prefs: Object.assign({ view: 'board', sort: 'manual', theme: 'light', lastExport: null }, prefs || {})
  }));
}
function reset() {
  Object.keys(localStorage).forEach(function (k) { if (k.indexOf(KEY) === 0) localStorage.removeItem(k); });
}
function stored() { return JSON.parse(localStorage.getItem(KEY) || '{"tasks":[],"prefs":{}}'); }

async function open() {
  await new Promise(function (resolve) {
    frame.onload = resolve;
    frame.src = '../index.html?ns=' + NS + '&r=' + Math.random();
  });
  W = frame.contentWindow;
  D = frame.contentDocument;
  W.addEventListener('error', function (e) { appErrors.push('error: ' + e.message); });
  W.addEventListener('unhandledrejection', function (e) { appErrors.push('rejection: ' + (e.reason && e.reason.message || e.reason)); });
  D.addEventListener('securitypolicyviolation', function (e) { appErrors.push('CSP: ' + e.violatedDirective + ' ' + e.blockedURI); });
  await waitFor(function () { return D.body && D.body.classList.contains('ready'); }, 'app ready');
}
var $ = function (sel) { return D.querySelector(sel); };
var $$ = function (sel) { return Array.prototype.slice.call(D.querySelectorAll(sel)); };
var cardsIn = function (status) { return $$('.column[data-status="' + status + '"] .card'); };
var titles = function (cards) { return cards.map(function (c) { return c.querySelector('.card-title').textContent; }); };
function typeInto(el, value) {
  el.value = value;
  el.dispatchEvent(new W.Event('input', { bubbles: true }));
}
function quickAdd(text) {
  typeInto($('#quick-input'), text);
  $('#quick-add').requestSubmit();
}
function key(el, k) {
  el.dispatchEvent(new W.KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
}
function drag(dt) {
  return function (el, type, init) {
    el.dispatchEvent(new W.DragEvent(type, Object.assign({ bubbles: true, cancelable: true, dataTransfer: dt }, init || {})));
  };
}
function pickFile(text) {
  var input = $('#import-file');
  var dt = new W.DataTransfer();
  dt.items.add(new W.File([text], 'backup.json', { type: 'application/json' }));
  input.files = dt.files;
  input.dispatchEvent(new W.Event('change', { bubbles: true }));
}

// ---------- first run & quick add ----------
test('first run shows the onboarding panel instead of an empty board', async function () {
  reset();
  await open();
  assert.ok(!$('#empty').hidden, 'onboarding visible');
  assert.ok($('#board').hidden, 'board hidden');
});

test('quick add turns "@mai !cao #dự-án" into a card in Cần làm', async function () {
  reset();
  await open();
  quickAdd('Gửi báo cáo @mai !cao #dự-án');
  var cards = cardsIn('todo');
  assert.deepEqual(titles(cards), ['Gửi báo cáo']);
  var due = cards[0].querySelector('.chip-due');
  assert.equal(due.textContent.trim(), 'Ngày mai');
  assert.ok(due.classList.contains('due-tomorrow'), 'due chip state');
  assert.deepEqual($$('.column[data-status="todo"] .chip-tag').map(function (c) { return c.textContent.trim(); }), ['#dự-án']);
  assert.ok(cards[0].classList.contains('prio-3'), 'high priority class');
  assert.equal($('#quick-input').value, '');
  assert.ok($('#empty').hidden, 'onboarding gone');
  assert.ok(!$('#board').hidden, 'board shown');
  var saved = stored().tasks;
  assert.equal(saved.length, 1);
  assert.equal(saved[0].due, dayKey(1));
  assert.equal(saved[0].priority, 3);
});

test('quick add previews what it understood while typing', async function () {
  reset();
  await open();
  typeInto($('#quick-input'), 'Họp @hn !cao #nhóm');
  var text = $('#quick-preview').textContent;
  assert.ok(text.indexOf('Hôm nay') >= 0, text);
  assert.ok(text.indexOf('#nhóm') >= 0, text);
  assert.ok(/cao/i.test(text), text);
});

test('quick add refuses a task without a title', async function () {
  reset();
  await open();
  quickAdd('#chỉ-có-nhãn');
  assert.equal(stored().tasks.length, 0);
  assert.equal($('#quick-input').getAttribute('aria-invalid'), 'true');
});

test('a task added while "Hôm nay" is active is due today', async function () {
  seed([T({ id: 'x', title: 'Có sẵn', due: dayKey(0) })]);
  await open();
  $('.filter-chip[data-filter="today"]').click();
  quickAdd('Việc gấp');
  var added = stored().tasks.filter(function (t) { return t.title === 'Việc gấp'; })[0];
  assert.equal(added.due, dayKey(0));
  assert.ok(titles($$('.card')).indexOf('Việc gấp') >= 0, 'visible under the filter');
});

// ---------- moving cards ----------
test('ticking the checkbox moves a card to Xong', async function () {
  seed([T({ id: 'a', title: 'Viết email' })]);
  await open();
  $('.card[data-id="a"] .card-check').click();
  assert.deepEqual(titles(cardsIn('done')), ['Viết email']);
  assert.ok($('.card[data-id="a"]').classList.contains('is-done'));
  var s = stored().tasks[0];
  assert.equal(s.status, 'done');
  assert.ok(typeof s.completedAt === 'number' && s.completedAt > 0, 'completedAt stamped');
});

test('the start button moves a card to Đang làm and pause moves it back', async function () {
  seed([T({ id: 'a', title: 'Thiết kế' })]);
  await open();
  $('.card[data-id="a"] [data-act="start"]').click();
  assert.deepEqual(titles(cardsIn('doing')), ['Thiết kế']);
  $('.card[data-id="a"] [data-act="pause"]').click();
  assert.deepEqual(titles(cardsIn('todo')), ['Thiết kế']);
});

test('dragging a card onto Đang làm changes its status', async function () {
  seed([T({ id: 'a', title: 'Kéo tôi' })]);
  await open();
  var fire = drag(new W.DataTransfer());
  var card = $('.card[data-id="a"]');
  var zone = $('.cards[data-status="doing"]');
  fire(card, 'dragstart');
  fire(zone, 'dragover', { clientY: 5000 });
  fire(zone, 'drop', { clientY: 5000 });
  fire(card, 'dragend');
  assert.deepEqual(titles(cardsIn('doing')), ['Kéo tôi']);
  assert.equal(stored().tasks[0].status, 'doing');
});

test('dragging reorders cards inside a column', async function () {
  seed([T({ id: 'a', title: 'A', order: 0 }), T({ id: 'b', title: 'B', order: 1 }), T({ id: 'c', title: 'C', order: 2 })]);
  await open();
  var fire = drag(new W.DataTransfer());
  var zone = $('.cards[data-status="todo"]');
  var top = $('.card[data-id="a"]').getBoundingClientRect().top + 2;
  fire($('.card[data-id="c"]'), 'dragstart');
  fire(zone, 'dragover', { clientY: top });
  fire(zone, 'drop', { clientY: top });
  assert.deepEqual(titles(cardsIn('todo')), ['C', 'A', 'B']);
});

// ---------- editor ----------
test('the editor saves title, priority, due date, tags and checklist', async function () {
  seed([T({ id: 'a', title: 'Báo cáo' })]);
  await open();
  $('.card[data-id="a"] .card-title').click();
  var dlg = $('#task-dialog');
  assert.ok(dlg.open, 'dialog open');
  assert.equal($('#f-title').value, 'Báo cáo');
  typeInto($('#f-title'), 'Báo cáo tháng 12');
  $('input[name="priority"][value="1"]').click();
  $('[data-due="tomorrow"]').click();
  typeInto($('#f-tags'), 'tài-chính, #Q4');
  typeInto($('#f-check-new'), 'Lấy số liệu');
  key($('#f-check-new'), 'Enter');
  assert.equal($$('#f-checklist li').length, 1, 'checklist item added');
  $('#task-form').requestSubmit();
  assert.ok(!dlg.open, 'dialog closed');
  var card = $('.card[data-id="a"]');
  assert.equal(card.querySelector('.card-title').textContent, 'Báo cáo tháng 12');
  assert.equal(card.querySelector('.chip-check').textContent.trim(), '0/1');
  var s = stored().tasks[0];
  assert.equal(s.priority, 1);
  assert.equal(s.due, dayKey(1));
  assert.deepEqual(s.tags, ['tài-chính', 'q4']);
  assert.equal(s.checklist.length, 1);
  assert.equal(s.checklist[0].text, 'Lấy số liệu');
});

test('changing status in the editor moves the card', async function () {
  seed([T({ id: 'a', title: 'Đổi cột' })]);
  await open();
  $('.card[data-id="a"]').click();
  $('input[name="status"][value="done"]').click();
  $('#task-form').requestSubmit();
  assert.deepEqual(titles(cardsIn('done')), ['Đổi cột']);
  assert.ok(stored().tasks[0].completedAt > 0, 'completedAt stamped');
});

test('cancelling the editor keeps the task unchanged', async function () {
  seed([T({ id: 'a', title: 'Giữ nguyên' })]);
  await open();
  $('.card[data-id="a"]').click();
  typeInto($('#f-title'), 'Đổi tên');
  $('#f-cancel').click();
  assert.ok(!$('#task-dialog').open, 'dialog closed');
  assert.equal($('.card[data-id="a"] .card-title').textContent, 'Giữ nguyên');
  assert.equal(stored().tasks[0].title, 'Giữ nguyên');
});

test('deleting from the editor can be undone from the toast', async function () {
  seed([T({ id: 'a', title: 'Xóa thử' }), T({ id: 'b', title: 'Ở lại' })]);
  await open();
  $('.card[data-id="a"]').click();
  $('#f-delete').click();
  assert.ok(!$('.card[data-id="a"]'), 'card removed');
  assert.equal(stored().tasks.length, 1);
  assert.ok(!$('#toast').hidden, 'toast shown');
  $('#toast .toast-undo').click();
  assert.ok($('.card[data-id="a"]'), 'card restored');
  assert.equal(stored().tasks.length, 2);
});

// ---------- finding things ----------
test('search matches without accents', async function () {
  seed([T({ id: 'a', title: 'Gửi báo cáo' }), T({ id: 'b', title: 'Mua sữa' })]);
  await open();
  typeInto($('#search'), 'bao cao');
  assert.deepEqual(titles($$('.card')), ['Gửi báo cáo']);
  typeInto($('#search'), '');
  assert.equal($$('.card').length, 2);
});

test('the overdue filter shows only late tasks', async function () {
  seed([T({ title: 'Trễ', due: dayKey(-2) }), T({ title: 'Hôm nay', due: dayKey(0) }), T({ title: 'Không hạn' })]);
  await open();
  $('.filter-chip[data-filter="overdue"]').click();
  assert.deepEqual(titles($$('.card')), ['Trễ']);
  assert.equal($('.filter-chip[data-filter="overdue"]').getAttribute('aria-pressed'), 'true');
  $('.filter-chip[data-filter="all"]').click();
  assert.equal($$('.card').length, 3);
});

test('clicking a tag chip filters by that tag', async function () {
  seed([T({ title: 'A', tags: ['nhà'] }), T({ title: 'B', tags: ['công-ty'] })]);
  await open();
  $('.tag-chip[data-tag="nhà"]').click();
  assert.deepEqual(titles($$('.card')), ['A']);
  $('.tag-chip[data-tag="nhà"]').click();
  assert.equal($$('.card').length, 2, 'second click clears the tag filter');
});

test('filter counts and today progress reflect the tasks', async function () {
  seed([
    T({ due: dayKey(-1) }), T({ due: dayKey(0) }), T({ status: 'doing' }), T({ due: dayKey(3) }),
    T({ status: 'done', completedAt: Date.now() })
  ]);
  await open();
  assert.equal($('.filter-chip[data-filter="overdue"] .count').textContent, '1');
  assert.equal($('.filter-chip[data-filter="today"] .count').textContent, '3');
  assert.equal($('#stats .today-done').textContent, '1/4');
});

test('the list view groups tasks by due date', async function () {
  seed([
    T({ title: 'Trễ', due: dayKey(-1) }), T({ title: 'Nay', due: dayKey(0) }), T({ title: 'Mai', due: dayKey(1) }),
    T({ title: 'Tự do' }), T({ title: 'Xong rồi', status: 'done', completedAt: Date.now() })
  ]);
  await open();
  $('#view-list').click();
  assert.ok(!$('#list').hidden && $('#board').hidden, 'list shown, board hidden');
  assert.deepEqual($$('#list .group-title').map(function (e) { return e.textContent.trim(); }),
    ['Quá hạn', 'Hôm nay', 'Ngày mai', 'Không có hạn', 'Đã xong']);
  assert.equal($('#view-list').getAttribute('aria-pressed'), 'true');
});

test('the view choice and the tasks survive a reload', async function () {
  seed([T({ id: 'a', title: 'Bền vững' })]);
  await open();
  $('#view-list').click();
  await open();
  assert.ok(!$('#list').hidden, 'still the list view');
  assert.ok($('.card[data-id="a"]'), 'task still there');
});

// ---------- backup ----------
test('export downloads a JSON backup with every task', async function () {
  seed([T({ id: 'a', title: 'A' }), T({ id: 'b', title: 'B', status: 'done', completedAt: 5 })]);
  await open();
  var blob = null;
  W.URL.createObjectURL = function (b) { blob = b; return 'blob:test'; };
  W.URL.revokeObjectURL = function () {};
  W.HTMLAnchorElement.prototype.click = function () { this.setAttribute('data-clicked', '1'); };
  $('#menu-btn').click();
  $('#menu [data-action="export"]').click();
  assert.ok(blob, 'a file was produced');
  var data = JSON.parse(await blob.text());
  assert.deepEqual(data.tasks.map(function (t) { return t.id; }), ['a', 'b']);
  assert.equal(typeof stored().prefs.lastExport, 'number', 'last export remembered');
});

test('import merges a backup file into the board', async function () {
  seed([T({ id: 'a', title: 'Cũ', updatedAt: 10 })]);
  await open();
  pickFile(JSON.stringify({ tasks: [{ id: 'a', title: 'Mới hơn', updatedAt: 20 }, { id: 'z', title: 'Thêm mới', updatedAt: 1 }] }));
  await waitFor(function () { return stored().tasks.length === 2; }, 'import saved');
  var byId = {};
  stored().tasks.forEach(function (t) { byId[t.id] = t.title; });
  assert.deepEqual(byId, { a: 'Mới hơn', z: 'Thêm mới' });
  assert.ok($('.card[data-id="z"]'), 'imported card shown');
});

test('a broken backup file is reported and changes nothing', async function () {
  seed([T({ id: 'a', title: 'An toàn' })]);
  await open();
  pickFile('{oops');
  await waitFor(function () { return !$('#toast').hidden; }, 'error toast');
  assert.ok($('#toast').textContent.indexOf('JSON') >= 0, $('#toast').textContent);
  assert.equal(stored().tasks.length, 1);
});

test('"Dọn" removes finished tasks and can be undone', async function () {
  seed([T({ id: 'a', title: 'Còn' }), T({ id: 'b', status: 'done', completedAt: 5 }), T({ id: 'c', status: 'done', completedAt: 6 })]);
  await open();
  $('.column[data-status="done"] [data-action="clear-done"]').click();
  assert.equal(cardsIn('done').length, 0);
  assert.deepEqual(stored().tasks.map(function (t) { return t.id; }), ['a']);
  $('#toast .toast-undo').click();
  assert.equal(cardsIn('done').length, 2);
  assert.equal(stored().tasks.length, 3);
});

// ---------- keyboard, theme, safety ----------
test('keyboard: n focuses quick add, / focuses search, Enter opens a focused card', async function () {
  seed([T({ id: 'a', title: 'Phím tắt' })]);
  await open();
  key(D.body, 'n');
  assert.equal(D.activeElement.id, 'quick-input');
  D.activeElement.blur();
  key(D.body, '/');
  assert.equal(D.activeElement.id, 'search');
  D.activeElement.blur();
  var card = $('.card[data-id="a"]');
  card.focus();
  key(card, 'Enter');
  assert.ok($('#task-dialog').open, 'editor open');
});

test('keyboard: x on a focused card completes it and keeps focus on it', async function () {
  seed([T({ id: 'a', title: 'Xong bằng phím' })]);
  await open();
  var card = $('.card[data-id="a"]');
  card.focus();
  key(card, 'x');
  assert.equal(stored().tasks[0].status, 'done');
  assert.equal(D.activeElement.getAttribute('data-id'), 'a');
});

test('the theme toggle switches between light and dark and remembers it', async function () {
  seed([T({ title: 'A' })], { theme: 'light' });
  await open();
  assert.equal(D.documentElement.getAttribute('data-theme'), 'light');
  $('#theme-toggle').click();
  assert.equal(D.documentElement.getAttribute('data-theme'), 'dark');
  assert.equal(stored().prefs.theme, 'dark');
});

test('task titles are shown as text, never run as HTML', async function () {
  reset();
  await open();
  quickAdd('<img src=x onerror="window.__xss=1"> nguy hiểm');
  var card = $$('.card')[0];
  assert.equal(card.querySelector('.card-title').textContent, '<img src=x onerror="window.__xss=1"> nguy hiểm');
  assert.ok(!card.querySelector('img'), 'no img element');
  await sleep(50);
  assert.ok(!W.__xss, 'no script ran');
});

test('corrupt saved data is kept aside and the app still starts', async function () {
  reset();
  localStorage.setItem(KEY, '{broken');
  await open();
  var backups = Object.keys(localStorage).filter(function (k) { return k.indexOf(KEY + ':corrupt-') === 0; });
  assert.equal(backups.length, 1);
  assert.equal(localStorage.getItem(backups[0]), '{broken');
  assert.ok(!$('#toast').hidden, 'user is told');
  reset();
});

test('the app raised no uncaught errors or CSP violations during the run', function () {
  assert.deepEqual(appErrors, []);
});
