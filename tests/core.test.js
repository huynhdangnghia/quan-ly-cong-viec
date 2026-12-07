/* global test, assert */
// Unit tests for assets/core.js. Fixtures use a fixed "today": Monday 2026-12-07.
var C = function () { return window.TaskCore; };
var TODAY = '2026-12-07';
var at = function (y, m, d, hh, mm) {
  return new Date(y, m - 1, d, hh == null ? 9 : hh, mm == null ? 0 : mm).getTime();
};
var task = function (o) {
  return Object.assign({
    id: 'x', title: 'Việc', notes: '', status: 'todo', priority: 0, due: null, tags: [],
    checklist: [], order: 0, createdAt: 0, updatedAt: 0, completedAt: null
  }, o);
};
var orders = function (list) {
  var o = {};
  list.forEach(function (t) { o[t.id] = t.order; });
  return o;
};

// ---------- dates ----------
test('toKey formats a local date as YYYY-MM-DD', function () {
  assert.equal(C().toKey(new Date(2026, 0, 5, 23, 59)), '2026-01-05');
});
test('addDays crosses month and year boundaries', function () {
  assert.equal(C().addDays('2026-12-30', 3), '2027-01-02');
  assert.equal(C().addDays('2026-03-01', -1), '2026-02-28');
});
test('diffDays counts whole days between two keys', function () {
  assert.equal(C().diffDays('2026-12-07', '2026-12-14'), 7);
  assert.equal(C().diffDays('2026-12-07', '2026-12-04'), -3);
});
test('startOfWeek returns the Monday of the week', function () {
  assert.equal(C().startOfWeek('2026-12-10'), '2026-12-07');
  assert.equal(C().startOfWeek('2026-12-13'), '2026-12-07');
  assert.equal(C().startOfWeek('2026-12-07'), '2026-12-07');
});

// ---------- text ----------
test('normalize strips Vietnamese diacritics and lowercases', function () {
  assert.equal(C().normalize('Đường Đi BÁO CÁO'), 'duong di bao cao');
});

// ---------- parseDue ----------
[
  ['hn', '2026-12-07'], ['hôm-nay', '2026-12-07'], ['homnay', '2026-12-07'],
  ['mai', '2026-12-08'], ['ngày-mai', '2026-12-08'],
  ['mốt', '2026-12-09'], ['kia', '2026-12-09'],
  ['t2', '2026-12-07'], ['t6', '2026-12-11'], ['thứ7', '2026-12-12'], ['T3', '2026-12-08'],
  ['cn', '2026-12-13'], ['chủ-nhật', '2026-12-13'],
  ['tuần-sau', '2026-12-14'], ['cuốituần', '2026-12-12'],
  ['+3', '2026-12-10'], ['+0', '2026-12-07'],
  ['25/12', '2026-12-25'], ['7/12', '2026-12-07'], ['6/12', '2027-12-06'], ['1/1', '2027-01-01'],
  ['15/3/2027', '2027-03-15'], ['15-3-27', '2027-03-15'], ['15.3', '2027-03-15'], ['29/2/2028', '2028-02-29'],
  ['29/2', null], ['31/4/2027', null], ['32/12', null], ['abc', null], ['', null], ['nam', null]
].forEach(function (c) {
  test('parseDue("' + c[0] + '") → ' + c[1], function () {
    assert.equal(C().parseDue(c[0], TODAY), c[1]);
  });
});

// ---------- parseQuickAdd ----------
var qa = function (text) { return C().parseQuickAdd(text, TODAY); };
test('parseQuickAdd extracts due date, priority and tags', function () {
  assert.deepEqual(qa('Gửi báo cáo @mai !cao #dự-án'), { title: 'Gửi báo cáo', due: '2026-12-08', priority: 3, tags: ['dự-án'] });
});
test('parseQuickAdd treats !gấp as high and !thấp as low priority', function () {
  assert.equal(qa('Sửa lỗi !gấp').priority, 3);
  assert.equal(qa('Đọc sách !thấp').priority, 1);
  assert.equal(qa('Họp !tb').priority, 2);
});
test('parseQuickAdd leaves a plain name like "Mai" in the title', function () {
  assert.deepEqual(qa('Gọi cho Mai lúc 3h'), { title: 'Gọi cho Mai lúc 3h', due: null, priority: 0, tags: [] });
});
test('parseQuickAdd ignores @ inside an email address', function () {
  assert.deepEqual(qa('Gửi mail cho abc@gmail.com'), { title: 'Gửi mail cho abc@gmail.com', due: null, priority: 0, tags: [] });
});
test('parseQuickAdd keeps numeric #ticket ids in the title', function () {
  assert.deepEqual(qa('Fix lỗi #123 !2'), { title: 'Fix lỗi #123', due: null, priority: 2, tags: [] });
});
test('parseQuickAdd accepts two-word dates like "@thứ 6" and "@hôm nay"', function () {
  assert.deepEqual(qa('Họp nhóm @thứ 6'), { title: 'Họp nhóm', due: '2026-12-11', priority: 0, tags: [] });
  assert.deepEqual(qa('Báo cáo @hôm nay !thấp'), { title: 'Báo cáo', due: '2026-12-07', priority: 1, tags: [] });
});
test('parseQuickAdd lowercases and de-duplicates tags', function () {
  assert.deepEqual(qa('#Work #work Review'), { title: 'Review', due: null, priority: 0, tags: ['work'] });
});
test('parseQuickAdd keeps unknown @ and ! tokens as text', function () {
  assert.deepEqual(qa('Nộp thuế @nam !xyz'), { title: 'Nộp thuế @nam !xyz', due: null, priority: 0, tags: [] });
});
test('parseQuickAdd returns an empty title for blank input', function () {
  assert.equal(qa('   ').title, '');
  assert.equal(qa('#chỉ-có-nhãn').title, '');
});

// ---------- parseTagInput ----------
test('parseTagInput splits on commas only and joins the words of a tag with "-"', function () {
  assert.deepEqual(C().parseTagInput('khách hàng, dự án'), ['khách-hàng', 'dự-án']);
  assert.deepEqual(C().parseTagInput('dự-án, #Khách  Hàng,,X, x'), ['dự-án', 'khách-hàng', 'x']);
  assert.deepEqual(C().parseTagInput('   '), []);
});

test('parseTagInput also splits space-separated hashtags', function () {
  assert.deepEqual(C().parseTagInput('#việc #nhà'), ['việc', 'nhà']);
  assert.deepEqual(C().parseTagInput('#khách hàng #dự án, gấp'), ['khách-hàng', 'dự-án', 'gấp']);
});

test('storageKey gives each ?ns= board its own key, accents included', function () {
  var k = C().storageKey;
  assert.equal(k(''), 'qlcv:v1');
  assert.equal(k('?ns='), 'qlcv:v1');
  assert.equal(k('?ns=e2e'), 'qlcv:v1:e2e');
  assert.equal(k('?ns=nhà'), 'qlcv:v1:nhà');
  assert.ok(k('?ns=nhà') !== k('?ns=nhé'), 'nhà and nhé are different boards');
  assert.equal(k('?ns=nha%CC%80'), 'qlcv:v1:nhà', 'decomposed accents are the same board');
  assert.equal(k('?ns=C%C3%B4ng%20Ty'), 'qlcv:v1:công-ty');
  assert.equal(k('?x=1&ns=a/b<c>'), 'qlcv:v1:abc');
  assert.equal(C().boardName('?ns=C%C3%B4ng%20Ty'), 'công-ty');
});

test('boardName cuts long names between characters, never inside one', function () {
  var name = C().boardName('?ns=' + encodeURIComponent(new Array(40).join('a') + '𝒜𝒜'));
  assert.equal(Array.from(name).length, 40);
  assert.equal(encodeURIComponent(name).length > 0, true, 'a whole character: encodeURIComponent does not throw');
});

test('legacyKey finds where the first version kept the same board', function () {
  var k = C().legacyKey;
  assert.equal(k('?ns=Nha'), 'qlcv:v1:Nha', 'capitals were kept');
  assert.equal(k('?ns=CongTy'), 'qlcv:v1:CongTy');
  assert.equal(k('?ns=nh%C3%A0'), 'qlcv:v1:nh', 'accented letters were dropped');
  assert.equal(k('?ns=vi%E1%BB%87c%20nh%C3%A0'), 'qlcv:v1:vicnh');
  assert.equal(k('?ns=nha'), null, 'same key as today: nothing to bring over');
  assert.equal(k('?ns=%E1%BB%87'), null, 'the old name was empty: that was the main board, not this one');
  assert.equal(k(''), null);
});

test('any tag survives being shown in the tag field and read back', function () {
  var tags = C().sanitizeTask({ title: 'x', tags: ['q1,2026', '# #x', ' #Khách  Hàng ', 'a#b', 'C#', '#,#', 'x,,y'] }, 1).tags;
  assert.deepEqual(tags, ['q1-2026', 'x', 'khách-hàng', 'a#b', 'c#', 'x-y']);
  assert.deepEqual(C().parseTagInput(tags.join(', ')), tags);
});

// ---------- dueInfo ----------
var di = function (k) { return C().dueInfo(k, TODAY); };
test('dueInfo labels today, tomorrow and overdue dates', function () {
  assert.deepEqual(di('2026-12-07'), { state: 'today', label: 'Hôm nay' });
  assert.deepEqual(di('2026-12-08'), { state: 'tomorrow', label: 'Ngày mai' });
  assert.deepEqual(di('2026-12-06'), { state: 'overdue', label: 'Hôm qua' });
  assert.deepEqual(di('2026-12-04'), { state: 'overdue', label: 'Trễ 3 ngày' });
});
test('dueInfo uses weekday names within the coming week', function () {
  assert.deepEqual(di('2026-12-09'), { state: 'soon', label: 'T4 09/12' });
  assert.deepEqual(di('2026-12-13'), { state: 'soon', label: 'CN 13/12' });
});
test('dueInfo uses dd/mm later this year and dd/mm/yyyy for another year', function () {
  assert.deepEqual(di('2026-12-14'), { state: 'later', label: '14/12' });
  assert.deepEqual(di('2027-01-05'), { state: 'later', label: '05/01/2027' });
  assert.equal(di(null), null);
});

// ---------- listGroup ----------
test('listGroup buckets tasks by due date', function () {
  var g = function (due, status) { return C().listGroup(task({ due: due, status: status || 'todo' }), TODAY); };
  assert.equal(g('2026-12-01'), 'overdue');
  assert.equal(g('2026-12-07'), 'today');
  assert.equal(g('2026-12-08'), 'tomorrow');
  assert.equal(g('2026-12-14'), 'week');
  assert.equal(g('2026-12-15'), 'later');
  assert.equal(g(null), 'nodate');
  assert.equal(g('2026-12-01', 'done'), 'done');
});

// ---------- search ----------
test('matchesSearch ignores accents and case and needs every word', function () {
  var t = task({ title: 'Gửi báo cáo tuần', tags: ['dự-án'] });
  assert.ok(C().matchesSearch(t, 'bao cao'));
  assert.ok(C().matchesSearch(t, 'BÁO'));
  assert.ok(C().matchesSearch(t, 'du an'));
  assert.ok(!C().matchesSearch(t, 'bao thang'));
  assert.ok(C().matchesSearch(t, '  '));
});
test('matchesSearch also looks into notes and checklist items', function () {
  var t = task({ title: 'A', notes: 'liên hệ anh Nam', checklist: [{ id: 'c', text: 'Chuẩn bị slide', done: false }] });
  assert.ok(C().matchesSearch(t, 'nam'));
  assert.ok(C().matchesSearch(t, 'slide'));
  assert.ok(!C().matchesSearch(t, 'excel'));
});

// ---------- filters ----------
test('filter "today" keeps due today, overdue, in progress and done today', function () {
  var f = function (o) { return C().matchesFilter(task(o), 'today', TODAY); };
  assert.ok(f({ due: '2026-12-07' }));
  assert.ok(f({ due: '2026-12-05' }));
  assert.ok(f({ status: 'doing' }));
  assert.ok(f({ status: 'done', completedAt: at(2026, 12, 7, 8) }));
  assert.ok(!f({ due: '2026-12-08' }));
  assert.ok(!f({}));
  assert.ok(!f({ status: 'done', due: '2026-12-07', completedAt: at(2026, 12, 6, 23) }));
});
test('filter "week" keeps tasks due within 7 days and done in the last 7 days', function () {
  var f = function (o) { return C().matchesFilter(task(o), 'week', TODAY); };
  assert.ok(f({ due: '2026-12-14' }));
  assert.ok(!f({ due: '2026-12-15' }));
  assert.ok(f({ due: '2026-12-01' }));
  assert.ok(f({ status: 'doing' }));
  assert.ok(!f({}));
  assert.ok(f({ status: 'done', completedAt: at(2026, 12, 1) }));
  assert.ok(!f({ status: 'done', completedAt: at(2026, 11, 30) }));
});
test('filter "overdue" keeps only unfinished tasks past their due date', function () {
  var f = function (o) { return C().matchesFilter(task(o), 'overdue', TODAY); };
  assert.ok(f({ due: '2026-12-06' }));
  assert.ok(f({ due: '2026-12-06', status: 'doing' }));
  assert.ok(!f({ due: '2026-12-07' }));
  assert.ok(!f({ due: '2026-12-06', status: 'done', completedAt: at(2026, 12, 7) }));
});
test('filter "high" keeps only high priority; "all" keeps everything', function () {
  assert.ok(C().matchesFilter(task({ priority: 3 }), 'high', TODAY));
  assert.ok(!C().matchesFilter(task({ priority: 2 }), 'high', TODAY));
  assert.ok(C().matchesFilter(task({ status: 'done' }), 'all', TODAY));
});

// ---------- sorting ----------
test('sortActive "manual" orders by the order field', function () {
  var list = [task({ id: 'a', order: 2 }), task({ id: 'b', order: 0 }), task({ id: 'c', order: 1 })];
  assert.deepEqual(C().sortActive(list, 'manual').map(function (t) { return t.id; }), ['b', 'c', 'a']);
});
test('sortActive "priority" puts high first, then earlier due, undated last', function () {
  var list = [
    task({ id: 'low', priority: 1, due: '2026-12-08', order: 0 }),
    task({ id: 'highLate', priority: 3, due: '2026-12-20', order: 1 }),
    task({ id: 'highNoDue', priority: 3, due: null, order: 2 }),
    task({ id: 'highSoon', priority: 3, due: '2026-12-09', order: 3 })
  ];
  assert.deepEqual(C().sortActive(list, 'priority').map(function (t) { return t.id; }), ['highSoon', 'highLate', 'highNoDue', 'low']);
});
test('sortActive "due" puts the earliest due first and undated last, ties by priority', function () {
  var list = [
    task({ id: 'none', priority: 3, due: null, order: 0 }),
    task({ id: 'd9low', priority: 1, due: '2026-12-09', order: 1 }),
    task({ id: 'd8', priority: 0, due: '2026-12-08', order: 2 }),
    task({ id: 'd9high', priority: 3, due: '2026-12-09', order: 3 })
  ];
  assert.deepEqual(C().sortActive(list, 'due').map(function (t) { return t.id; }), ['d8', 'd9high', 'd9low', 'none']);
});
test('sortActive does not mutate its input', function () {
  var list = [task({ id: 'a', order: 1 }), task({ id: 'b', order: 0 })];
  C().sortActive(list, 'manual');
  assert.deepEqual(list.map(function (t) { return t.id; }), ['a', 'b']);
});
test('sortDone shows the most recently completed first', function () {
  var list = [
    task({ id: 'old', status: 'done', completedAt: 100 }),
    task({ id: 'new', status: 'done', completedAt: 300 }),
    task({ id: 'mid', status: 'done', completedAt: 200 })
  ];
  assert.deepEqual(C().sortDone(list).map(function (t) { return t.id; }), ['new', 'mid', 'old']);
});

// ---------- mutations ----------
test('createTask fills defaults and trims the title', function () {
  var t = C().createTask({ title: '  Viết kế hoạch  ', due: '2026-12-08', priority: 2, tags: ['a'], order: -1 }, 1234);
  assert.equal(t.title, 'Viết kế hoạch');
  assert.equal(t.status, 'todo');
  assert.equal(t.due, '2026-12-08');
  assert.equal(t.priority, 2);
  assert.deepEqual(t.tags, ['a']);
  assert.deepEqual(t.checklist, []);
  assert.equal(t.notes, '');
  assert.equal(t.order, -1);
  assert.equal(t.createdAt, 1234);
  assert.equal(t.updatedAt, 1234);
  assert.equal(t.completedAt, null);
  assert.ok(typeof t.id === 'string' && t.id.length >= 8, 'id');
});
test('createTask gives every task a distinct id', function () {
  var ids = {};
  for (var i = 0; i < 50; i++) ids[C().createTask({ title: 'x' }, 1).id] = true;
  assert.equal(Object.keys(ids).length, 50);
});
test('withStatus stamps completedAt when finished and clears it when reopened', function () {
  var t = task({ id: 'a' });
  var done = C().withStatus(t, 'done', 500);
  assert.equal(done.status, 'done');
  assert.equal(done.completedAt, 500);
  assert.equal(done.updatedAt, 500);
  assert.equal(t.status, 'todo', 'original untouched');
  var reopened = C().withStatus(done, 'todo', 600);
  assert.equal(reopened.completedAt, null);
  assert.equal(reopened.updatedAt, 600);
});
test('withStatus keeps the original completion time when already done', function () {
  var t = task({ status: 'done', completedAt: 100, updatedAt: 100 });
  assert.equal(C().withStatus(t, 'done', 900).completedAt, 100);
});
test('moveTask reorders cards within a column', function () {
  var list = [task({ id: 'A', order: 0 }), task({ id: 'B', order: 1 }), task({ id: 'C', order: 2 })];
  assert.deepEqual(orders(C().moveTask(list, 'C', 'todo', 'A', 1000)), { A: 1, B: 2, C: 0 });
  assert.deepEqual(orders(C().moveTask(list, 'A', 'todo', null, 1000)), { A: 2, B: 0, C: 1 });
});
test('moveTask into another column appends at the end and updates the status', function () {
  var list = [task({ id: 'A', order: 0 }), task({ id: 'D', status: 'doing', order: 0 })];
  var out = C().moveTask(list, 'A', 'doing', null, 1000);
  var A = out.filter(function (t) { return t.id === 'A'; })[0];
  assert.equal(A.status, 'doing');
  assert.equal(A.order, 1);
  assert.equal(A.updatedAt, 1000);
  assert.equal(list[0].status, 'todo', 'input untouched');
});
test('moveTask into Xong stamps the completion time', function () {
  var out = C().moveTask([task({ id: 'A' })], 'A', 'done', null, 4242);
  assert.equal(out[0].completedAt, 4242);
});
test('moveTask with an unknown id changes nothing', function () {
  var list = [task({ id: 'A', order: 5 })];
  assert.deepEqual(C().moveTask(list, 'nope', 'doing', null, 1), list);
});
test('topOrder puts a new card above the first card of the column', function () {
  var list = [task({ id: 'A', order: 3 }), task({ id: 'B', order: -2 }), task({ id: 'X', status: 'doing', order: -10 })];
  assert.equal(C().topOrder(list, 'todo'), -3);
  assert.equal(C().topOrder([], 'todo'), 0);
});

// ---------- data ----------
test('sanitizeTask rejects entries without a title', function () {
  assert.equal(C().sanitizeTask({ title: '   ' }, 1), null);
  assert.equal(C().sanitizeTask(null, 1), null);
  assert.equal(C().sanitizeTask('text', 1), null);
});
test('titles are kept on one line, as the title field shows them', function () {
  assert.equal(C().sanitizeTask({ id: 'a', title: '  Dòng 1\n  dòng\t2 ' }, 1).title, 'Dòng 1 dòng 2');
  assert.equal(C().createTask({ title: 'A\r\nB' }, 1).title, 'A B');
});
test('sanitizeTask repairs invalid fields', function () {
  var t = C().sanitizeTask({
    id: 'k1', title: ' A ', status: 'weird', priority: 9, due: '2026-02-30',
    tags: ['X', 3, '', '#x'], checklist: [{ text: 'ok', done: 1 }, { text: '' }, 'bad'],
    order: 'z', createdAt: 'no'
  }, 777);
  assert.equal(t.id, 'k1');
  assert.equal(t.title, 'A');
  assert.equal(t.notes, '');
  assert.equal(t.status, 'todo');
  assert.equal(t.priority, 0);
  assert.equal(t.due, null);
  assert.deepEqual(t.tags, ['x', '3']);
  assert.equal(t.checklist.length, 1);
  assert.equal(t.checklist[0].text, 'ok');
  assert.equal(t.checklist[0].done, true);
  assert.ok(typeof t.checklist[0].id === 'string' && t.checklist[0].id.length > 0, 'checklist id');
  assert.equal(t.order, 0);
  assert.equal(t.createdAt, 777);
  assert.equal(t.updatedAt, 777);
  assert.equal(t.completedAt, null);
});
test('sanitizeTask gives a done task without completedAt its update time', function () {
  var t = C().sanitizeTask({ id: 'd', title: 'D', status: 'done', updatedAt: 55, createdAt: 50 }, 999);
  assert.equal(t.completedAt, 55);
});
test('parseImport accepts a backup object or a bare array', function () {
  var a = C().parseImport(JSON.stringify({ app: 'quan-ly-cong-viec', tasks: [{ id: '1', title: 'A' }] }), 5);
  var b = C().parseImport(JSON.stringify([{ id: '2', title: 'B' }, { title: '' }]), 5);
  assert.deepEqual(a.map(function (t) { return t.id; }), ['1']);
  assert.deepEqual(b.map(function (t) { return t.id; }), ['2']);
});
test('parseImport rejects invalid JSON and unexpected shapes', function () {
  assert.throws(function () { C().parseImport('{oops', 1); }, /JSON/);
  assert.throws(function () { C().parseImport('{"foo": 1}', 1); }, /định dạng/);
});
test('mergeTasks adds new tasks and keeps the newer version of shared ones', function () {
  var current = [task({ id: 'a', title: 'A1', updatedAt: 10 }), task({ id: 'b', title: 'B-current', updatedAt: 50 })];
  var incoming = [task({ id: 'a', title: 'A2', updatedAt: 20 }), task({ id: 'b', title: 'B-old', updatedAt: 40 }), task({ id: 'c', title: 'C', updatedAt: 5 })];
  var r = C().mergeTasks(current, incoming);
  assert.deepEqual(r.tasks.map(function (t) { return t.title; }), ['A2', 'B-current', 'C']);
  assert.equal(r.added, 1);
  assert.equal(r.updated, 1);
});
test('tagCounts lists tags of unfinished tasks, most used first', function () {
  var list = [task({ tags: ['b', 'a'] }), task({ tags: ['b'] }), task({ tags: ['z'], status: 'done' })];
  assert.deepEqual(C().tagCounts(list), [{ tag: 'b', count: 2 }, { tag: 'a', count: 1 }]);
});
test('computeStats counts columns, overdue, due today and completions', function () {
  var list = [
    task({ id: '1', due: '2026-12-05' }),
    task({ id: '2', due: '2026-12-07', status: 'doing' }),
    task({ id: '3', due: '2026-12-07' }),
    task({ id: '4', status: 'done', completedAt: at(2026, 12, 7, 8) }),
    task({ id: '5', status: 'done', completedAt: at(2026, 12, 7, 0, 1) }),
    task({ id: '6', status: 'done', completedAt: at(2026, 12, 6, 22) })
  ];
  assert.deepEqual(C().computeStats(list, TODAY), { todo: 2, doing: 1, done: 3, overdue: 1, dueToday: 2, doneToday: 2, doneWeek: 2 });
});
test('loadState returns an empty board on first run', function () {
  var r = C().loadState(null, 1);
  assert.deepEqual(r.state.tasks, []);
  assert.equal(r.state.prefs.view, 'board');
  assert.equal(r.error, null);
});
test('loadState flags corrupt storage instead of throwing', function () {
  var r = C().loadState('{not json', 1);
  assert.equal(r.error, 'corrupt');
  assert.deepEqual(r.state.tasks, []);
});
test('loadState keeps valid prefs and sanitizes tasks', function () {
  var raw = JSON.stringify({ version: 1, tasks: [{ id: 'a', title: 'A' }, { title: '' }], prefs: { view: 'list', sort: 'due', theme: 'dark', lastExport: 99 } });
  var r = C().loadState(raw, 1);
  assert.deepEqual(r.state.tasks.map(function (t) { return t.id; }), ['a']);
  assert.deepEqual(r.state.prefs, { view: 'list', sort: 'due', theme: 'dark', lastExport: 99 });
});
test('loadState replaces unknown pref values with defaults', function () {
  var r = C().loadState(JSON.stringify({ tasks: [], prefs: { view: 'grid', sort: 'random', theme: 'blue', lastExport: 'x' } }), 1);
  assert.deepEqual(r.state.prefs, { view: 'board', sort: 'manual', theme: null, lastExport: null });
});
test('serialize round-trips through loadState', function () {
  var state = { tasks: [task({ id: 'r1', title: 'Round', due: '2026-12-09', tags: ['t'] })], prefs: { view: 'list', sort: 'priority', theme: 'light', lastExport: null } };
  var back = C().loadState(C().serialize(state), 1).state;
  assert.equal(back.tasks[0].title, 'Round');
  assert.equal(back.tasks[0].due, '2026-12-09');
  assert.deepEqual(back.prefs, state.prefs);
});
