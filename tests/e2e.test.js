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
// The previous test may have left an editor open; as its page unloads it would save that as a draft,
// over the data the next test seeds. Close it first.
function retireOldApp() {
  var cancel = D && D.querySelector && D.querySelector('dialog[open] #f-cancel');
  if (cancel) cancel.click();
}
function seed(tasks, prefs) {
  retireOldApp();
  localStorage.setItem(KEY, JSON.stringify({
    version: 1,
    tasks: tasks,
    prefs: Object.assign({ view: 'board', sort: 'manual', theme: 'light', lastExport: null }, prefs || {})
  }));
}
function reset() {
  retireOldApp();
  Object.keys(localStorage).forEach(function (k) { if (k.indexOf(KEY) === 0) localStorage.removeItem(k); });
}
function stored() { return JSON.parse(localStorage.getItem(KEY) || '{"tasks":[],"prefs":{}}'); }

async function open(ns) {
  await new Promise(function (resolve, reject) {
    var late = setTimeout(function () { reject(new Error('the app page did not load within 15 s')); }, 15000);
    frame.onload = function () { clearTimeout(late); resolve(); };
    frame.src = '../index.html?ns=' + encodeURIComponent(ns || NS) + '&r=' + Math.random();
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
function keyWith(el, k, mods) {
  el.dispatchEvent(new W.KeyboardEvent('keydown', Object.assign({ key: k, bubbles: true, cancelable: true }, mods)));
}
var toastShown = function () { return $('#toast').classList.contains('show'); };
var focusedId = function () { return D.activeElement && D.activeElement.getAttribute('data-id'); };
function drag(dt) {
  return function (el, type, init) {
    el.dispatchEvent(new W.DragEvent(type, Object.assign({ bubbles: true, cancelable: true, dataTransfer: dt }, init || {})));
  };
}
/** Another tab writes the board: the app sees a real "storage" event, as it would from a second tab. */
function fromOtherTab(change) {
  var data = stored();
  change(data.tasks);
  localStorage.setItem(KEY, JSON.stringify(data));
}
/** The app goes to the background (another app, tab or the home screen) and comes back. */
function hide(hidden) {
  Object.defineProperty(D, 'hidden', { value: hidden, configurable: true });
  Object.defineProperty(D, 'visibilityState', { value: hidden ? 'hidden' : 'visible', configurable: true });
  D.dispatchEvent(new W.Event('visibilitychange'));
}
var task = function (id) { return stored().tasks.filter(function (t) { return t.id === id; })[0]; };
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
  assert.ok($('#empty [data-action="import"]'), 'a way to bring in a backup');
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

test('the quick add preview also shows what the active filters will add', async function () {
  seed([T({ id: 'x', title: 'Có sẵn', due: dayKey(0), tags: ['nhà'] })]);
  await open();
  $('.filter-chip[data-filter="today"]').click();
  $('.tag-chip[data-tag="nhà"]').click();
  typeInto($('#quick-input'), 'Mua sữa');
  var text = $('#quick-preview').textContent;
  assert.ok(text.indexOf('Hôm nay') >= 0, text);
  assert.ok(text.indexOf('#nhà') >= 0, text);
  assert.ok(text.indexOf('bộ lọc') >= 0, text);
});

test('the preview is not rewritten while what it says stays the same', async function () {
  reset();
  await open();
  typeInto($('#quick-input'), 'Mua');
  var first = $('#quick-preview').firstChild;
  typeInto($('#quick-input'), 'Mua sữa');
  assert.ok($('#quick-preview').firstChild === first, 'same node, nothing to re-announce');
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

test('with an automatic sort, dragging inside a column leaves the manual order alone', async function () {
  seed([T({ id: 'a', title: 'A', order: 0, priority: 1 }), T({ id: 'b', title: 'B', order: 1, priority: 3 }),
    T({ id: 'c', title: 'C', order: 2, priority: 2 })], { sort: 'priority' });
  await open();
  assert.deepEqual(titles(cardsIn('todo')), ['B', 'C', 'A']);
  var fire = drag(new W.DataTransfer());
  var zone = $('.cards[data-status="todo"]');
  var top = $('.card[data-id="b"]').getBoundingClientRect().top + 2;
  fire($('.card[data-id="c"]'), 'dragstart');
  fire(zone, 'dragover', { clientY: top });
  fire(zone, 'drop', { clientY: top });
  var orders = {};
  stored().tasks.forEach(function (t) { orders[t.id] = t.order; });
  assert.deepEqual(orders, { a: 0, b: 1, c: 2 });
  assert.ok(toastShown() && $('#toast').textContent.indexOf('Thủ công') >= 0, $('#toast').textContent);
});

test('with an automatic sort, a card dropped on another column lands on top of it', async function () {
  seed([T({ id: 'a', title: 'A', status: 'doing', order: 0, priority: 1 }), T({ id: 'b', title: 'B', status: 'doing', order: 1, priority: 1 }),
    T({ id: 'c', title: 'C', order: 0, priority: 1 })], { sort: 'priority' });
  await open();
  var fire = drag(new W.DataTransfer());
  var zone = $('.cards[data-status="doing"]');
  fire($('.card[data-id="c"]'), 'dragstart');
  fire(zone, 'dragover', { clientY: 5000 }); // below the last card
  fire(zone, 'drop', { clientY: 5000 });
  var doing = stored().tasks.filter(function (t) { return t.status === 'doing'; })
    .sort(function (x, y) { return x.order - y.order; }).map(function (t) { return t.id; });
  assert.deepEqual(doing, ['c', 'a', 'b']);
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
  assert.ok(toastShown(), 'toast shown');
  $('#toast .toast-undo').click();
  assert.ok($('.card[data-id="a"]'), 'card restored');
  assert.equal(stored().tasks.length, 2);
});

test('closing the editor with ✕, Esc or a click outside keeps the changes', async function () {
  seed([T({ id: 'a', title: 'Ghi chú' })]);
  await open();
  var dlg = $('#task-dialog');
  $('.card[data-id="a"]').click();
  typeInto($('#f-notes'), 'một');
  dlg.querySelector('[data-close]').click();
  await waitFor(function () { return stored().tasks[0].notes === 'một'; }, 'saved after ✕');
  $('.card[data-id="a"]').click();
  typeInto($('#f-notes'), 'hai');
  dlg.requestClose(); // what Esc and the Android back gesture do: "cancel", then "close"
  await waitFor(function () { return stored().tasks[0].notes === 'hai'; }, 'saved after Esc');
  $('.card[data-id="a"]').click();
  typeInto($('#f-notes'), 'ba');
  dlg.dispatchEvent(new W.PointerEvent('pointerdown', { bubbles: true }));
  dlg.click();
  await waitFor(function () { return stored().tasks[0].notes === 'ba'; }, 'saved after a click outside');
  assert.ok(!dlg.open, 'dialog closed');
  assert.ok(toastShown() && $('#toast').textContent.indexOf('Đã lưu') >= 0, $('#toast').textContent);
});

test('closing the editor with an empty title keeps the old title and the other changes', async function () {
  seed([T({ id: 'a', title: 'Tên cũ' })]);
  await open();
  $('.card[data-id="a"]').click();
  typeInto($('#f-title'), '   ');
  typeInto($('#f-notes'), 'vẫn giữ');
  $('#task-dialog').requestClose();
  await waitFor(function () { return stored().tasks[0].notes === 'vẫn giữ'; }, 'notes saved');
  assert.equal(stored().tasks[0].title, 'Tên cũ');
});

test('changes kept on close can be undone from the toast', async function () {
  seed([T({ id: 'a', title: 'Gốc' })]);
  await open();
  $('.card[data-id="a"]').click();
  typeInto($('#f-title'), 'Đã sửa');
  $('#task-dialog [data-close]').click();
  await waitFor(function () { return stored().tasks[0].title === 'Đã sửa'; }, 'saved');
  $('#toast .toast-undo').click();
  assert.equal(stored().tasks[0].title, 'Gốc');
  assert.equal($('.card[data-id="a"] .card-title').textContent, 'Gốc');
});

test('opening and closing the editor without changes saves nothing', async function () {
  seed([T({ id: 'a', title: 'Y nguyên', updatedAt: 5, tags: ['x'], due: dayKey(2),
    checklist: [{ id: 'c1', text: 'Bước 1', done: true }] })]);
  await open();
  $('.card[data-id="a"]').click();
  $('#task-dialog [data-close]').click();
  await sleep(60);
  $('.card[data-id="a"]').click();
  $('#task-form').requestSubmit();
  await sleep(60);
  assert.equal(stored().tasks[0].updatedAt, 5, 'not touched');
  assert.ok(!toastShown(), 'no toast');
});

test('Esc saves at once, without waiting for the dialog\'s later close event', async function () {
  seed([T({ id: 'a', title: 'A' })]);
  await open();
  $('.card[data-id="a"]').click();
  typeInto($('#f-notes'), 'ngay');
  $('#task-dialog').requestClose(); // "cancel" now; Chrome sends "close" only on a later frame
  assert.equal(stored().tasks[0].notes, 'ngay');
});

test('a late close event from an earlier editor leaves the editor open now alone', async function () {
  seed([T({ id: 'a', title: 'A' }), T({ id: 'b', title: 'B' })]);
  await open();
  var dlg = $('#task-dialog');
  $('.card[data-id="a"]').click();
  typeInto($('#f-notes'), 'bỏ đi');
  $('#f-cancel').click();
  $('.card[data-id="b"]').click();
  typeInto($('#f-notes'), 'đang gõ');
  dlg.dispatchEvent(new W.Event('close')); // the first editor's close event, arriving late
  assert.ok(dlg.open, 'still open');
  assert.equal(task('a').notes, '', 'the discarded edit stays discarded');
  assert.equal(task('b').notes, '', 'nothing saved yet for the open editor');
});

test('closing an editor that only looked keeps what another tab changed meanwhile', async function () {
  seed([T({ id: 'a', title: 'A', updatedAt: 5, checklist: [{ id: 'c1', text: 'Bước', done: false }] })]);
  await open();
  $('.card[data-id="a"]').click();
  fromOtherTab(function (tasks) {
    Object.assign(tasks[0], { status: 'done', completedAt: 50, updatedAt: 50 });
    tasks[0].checklist[0].done = true;
  });
  await waitFor(function () { return cardsIn('done').length === 1; }, 'the other tab\'s change on screen');
  $('#task-dialog').requestClose();
  await sleep(30);
  var t = task('a');
  assert.equal(t.status, 'done');
  assert.equal(t.checklist[0].done, true);
  assert.equal(t.updatedAt, 50, 'not written at all');
  assert.ok(!toastShown(), 'nothing to report');
});

test('saving writes only the fields changed in the editor over another tab\'s changes', async function () {
  seed([T({ id: 'a', title: 'A' })]);
  await open();
  $('.card[data-id="a"]').click();
  typeInto($('#f-notes'), 'ghi chú tab 1');
  fromOtherTab(function (tasks) { Object.assign(tasks[0], { status: 'doing', title: 'A (tab 2)', updatedAt: 50 }); });
  await waitFor(function () { return cardsIn('doing').length === 1; }, 'the other tab\'s change on screen');
  $('#task-form').requestSubmit();
  var t = task('a');
  assert.equal(t.notes, 'ghi chú tab 1');
  assert.equal(t.status, 'doing');
  assert.equal(t.title, 'A (tab 2)');
});

test('if another tab deletes the task being edited, the edits can be brought back', async function () {
  seed([T({ id: 'a', title: 'A' }), T({ id: 'b', title: 'B' })]);
  await open();
  $('.card[data-id="a"]').click();
  typeInto($('#f-notes'), 'đừng mất');
  fromOtherTab(function (tasks) { tasks.splice(0, 1); });
  await waitFor(function () { return !$('.card[data-id="a"]'); }, 'the deletion on screen');
  $('#task-dialog [data-close]').click();
  assert.ok(toastShown() && /xóa/.test($('#toast').textContent), $('#toast').textContent);
  $('#toast .toast-undo').click();
  assert.equal(task('a') && task('a').notes, 'đừng mất');
});

test('kept changes can still be undone after other cards moved around the task', async function () {
  seed([T({ id: 'a', title: 'A', status: 'doing', order: 0 }), T({ id: 'b', title: 'B', order: 0 })]);
  await open();
  $('.card[data-id="a"]').click();
  typeInto($('#f-title'), 'A sửa');
  $('#task-dialog [data-close]').click();
  $('.card[data-id="b"] [data-act="start"]').click(); // B lands on top of Đang làm, so A is renumbered
  $('#toast .toast-undo').click();
  assert.equal(task('a').title, 'A');
});

test('when another tab removes the card that had focus from a click, the page does not jump', async function () {
  var many = [];
  for (var i = 0; i < 40; i++) many.push(T({ id: 'm' + i, title: 'Việc ' + i, order: i }));
  seed(many);
  await open();
  $('.card[data-id="m39"]').focus({ preventScroll: true }); // far down the page, out of view
  var y = W.scrollY;
  fromOtherTab(function (tasks) { tasks.pop(); });
  await waitFor(function () { return !$('.card[data-id="m39"]'); }, 'redrawn');
  assert.equal(focusedId(), 'm38', 'focus moved to the neighbour');
  assert.equal(W.scrollY, y, 'the page stayed where it was');
});

test('kept changes are not undone over a newer change to the same task', async function () {
  seed([T({ id: 'a', title: 'Gốc' })]);
  await open();
  $('.card[data-id="a"]').click();
  typeInto($('#f-title'), 'Đã sửa');
  $('#task-dialog [data-close]').click();
  $('.card[data-id="a"] .card-check').click(); // ticked right after: a newer change
  $('#toast .toast-undo').click();
  assert.equal(task('a').title, 'Đã sửa');
  assert.equal(task('a').status, 'done');
  assert.ok(/sửa tiếp/.test($('#toast').textContent), $('#toast').textContent);
});

test('after the editor closes, focus is back on the card even if the board was redrawn', async function () {
  seed([T({ id: 'a', title: 'A' }), T({ id: 'b', title: 'B' })]);
  await open();
  $('.card[data-id="a"]').focus();
  key($('.card[data-id="a"]'), 'Enter');
  fromOtherTab(function (tasks) { Object.assign(tasks[1], { title: 'B mới', updatedAt: 9 }); });
  await waitFor(function () { return $('.card[data-id="b"] .card-title').textContent === 'B mới'; }, 'redrawn');
  $('#task-dialog').requestClose();
  await waitFor(function () { return focusedId() === 'a'; }, 'focus on the card after Esc', 1000);
  key($('.card[data-id="a"]'), 'Enter');
  fromOtherTab(function (tasks) { Object.assign(tasks[1], { title: 'B mới nữa', updatedAt: 10 }); });
  await waitFor(function () { return $('.card[data-id="b"] .card-title').textContent === 'B mới nữa'; }, 'redrawn again');
  $('#f-cancel').click();
  await waitFor(function () { return focusedId() === 'a'; }, 'focus on the card after Hủy', 1000);
});

test('edits are saved when the app goes to the background; Hủy still takes them back', async function () {
  seed([T({ id: 'a', title: 'A', notes: 'cũ' })]);
  await open();
  $('.card[data-id="a"]').click();
  typeInto($('#f-notes'), 'mới');
  hide(true);
  assert.equal(task('a').notes, 'mới', 'saved while in the background');
  assert.ok($('#task-dialog').open, 'the editor stays open');
  hide(false);
  $('#f-cancel').click();
  assert.equal(task('a').notes, 'cũ', 'Hủy takes the saved draft back');
  $('.card[data-id="a"]').click();
  typeInto($('#f-title'), 'A2');
  hide(true);
  hide(false);
  typeInto($('#f-title'), 'A'); // changed back after the draft was saved
  typeInto($('#f-notes'), 'mới');
  $('#task-dialog').requestClose();
  assert.equal(task('a').title, 'A', 'the title the editor shows when closed wins over the draft');
  assert.equal(task('a').notes, 'mới');
  $('#toast .toast-undo').click();
  assert.equal(task('a').notes, 'cũ');
});

test('closing with ✕ after a draft, with nothing typed since, still offers to undo the edits', async function () {
  seed([T({ id: 'a', title: 'A' })]);
  await open();
  $('.card[data-id="a"]').click();
  typeInto($('#f-title'), 'A mới');
  hide(true); // saved as a draft
  hide(false);
  $('#task-dialog [data-close]').click();
  assert.ok(toastShown() && /Đã lưu/.test($('#toast').textContent), $('#toast').textContent);
  $('#toast .toast-undo').click();
  assert.equal(task('a').title, 'A');
});

test('a draft is not saved again over what another tab changed since', async function () {
  seed([T({ id: 'a', title: 'A' })]);
  await open();
  $('.card[data-id="a"]').click();
  typeInto($('#f-title'), 'A tab 1');
  hide(true); // saved as a draft
  hide(false);
  fromOtherTab(function (tasks) { Object.assign(tasks[0], { title: 'A tab 2', updatedAt: 9e12 }); });
  await waitFor(function () { return $('.card[data-id="a"] .card-title').textContent === 'A tab 2'; }, 'the other tab\'s change on screen');
  hide(true); // this tab goes to the background again, or is closed, with the editor still open
  assert.equal(task('a').title, 'A tab 2', 'not overwritten by the same draft');
  assert.equal(task('a').updatedAt, 9e12, 'nothing written at all');
  hide(false);
  $('#task-dialog').requestClose();
  assert.equal(task('a').title, 'A tab 2', 'closing does not write the old draft over it either');
  assert.ok(!toastShown(), 'nothing from this editor is left to undo');
  $('.card[data-id="a"]').click();
  typeInto($('#f-title'), 'A tab 1 lần nữa');
  $('#task-dialog').requestClose();
  assert.equal(task('a').title, 'A tab 1 lần nữa', 'a new edit here is written as usual');
});

test('a step typed but not yet added is drafted once, and keeps its id when added', async function () {
  seed([T({ id: 'a', title: 'A' })]);
  await open();
  $('.card[data-id="a"]').click();
  typeInto($('#f-check-new'), 'Bước mới');
  hide(true);
  hide(false);
  var first = task('a');
  assert.deepEqual(first.checklist.map(function (c) { return c.text; }), ['Bước mới'], 'in the draft');
  hide(true);
  hide(false);
  assert.equal(task('a').updatedAt, first.updatedAt, 'nothing new to write the second time');
  key($('#f-check-new'), 'Enter');
  $('#task-dialog').requestClose();
  assert.deepEqual(task('a').checklist.map(function (c) { return c.id + ':' + c.text; }), [first.checklist[0].id + ':Bước mới']);
});

test('steps typed but not added in two visits to the editor get different ids', async function () {
  seed([T({ id: 'a', title: 'A' })]);
  await open();
  $('.card[data-id="a"]').click();
  typeInto($('#f-check-new'), 'Bước 1');
  $('#task-dialog').requestClose();
  $('.card[data-id="a"]').click();
  typeInto($('#f-check-new'), 'Bước 2');
  $('#task-dialog').requestClose();
  var ids = task('a').checklist.map(function (c) { return c.id; });
  assert.equal(ids.length, 2, JSON.stringify(task('a').checklist));
  assert.ok(ids[0] !== ids[1], 'the same id twice: ' + ids[0]);
});

test('Hủy takes a draft back field by field: what another tab changed since stays', async function () {
  seed([T({ id: 'a', title: 'A', notes: 'cũ' })]);
  await open();
  $('.card[data-id="a"]').click();
  typeInto($('#f-title'), 'A mới');
  typeInto($('#f-notes'), 'mới');
  hide(true);
  hide(false);
  fromOtherTab(function (tasks) { Object.assign(tasks[0], { notes: 'tab 2', priority: 3, updatedAt: 9e12 }); });
  await waitFor(function () { return $('.card[data-id="a"]').classList.contains('prio-3'); }, 'the other tab\'s change on screen');
  $('#f-cancel').click();
  var t = task('a');
  assert.equal(t.title, 'A', 'the drafted title is taken back');
  assert.equal(t.notes, 'tab 2', 'the notes the other tab wrote since stay');
  assert.equal(t.priority, 3, 'and so does its priority');
});

test('undoing kept changes puts a moved card back in its old column and place', async function () {
  seed([T({ id: 'a', title: 'A', order: 1 }), T({ id: 'b', title: 'B', order: 2 }), T({ id: 'c', title: 'C', order: 3 })]);
  await open();
  $('.card[data-id="b"]').click();
  $('#task-form input[name="status"][value="done"]').click();
  $('#task-dialog [data-close]').click();
  assert.deepEqual(titles(cardsIn('done')), ['B']);
  $('#toast .toast-undo').click();
  assert.deepEqual(titles(cardsIn('todo')), ['A', 'B', 'C'], 'back between A and C');
  assert.equal(task('b').status, 'todo');
  assert.equal(task('b').order, 2);
  assert.equal(task('b').completedAt, null);
});

test('Hủy after a draft that moved the card puts it back in its old column and place', async function () {
  seed([T({ id: 'a', title: 'A', order: 1 }), T({ id: 'b', title: 'B', order: 2 }), T({ id: 'c', title: 'C', order: 3 })]);
  await open();
  $('.card[data-id="b"]').click();
  $('#task-form input[name="status"][value="doing"]').click();
  hide(true);
  assert.equal(task('b').status, 'doing', 'the draft moved it');
  hide(false);
  $('#f-cancel').click();
  assert.deepEqual(titles(cardsIn('todo')), ['A', 'B', 'C']);
  assert.equal(task('b').order, 2);
});

test('undoing kept changes takes back only what was edited here, not another tab\'s change', async function () {
  seed([T({ id: 'a', title: 'A', notes: '' })]);
  await open();
  $('.card[data-id="a"]').click();
  typeInto($('#f-notes'), 'tab 1');
  fromOtherTab(function (tasks) { Object.assign(tasks[0], { title: 'A tab 2', updatedAt: 9e12 }); });
  await waitFor(function () { return $('.card[data-id="a"] .card-title').textContent === 'A tab 2'; }, 'the other tab\'s change on screen');
  $('#task-dialog [data-close]').click();
  $('#toast .toast-undo').click();
  assert.equal(task('a').notes, '', 'the notes edited here are taken back');
  assert.equal(task('a').title, 'A tab 2', 'the other tab\'s title stays');
});

test('Lưu after a draft, on a task deleted in another tab meanwhile, offers it back with the edits', async function () {
  seed([T({ id: 'a', title: 'A' }), T({ id: 'b', title: 'B' })]);
  await open();
  $('.card[data-id="a"]').click();
  typeInto($('#f-title'), 'A mới');
  hide(true); // saved as a draft
  hide(false);
  fromOtherTab(function (tasks) { tasks.splice(0, 1); });
  await waitFor(function () { return !$('.card[data-id="a"]'); }, 'the deletion on screen');
  $('#task-form').requestSubmit();
  assert.ok(toastShown() && /xóa/.test($('#toast').textContent), $('#toast').textContent);
  $('#toast .toast-undo').click();
  assert.equal(task('a') && task('a').title, 'A mới');
});

test('undoing kept changes leaves alone a drafted field another tab changed since', async function () {
  seed([T({ id: 'a', title: 'A' })]);
  await open();
  $('.card[data-id="a"]').click();
  typeInto($('#f-title'), 'A tab 1');
  hide(true); // saved as a draft
  hide(false);
  fromOtherTab(function (tasks) { Object.assign(tasks[0], { title: 'A tab 2', updatedAt: 9e12 }); });
  await waitFor(function () { return $('.card[data-id="a"] .card-title').textContent === 'A tab 2'; }, 'the other tab\'s change on screen');
  $('#task-form input[name="priority"][value="3"]').click();
  $('#task-dialog [data-close]').click();
  assert.equal(task('a').priority, 3);
  assert.equal(task('a').title, 'A tab 2', 'the draft is not written again');
  $('#toast .toast-undo').click();
  assert.equal(task('a').priority, 0, 'the priority set here is taken back');
  assert.equal(task('a').title, 'A tab 2', 'the other tab\'s title stays');
});

test('Hoàn tác puts back what the task held just before this editor wrote, not what it held when opened', async function () {
  seed([T({ id: 'a', title: 'A', notes: 'gốc' })]);
  await open();
  $('.card[data-id="a"]').click();
  fromOtherTab(function (tasks) { Object.assign(tasks[0], { title: 'A tab 2', notes: 'tab 2', updatedAt: 9e12 }); });
  await waitFor(function () { return $('.card[data-id="a"] .card-title').textContent === 'A tab 2'; }, 'the other tab\'s change on screen');
  typeInto($('#f-notes'), 'tab 1');
  $('#task-dialog [data-close]').click();
  assert.equal(task('a').notes, 'tab 1');
  $('#toast .toast-undo').click();
  assert.equal(task('a').notes, 'tab 2', 'the other tab\'s notes, which this editor wrote over');
  assert.equal(task('a').title, 'A tab 2');
});

test('Hủy puts back what the task held just before the draft, not what it held when opened', async function () {
  seed([T({ id: 'a', title: 'A', notes: 'gốc' })]);
  await open();
  $('.card[data-id="a"]').click();
  fromOtherTab(function (tasks) { Object.assign(tasks[0], { title: 'A tab 2', notes: 'tab 2', updatedAt: 9e12 }); });
  await waitFor(function () { return $('.card[data-id="a"] .card-title').textContent === 'A tab 2'; }, 'the other tab\'s change on screen');
  typeInto($('#f-notes'), 'tab 1');
  hide(true);
  hide(false);
  assert.equal(task('a').notes, 'tab 1', 'the draft');
  $('#f-cancel').click();
  assert.equal(task('a').notes, 'tab 2');
});

test('a card a draft moved, set back to its column in the editor, keeps its old place', async function () {
  seed([T({ id: 'a', title: 'A', order: 1 }), T({ id: 'b', title: 'B', order: 2 }), T({ id: 'c', title: 'C', order: 3 })]);
  await open();
  $('.card[data-id="b"]').click();
  $('#task-form input[name="status"][value="doing"]').click();
  hide(true); // the draft moves it
  hide(false);
  $('#task-form input[name="status"][value="todo"]').click();
  $('#task-dialog [data-close]').click();
  assert.deepEqual(titles(cardsIn('todo')), ['A', 'B', 'C']);
  $('#toast .toast-undo').click();
  assert.deepEqual(titles(cardsIn('todo')), ['A', 'B', 'C'], 'and Hoàn tác leaves it there');
});

test('Hủy after drafts that moved a card out and back puts it in its old place', async function () {
  seed([T({ id: 'a', title: 'A', order: 1 }), T({ id: 'b', title: 'B', order: 2 }), T({ id: 'c', title: 'C', order: 3 })]);
  await open();
  $('.card[data-id="b"]').click();
  $('#task-form input[name="status"][value="doing"]').click();
  hide(true);
  hide(false);
  $('#task-form input[name="status"][value="todo"]').click();
  hide(true);
  hide(false);
  $('#f-cancel').click();
  assert.deepEqual(titles(cardsIn('todo')), ['A', 'B', 'C']);
  assert.equal(task('b').order, 2);
});

test('a task deleted in another tab while moved in the editor comes back in its new column', async function () {
  seed([T({ id: 'a', title: 'A' }), T({ id: 'b', title: 'B' })]);
  await open();
  $('.card[data-id="a"]').click();
  $('#task-form input[name="status"][value="doing"]').click();
  fromOtherTab(function (tasks) { tasks.splice(0, 1); });
  await waitFor(function () { return !$('.card[data-id="a"]'); }, 'the deletion on screen');
  $('#task-dialog [data-close]').click();
  $('#toast .toast-undo').click();
  assert.equal(task('a') && task('a').status, 'doing');
  assert.deepEqual(titles(cardsIn('doing')), ['A']);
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

test('an import can be undone', async function () {
  seed([T({ id: 'a', title: 'Cũ', updatedAt: 10 })]);
  await open();
  pickFile(JSON.stringify({ tasks: [{ id: 'a', title: 'Mới hơn', updatedAt: 20 }, { id: 'z', title: 'Thêm mới', updatedAt: 1 }] }));
  await waitFor(function () { return stored().tasks.length === 2; }, 'import saved');
  $('#toast .toast-undo').click();
  assert.deepEqual(stored().tasks.map(function (t) { return t.id + ':' + t.title; }), ['a:Cũ']);
});

test('in an iPhone home-screen app, export goes through the share sheet', async function () {
  seed([T({ id: 'a', title: 'A' })]);
  await open();
  var shared = null;
  var downloaded = false;
  var failWith = 'AbortError';
  Object.defineProperty(W.navigator, 'standalone', { value: true, configurable: true });
  W.navigator.canShare = function (d) { return !!(d && d.files && d.files.length); };
  W.navigator.share = function (d) {
    if (failWith) return Promise.reject(new W.DOMException('cancelled', failWith));
    shared = d;
    return Promise.resolve();
  };
  W.HTMLAnchorElement.prototype.click = function () { downloaded = true; };
  $('#menu-btn').click();
  $('#menu [data-action="export"]').click();
  await sleep(60);
  assert.equal(stored().prefs.lastExport, null, 'a cancelled share is not a backup');
  failWith = null;
  $('#menu-btn').click();
  $('#menu [data-action="export"]').click();
  await waitFor(function () { return shared; }, 'share sheet');
  assert.ok(!downloaded, 'no download link');
  assert.equal(shared.files[0].name, 'cong-viec-' + dayKey(0) + '.json');
  var data = JSON.parse(await shared.files[0].text());
  assert.deepEqual(data.tasks.map(function (t) { return t.id; }), ['a']);
  await waitFor(function () { return typeof stored().prefs.lastExport === 'number'; }, 'backup time saved');
});

test('if the share sheet cannot take the file, export falls back to a download', async function () {
  seed([T({ id: 'a', title: 'A' })]);
  await open();
  var downloaded = false;
  Object.defineProperty(W.navigator, 'standalone', { value: true, configurable: true });
  W.navigator.canShare = function () { throw new W.TypeError('not supported'); };
  W.URL.createObjectURL = function () { return 'blob:test'; };
  W.URL.revokeObjectURL = function () {};
  W.HTMLAnchorElement.prototype.click = function () { downloaded = true; };
  $('#menu-btn').click();
  $('#menu [data-action="export"]').click();
  await waitFor(function () { return downloaded; }, 'a download');
  assert.equal(typeof stored().prefs.lastExport, 'number');
});

test('when the browser cannot save, a banner says so until saving works again', async function () {
  seed([T({ id: 'a', title: 'Có sẵn' })]);
  await open();
  var setItem = W.Storage.prototype.setItem;
  W.Storage.prototype.setItem = function () { throw new W.DOMException('đầy', 'QuotaExceededError'); };
  quickAdd('Việc mới');
  assert.ok($('#save-error') && !$('#save-error').hidden, 'banner shown');
  assert.equal(stored().tasks.length, 1, 'nothing was saved');
  W.Storage.prototype.setItem = setItem;
  quickAdd('Việc nữa');
  assert.ok($('#save-error').hidden, 'banner gone once saving works');
  assert.equal(stored().tasks.length, 3);
});

test('a broken backup file is reported and changes nothing', async function () {
  seed([T({ id: 'a', title: 'An toàn' })]);
  await open();
  pickFile('{oops');
  await waitFor(toastShown, 'error toast');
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

test('an import undo is not fooled by cards moving, and keeps tasks edited since', async function () {
  seed([T({ id: 'a', title: 'A' })]);
  await open();
  pickFile(JSON.stringify({ tasks: [{ id: 'n1', title: 'N1', status: 'doing', updatedAt: 1 },
    { id: 'n2', title: 'N2', updatedAt: 1 }, { id: 'n3', title: 'N3', updatedAt: 1 }] }));
  await waitFor(function () { return stored().tasks.length === 4; }, 'import saved');
  $('.card[data-id="a"] [data-act="start"]').click(); // lands on top of Đang làm: N1 is renumbered
  $('.card[data-id="n3"] .card-check').click(); // N3 is changed after the import
  $('#toast .toast-undo').focus(); // as a click or the keyboard would
  $('#toast .toast-undo').click();
  assert.deepEqual(stored().tasks.map(function (t) { return t.id; }).sort(), ['a', 'n3']);
  assert.ok(toastShown() && /1 việc/.test($('#toast').textContent), $('#toast').textContent);
  await sleep(4800);
  assert.ok(!toastShown(), 'that message goes away on its own: the used undo button holds nothing');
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

test('keyboard: after Delete, focus moves to a neighbour and Ctrl+Z brings the task back', async function () {
  seed([T({ id: 'a', title: 'A', order: 0 }), T({ id: 'b', title: 'B', order: 1 }), T({ id: 'c', title: 'C', order: 2 })]);
  await open();
  $('.card[data-id="b"]').focus();
  key($('.card[data-id="b"]'), 'Delete');
  assert.equal(focusedId(), 'c', 'next card focused');
  key($('.card[data-id="c"]'), 'Delete');
  assert.equal(focusedId(), 'a', 'previous card focused when there is no next one');
  keyWith(D.activeElement, 'z', { ctrlKey: true });
  assert.deepEqual(titles(cardsIn('todo')), ['A', 'C']);
  assert.equal(stored().tasks.length, 2);
});

test('keyboard: deleting from the editor puts focus on the next card', async function () {
  seed([T({ id: 'a', title: 'A', order: 0 }), T({ id: 'b', title: 'B', order: 1 })]);
  await open();
  $('.card[data-id="a"]').focus();
  key($('.card[data-id="a"]'), 'Enter');
  $('#f-delete').click();
  await waitFor(function () { return focusedId() === 'b'; }, 'focus on the next card');
});

test('keyboard: x in the list view moves focus to the next task', async function () {
  seed([T({ id: 'a', title: 'A', due: dayKey(0) }), T({ id: 'b', title: 'B', due: dayKey(1) })], { view: 'list' });
  await open();
  $('.card[data-id="a"]').focus();
  key($('.card[data-id="a"]'), 'x');
  assert.equal(stored().tasks.filter(function (t) { return t.id === 'a'; })[0].status, 'done');
  assert.equal(focusedId(), 'b');
});

test('keyboard: switching between board and list keeps focus on the same task', async function () {
  seed([T({ id: 'a', title: 'A', due: dayKey(1) }), T({ id: 'b', title: 'B' })]);
  await open();
  $('#board .card[data-id="b"]').focus();
  key(D.activeElement, 'l');
  assert.ok(!$('#list').hidden, 'list view');
  assert.ok($('#list').contains(D.activeElement) && focusedId() === 'b', D.activeElement.outerHTML.slice(0, 60));
  key(D.activeElement, 'b');
  assert.ok($('#board').contains(D.activeElement) && focusedId() === 'b', D.activeElement.outerHTML.slice(0, 60));
});

test('a tag chip keeps keyboard focus after it is used', async function () {
  seed([T({ title: 'A', tags: ['nhà'] }), T({ title: 'B', tags: ['công-ty'] })]);
  await open();
  $('.tag-chip[data-tag="nhà"]').focus();
  $('.tag-chip[data-tag="nhà"]').click();
  assert.equal(D.activeElement.getAttribute('data-tag'), 'nhà', D.activeElement.outerHTML.slice(0, 80));
});

test('keyboard: Alt+↑/↓ moves a card up and down its column', async function () {
  seed([T({ id: 'a', title: 'A', order: 0 }), T({ id: 'b', title: 'B', order: 1 }), T({ id: 'c', title: 'C', order: 2 })]);
  await open();
  $('.card[data-id="c"]').focus();
  keyWith(D.activeElement, 'ArrowUp', { altKey: true });
  keyWith(D.activeElement, 'ArrowUp', { altKey: true });
  assert.deepEqual(titles(cardsIn('todo')), ['C', 'A', 'B']);
  assert.equal(focusedId(), 'c', 'focus follows the card');
  keyWith(D.activeElement, 'ArrowDown', { altKey: true });
  assert.deepEqual(titles(cardsIn('todo')), ['A', 'C', 'B']);
  var saved = stored().tasks.slice().sort(function (x, y) { return x.order - y.order; });
  assert.deepEqual(saved.map(function (t) { return t.id; }), ['a', 'c', 'b']);
});

test('Ctrl+Z works from a card checkbox, but in a text field stays the field\'s own undo', async function () {
  seed([T({ id: 'a', title: 'A', order: 0 }), T({ id: 'b', title: 'B', order: 1 })]);
  await open();
  $('.card[data-id="a"]').focus();
  key($('.card[data-id="a"]'), 'Delete');
  $('#quick-input').focus();
  keyWith($('#quick-input'), 'z', { ctrlKey: true });
  assert.equal(stored().tasks.length, 1, 'not undone from the text field');
  $('.card[data-id="b"] .card-check').focus();
  keyWith(D.activeElement, 'z', { ctrlKey: true });
  assert.equal(stored().tasks.length, 2, 'undone from the checkbox');
});

test('Esc in quick add clears the text and the error state', async function () {
  seed([T({ title: 'A' })]);
  await open();
  var input = $('#quick-input');
  input.focus();
  quickAdd('#chỉ-có-nhãn');
  assert.equal(input.getAttribute('aria-invalid'), 'true');
  key(input, 'Escape');
  assert.equal(input.value, '');
  assert.ok(!input.hasAttribute('aria-invalid'), 'error state cleared');
});

test('the undo message stays while the mouse is over it or keyboard focus is on it', async function () {
  seed([T({ id: 'a', title: 'A' }), T({ id: 'b', title: 'B' })]);
  await open();
  $('.card[data-id="a"]').focus();
  key($('.card[data-id="a"]'), 'Delete');
  var box = $('#toast');
  box.dispatchEvent(new W.PointerEvent('pointerenter', { pointerType: 'mouse' }));
  $('.card[data-id="b"]').focus();
  key($('.card[data-id="b"]'), 'Delete'); // the next message shows up under the mouse
  await sleep(7600);
  assert.ok(toastShown() && /B/.test(box.textContent), 'kept while the mouse is over it: ' + box.textContent);
  $('#toast .toast-undo').focus();
  box.dispatchEvent(new W.PointerEvent('pointerleave', { pointerType: 'mouse' }));
  await sleep(7600);
  assert.ok(toastShown(), 'kept while keyboard focus is on it, after the mouse left');
  assert.equal(D.activeElement, $('#toast .toast-undo'));
});

test('the undo message goes by itself once the mouse has left it', async function () {
  seed([T({ id: 'a', title: 'A' })]);
  await open();
  $('.card[data-id="a"]').focus();
  key($('.card[data-id="a"]'), 'Delete');
  var box = $('#toast');
  box.dispatchEvent(new W.PointerEvent('pointerenter', { pointerType: 'mouse' }));
  box.dispatchEvent(new W.PointerEvent('pointerleave', { pointerType: 'mouse' }));
  await waitFor(function () { return !toastShown(); }, 'the message to go', 7600);
});

test('on a touch screen, the message that answers Hoàn tác still hides by itself', async function () {
  seed([T({ id: 'a', title: 'Gốc' })]);
  await open();
  $('.card[data-id="a"]').click();
  typeInto($('#f-title'), 'Đã sửa');
  $('#task-dialog [data-close]').click();
  $('.card[data-id="a"] .card-check').click(); // a newer change, so Hoàn tác answers with a message
  var box = $('#toast');
  // A tap: touch pointer events, then the mouse events the browser makes up for it (with no mouseleave).
  box.dispatchEvent(new W.PointerEvent('pointerover', { pointerType: 'touch', bubbles: true }));
  box.dispatchEvent(new W.PointerEvent('pointerenter', { pointerType: 'touch' }));
  box.dispatchEvent(new W.PointerEvent('pointerleave', { pointerType: 'touch' }));
  box.dispatchEvent(new W.MouseEvent('mouseover', { bubbles: true }));
  box.dispatchEvent(new W.MouseEvent('mouseenter'));
  $('#toast .toast-undo').click();
  assert.ok(/sửa tiếp/.test(box.textContent), box.textContent);
  await waitFor(function () { return !toastShown(); }, 'the message to hide by itself', 6000);
});

// The first version ran on 2026-12-07 only (11:52 to 13:49 in Vietnam): what it saved carries that day.
var FIRST_DAY = Date.UTC(2026, 11, 7, 5);
function firstVersion(t) { return Object.assign({ createdAt: FIRST_DAY, updatedAt: FIRST_DAY }, t); }

test('a board saved by the first version under its old name opens with its tasks', async function () {
  reset();
  localStorage.setItem('qlcv:v1:e2e-Cu', JSON.stringify({ tasks: [firstVersion({ id: 'o', title: 'Từ bản đầu' })] }));
  await open('e2e-Cu');
  assert.deepEqual(titles(cardsIn('todo')), ['Từ bản đầu']);
  assert.ok(localStorage.getItem('qlcv:v1:e2e-cu'), 'now kept under the new name');
  assert.ok(localStorage.getItem('qlcv:v1:e2e-Cu'), 'the old copy is left alone');
});

test('a first-version board brings its settings when its new name holds nothing yet', async function () {
  reset();
  localStorage.setItem('qlcv:v1:e2e-Cu', JSON.stringify({ tasks: [firstVersion({ id: 'o', title: 'Từ bản đầu' })], prefs: { view: 'list' } }));
  await open('e2e-Cu');
  assert.ok(!$('#list').hidden, 'its list view');
});

test('a first-version board is merged in once, even when its new name already holds a board', async function () {
  reset();
  localStorage.setItem('qlcv:v1:e2e-cu', JSON.stringify({ tasks: [{ id: 'n', title: 'Mới', order: 1 }] }));
  localStorage.setItem('qlcv:v1:e2e-Cu', JSON.stringify({ tasks: [firstVersion({ id: 'o', title: 'Từ bản đầu', order: 2 })], prefs: { view: 'list' } }));
  await open('e2e-Cu');
  assert.ok(!$('#board').hidden, 'the board under the new name keeps its own settings');
  assert.deepEqual(titles(cardsIn('todo')), ['Mới', 'Từ bản đầu']);
  await open('e2e-Cu');
  assert.deepEqual(titles(cardsIn('todo')), ['Mới', 'Từ bản đầu'], 'opened again without a change: both still there');
  $('.card[data-id="o"]').focus();
  key($('.card[data-id="o"]'), 'Delete');
  await open('e2e-Cu');
  assert.deepEqual(titles(cardsIn('todo')), ['Mới'], 'deleted after the merge, it does not come back');
  assert.ok(localStorage.getItem('qlcv:v1:e2e-Cu'), 'the old copy is left alone');
});

test('a first-version board an earlier version already copied in is not merged again', async function () {
  reset();
  // The previous version copied the old board in, leaving no note of it; "Hai" was deleted since.
  localStorage.setItem('qlcv:v1:e2e-cu', JSON.stringify({ tasks: [firstVersion({ id: 'o1', title: 'Một', order: 1 })] }));
  localStorage.setItem('qlcv:v1:e2e-Cu', JSON.stringify({ tasks: [firstVersion({ id: 'o1', title: 'Một', order: 1 }),
    firstVersion({ id: 'o2', title: 'Hai', order: 2 })] }));
  await open('e2e-Cu');
  assert.deepEqual(titles(cardsIn('todo')), ['Một'], 'Hai stays deleted');
});

test('a newer board where the first version kept another name is not merged into that name', async function () {
  reset();
  // The first version dropped accented letters: ?ns=e2e-nhà was qlcv:v1:e2e-nh, today the key of ?ns=e2e-nh.
  // Made after the first version was gone (its last day was 2026-12-07).
  var later = FIRST_DAY + 2 * 864e5;
  localStorage.setItem('qlcv:v1:e2e-nh', JSON.stringify({ tasks: [{ id: 'x', title: 'Của bảng e2e-nh', order: 1,
    createdAt: later, updatedAt: later }] }));
  await open('e2e-nhà');
  assert.deepEqual(titles(cardsIn('todo')), [], 'nothing from board e2e-nh');
  await open('e2e-nh');
  assert.deepEqual(titles(cardsIn('todo')), ['Của bảng e2e-nh'], 'which keeps its tasks');
});

test('a corrupt board that gets its first-version tasks back does not say it starts empty', async function () {
  reset();
  localStorage.setItem('qlcv:v1:e2e-cu', '{"tasks": [oops');
  localStorage.setItem('qlcv:v1:e2e-Cu', JSON.stringify({ tasks: [firstVersion({ id: 'o', title: 'Từ bản đầu' })] }));
  await open('e2e-Cu');
  assert.deepEqual(titles(cardsIn('todo')), ['Từ bản đầu']);
  var msg = $('#toast').textContent;
  assert.ok(toastShown() && /hỏng/.test(msg) && !/trống/.test(msg), msg);
});

test('the theme toggle switches between light and dark and remembers it', async function () {
  seed([T({ title: 'A' })], { theme: 'light' });
  await open();
  assert.equal(D.documentElement.getAttribute('data-theme'), 'light');
  $('#theme-toggle').click();
  assert.equal(D.documentElement.getAttribute('data-theme'), 'dark');
  assert.equal(stored().prefs.theme, 'dark');
});

test('the logo link stays on the current board', async function () {
  seed([T({ title: 'A' })]);
  await open();
  assert.equal($('.brand').getAttribute('href'), './?ns=' + NS);
});

test('messages go through a live region that is always present', async function () {
  seed([T({ id: 'a', title: 'A' })]);
  await open();
  var box = $('#toast');
  var css = W.getComputedStyle(box);
  assert.ok(!box.hidden && css.display !== 'none' && css.visibility !== 'hidden', 'present before any message');
  assert.equal(box.getAttribute('role'), 'status');
  assert.ok(!$('#menu-btn').hasAttribute('aria-haspopup'), 'the ⋯ button is not announced as a menu');
});

test('every file the service worker keeps for offline use exists', async function () {
  var src = await (await fetch('../sw.js', { cache: 'no-store' })).text();
  var list = function (name) {
    return new RegExp(name + ' = \\[([\\s\\S]*?)\\]').exec(src)[1].match(/'[^']+'/g).map(function (x) { return x.slice(1, -1); });
  };
  var files = list('FILES').concat(list('VERSIONED'));
  assert.ok(files.length >= 8, 'found the lists: ' + files.join(' '));
  for (var i = 0; i < files.length; i++) {
    var res = await fetch('../' + files[i], { cache: 'no-store' });
    assert.ok(res.ok, files[i] + ' → ' + res.status);
  }
});

test('the page asks for this version of its files, the ones the service worker keeps', async function () {
  var sw = await (await fetch('../sw.js', { cache: 'no-store' })).text();
  var html = await (await fetch('../index.html', { cache: 'no-store' })).text();
  var version = /const VERSION = '([^']+)'/.exec(sw)[1];
  var versioned = /VERSIONED = \[([\s\S]*?)\]/.exec(sw)[1].match(/'[^']+'/g).map(function (x) { return x.slice(3, -1); }).sort();
  var refs = html.match(/(?:src|href)="assets\/[\w.-]+\.(?:css|js)[^"]*"/g).map(function (x) { return x.replace(/^\w+="|"$/g, ''); });
  assert.deepEqual(refs.map(function (r) { return r.split('?')[0]; }).sort(), versioned);
  refs.forEach(function (r) { assert.equal(r.split('?v=')[1], version, r); });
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
  assert.ok(toastShown(), 'user is told');
  reset();
});

test('the app raised no uncaught errors or CSP violations during the run', function () {
  assert.deepEqual(appErrors, []);
});
