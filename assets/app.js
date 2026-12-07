/*!
 * Quản lý công việc — giao diện. Logic thuần nằm trong core.js (window.TaskCore).
 */
(function () {
  'use strict';

  const C = window.TaskCore;
  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));

  // ?ns=ten lets one browser keep several separate boards (and keeps tests away from real data).
  const NS = (new URLSearchParams(location.search).get('ns') || '').replace(/[^\w-]/g, '').slice(0, 40);
  const KEY = 'qlcv:v1' + (NS ? ':' + NS : '');
  const DONE_LIMIT = 20;
  const WIP_LIMIT = 3;
  const PRIO_LABEL = ['không', 'thấp', 'trung bình', 'cao'];
  const PRIO_SHORT = ['', 'Thấp', 'TB', 'Cao'];
  const STATUS_LABEL = { todo: 'Cần làm', doing: 'Đang làm', done: 'Xong' };
  const COLUMN_EMPTY = {
    todo: 'Chưa có việc nào ở đây.',
    doing: 'Kéo thẻ vào đây, hoặc bấm ▶ trên thẻ để bắt đầu.',
    done: 'Việc hoàn thành sẽ nằm ở đây.'
  };
  const GROUPS = [
    ['overdue', 'Quá hạn'], ['today', 'Hôm nay'], ['tomorrow', 'Ngày mai'], ['week', '7 ngày tới'],
    ['later', 'Sau này'], ['nodate', 'Không có hạn'], ['done', 'Đã xong']
  ];
  const HINT = '<span class="hint">Mẹo: <code>@mai</code> <code>@t6</code> <code>@25/12</code> đặt hạn · ' +
    '<code>!cao</code> <code>!tb</code> <code>!thấp</code> ưu tiên · <code>#nhãn</code> gắn nhãn · ' +
    'phím <kbd>N</kbd> để gõ nhanh</span>';

  const svg = (body, cls) => `<svg class="ic${cls ? ' ' + cls : ''}" viewBox="0 0 24 24" aria-hidden="true">${body}</svg>`;
  const ICON = {
    cal: svg('<rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/>'),
    flag: svg('<path d="M5.5 21V4.5h11l-2.2 4 2.2 4h-11"/>'),
    check: svg('<rect x="3.5" y="3.5" width="17" height="17" rx="3.5"/><path d="m8.5 12.2 2.4 2.4 4.6-5.2"/>'),
    note: svg('<path d="M6 7h12M6 12h12M6 17h7"/>'),
    play: svg('<path d="M8.5 6.2v11.6L18 12z"/>', 'fill'),
    back: svg('<path d="M9.5 14.5 5 10l4.5-4.5"/><path d="M5 10h9.5a5 5 0 0 1 0 10H12"/>'),
    x: svg('<path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>')
  };

  let state = { tasks: [], prefs: C.defaultPrefs() };
  const ui = {
    filter: 'all', tag: null, query: '', showAllDone: false, showDoneGroup: false,
    editingId: null, draftChecklist: [], dragId: null, lastToday: C.todayKey(), sortHintShown: false
  };

  // ---------- helpers ----------
  const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ESC[c]);
  const fmtDate = (key) => key.slice(8, 10) + '/' + key.slice(5, 7) + '/' + key.slice(0, 4);
  const fmtTime = (ms) => new Date(ms).toLocaleString('vi-VN', {
    hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric'
  });
  const shorten = (s, n) => (s.length > n ? s.slice(0, n - 1) + '…' : s);
  const findTask = (id) => state.tasks.find((t) => t.id === id);
  const cardEl = (id) => $('.card[data-id="' + CSS.escape(id) + '"]');

  // ---------- storage ----------
  function load() {
    let raw = null;
    try {
      raw = localStorage.getItem(KEY);
    } catch (e) {
      return 'Trình duyệt đang chặn bộ nhớ (localStorage), việc sẽ không được lưu lại.';
    }
    const r = C.loadState(raw, Date.now());
    state = r.state;
    if (r.error === 'corrupt') {
      // Never silently throw away what was there: park it under another key first.
      try { localStorage.setItem(KEY + ':corrupt-' + Date.now(), raw); } catch (e) { /* storage full */ }
      save();
      return 'Dữ liệu đã lưu bị hỏng nên đã được cất riêng một bản. Bắt đầu với bảng trống.';
    }
    return null;
  }

  function save() {
    try {
      localStorage.setItem(KEY, C.serialize(state));
      return true;
    } catch (e) {
      toast('Không lưu được: bộ nhớ trình duyệt đã đầy hoặc bị chặn.');
      return false;
    }
  }

  function setTasks(tasks) {
    state.tasks = tasks;
    save();
    render();
  }

  function setPref(name, value) {
    state.prefs = Object.assign({}, state.prefs, { [name]: value });
    save();
  }

  // ---------- visibility ----------
  function isVisible(t, today) {
    return C.matchesFilter(t, ui.filter, today) &&
      (!ui.tag || t.tags.indexOf(ui.tag) >= 0) &&
      C.matchesSearch(t, ui.query);
  }
  const isFiltering = () => ui.filter !== 'all' || !!ui.tag || !!ui.query.trim();

  // ---------- rendering ----------
  function cardLabel(t, info) {
    const parts = [t.title, STATUS_LABEL[t.status]];
    if (info) parts.push('hạn ' + info.label.toLowerCase());
    if (t.priority) parts.push('ưu tiên ' + PRIO_LABEL[t.priority]);
    if (t.tags.length) parts.push('nhãn ' + t.tags.join(', '));
    return parts.join(' · ');
  }

  function cardHTML(t, today, opts) {
    const done = t.status === 'done';
    const info = C.dueInfo(t.due, today);
    const chips = [];
    if (opts.list && t.status === 'doing') chips.push('<span class="chip chip-doing">Đang làm</span>');
    if (info) {
      chips.push(`<span class="chip chip-due due-${done ? 'done' : info.state}" title="Hạn chót ${fmtDate(t.due)}">${ICON.cal}${esc(info.label)}</span>`);
    }
    if (t.priority) {
      chips.push(`<span class="chip chip-prio p${t.priority}" title="Ưu tiên ${PRIO_LABEL[t.priority]}">${ICON.flag}${PRIO_SHORT[t.priority]}</span>`);
    }
    if (t.checklist.length) {
      const n = t.checklist.filter((c) => c.done).length;
      const all = n === t.checklist.length ? ' all' : '';
      chips.push(`<span class="chip chip-check${all}" title="Các bước đã xong">${ICON.check}${n}/${t.checklist.length}</span>`);
    }
    if (t.notes.trim()) chips.push(`<span class="chip chip-notes" title="Có ghi chú">${ICON.note}</span>`);
    t.tags.forEach((tag) => chips.push(`<span class="chip chip-tag">#${esc(tag)}</span>`));

    let action = '';
    if (t.status === 'todo') {
      action = `<button type="button" class="card-act" data-act="start" title="Bắt đầu làm (S)" aria-label="Bắt đầu làm">${ICON.play}</button>`;
    } else if (t.status === 'doing') {
      action = `<button type="button" class="card-act" data-act="pause" title="Đưa về Cần làm (S)" aria-label="Đưa về Cần làm">${ICON.back}</button>`;
    }
    const cls = 'card prio-' + t.priority + (done ? ' is-done' : '') + (!done && info ? ' due-' + info.state : '');
    return `<article class="${cls}" data-id="${esc(t.id)}" tabindex="0"${opts.draggable ? ' draggable="true"' : ''} aria-label="${esc(cardLabel(t, info))}">` +
      `<input type="checkbox" class="card-check"${done ? ' checked' : ''} aria-label="Hoàn thành: ${esc(t.title)}">` +
      `<div class="card-main"><div class="card-title">${esc(t.title)}</div>` +
      (chips.length ? `<div class="card-meta">${chips.join('')}</div>` : '') +
      `</div>${action}</article>`;
  }

  function render() {
    const today = C.todayKey();
    ui.lastToday = today;
    const active = document.activeElement;
    const focusCard = active && active.closest ? active.closest('.card') : null;
    const focus = focusCard ? { id: focusCard.dataset.id, check: active.classList.contains('card-check') } : null;

    const hasTasks = state.tasks.length > 0;
    const isList = state.prefs.view === 'list';
    $('#empty').hidden = hasTasks;
    $('.toolbar').hidden = !hasTasks;
    $('#stats').hidden = !hasTasks;
    $('#board').hidden = !hasTasks || isList;
    $('#list').hidden = !hasTasks || !isList;
    $('#view-board').setAttribute('aria-pressed', String(!isList));
    $('#view-list').setAttribute('aria-pressed', String(isList));
    $('#sort').value = state.prefs.sort;

    if (hasTasks) {
      renderFilters(today);
      renderStats(today);
      const visible = state.tasks.filter((t) => isVisible(t, today));
      if (isList) renderList(visible, today);
      else renderBoard(visible, today);
    }

    if (focus) {
      const el = cardEl(focus.id);
      if (el) (focus.check ? el.querySelector('.card-check') : el).focus({ preventScroll: true });
    }
  }

  function renderFilters(today) {
    const active = state.tasks.filter((t) => t.status !== 'done');
    $$('.filter-chip').forEach((chip) => {
      const f = chip.dataset.filter;
      chip.setAttribute('aria-pressed', String(ui.filter === f));
      const badge = chip.querySelector('.count');
      if (!badge) return;
      const n = active.filter((t) => C.matchesFilter(t, f, today)).length;
      badge.textContent = n ? String(n) : '';
      chip.classList.toggle('has-overdue', f === 'overdue' && n > 0);
    });

    const tags = C.tagCounts(state.tasks);
    if (ui.tag && !tags.some((x) => x.tag === ui.tag)) tags.unshift({ tag: ui.tag, count: 0 });
    const box = $('#tag-filters');
    box.hidden = !tags.length;
    box.innerHTML = tags.map((x) =>
      `<button type="button" class="tag-chip" data-tag="${esc(x.tag)}" aria-pressed="${ui.tag === x.tag}">#${esc(x.tag)}` +
      (x.count ? `<span class="count">${x.count}</span>` : '') + '</button>'
    ).join('');
  }

  function renderStats(today) {
    const s = C.computeStats(state.tasks, today);
    const activeToday = state.tasks.filter((t) => t.status !== 'done' && C.matchesFilter(t, 'today', today)).length;
    const total = activeToday + s.doneToday;
    const pct = total ? Math.round((s.doneToday / total) * 100) : 0;
    const cheer = total && s.doneToday === total ? ' — xong hết rồi!' : '';
    const el = $('#stats');
    el.innerHTML =
      `<div class="stat stat-today"><span class="ring" aria-hidden="true"></span><div>` +
        `<div class="stat-num"><span class="today-done">${s.doneToday}/${total}</span></div>` +
        `<div class="stat-label">việc hôm nay${cheer}</div></div></div>` +
      `<div class="stat${s.overdue ? ' bad' : ''}"><div><div class="stat-num">${s.overdue}</div><div class="stat-label">quá hạn</div></div></div>` +
      `<div class="stat"><div><div class="stat-num">${s.doing}</div><div class="stat-label">đang làm</div></div></div>` +
      `<div class="stat stat-todo"><div><div class="stat-num">${s.todo}</div><div class="stat-label">cần làm</div></div></div>` +
      `<div class="stat good"><div><div class="stat-num">${s.doneWeek}</div><div class="stat-label">xong tuần này</div></div></div>`;
    el.querySelector('.ring').style.setProperty('--p', String(pct));
  }

  function renderBoard(visible, today) {
    C.STATUSES.forEach((status) => {
      const col = $('.column[data-status="' + status + '"]');
      const items = visible.filter((t) => t.status === status);
      let list = status === 'done' ? C.sortDone(items) : C.sortActive(items, state.prefs.sort);
      let more = 0;
      if (status === 'done' && !ui.showAllDone && list.length > DONE_LIMIT) {
        more = list.length - DONE_LIMIT;
        list = list.slice(0, DONE_LIMIT);
      }
      col.querySelector('.column-count').textContent = String(items.length);
      if (status === 'doing') col.classList.toggle('over-limit', items.length > WIP_LIMIT);
      col.querySelector('.cards').innerHTML = list.length
        ? list.map((t) => cardHTML(t, today, { draggable: true })).join('') +
          (more ? `<button type="button" class="show-more" data-action="show-done">Hiện thêm ${more} việc</button>` : '')
        : `<p class="col-empty">${isFiltering() ? 'Không có việc phù hợp với bộ lọc.' : COLUMN_EMPTY[status]}</p>`;
    });
    $('.column[data-status="done"] [data-action="clear-done"]').hidden = !state.tasks.some((t) => t.status === 'done');
  }

  function renderList(visible, today) {
    const buckets = {};
    GROUPS.forEach(([g]) => { buckets[g] = []; });
    visible.forEach((t) => buckets[C.listGroup(t, today)].push(t));
    const mode = state.prefs.sort === 'priority' ? 'priority' : 'due';
    const html = GROUPS.filter(([g]) => buckets[g].length).map(([g, label]) => {
      const all = g === 'done' ? C.sortDone(buckets[g]) : C.sortActive(buckets[g], mode);
      const items = g === 'done' && !ui.showAllDone ? all.slice(0, DONE_LIMIT) : all;
      const body = items.map((t) => cardHTML(t, today, { list: true })).join('') +
        (items.length < all.length ? `<button type="button" class="show-more" data-action="show-done">Hiện thêm ${all.length - items.length} việc</button>` : '');
      const head = `<h2 class="group-title">${label}</h2><span class="group-count">${all.length}</span>`;
      if (g === 'done') {
        return `<details class="group" data-group="done"${ui.showDoneGroup ? ' open' : ''}>` +
          `<summary class="group-head">${head}</summary><div class="group-body">${body}</div></details>`;
      }
      return `<section class="group" data-group="${g}"><header class="group-head">${head}</header>` +
        `<div class="group-body">${body}</div></section>`;
    }).join('');
    $('#list').innerHTML = html || '<p class="col-empty">Không có việc phù hợp với bộ lọc.</p>';
  }

  function renderPreview() {
    const input = $('#quick-input');
    input.removeAttribute('aria-invalid');
    const box = $('#quick-preview');
    if (!input.value.trim()) {
      box.innerHTML = HINT;
      return;
    }
    const today = C.todayKey();
    const p = C.parseQuickAdd(input.value, today);
    const chips = [];
    if (p.due) {
      const info = C.dueInfo(p.due, today);
      chips.push(`<span class="chip chip-due due-${info.state}">${ICON.cal}${esc(info.label)} · ${fmtDate(p.due)}</span>`);
    }
    if (p.priority) chips.push(`<span class="chip chip-prio p${p.priority}">${ICON.flag}Ưu tiên ${PRIO_LABEL[p.priority]}</span>`);
    p.tags.forEach((tag) => chips.push(`<span class="chip chip-tag">#${esc(tag)}</span>`));
    box.innerHTML = chips.length ? '<span class="preview-label">Hiểu là:</span>' + chips.join('') : HINT;
  }

  // ---------- task actions ----------
  function firstIdIn(status, exceptId) {
    const col = C.sortActive(state.tasks.filter((t) => t.status === status && t.id !== exceptId), 'manual');
    return col.length ? col[0].id : null;
  }

  /** Move a task to another column; it lands on top of that column so it is easy to spot. */
  function setStatus(id, status) {
    const t = findTask(id);
    if (!t || t.status === status) return;
    const now = Date.now();
    if (status === 'done') setTasks(state.tasks.map((x) => (x.id === id ? C.withStatus(x, 'done', now) : x)));
    else setTasks(C.moveTask(state.tasks, id, status, firstIdIn(status, id), now));
  }

  function addFromQuickInput() {
    const input = $('#quick-input');
    const today = C.todayKey();
    const p = C.parseQuickAdd(input.value, today);
    if (!p.title) {
      input.setAttribute('aria-invalid', 'true');
      if (input.value.trim()) toast('Hãy nhập tên công việc, không chỉ có @ngày, !ưu tiên hay #nhãn.');
      input.focus();
      return;
    }
    // Keep the new task visible under the active filter when that is unambiguous.
    if (!p.due && ui.filter === 'today') p.due = today;
    if (!p.priority && ui.filter === 'high') p.priority = 3;
    if (ui.tag && p.tags.indexOf(ui.tag) < 0) p.tags.push(ui.tag);
    const task = C.createTask(Object.assign({}, p, { status: 'todo', order: C.topOrder(state.tasks, 'todo') }), Date.now());
    setTasks(state.tasks.concat(task));
    input.value = '';
    renderPreview();
    if (!isVisible(task, today)) {
      toast('Đã thêm, nhưng việc này đang bị ẩn bởi bộ lọc hoặc ô tìm kiếm.');
    } else {
      const el = cardEl(task.id);
      if (el) el.classList.add('flash');
    }
  }

  function removeTasks(ids, message) {
    const gone = state.tasks.filter((t) => ids.indexOf(t.id) >= 0);
    if (!gone.length) return;
    setTasks(state.tasks.filter((t) => ids.indexOf(t.id) < 0));
    toast(message, () => {
      const present = new Set(state.tasks.map((t) => t.id));
      setTasks(state.tasks.concat(gone.filter((t) => !present.has(t.id))));
    });
  }

  function clearDone() {
    const ids = state.tasks.filter((t) => t.status === 'done').map((t) => t.id);
    if (!ids.length) {
      toast('Chưa có việc nào xong để dọn.');
      return;
    }
    removeTasks(ids, 'Đã xóa ' + ids.length + ' việc đã xong.');
  }

  function addSamples() {
    const today = C.todayKey();
    const now = Date.now();
    const samples = [
      { title: 'Lên kế hoạch cho tuần này', status: 'doing', due: today, priority: 2, tags: ['kế-hoạch'],
        steps: ['Xem lại việc tuần trước', 'Chọn 3 việc quan trọng nhất'] },
      { title: 'Gửi báo cáo tiến độ cho sếp', due: C.addDays(today, 1), priority: 3, tags: ['báo-cáo'] },
      { title: 'Trả lời email khách hàng', due: C.addDays(today, -1), priority: 2, tags: ['khách-hàng'] },
      { title: 'Kéo thẻ này sang cột “Đang làm” thử xem' },
      { title: 'Đọc tài liệu dự án mới', due: C.addDays(today, 3), priority: 1, tags: ['học'],
        notes: 'Bấm vào thẻ để xem và sửa chi tiết: hạn chót, nhãn, các bước nhỏ, ghi chú.' },
      { title: 'Mở trang Quản lý công việc lần đầu', status: 'done' }
    ];
    const created = samples.map((s, i) => {
      const t = C.createTask(Object.assign({}, s, { order: i }), now - (samples.length - i) * 1000);
      if (s.steps) t.checklist = s.steps.map((text, k) => ({ id: C.uid(), text, done: k === 0 }));
      return t;
    });
    setTasks(state.tasks.concat(created));
    toast('Đã thêm ' + created.length + ' việc mẫu. Xóa chúng bất cứ lúc nào.');
  }

  // ---------- export / import ----------
  function exportData() {
    const now = Date.now();
    const data = { app: 'quan-ly-cong-viec', version: 1, exportedAt: new Date(now).toISOString(), tasks: state.tasks };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'cong-viec-' + C.todayKey(now) + '.json';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
    setPref('lastExport', now);
    toast('Đã xuất ' + state.tasks.length + ' việc ra file ' + a.download + '.');
  }

  async function importFile(file) {
    try {
      const incoming = C.parseImport(await file.text(), Date.now());
      const r = C.mergeTasks(state.tasks, incoming);
      setTasks(r.tasks);
      toast('Đã nhập: ' + r.added + ' việc mới, ' + r.updated + ' việc được cập nhật.');
    } catch (err) {
      toast('Không nhập được: ' + err.message + '.');
    }
  }

  function updateLastExport() {
    const t = state.prefs.lastExport;
    let text = 'chưa sao lưu';
    if (t) {
      const days = C.diffDays(C.todayKey(t), C.todayKey());
      text = days <= 0 ? 'hôm nay' : days === 1 ? 'hôm qua' : days + ' ngày trước';
    }
    $('#last-export').textContent = text;
  }

  // ---------- toast ----------
  let toastTimer = 0;
  function toast(message, undo) {
    const el = $('#toast');
    el.querySelector('.toast-msg').textContent = message;
    const btn = el.querySelector('.toast-undo');
    btn.hidden = !undo;
    btn.onclick = undo ? () => { hideToast(); undo(); } : null;
    el.hidden = false;
    el.classList.remove('show');
    void el.offsetWidth; // restart the slide-in
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(hideToast, undo ? 7000 : 4500);
  }
  function hideToast() {
    clearTimeout(toastTimer);
    const el = $('#toast');
    el.classList.remove('show');
    el.hidden = true;
  }

  // ---------- menu ----------
  function openMenu() {
    updateLastExport();
    $('#menu').hidden = false;
    $('#menu-btn').setAttribute('aria-expanded', 'true');
  }
  function closeMenu() {
    if ($('#menu').hidden) return;
    $('#menu').hidden = true;
    $('#menu-btn').setAttribute('aria-expanded', 'false');
  }

  function runAction(name) {
    switch (name) {
      case 'export': exportData(); break;
      case 'import': $('#import-file').click(); break;
      case 'clear-done': clearDone(); break;
      case 'help': $('#help-dialog').showModal(); break;
      case 'sample': addSamples(); break;
      case 'focus-add': $('#quick-input').focus(); break;
      case 'show-done': ui.showAllDone = true; render(); break;
      default: break;
    }
  }

  // ---------- editor ----------
  const dlg = $('#task-dialog');

  function renderChecklist() {
    $('#f-checklist').innerHTML = ui.draftChecklist.map((c) =>
      `<li data-cid="${esc(c.id)}">` +
      `<input type="checkbox" class="ci-done"${c.done ? ' checked' : ''} aria-label="Đã xong bước này">` +
      `<input type="text" class="ci-text" value="${esc(c.text)}" aria-label="Nội dung bước">` +
      `<button type="button" class="icon-btn sm ci-del" aria-label="Xóa bước">${ICON.x}</button></li>`
    ).join('');
  }

  function openEditor(id) {
    const t = findTask(id);
    if (!t) return;
    ui.editingId = id;
    ui.draftChecklist = t.checklist.map((c) => Object.assign({}, c));
    const title = $('#f-title');
    title.value = t.title;
    title.removeAttribute('aria-invalid');
    $('#task-form input[name="status"][value="' + t.status + '"]').checked = true;
    $('#task-form input[name="priority"][value="' + t.priority + '"]').checked = true;
    $('#f-due').value = t.due || '';
    $('#f-tags').value = t.tags.join(', ');
    $('#f-notes').value = t.notes;
    $('#f-check-new').value = '';
    renderChecklist();
    $('#f-meta').textContent = (t.createdAt > 1e12 ? 'Tạo lúc ' + fmtTime(t.createdAt) : '') +
      (t.completedAt > 1e12 ? ' · Hoàn thành lúc ' + fmtTime(t.completedAt) : '');
    dlg.showModal();
    title.focus();
  }

  function closeEditor() {
    if (dlg.open) dlg.close();
  }

  function addChecklistItem(input) {
    const text = input.value.trim();
    if (!text) return;
    ui.draftChecklist.push({ id: C.uid(), text, done: false });
    input.value = '';
    renderChecklist();
  }

  function saveEditor() {
    const t = findTask(ui.editingId);
    if (!t) {
      closeEditor();
      return;
    }
    const titleInput = $('#f-title');
    const title = titleInput.value.trim();
    if (!title) {
      titleInput.setAttribute('aria-invalid', 'true');
      titleInput.focus();
      return;
    }
    addChecklistItem($('#f-check-new')); // typed but not yet confirmed with Enter
    const form = $('#task-form');
    const status = form.elements.status.value || t.status;
    const priority = Number(form.elements.priority.value) || 0;
    const due = $('#f-due').value;
    const now = Date.now();
    const next = Object.assign({}, t, {
      title,
      priority,
      due: C.isValidKey(due) ? due : null,
      tags: C.parseTagInput($('#f-tags').value),
      notes: $('#f-notes').value,
      checklist: ui.draftChecklist
        .map((c) => ({ id: c.id, text: c.text.trim(), done: !!c.done }))
        .filter((c) => c.text),
      updatedAt: now
    });
    let tasks = state.tasks.map((x) => (x.id === t.id ? next : x));
    if (status !== t.status) {
      tasks = status === 'done'
        ? tasks.map((x) => (x.id === t.id ? C.withStatus(x, 'done', now) : x))
        : C.moveTask(tasks, t.id, status, firstIdIn(status, t.id), now);
    }
    const returnTo = t.id;
    closeEditor();
    setTasks(tasks);
    const el = cardEl(returnTo);
    if (el) el.focus({ preventScroll: true });
  }

  // ---------- drag & drop (desktop) ----------
  let placeholder = null;

  function cardBelow(zone, y) {
    const cards = $$('.card', zone).filter((c) => c.dataset.id !== ui.dragId);
    for (const c of cards) {
      const r = c.getBoundingClientRect();
      if (y < r.top + r.height / 2) return c;
    }
    return null;
  }

  function endDrag() {
    ui.dragId = null;
    if (placeholder) placeholder.remove();
    $$('.card.dragging').forEach((el) => el.classList.remove('dragging'));
    $$('.cards.drag-over').forEach((el) => el.classList.remove('drag-over'));
  }

  function bindDragAndDrop() {
    const board = $('#board');
    board.addEventListener('dragstart', (e) => {
      const card = e.target.closest && e.target.closest('.card');
      if (!card) return;
      ui.dragId = card.dataset.id;
      if (e.dataTransfer) {
        e.dataTransfer.effectAllowed = 'move';
        try { e.dataTransfer.setData('text/plain', card.querySelector('.card-title').textContent); } catch (err) { /* ignore */ }
      }
      setTimeout(() => card.classList.add('dragging'), 0);
    });
    board.addEventListener('dragover', (e) => {
      if (!ui.dragId) return;
      const zone = e.target.closest && e.target.closest('.cards');
      if (!zone) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
      $$('.cards.drag-over').forEach((z) => { if (z !== zone) z.classList.remove('drag-over'); });
      zone.classList.add('drag-over');
      if (!placeholder) {
        placeholder = document.createElement('div');
        placeholder.className = 'drop-ph';
      }
      const before = cardBelow(zone, e.clientY);
      if (before) zone.insertBefore(placeholder, before);
      else zone.appendChild(placeholder);
    });
    board.addEventListener('dragleave', (e) => {
      const zone = e.target.closest && e.target.closest('.cards');
      if (zone && !zone.contains(e.relatedTarget)) {
        zone.classList.remove('drag-over');
        if (placeholder && placeholder.parentNode === zone) placeholder.remove();
      }
    });
    board.addEventListener('drop', (e) => {
      const zone = e.target.closest && e.target.closest('.cards');
      const id = ui.dragId;
      if (!zone || !id) return;
      e.preventDefault();
      const before = cardBelow(zone, e.clientY);
      const status = zone.dataset.status;
      const t = findTask(id);
      endDrag();
      if (!t) return;
      if (t.status === status && state.prefs.sort !== 'manual' && !ui.sortHintShown) {
        ui.sortHintShown = true;
        toast('Đang sắp xếp tự động. Chọn “Thủ công (kéo thả)” ở mục Sắp xếp để tự xếp thứ tự.');
      }
      setTasks(C.moveTask(state.tasks, id, status, before ? before.dataset.id : null, Date.now()));
    });
    board.addEventListener('dragend', endDrag);
  }

  // ---------- keyboard ----------
  function focusNeighbor(card, key) {
    if (key === 'ArrowUp' || key === 'ArrowDown') {
      const scope = state.prefs.view === 'list' ? $('#list') : card.closest('.cards');
      const cards = $$('.card', scope);
      const next = cards[cards.indexOf(card) + (key === 'ArrowDown' ? 1 : -1)];
      if (next) next.focus();
      return;
    }
    if (state.prefs.view !== 'board') return;
    const cols = $$('#board .cards');
    const ci = cols.indexOf(card.closest('.cards'));
    const idx = $$('.card', cols[ci]).indexOf(card);
    const step = key === 'ArrowRight' ? 1 : -1;
    for (let j = ci + step; j >= 0 && j < cols.length; j += step) {
      const cards = $$('.card', cols[j]);
      if (cards.length) {
        cards[Math.min(idx, cards.length - 1)].focus();
        return;
      }
    }
  }

  function onCardKey(e, card) {
    const id = card.dataset.id;
    const t = findTask(id);
    if (!t) return false;
    switch (e.key) {
      case 'Enter':
        openEditor(id);
        break;
      case 'x': case 'X': case ' ':
        setStatus(id, t.status === 'done' ? 'todo' : 'done');
        break;
      case 's': case 'S':
        if (t.status !== 'done') setStatus(id, t.status === 'todo' ? 'doing' : 'todo');
        break;
      case 'Delete': case 'Backspace':
        removeTasks([id], 'Đã xóa “' + shorten(t.title, 40) + '”.');
        break;
      case 'ArrowUp': case 'ArrowDown': case 'ArrowLeft': case 'ArrowRight':
        focusNeighbor(card, e.key);
        break;
      default:
        return false;
    }
    e.preventDefault();
    return true;
  }

  function onKeydown(e) {
    if (e.key === 'Escape' && !$('#menu').hidden) {
      closeMenu();
      $('#menu-btn').focus();
      return;
    }
    if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
    if ($('dialog[open]')) return;
    const el = e.target;
    if (el.classList && el.classList.contains('card') && onCardKey(e, el)) return;
    const typing = el.closest && el.closest('input, textarea, select, [contenteditable="true"]');
    if (typing) {
      if (e.key === 'Escape') {
        if (el.id === 'search' && el.value) {
          el.value = '';
          ui.query = '';
          render();
        } else if (el.id === 'quick-input') {
          el.value = '';
          renderPreview();
        }
        el.blur();
      }
      return;
    }
    switch (e.key) {
      case 'n': case 'N': e.preventDefault(); $('#quick-input').focus(); break;
      case '/': e.preventDefault(); $('#search').focus(); break;
      case 'b': case 'B': setView('board'); break;
      case 'l': case 'L': setView('list'); break;
      case '?': $('#help-dialog').showModal(); break;
      default: break;
    }
  }

  // ---------- theme & view ----------
  const darkQuery = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  function applyTheme() {
    const theme = state.prefs.theme || (darkQuery && darkQuery.matches ? 'dark' : 'light');
    document.documentElement.setAttribute('data-theme', theme);
    const meta = $('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', theme === 'dark' ? '#0e1016' : '#f4f5f9');
    const btn = $('#theme-toggle');
    btn.setAttribute('aria-pressed', String(theme === 'dark'));
  }

  function setView(view) {
    if (state.prefs.view === view) return;
    setPref('view', view);
    render();
  }

  // ---------- wiring ----------
  function bindEvents() {
    $('#quick-add').addEventListener('submit', (e) => {
      e.preventDefault();
      addFromQuickInput();
    });
    $('#quick-input').addEventListener('input', renderPreview);
    $('#search').addEventListener('input', (e) => {
      ui.query = e.target.value;
      render();
    });
    $('#view-board').addEventListener('click', () => setView('board'));
    $('#view-list').addEventListener('click', () => setView('list'));
    $('#sort').addEventListener('change', (e) => {
      setPref('sort', e.target.value);
      render();
    });
    $('#theme-toggle').addEventListener('click', () => {
      const current = document.documentElement.getAttribute('data-theme');
      setPref('theme', current === 'dark' ? 'light' : 'dark');
      applyTheme();
    });
    $('#menu-btn').addEventListener('click', () => ($('#menu').hidden ? openMenu() : closeMenu()));
    $('#import-file').addEventListener('change', (e) => {
      const file = e.target.files && e.target.files[0];
      e.target.value = '';
      if (file) importFile(file);
    });

    // Delegated clicks: filters, tags, menu actions, "show more", sample tasks…
    document.addEventListener('click', (e) => {
      const target = e.target;
      if (!target.closest) return;
      const chip = target.closest('.filter-chip');
      if (chip) {
        const f = chip.dataset.filter;
        ui.filter = ui.filter === f && f !== 'all' ? 'all' : f;
        render();
        return;
      }
      const tag = target.closest('.tag-chip');
      if (tag) {
        ui.tag = ui.tag === tag.dataset.tag ? null : tag.dataset.tag;
        render();
        return;
      }
      const action = target.closest('[data-action]');
      if (action) {
        closeMenu();
        runAction(action.dataset.action);
        return;
      }
      if (!target.closest('.menu')) closeMenu();
    });

    // Cards: open, start/pause, tick.
    const main = $('#main');
    main.addEventListener('click', (e) => {
      const act = e.target.closest('[data-act]');
      if (act) {
        const card = act.closest('.card');
        setStatus(card.dataset.id, act.dataset.act === 'start' ? 'doing' : 'todo');
        return;
      }
      if (e.target.closest('.card-check')) return;
      const card = e.target.closest('.card');
      if (card) openEditor(card.dataset.id);
    });
    main.addEventListener('change', (e) => {
      if (!e.target.classList.contains('card-check')) return;
      setStatus(e.target.closest('.card').dataset.id, e.target.checked ? 'done' : 'todo');
    });
    $('#list').addEventListener('toggle', (e) => {
      if (e.target.matches && e.target.matches('details[data-group="done"]')) ui.showDoneGroup = e.target.open;
    }, true);

    // Editor.
    $('#task-form').addEventListener('submit', (e) => {
      e.preventDefault();
      saveEditor();
    });
    $('#task-form').addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || e.isComposing) return;
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        saveEditor();
      } else if (e.target.id === 'f-check-new') {
        e.preventDefault();
        addChecklistItem(e.target);
      } else if (e.target.classList.contains('ci-text')) {
        e.preventDefault();
        $('#f-check-new').focus();
      }
    });
    $('#f-cancel').addEventListener('click', closeEditor);
    $('#f-delete').addEventListener('click', () => {
      const t = findTask(ui.editingId);
      closeEditor();
      if (t) removeTasks([t.id], 'Đã xóa “' + shorten(t.title, 40) + '”.');
    });
    $('.due-quick').addEventListener('click', (e) => {
      const b = e.target.closest('[data-due]');
      if (!b) return;
      const today = C.todayKey();
      const values = { today, tomorrow: C.addDays(today, 1), nextweek: C.parseDue('tuansau', today), clear: '' };
      $('#f-due').value = values[b.dataset.due];
    });
    const list = $('#f-checklist');
    list.addEventListener('input', (e) => {
      const li = e.target.closest('li');
      const item = li && ui.draftChecklist.find((c) => c.id === li.dataset.cid);
      if (item && e.target.classList.contains('ci-text')) item.text = e.target.value;
    });
    list.addEventListener('change', (e) => {
      const li = e.target.closest('li');
      const item = li && ui.draftChecklist.find((c) => c.id === li.dataset.cid);
      if (item && e.target.classList.contains('ci-done')) item.done = e.target.checked;
    });
    list.addEventListener('click', (e) => {
      const del = e.target.closest('.ci-del');
      if (!del) return;
      const cid = del.closest('li').dataset.cid;
      ui.draftChecklist = ui.draftChecklist.filter((c) => c.id !== cid);
      renderChecklist();
    });
    dlg.addEventListener('close', () => { ui.editingId = null; });

    // Both dialogs: close button and click on the backdrop.
    $$('dialog').forEach((d) => {
      let pressedOutside = false;
      d.addEventListener('pointerdown', (e) => { pressedOutside = e.target === d; });
      d.addEventListener('click', (e) => {
        if ((e.target === d && pressedOutside) || e.target.closest('[data-close]')) d.close();
        pressedOutside = false;
      });
    });

    document.addEventListener('keydown', onKeydown);
    bindDragAndDrop();

    // Another tab changed the data: follow it.
    window.addEventListener('storage', (e) => {
      if (e.key !== KEY || e.newValue == null) return;
      const r = C.loadState(e.newValue, Date.now());
      if (r.error) return;
      state = r.state;
      applyTheme();
      render();
    });
    // "Hôm nay" moves on at midnight.
    const refreshDay = () => { if (C.todayKey() !== ui.lastToday) render(); };
    setInterval(refreshDay, 60 * 1000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshDay(); });
    if (darkQuery && darkQuery.addEventListener) {
      darkQuery.addEventListener('change', () => { if (!state.prefs.theme) applyTheme(); });
    }
  }

  function registerServiceWorker() {
    if (!('serviceWorker' in navigator) || location.protocol === 'file:') return;
    const go = () => navigator.serviceWorker.register('sw.js').catch(() => { /* offline support is optional */ });
    if (document.readyState === 'complete') go();
    else window.addEventListener('load', go);
  }

  function init() {
    const warning = load();
    if (window.matchMedia && window.matchMedia('(max-width: 560px)').matches) {
      $('#quick-input').placeholder = 'Thêm việc… vd: Họp @mai';
    }
    applyTheme();
    bindEvents();
    renderPreview();
    render();
    document.body.classList.add('ready');
    if (warning) toast(warning);
    registerServiceWorker();
  }

  init();
})();
