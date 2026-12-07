/*!
 * Quản lý công việc — core logic (no DOM access).
 * Dates are local calendar days stored as "YYYY-MM-DD" keys, so a task due
 * "today" stays today whatever the time zone offset is.
 */
(function (root) {
  'use strict';

  const STATUSES = ['todo', 'doing', 'done'];
  const VIEWS = ['board', 'list'];
  const SORTS = ['manual', 'priority', 'due'];
  const THEMES = ['light', 'dark'];
  const KEY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
  const WEEKDAY_SHORT = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
  const has = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);
  const isFiniteNum = (v) => typeof v === 'number' && isFinite(v);
  const validPriority = (p) => p === 0 || p === 1 || p === 2 || p === 3;

  // ---------- dates ----------
  const pad = (n) => (n < 10 ? '0' : '') + n;
  const toKey = (date) => date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate());
  const keyParts = (key) => {
    const m = KEY_RE.exec(key);
    return m ? [+m[1], +m[2], +m[3]] : null;
  };
  function isValidKey(key) {
    if (typeof key !== 'string') return false;
    const p = keyParts(key);
    if (!p) return false;
    const d = new Date(p[0], p[1] - 1, p[2]);
    return d.getFullYear() === p[0] && d.getMonth() === p[1] - 1 && d.getDate() === p[2];
  }
  function makeKey(y, m, d) {
    const key = y + '-' + pad(m) + '-' + pad(d);
    return isValidKey(key) ? key : null;
  }
  function fromKey(key) {
    const p = keyParts(key);
    return new Date(p[0], p[1] - 1, p[2]);
  }
  function addDays(key, n) {
    const p = keyParts(key);
    return toKey(new Date(p[0], p[1] - 1, p[2] + n));
  }
  const dayNumber = (key) => {
    const p = keyParts(key);
    return Math.round(Date.UTC(p[0], p[1] - 1, p[2]) / 86400000);
  };
  const diffDays = (from, to) => dayNumber(to) - dayNumber(from);
  const weekday = (key) => fromKey(key).getDay();
  const startOfWeek = (key) => addDays(key, -((weekday(key) + 6) % 7));
  const todayKey = (now) => toKey(now == null ? new Date() : new Date(now));
  const completedKey = (task) => (task.completedAt ? toKey(new Date(task.completedAt)) : null);

  // ---------- text ----------
  function normalize(s) {
    return String(s == null ? '' : s)
      .toLowerCase()
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/đ/g, 'd');
  }

  // ---------- quick-add parsing ----------
  const DAY_WORDS = { hn: 0, homnay: 0, today: 0, mai: 1, ngaymai: 1, tomorrow: 1, mot: 2, kia: 2, ngaykia: 2 };
  const PRIORITY_WORDS = { cao: 3, 1: 3, khan: 3, gap: 3, tb: 2, trungbinh: 2, vua: 2, 2: 2, thap: 1, 3: 1 };
  const TAG_RE = /^#(\p{L}[\p{L}\p{M}\p{N}_-]*)$/u;
  const DATE_RE = /^(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{2}|\d{4}))?$/;

  /** Parse what follows "@" in quick add: hn, mai, t6, cn, tuần-sau, +3, 25/12, 25/12/2027… */
  function parseDue(token, today) {
    const raw = String(token == null ? '' : token).trim();
    if (!raw) return null;
    const m = DATE_RE.exec(raw);
    if (m) {
      const d = +m[1], mo = +m[2];
      if (m[3]) return makeKey(m[3].length === 2 ? 2000 + +m[3] : +m[3], mo, d);
      // No year: the next time this date comes round (today counts).
      const y = +today.slice(0, 4);
      for (let yy = y; yy <= y + 1; yy++) {
        const key = makeKey(yy, mo, d);
        if (key && key >= today) return key;
      }
      return null;
    }
    const w = normalize(raw).replace(/[\s_-]/g, '');
    if (has(DAY_WORDS, w)) return addDays(today, DAY_WORDS[w]);
    const plus = /^\+(\d{1,3})$/.exec(w);
    if (plus) return addDays(today, +plus[1]);
    let wd = -1;
    const t = /^(?:t|thu)([2-7])$/.exec(w);
    if (t) wd = +t[1] - 1; // "thứ 2" is Monday (getDay() === 1)
    else if (w === 'cn' || w === 'chunhat') wd = 0;
    if (wd >= 0) return addDays(today, (wd - weekday(today) + 7) % 7);
    if (w === 'tuansau' || w === 'tuantoi') return addDays(today, (1 - weekday(today) + 7) % 7 || 7);
    if (w === 'cuoituan') return addDays(today, (6 - weekday(today) + 7) % 7);
    return null;
  }

  /** " #Khách  Hàng " → "khách-hàng": one token, as in quick add. Commas separate tags, so none is kept. */
  function cleanTag(v) {
    if (typeof v !== 'string' && typeof v !== 'number') return '';
    return String(v).normalize('NFC').replace(/,/g, ' ').replace(/^[\s#]+/, '').trim()
      .replace(/\s+/g, '-').toLowerCase();
  }
  function uniqueTags(list) {
    const out = [];
    list.forEach((v) => {
      const tag = cleanTag(v);
      if (tag && out.indexOf(tag) < 0) out.push(tag);
    });
    return out;
  }
  /** Tags are separated by commas; "#a #b" (hashtags separated by spaces) also works. */
  const parseTagInput = (text) => uniqueTags(String(text == null ? '' : text).split(/,|\s+(?=#)/));

  /** "Gửi báo cáo @mai !cao #dự-án" → { title, due, priority, tags } */
  function parseQuickAdd(text, today) {
    const tokens = String(text == null ? '' : text).normalize('NFC').trim().split(/\s+/).filter(Boolean);
    const words = [];
    const tags = [];
    let due = null;
    let priority = 0;
    for (let i = 0; i < tokens.length; i++) {
      const tok = tokens[i];
      if (tok.length > 1 && tok[0] === '@') {
        let d = parseDue(tok.slice(1), today);
        if (!d && i + 1 < tokens.length) {
          d = parseDue(tok.slice(1) + tokens[i + 1], today); // "@thứ 6", "@hôm nay"
          if (d) i++;
        }
        if (d) { due = d; continue; }
      } else if (tok.length > 1 && tok[0] === '!') {
        const key = normalize(tok.slice(1));
        if (has(PRIORITY_WORDS, key)) { priority = PRIORITY_WORDS[key]; continue; }
      } else if (TAG_RE.test(tok)) {
        const tag = cleanTag(tok);
        if (tags.indexOf(tag) < 0) tags.push(tag);
        continue;
      }
      words.push(tok);
    }
    return { title: words.join(' '), due, priority, tags };
  }

  // ---------- display ----------
  const ddmm = (key) => key.slice(8, 10) + '/' + key.slice(5, 7);

  function dueInfo(due, today) {
    if (!due) return null;
    const n = diffDays(today, due);
    if (n === 0) return { state: 'today', label: 'Hôm nay' };
    if (n === 1) return { state: 'tomorrow', label: 'Ngày mai' };
    if (n === -1) return { state: 'overdue', label: 'Hôm qua' };
    if (n < 0) return { state: 'overdue', label: 'Trễ ' + -n + ' ngày' };
    if (n <= 6) return { state: 'soon', label: WEEKDAY_SHORT[weekday(due)] + ' ' + ddmm(due) };
    if (due.slice(0, 4) === today.slice(0, 4)) return { state: 'later', label: ddmm(due) };
    return { state: 'later', label: ddmm(due) + '/' + due.slice(0, 4) };
  }

  function listGroup(task, today) {
    if (task.status === 'done') return 'done';
    if (!task.due) return 'nodate';
    const n = diffDays(today, task.due);
    if (n < 0) return 'overdue';
    if (n === 0) return 'today';
    if (n === 1) return 'tomorrow';
    if (n <= 7) return 'week';
    return 'later';
  }

  // ---------- search & filters ----------
  function matchesSearch(task, query) {
    const words = normalize(query).split(/\s+/).filter(Boolean);
    if (!words.length) return true;
    const parts = [task.title, task.notes].concat(task.tags || []);
    (task.checklist || []).forEach((c) => parts.push(c.text));
    const hay = normalize(parts.join(' '));
    return words.every((w) => hay.indexOf(w) >= 0);
  }

  function matchesFilter(task, filter, today) {
    const done = task.status === 'done';
    switch (filter) {
      case 'today':
        if (done) return completedKey(task) === today;
        return task.status === 'doing' || (!!task.due && task.due <= today);
      case 'week': {
        if (done) {
          const ck = completedKey(task);
          return !!ck && ck >= addDays(today, -6);
        }
        return task.status === 'doing' || (!!task.due && task.due <= addDays(today, 7));
      }
      case 'overdue':
        return !done && !!task.due && task.due < today;
      case 'high':
        return task.priority === 3;
      default:
        return true;
    }
  }

  // ---------- sorting ----------
  const cmpNum = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
  function cmpDue(a, b) {
    if (a.due === b.due) return 0;
    if (!a.due) return 1;
    if (!b.due) return -1;
    return a.due < b.due ? -1 : 1;
  }
  const byOrder = (a, b) => cmpNum(a.order, b.order) || cmpNum(a.createdAt, b.createdAt);

  function sortActive(list, mode) {
    let cmp = byOrder;
    if (mode === 'priority') cmp = (a, b) => b.priority - a.priority || cmpDue(a, b) || byOrder(a, b);
    else if (mode === 'due') cmp = (a, b) => cmpDue(a, b) || b.priority - a.priority || byOrder(a, b);
    return list.slice().sort(cmp);
  }
  const sortDone = (list) => list.slice().sort((a, b) => cmpNum(b.completedAt || 0, a.completedAt || 0) || byOrder(a, b));

  // ---------- task changes (all return new objects) ----------
  function uid() {
    const c = root.crypto;
    if (c && typeof c.randomUUID === 'function') return c.randomUUID();
    if (c && typeof c.getRandomValues === 'function') {
      const bytes = c.getRandomValues(new Uint8Array(16));
      return Array.prototype.map.call(bytes, (b) => (b + 256).toString(16).slice(1)).join('');
    }
    return Date.now().toString(36) + Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2);
  }

  /** A title is one line: the title field cannot show line breaks, so none are stored. */
  const oneLine = (v) => String(v).replace(/\s+/g, ' ').trim();

  function createTask(fields, now, id) {
    const f = fields || {};
    const status = STATUSES.indexOf(f.status) >= 0 ? f.status : 'todo';
    return {
      id: id || uid(),
      title: oneLine(f.title == null ? '' : f.title),
      notes: typeof f.notes === 'string' ? f.notes : '',
      status,
      priority: validPriority(f.priority) ? f.priority : 0,
      due: isValidKey(f.due) ? f.due : null,
      tags: uniqueTags(Array.isArray(f.tags) ? f.tags : []),
      checklist: [],
      order: isFiniteNum(f.order) ? f.order : 0,
      createdAt: now,
      updatedAt: now,
      completedAt: status === 'done' ? now : null
    };
  }

  function withStatus(task, status, now) {
    if (task.status === status) return task;
    return Object.assign({}, task, { status, updatedAt: now, completedAt: status === 'done' ? now : null });
  }

  /** Move a task to `status`, placed before `beforeId` (or last), and renumber that column. */
  function moveTask(tasks, id, status, beforeId, now) {
    const moving = tasks.find((t) => t.id === id);
    if (!moving || STATUSES.indexOf(status) < 0) return tasks;
    let moved = withStatus(moving, status, now);
    if (moved === moving) moved = Object.assign({}, moving, { updatedAt: now });
    const column = sortActive(tasks.filter((t) => t.status === status && t.id !== id), 'manual');
    let idx = beforeId ? column.findIndex((t) => t.id === beforeId) : -1;
    if (idx < 0) idx = column.length;
    column.splice(idx, 0, moved);
    const byId = new Map();
    column.forEach((t, k) => byId.set(t.id, t.order === k ? t : Object.assign({}, t, { order: k })));
    return tasks.map((t) => byId.get(t.id) || t);
  }

  function topOrder(tasks, status) {
    let min = null;
    tasks.forEach((t) => {
      if (t.status === status && (min === null || t.order < min)) min = t.order;
    });
    return min === null ? 0 : min - 1;
  }

  // ---------- storage, import & export ----------
  function sanitizeItem(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const text = typeof raw.text === 'string' ? raw.text.trim() : '';
    if (!text) return null;
    return { id: typeof raw.id === 'string' && raw.id ? raw.id : uid(), text, done: !!raw.done };
  }

  function sanitizeTask(raw, now) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const title = typeof raw.title === 'string' || typeof raw.title === 'number' ? oneLine(raw.title) : '';
    if (!title) return null;
    const status = STATUSES.indexOf(raw.status) >= 0 ? raw.status : 'todo';
    const createdAt = isFiniteNum(raw.createdAt) ? raw.createdAt : now;
    const updatedAt = isFiniteNum(raw.updatedAt) ? raw.updatedAt : createdAt;
    return {
      id: typeof raw.id === 'string' && raw.id ? raw.id : uid(),
      title,
      notes: typeof raw.notes === 'string' ? raw.notes : '',
      status,
      priority: validPriority(raw.priority) ? raw.priority : 0,
      due: isValidKey(raw.due) ? raw.due : null,
      tags: Array.isArray(raw.tags) ? uniqueTags(raw.tags) : [],
      checklist: Array.isArray(raw.checklist) ? raw.checklist.map(sanitizeItem).filter(Boolean) : [],
      order: isFiniteNum(raw.order) ? raw.order : 0,
      createdAt,
      updatedAt,
      completedAt: status === 'done' ? (isFiniteNum(raw.completedAt) ? raw.completedAt : updatedAt) : null
    };
  }

  function sanitizeList(list, now) {
    const seen = new Set();
    const out = [];
    list.forEach((raw) => {
      const t = sanitizeTask(raw, now);
      if (t && !seen.has(t.id)) {
        seen.add(t.id);
        out.push(t);
      }
    });
    return out;
  }

  function parseImport(text, now) {
    let data;
    try {
      data = JSON.parse(text);
    } catch (e) {
      throw new Error('File không phải JSON hợp lệ');
    }
    const list = Array.isArray(data) ? data : data && Array.isArray(data.tasks) ? data.tasks : null;
    if (!list) throw new Error('File không đúng định dạng sao lưu của ứng dụng');
    return sanitizeList(list, now);
  }

  /** Merge by id: new tasks are appended, a shared task keeps whichever copy was edited last. */
  function mergeTasks(current, incoming) {
    const out = current.slice();
    const index = new Map();
    out.forEach((t, i) => index.set(t.id, i));
    let added = 0;
    let updated = 0;
    incoming.forEach((t) => {
      if (index.has(t.id)) {
        const i = index.get(t.id);
        if (t.updatedAt > out[i].updatedAt) {
          out[i] = t;
          updated++;
        }
      } else {
        index.set(t.id, out.length);
        out.push(t);
        added++;
      }
    });
    return { tasks: out, added, updated };
  }

  function tagCounts(tasks) {
    const counts = new Map();
    tasks.forEach((t) => {
      if (t.status === 'done') return;
      (t.tags || []).forEach((tag) => counts.set(tag, (counts.get(tag) || 0) + 1));
    });
    return Array.from(counts, ([tag, count]) => ({ tag, count })).sort(
      (a, b) => b.count - a.count || a.tag.localeCompare(b.tag, 'vi')
    );
  }

  function computeStats(tasks, today) {
    const s = { todo: 0, doing: 0, done: 0, overdue: 0, dueToday: 0, doneToday: 0, doneWeek: 0 };
    const weekStart = startOfWeek(today);
    tasks.forEach((t) => {
      if (has(s, t.status)) s[t.status]++;
      if (t.status === 'done') {
        const ck = completedKey(t);
        if (ck === today) s.doneToday++;
        if (ck && ck >= weekStart && ck <= today) s.doneWeek++;
      } else if (t.due) {
        if (t.due < today) s.overdue++;
        else if (t.due === today) s.dueToday++;
      }
    });
    return s;
  }

  const defaultPrefs = () => ({ view: 'board', sort: 'manual', theme: null, lastExport: null });

  function sanitizePrefs(p) {
    const d = defaultPrefs();
    if (!p || typeof p !== 'object') return d;
    return {
      view: VIEWS.indexOf(p.view) >= 0 ? p.view : d.view,
      sort: SORTS.indexOf(p.sort) >= 0 ? p.sort : d.sort,
      theme: THEMES.indexOf(p.theme) >= 0 ? p.theme : null,
      lastExport: isFiniteNum(p.lastExport) ? p.lastExport : null
    };
  }

  /** Read what localStorage holds. Never throws: unreadable data comes back as error "corrupt". */
  function loadState(raw, now) {
    const empty = { tasks: [], prefs: defaultPrefs() };
    if (raw == null || raw === '') return { state: empty, error: null };
    let data;
    try {
      data = JSON.parse(raw);
    } catch (e) {
      return { state: empty, error: 'corrupt' };
    }
    const list = Array.isArray(data) ? data : data && typeof data === 'object' && Array.isArray(data.tasks) ? data.tasks : null;
    if (!list) return { state: empty, error: 'corrupt' };
    return {
      state: { tasks: sanitizeList(list, now), prefs: sanitizePrefs(Array.isArray(data) ? null : data.prefs) },
      error: null
    };
  }

  const serialize = (state) =>
    JSON.stringify({ app: 'quan-ly-cong-viec', version: 1, tasks: state.tasks, prefs: state.prefs });

  function nsParam(search) {
    try {
      return new URLSearchParams(search || '').get('ns') || '';
    } catch (e) {
      return '';
    }
  }
  /** "?ns=Công Ty" → "công-ty": the name of a separate board kept in the same browser ("" = the main one). */
  function boardName(search) {
    const name = nsParam(search).normalize('NFC').trim().toLowerCase().replace(/\s+/g, '-')
      .replace(/[^\p{L}\p{M}\p{N}_-]/gu, '');
    return Array.from(name).slice(0, 40).join(''); // whole characters: half of one such as 𠀀 breaks the address
  }
  const storageKey = (search) => {
    const ns = boardName(search);
    return 'qlcv:v1' + (ns ? ':' + ns : '');
  };
  /** Where the first version, which kept capitals and dropped accented letters, stored this board; or null. */
  function legacyKey(search) {
    const old = nsParam(search).replace(/[^\w-]/g, '').slice(0, 40);
    const key = 'qlcv:v1:' + old;
    return old && key !== storageKey(search) ? key : null;
  }

  root.TaskCore = {
    STATUSES,
    toKey, fromKey, addDays, diffDays, weekday, startOfWeek, todayKey, isValidKey,
    normalize, parseDue, parseQuickAdd, parseTagInput,
    dueInfo, listGroup, matchesSearch, matchesFilter, sortActive, sortDone,
    uid, createTask, withStatus, moveTask, topOrder,
    sanitizeTask, parseImport, mergeTasks, tagCounts, computeStats,
    defaultPrefs, loadState, serialize, boardName, storageKey, legacyKey
  };
})(typeof window !== 'undefined' ? window : globalThis);
