/*!
 * Quản lý công việc — giao diện. Logic thuần nằm trong core.js (window.TaskCore).
 */
(function () {
  'use strict';

  const C = window.TaskCore;
  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));

  // ?ns=ten lets one browser keep several separate boards (and keeps tests away from real data).
  const NS = C.boardName(location.search);
  const KEY = C.storageKey(location.search);
  // The first version kept a board such as ?ns=Nhà under another key. (An older core.js has no legacyKey.)
  const LEGACY_KEY = typeof C.legacyKey === 'function' ? C.legacyKey(location.search) : null;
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
    '<code>!cao</code> <code>!tb</code> <code>!thấp</code> ưu tiên · <code>#nhãn</code> gắn nhãn' +
    '<span class="hint-keys"> · phím <kbd>N</kbd> để gõ nhanh</span></span>';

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
    draftChecklist: [], pendingStepId: null, dragId: null, lastToday: C.todayKey()
  };
  const SORT_HINT = 'Đang sắp xếp tự động. Chọn “Thủ công (kéo thả)” ở mục Sắp xếp để tự xếp thứ tự.';

  // ---------- helpers ----------
  const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ESC[c]);
  const fmtDate = (key) => key.slice(8, 10) + '/' + key.slice(5, 7) + '/' + key.slice(0, 4);
  const fmtTime = (ms) => new Date(ms).toLocaleString('vi-VN', {
    hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric'
  });
  const shorten = (s, n) => (s.length > n ? s.slice(0, n - 1) + '…' : s);
  const findTask = (id) => state.tasks.find((t) => t.id === id);
  // Every change gets a later time than the one before, even within one millisecond: undo compares these
  // times to tell whether a task was changed again since.
  let lastClock = 0;
  const clock = () => (lastClock = Math.max(Date.now(), lastClock + 1));
  // The card in the view on screen (the other view may still hold an old, hidden copy).
  const cardEl = (id) => $('.card[data-id="' + CSS.escape(id) + '"]', $(state.prefs.view === 'list' ? '#list' : '#board'));

  // ---------- storage ----------
  function load() {
    let raw = null;
    let legacy = null;
    try {
      raw = localStorage.getItem(KEY);
      if (LEGACY_KEY && movedIn().indexOf(LEGACY_KEY) < 0) legacy = localStorage.getItem(LEGACY_KEY);
    } catch (e) {
      return 'Trình duyệt đang chặn bộ nhớ (localStorage), việc sẽ không được lưu lại.';
    }
    const r = C.loadState(raw, Date.now());
    state = r.state;
    if (legacy != null) mergeLegacy(legacy, raw == null || r.error === 'corrupt');
    if (r.error === 'corrupt') {
      // Never silently throw away what was there: park it under another key first.
      try { localStorage.setItem(KEY + ':corrupt-' + Date.now(), raw); } catch (e) { /* storage full */ }
      save();
      return 'Dữ liệu đã lưu bị hỏng nên đã được cất riêng một bản.' +
        (state.tasks.length ? ' Các việc lưu từ phiên bản đầu tiên đã được lấy lại.' : ' Bắt đầu với bảng trống.');
    }
    return null;
  }

  // A board the first version kept under its old name is brought into this one once, even if this one
  // already has tasks; never twice, so a task deleted since stays deleted. The old copy stays where it is.
  // That version ran on 2026-12-07 only, so only tasks made that day can be its own: the key it used for a
  // name may be another board's today (it dropped accented letters, so ?ns=nhà was where ?ns=nh is now).
  const MOVED_KEY = KEY + ':moved-in';
  const FIRST_VERSION_UNTIL = Date.UTC(2026, 11, 7, 17); // 2026-12-08 00:00 in Vietnam
  function movedIn() {
    try {
      const list = JSON.parse(localStorage.getItem(MOVED_KEY) || '[]');
      return Array.isArray(list) ? list : [];
    } catch (e) {
      return [];
    }
  }
  function mergeLegacy(raw, fresh) {
    const old = C.loadState(raw, Date.now());
    if (old.error) return; // unreadable: leave it alone
    const tasks = old.state.tasks.filter((t) => t.createdAt < FIRST_VERSION_UNTIL);
    // Already holding one of them: the previous version copied the board in without noting it.
    const here = new Set(state.tasks.map((t) => t.id));
    if (tasks.length && !tasks.some((t) => here.has(t.id))) {
      state.tasks = C.mergeTasks(state.tasks, tasks).tasks;
      if (fresh) state.prefs = old.state.prefs; // nothing here yet: the old board as it was
      if (!save()) return; // not stored: the next visit merges it again
    }
    try { localStorage.setItem(MOVED_KEY, JSON.stringify(movedIn().concat(LEGACY_KEY))); } catch (e) { /* storage full */ }
  }

  /** Write to localStorage. A failure shows a banner that stays until a later save works. */
  function save() {
    let ok = true;
    try {
      localStorage.setItem(KEY, C.serialize(state));
    } catch (e) {
      ok = false;
    }
    const banner = $('#save-error');
    if (banner) banner.hidden = ok;
    return ok;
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

  // ---------- keyboard focus across re-renders ----------
  // Can this element take focus? (Chrome still gives boxes to what sits inside a closed <details>.)
  const isShown = (el) => !!el && !el.closest('details:not([open])') &&
    (el.checkVisibility ? el.checkVisibility() : el.getClientRects().length > 0);

  /** Ids of the cards around `card`, nearest first: below it, then above it; its column (or the list) first. */
  function neighbourIds(card) {
    const around = (cards) => {
      const i = cards.indexOf(card);
      return cards.slice(i + 1).concat(cards.slice(0, i).reverse()).map((c) => c.dataset.id);
    };
    const scope = state.prefs.view === 'list' ? $('#list') : card.closest('.cards');
    return around($$('.card', scope || $('#main'))).concat(around($$('#main .card')));
  }

  /** Keyboard focus the user is looking at: after a redraw it is kept in view. Anything else never scrolls. */
  const isWatchedFocus = (el) => {
    let keyboard = true; // a browser without :focus-visible
    try {
      keyboard = el.matches(':focus-visible');
    } catch (e) { /* keep true */ }
    const r = el.getBoundingClientRect();
    return keyboard && r.bottom > 0 && r.right > 0 && r.top < window.innerHeight && r.left < window.innerWidth;
  };
  /** Focus without jumping the page; watched keyboard focus (`visible`) is brought back into view if it moved out. */
  function focusQuietly(el, visible) {
    el.focus({ preventScroll: true });
    if (visible && el.scrollIntoView) el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  function focusFirstCard(ids, visible) {
    for (const id of ids) {
      const el = cardEl(id);
      if (isShown(el)) {
        focusQuietly(el, visible);
        return true;
      }
    }
    return false;
  }

  /** What has keyboard focus now, so that render() can put it back, or on a neighbour if it went away. */
  function captureFocus() {
    const active = document.activeElement;
    if (!active || !active.closest) return null;
    const card = active.closest('.card');
    const visible = isWatchedFocus(active);
    if (card) return { id: card.dataset.id, check: active.classList.contains('card-check'), near: neighbourIds(card), visible };
    if (active.classList.contains('tag-chip')) return { tag: active.dataset.tag, visible };
    return null;
  }

  function restoreFocus(f) {
    if (!f) return;
    if (f.tag != null) {
      const chip = $('.tag-chip[data-tag="' + CSS.escape(f.tag) + '"]');
      if (chip) focusQuietly(chip, f.visible);
      return;
    }
    const el = cardEl(f.id);
    if (isShown(el)) focusQuietly(f.check ? el.querySelector('.card-check') : el, f.visible);
    else focusFirstCard(f.near, f.visible);
  }

  function render() {
    const today = C.todayKey();
    ui.lastToday = today;
    const focus = captureFocus();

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
    renderPreview(); // filters (and the date) change what a new task would get

    restoreFocus(focus);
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

  /** What a new task gets from the active filters, so that it stays in view once added. */
  function filterDefaults(p, today) {
    const add = {};
    if (!p.due && ui.filter === 'today') add.due = today;
    if (!p.priority && ui.filter === 'high') add.priority = 3;
    if (ui.tag && p.tags.indexOf(ui.tag) < 0) add.tag = ui.tag;
    return add;
  }

  let previewHTML = '';
  function renderPreview() {
    const input = $('#quick-input');
    let html = HINT;
    if (input.value.trim()) {
      const today = C.todayKey();
      const p = C.parseQuickAdd(input.value, today);
      const add = filterDefaults(p, today);
      const due = p.due || add.due;
      const priority = p.priority || add.priority;
      const chips = [];
      if (due) {
        const info = C.dueInfo(due, today);
        chips.push(`<span class="chip chip-due due-${info.state}">${ICON.cal}${esc(info.label)} · ${fmtDate(due)}</span>`);
      }
      if (priority) chips.push(`<span class="chip chip-prio p${priority}">${ICON.flag}Ưu tiên ${PRIO_LABEL[priority]}</span>`);
      p.tags.concat(add.tag ? [add.tag] : []).forEach((tag) => chips.push(`<span class="chip chip-tag">#${esc(tag)}</span>`));
      if (chips.length) {
        html = '<span class="preview-label">Hiểu là:</span>' + chips.join('') +
          (Object.keys(add).length ? '<span class="preview-note">(có phần thêm theo bộ lọc đang chọn)</span>' : '');
      }
    }
    // The box is a live region: rewrite it only when what it says changes, not on every key.
    if (html === previewHTML) return;
    previewHTML = html;
    $('#quick-preview').innerHTML = html;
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
    const now = clock();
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
    // Keep the new task visible under the active filter (the preview shows this too).
    const add = filterDefaults(p, today);
    if (add.due) p.due = add.due;
    if (add.priority) p.priority = add.priority;
    if (add.tag) p.tags.push(add.tag);
    const task = C.createTask(Object.assign({}, p, { status: 'todo', order: C.topOrder(state.tasks, 'todo') }), clock());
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
      focusIfLost(gone[0].id);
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
  async function exportData() {
    const now = Date.now();
    const name = 'cong-viec-' + C.todayKey(now) + '.json';
    const data = { app: 'quan-ly-cong-viec', version: 1, exportedAt: new Date(now).toISOString(), tasks: state.tasks };
    const json = JSON.stringify(data, null, 2);
    const count = state.tasks.length;
    const exported = () => {
      setPref('lastExport', now);
      toast('Đã xuất ' + count + ' việc ra file ' + name + '.');
    };
    // An app added to the iPhone home screen cannot download files: hand the file to the share sheet
    // ("Lưu vào Tệp", AirDrop, email…). Everywhere else a normal download works.
    let file = null;
    try {
      if (navigator.standalone === true && navigator.canShare) {
        file = new File([json], name, { type: 'application/json' });
        if (!navigator.canShare({ files: [file] })) file = null;
      }
    } catch (err) {
      file = null; // no file sharing here: download instead
    }
    if (file) {
      try {
        await navigator.share({ files: [file], title: name });
        exported();
      } catch (err) {
        if (!err || err.name !== 'AbortError') toast('Không chia sẻ được file sao lưu: ' + (err && err.message) + '.');
      }
      return;
    }
    const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
    exported();
  }

  async function importFile(file) {
    let incoming;
    try {
      incoming = C.parseImport(await file.text(), Date.now());
    } catch (err) {
      toast('Không nhập được: ' + err.message + '.');
      return;
    }
    const before = new Map(state.tasks.map((t) => [t.id, t]));
    const r = C.mergeTasks(state.tasks, incoming);
    // What the file brought in: id → the version it wrote. Moving cards around keeps a version; an edit,
    // here or in another tab, makes a new one.
    const fromFile = new Map(r.tasks.filter((t) => before.get(t.id) !== t).map((t) => [t.id, t.updatedAt]));
    setTasks(r.tasks);
    toast('Đã nhập: ' + r.added + ' việc mới, ' + r.updated + ' việc được cập nhật.', fromFile.size ? () => {
      // Take back what the file brought in, except tasks edited again since.
      let kept = 0;
      const next = [];
      state.tasks.forEach((t) => {
        if (!fromFile.has(t.id)) next.push(t);
        else if (fromFile.get(t.id) !== t.updatedAt) {
          next.push(t);
          kept++;
        } else if (before.has(t.id)) next.push(before.get(t.id));
      });
      setTasks(next);
      if (kept) toast('Đã hoàn tác phần nhập, trừ ' + kept + ' việc đã được sửa sau khi nhập.');
    } : null);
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
  let undoAction = null; // what the "Hoàn tác" button (or Ctrl+Z) of the visible toast does
  let pointerOnToast = false;
  // The pointer or keyboard focus on the toast keeps it on screen. (Focus is read, not tracked: focus moved
  // into a page without system focus sends no events, and leaving the window keeps focus on the button.)
  const toastHeld = () => pointerOnToast || $('#toast').contains(document.activeElement);
  function toast(message, undo) {
    const el = $('#toast');
    el.querySelector('.toast-msg').textContent = message;
    undoAction = undo || null;
    el.querySelector('.toast-undo').hidden = !undo;
    el.hidden = false; // (pages cached before this version still have the attribute)
    el.classList.remove('show');
    void el.offsetWidth; // restart the slide-in
    el.classList.add('show');
    armToastTimer();
  }
  function armToastTimer() {
    clearTimeout(toastTimer);
    if (toastHeld()) return;
    toastTimer = setTimeout(() => { if (!toastHeld()) hideToast(); }, undoAction ? 7000 : 4500);
  }
  // Hiding only fades the toast out: it is a live region and must stay in the page for screen
  // readers to hear the next message. Its text is cleared once the fade is over.
  function hideToast() {
    clearTimeout(toastTimer);
    undoAction = null;
    const el = $('#toast');
    el.classList.remove('show');
    el.querySelector('.toast-undo').hidden = true;
    toastTimer = setTimeout(() => { el.querySelector('.toast-msg').textContent = ''; }, 300);
  }
  function runUndo() {
    const undo = undoAction;
    hideToast();
    if (undo) undo();
  }
  /** After an undo from the toast button, focus would be lost: put it on the task that came back. */
  function focusIfLost(id) {
    const active = document.activeElement;
    if (active && active !== document.body && !$('#toast').contains(active)) return;
    const el = cardEl(id);
    if (isShown(el)) el.focus();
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
    ui.pendingStepId = null;
    renderChecklist();
    $('#f-meta').textContent = (t.createdAt > 1e12 ? 'Tạo lúc ' + fmtTime(t.createdAt) : '') +
      (t.completedAt > 1e12 ? ' · Hoàn thành lúc ' + fmtTime(t.completedAt) : '');
    // A close or a draft writes only what the form changed since this editor last wrote (or opened): another
    // tab may change the task meanwhile, and what was not changed here is never written over that.
    editor = { id, original: t, saved: editorValues(), prior: {}, drafted: [], wroteAt: 0, exit: null };
    dlg.showModal();
    title.focus();
  }

  // The open editor: its task's id, the task as it was when opened (to offer it back if deleted elsewhere),
  // the form's values as this editor last wrote them (at first: as opened), what each field held just before
  // this editor first wrote it (with the card's place for the status: what undo and Hủy put back), the fields
  // saved as a draft, when it last wrote, and how it was closed: 'save', 'discard' (Hủy), 'delete' or 'kept'
  // (✕, Esc, the Android back gesture and a click outside keep what was typed, like a notes app).
  let editor = null;
  const FIELDS = ['title', 'status', 'priority', 'due', 'tags', 'notes', 'checklist'];

  function closeEditor(how) {
    if (!dlg.open || !editor) return;
    editor.exit = how;
    dlg.close();
    returnFocus(editor.id);
  }
  /** The dialog gives focus back to the card it was opened from, unless the board was redrawn meanwhile. */
  function returnFocus(id) {
    const active = document.activeElement;
    if (active && active !== document.body && !dlg.contains(active)) return;
    const el = cardEl(id);
    if (isShown(el)) el.focus({ preventScroll: true });
  }

  function addChecklistItem(input) {
    const text = input.value.trim();
    if (!text) return;
    ui.draftChecklist.push({ id: ui.pendingStepId || C.uid(), text, done: false });
    ui.pendingStepId = null;
    input.value = '';
    renderChecklist();
  }

  /** What the editor says the task should be, a step typed but not yet added with Enter included. */
  function editorValues() {
    const form = $('#task-form');
    const checklist = ui.draftChecklist
      .map((c) => ({ id: c.id, text: c.text.trim(), done: !!c.done }))
      .filter((c) => c.text);
    const pending = $('#f-check-new').value.trim();
    if (pending) checklist.push({ id: ui.pendingStepId || (ui.pendingStepId = C.uid()), text: pending, done: false });
    const due = $('#f-due').value;
    return {
      title: $('#f-title').value.trim(),
      status: form.elements.status.value || 'todo',
      priority: Number(form.elements.priority.value) || 0,
      due: C.isValidKey(due) ? due : null,
      tags: C.parseTagInput($('#f-tags').value),
      notes: $('#f-notes').value,
      checklist
    };
  }

  const sameField = (f, a, b) => {
    if (f === 'tags') return a.join('\n') === b.join('\n');
    if (f === 'checklist') {
      return a.length === b.length && a.every((c, i) => c.id === b[i].id && c.text === b[i].text && c.done === b[i].done);
    }
    return a === b;
  };
  /** Fields the form changed since this editor last wrote the task (or since it opened). */
  const changedFields = (ed, v) => FIELDS.filter((f) => !sameField(f, v[f], ed.saved[f]));
  /** Of the fields this editor wrote, those that still hold it: another tab's later change is not ours to undo. */
  const stillOurs = (ed, t, fields) => fields.filter((f) => sameField(f, t[f], ed.saved[f]));
  const union = (a, b) => a.concat(b.filter((f) => a.indexOf(f) < 0));
  const pickFields = (v, fields) => {
    const out = {};
    fields.forEach((f) => { out[f] = v[f]; });
    return out;
  };

  /** Write these fields of `values` into the task as one change; returns the stored task, or null if it is gone.
      With `restore` (undo, Hủy, a card set back to its column), a status that changes comes with its place and
      completion time from `values`: the card goes back to where it was. */
  function writeFields(id, values, fields, restore) {
    const cur = findTask(id);
    if (!cur || !fields.length) return cur || null;
    const now = clock();
    const patch = Object.assign(pickFields(values, fields.filter((f) => f !== 'status')), { updatedAt: now });
    const moving = fields.indexOf('status') >= 0 && values.status !== cur.status;
    if (moving && restore) Object.assign(patch, { status: values.status, order: values.order, completedAt: values.completedAt });
    let tasks = state.tasks.map((x) => (x.id === id ? Object.assign({}, x, patch) : x));
    if (moving && !restore) {
      tasks = values.status === 'done'
        ? tasks.map((x) => (x.id === id ? C.withStatus(x, 'done', now) : x))
        : C.moveTask(tasks, id, values.status, firstIdIn(values.status, id), now);
    }
    setTasks(tasks);
    return findTask(id);
  }

  /** The task was deleted (in another tab) while it was being edited: offer it back, with the edits. */
  function offerDeletedBack(ed, v) {
    const fields = union(ed.drafted, changedFields(ed, v));
    if (!fields.length) return;
    const now = clock();
    let back = Object.assign({}, ed.original, pickFields(v, fields.filter((f) => f !== 'status')), { updatedAt: now });
    if (fields.indexOf('status') >= 0) back = C.withStatus(back, v.status, now);
    toast('Việc này đã bị xóa ở tab khác nên thay đổi chưa được lưu. Bấm Hoàn tác để lấy lại.', () => {
      if (!findTask(back.id)) setTasks(state.tasks.concat(back));
      focusIfLost(back.id);
    });
  }

  /** Write what the form changed since this editor last wrote; returns the fields written (none if the task is gone). */
  function writeChanges(ed, v) {
    const fields = changedFields(ed, v);
    const cur = findTask(ed.id);
    if (!fields.length || !cur) return [];
    fields.forEach((f) => { if (!(f in ed.prior)) ed.prior[f] = cur[f]; });
    if (fields.indexOf('status') >= 0 && !('order' in ed.prior)) {
      Object.assign(ed.prior, { order: cur.order, completedAt: cur.completedAt });
    }
    // Set back to the column it was in before this editor moved it: back to its place there, not to the top.
    const back = fields.indexOf('status') >= 0 && v.status === ed.prior.status;
    const values = back ? Object.assign({}, v, { order: ed.prior.order, completedAt: ed.prior.completedAt }) : v;
    const saved = writeFields(ed.id, values, fields, back);
    fields.forEach((f) => { ed.saved[f] = v[f]; });
    ed.wroteAt = saved.updatedAt;
    return fields;
  }

  function saveEditor() {
    if (!dlg.open || !editor) return;
    const ed = editor;
    const v = editorValues();
    if (!v.title) {
      const titleInput = $('#f-title');
      titleInput.setAttribute('aria-invalid', 'true');
      titleInput.focus();
      return;
    }
    closeEditor('save');
    if (!findTask(ed.id)) offerDeletedBack(ed, v);
    else writeChanges(ed, v);
  }

  /** ✕, Esc, the back gesture or a click outside: keep the changes (an emptied title keeps the old one). */
  function dismissEditor() {
    if (!dlg.open || !editor) return;
    const ed = editor;
    const v = editorValues();
    closeEditor('kept');
    keepEdits(ed, v);
  }
  function keepEdits(ed, v) {
    if (!v.title) v.title = ed.saved.title;
    if (!findTask(ed.id)) {
      offerDeletedBack(ed, v);
      return;
    }
    const fields = union(ed.drafted, writeChanges(ed, v));
    if (!fields.length) return;
    // Only a draft, and the task was changed elsewhere since: that later change stands, nothing to undo.
    if (findTask(ed.id).updatedAt !== ed.wroteAt) return;
    toast('Đã lưu thay đổi.', () => {
      const now = findTask(ed.id);
      if (!now || now.updatedAt !== ed.wroteAt) {
        toast('Việc này vừa được sửa tiếp nên không hoàn tác được.');
        return;
      }
      writeFields(ed.id, ed.prior, stillOurs(ed, now, fields), true);
      focusIfLost(ed.id);
    });
  }

  /** Hủy: close without the changes, taking back what a draft saved while the app was in the background.
      A drafted field another tab changed since keeps that change: the draft is gone from it already. */
  function discardEditor() {
    if (!dlg.open || !editor) return;
    const ed = editor;
    closeEditor('discard');
    const cur = findTask(ed.id);
    if (!cur) return;
    writeFields(ed.id, ed.prior, stillOurs(ed, cur, ed.drafted), true);
  }

  /** The app goes to the background, where the phone may close it: save what the open editor changed. */
  function saveDraft() {
    if (!dlg.open || !editor) return;
    const ed = editor;
    const v = editorValues();
    if (!v.title) v.title = ed.saved.title;
    ed.drafted = union(ed.drafted, writeChanges(ed, v));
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
      const manual = state.prefs.sort === 'manual';
      if (t.status === status && !manual) {
        toast(SORT_HINT); // the column is sorted for the user: there is no order to change
        return;
      }
      // Under an automatic sort the drop position means nothing: land on top, as the ▶ button does.
      const beforeId = manual ? (before ? before.dataset.id : null) : firstIdIn(status, id);
      setTasks(C.moveTask(state.tasks, id, status, beforeId, clock()));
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

  /** Alt+↑/↓: move a card up or down its column (the board in manual order only). */
  function nudgeCard(card, step) {
    const t = findTask(card.dataset.id);
    if (!t) return;
    if (state.prefs.view !== 'board') return toast('Dạng Danh sách xếp theo hạn chót. Chuyển sang dạng Bảng để tự xếp thứ tự.');
    if (t.status === 'done') return toast('Cột Xong luôn xếp theo lúc hoàn thành.');
    if (state.prefs.sort !== 'manual') return toast(SORT_HINT);
    const cards = $$('.card', card.closest('.cards'));
    const j = cards.indexOf(card) + step;
    if (j < 0 || j >= cards.length) return;
    const before = step < 0 ? cards[j] : cards[j + 1];
    setTasks(C.moveTask(state.tasks, t.id, t.status, before ? before.dataset.id : null, clock()));
  }

  // In a text field, letters and Ctrl+Z belong to the field. A checkbox, radio or button is not typing.
  const NOT_TEXT = /^(checkbox|radio|button|submit|reset|file|range|color|image)$/;
  const isTyping = (el) => !!el && ((el.tagName === 'INPUT' && !NOT_TEXT.test(el.type)) ||
    el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || !!el.isContentEditable);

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
    if (e.defaultPrevented || e.isComposing || $('dialog[open]')) return;
    const el = e.target;
    const onCard = !!(el.classList && el.classList.contains('card'));
    if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && (e.key === 'z' || e.key === 'Z') &&
        undoAction && !isTyping(el)) {
      e.preventDefault(); // inside a text field Ctrl+Z stays the browser's own text undo
      runUndo();
      return;
    }
    if (onCard && e.altKey && !e.ctrlKey && !e.metaKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      e.preventDefault();
      nudgeCard(el, e.key === 'ArrowUp' ? -1 : 1);
      return;
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (onCard && onCardKey(e, el)) return;
    if (isTyping(el)) {
      if (e.key === 'Escape') {
        if (el.id === 'search' && el.value) {
          el.value = '';
          ui.query = '';
          render();
        } else if (el.id === 'quick-input') {
          el.value = '';
          el.removeAttribute('aria-invalid');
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
    $('#quick-input').addEventListener('input', (e) => {
      e.target.removeAttribute('aria-invalid');
      renderPreview();
    });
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
    $('#f-cancel').addEventListener('click', discardEditor);
    $('#f-delete').addEventListener('click', () => {
      const t = editor && findTask(editor.id);
      closeEditor('delete');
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
    // Esc and the Android back gesture fire "cancel" right before the dialog closes.
    dlg.addEventListener('cancel', dismissEditor);
    // "close" comes later (Chrome waits for the next frame); it only catches a close nothing else handled,
    // such as a back gesture the browser turns straight into a close.
    dlg.addEventListener('close', () => {
      if (dlg.open || !editor || editor.exit) return; // handled already, or a late event of an earlier editor
      const ed = editor;
      ed.exit = 'kept';
      returnFocus(ed.id);
      keepEdits(ed, editorValues());
    });

    // Both dialogs: close button and click on the backdrop.
    $$('dialog').forEach((d) => {
      const shut = d === dlg ? dismissEditor : () => d.close();
      let pressedOutside = false;
      d.addEventListener('pointerdown', (e) => { pressedOutside = e.target === d; });
      d.addEventListener('click', (e) => {
        if ((e.target === d && pressedOutside) || e.target.closest('[data-close]')) shut();
        pressedOutside = false;
      });
    });

    document.addEventListener('keydown', onKeydown);
    bindDragAndDrop();

    // Toast: "Hoàn tác" button; it stays while the pointer or keyboard focus is on it.
    const toastEl = $('#toast');
    toastEl.querySelector('.toast-undo').addEventListener('click', runUndo);
    const rearm = () => { if (toastEl.classList.contains('show')) armToastTimer(); };
    // Pointer events, not mouse ones: after a tap the browser makes up mouse events that never say the finger
    // left, while a touch pointer leaves when the finger is lifted.
    toastEl.addEventListener('pointerenter', () => {
      pointerOnToast = true;
      clearTimeout(toastTimer);
    });
    toastEl.addEventListener('pointerleave', () => {
      pointerOnToast = false;
      rearm();
    });
    toastEl.addEventListener('focusin', () => clearTimeout(toastTimer));
    toastEl.addEventListener('focusout', rearm); // focus moving elsewhere starts the countdown again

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
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) saveDraft();
      else refreshDay();
    });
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
    if (NS) $('.brand').setAttribute('href', './?ns=' + encodeURIComponent(NS)); // stay on this board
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
