// Penyimpanan lokal (localStorage) untuk Say Do
const KEY = 'saydo:v1';
const THEME_KEY = 'saydo:theme';

const uid = () =>
  Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

export const REPEATS = ['none', 'daily', 'weekdays', 'weekly', 'monthly'];

// Tanggal pengingat berikutnya (setelah `after`) untuk tugas berulang
export function nextOccurrence(iso, repeat, after = Date.now()) {
  const d = new Date(iso);
  if (isNaN(d) || !REPEATS.includes(repeat) || repeat === 'none') return null;
  const step = () => {
    if (repeat === 'monthly') {
      const day = d.getDate();
      d.setDate(1);
      d.setMonth(d.getMonth() + 1);
      const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
      d.setDate(Math.min(day, last));
    } else if (repeat === 'weekly') d.setDate(d.getDate() + 7);
    else {
      d.setDate(d.getDate() + 1);
      if (repeat === 'weekdays') while (d.getDay() === 0 || d.getDay() === 6) d.setDate(d.getDate() + 1);
    }
  };
  let guard = 0;
  do { step(); } while (d.getTime() <= after && ++guard < 5000);
  return d.toISOString();
}

// ---- Preferensi sederhana (sortir, draft) ----
export const getPref = (k, def) => localStorage.getItem('saydo:' + k) ?? def;
export const setPref = (k, v) => localStorage.setItem('saydo:' + k, v);
export function getDraft() {
  try { return JSON.parse(localStorage.getItem('saydo:draft')) || null; } catch { return null; }
}
export const setDraft = (d) => localStorage.setItem('saydo:draft', JSON.stringify(d));
export const clearDraft = () => localStorage.removeItem('saydo:draft');

const DEFAULT_CATEGORIES = () => [
  { id: 'cat_pribadi', name: 'Pribadi' },
  { id: 'cat_kuliah', name: 'Kuliah' },
  { id: 'cat_kerjaan', name: 'Kerjaan' }
];

let state = { todos: [], categories: DEFAULT_CATEGORIES(), lastNotifId: 0, tombstones: { todos: {}, categories: {} } };

// ---- Pendengar perubahan (dipakai Cloud Sync) ----
const listeners = new Set();
export const onChange = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
const now = () => Date.now();

export function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      state = {
        todos: Array.isArray(parsed.todos) ? parsed.todos : [],
        categories:
          Array.isArray(parsed.categories) && parsed.categories.length
            ? parsed.categories
            : DEFAULT_CATEGORIES(),
        lastNotifId: Number(parsed.lastNotifId) || 0,
        tombstones: {
          todos: { ...(parsed.tombstones?.todos || {}) },
          categories: { ...(parsed.tombstones?.categories || {}) }
        }
      };
      for (const t of state.todos) t.updated_at = Number(t.updated_at) || Number(t.created_at) || 0;
      for (const c of state.categories) c.updated_at = Number(c.updated_at) || 0;
      // pastikan lastNotifId >= notification_id tertinggi
      for (const t of state.todos) {
        if (t.notification_id > state.lastNotifId) state.lastNotifId = t.notification_id;
      }
    } else {
      save();
    }
  } catch (e) {
    console.warn('[SayDo] Gagal memuat data, memakai default', e);
  }
  return state;
}

function save(silent = false) {
  localStorage.setItem(KEY, JSON.stringify(state));
  if (!silent) listeners.forEach((fn) => { try { fn(); } catch { /* abaikan */ } });
}

export const getTodos = () => state.todos;
export const getCategories = () => state.categories;
export const getTodo = (id) => state.todos.find((t) => t.id === id);
export const getCategory = (id) => state.categories.find((c) => c.id === id);

// ID integer 32-bit unik untuk Capacitor Local Notifications
function nextNotifId() {
  state.lastNotifId += 1;
  return state.lastNotifId;
}

export function addTodo(data) {
  const ts = now();
  const todo = {
    id: uid(),
    created_at: ts,
    order_index: ts + state.todos.length / 1000, // stabil & unik
    title: data.title.trim(),
    description: (data.description || '').trim(),
    category_id: data.category_id || '',
    priority: data.priority || 'medium',
    status: data.status || 'belum',
    reminder_at: data.reminder_at || null,
    repeat: REPEATS.includes(data.repeat) ? data.repeat : 'none',
    notification_id: nextNotifId(),
    updated_at: now()
  };
  state.todos.push(todo);
  save();
  return todo;
}

export function updateTodo(id, patch) {
  const t = getTodo(id);
  if (!t) return null;
  // order_index, created_at, notification_id tidak diubah -> urutan asli terjaga
  Object.assign(t, patch);
  if (typeof t.title === 'string') t.title = t.title.trim();
  t.updated_at = now();
  save();
  return t;
}

export function deleteTodo(id) {
  const idx = state.todos.findIndex((t) => t.id === id);
  if (idx < 0) return null;
  const [removed] = state.todos.splice(idx, 1);
  state.tombstones.todos[removed.id] = now();
  save();
  return removed;
}

export function deleteDone() {
  const removed = state.todos.filter((t) => t.status === 'selesai');
  state.todos = state.todos.filter((t) => t.status !== 'selesai');
  for (const r of removed) state.tombstones.todos[r.id] = now();
  save();
  return removed;
}

// ---- Kategori ----
export function addCategory(name) {
  const c = { id: 'cat_' + uid(), name: name.trim(), updated_at: now() };
  state.categories.push(c);
  save();
  return c;
}

export function renameCategory(id, name) {
  const c = getCategory(id);
  if (c) {
    c.name = name.trim();
    c.updated_at = now();
    save();
  }
}

export function deleteCategory(id) {
  state.categories = state.categories.filter((c) => c.id !== id);
  state.tombstones.categories[id] = now();
  for (const t of state.todos) if (t.category_id === id) { t.category_id = ''; t.updated_at = now(); }
  save();
}

// ---- Tema ----
export const getTheme = () => localStorage.getItem(THEME_KEY) || 'light';
export const setTheme = (t) => localStorage.setItem(THEME_KEY, t);

// ---- Backup & Restore ----
export function exportData() {
  return JSON.stringify(
    {
      app: 'say-do',
      version: 1,
      exported_at: new Date().toISOString(),
      categories: state.categories,
      todos: state.todos
    },
    null,
    2
  );
}

const PRIORITIES = ['high', 'medium', 'low'];
const STATUSES = ['belum', 'sebagian', 'selesai'];

// Validasi & normalisasi; lempar Error jika format tidak valid
export function parseImport(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('File bukan JSON yang valid.');
  }
  if (!data || typeof data !== 'object' || !Array.isArray(data.todos) || !Array.isArray(data.categories)) {
    throw new Error('Format cadangan tidak dikenali (butuh "todos" dan "categories").');
  }
  const categories = data.categories.map((c, i) => {
    if (!c || typeof c.id !== 'string' || typeof c.name !== 'string' || !c.name.trim())
      throw new Error(`Kategori #${i + 1} tidak valid.`);
    return { id: c.id, name: c.name };
  });
  const usedNotif = new Set();
  let maxNotif = 0;
  const todos = data.todos.map((t, i) => {
    if (!t || typeof t.title !== 'string' || !t.title.trim())
      throw new Error(`Tugas #${i + 1} tidak valid (judul kosong).`);
    const created = Number(t.created_at) || Date.now() + i;
    let nid = Number.isInteger(t.notification_id) && t.notification_id > 0 ? t.notification_id : 0;
    if (!nid || usedNotif.has(nid)) nid = 0;
    if (nid) usedNotif.add(nid);
    if (nid > maxNotif) maxNotif = nid;
    return {
      id: typeof t.id === 'string' && t.id ? t.id : uid(),
      created_at: created,
      order_index: Number(t.order_index) || created,
      title: t.title.trim(),
      description: typeof t.description === 'string' ? t.description : '',
      category_id: typeof t.category_id === 'string' ? t.category_id : '',
      priority: PRIORITIES.includes(t.priority) ? t.priority : 'medium',
      status: STATUSES.includes(t.status) ? t.status : 'belum',
      reminder_at: t.reminder_at && !isNaN(new Date(t.reminder_at)) ? t.reminder_at : null,
      repeat: REPEATS.includes(t.repeat) ? t.repeat : 'none',
      notification_id: nid
    };
  });
  for (const t of todos) {
    if (!t.notification_id) {
      do { maxNotif += 1; } while (usedNotif.has(maxNotif));
      t.notification_id = maxNotif;
      usedNotif.add(maxNotif);
    }
  }
  return { categories, todos, maxNotif };
}

export function replaceAll({ categories, todos, maxNotif }) {
  const t0 = now();
  const tomb = { todos: { ...state.tombstones.todos }, categories: { ...state.tombstones.categories } };
  const newTodoIds = new Set(todos.map((t) => t.id));
  const cats = categories.length ? categories : DEFAULT_CATEGORIES();
  const newCatIds = new Set(cats.map((c) => c.id));
  for (const t of state.todos) if (!newTodoIds.has(t.id)) tomb.todos[t.id] = t0;
  for (const c of state.categories) if (!newCatIds.has(c.id)) tomb.categories[c.id] = t0;
  for (const id of newTodoIds) delete tomb.todos[id];
  for (const id of newCatIds) delete tomb.categories[id];
  state = {
    categories: cats.map((c) => ({ ...c, updated_at: t0 })),
    todos: todos.map((t) => ({ ...t, updated_at: t0 })),
    lastNotifId: Math.max(maxNotif, state.lastNotifId),
    tombstones: tomb
  };
  save();
}

// ---- Dukungan Cloud Sync ----
export const getTombstones = () => state.tombstones;

// Terapkan hasil merge dari cloud ke data lokal (tanpa memicu sync ulang)
export function applyMerged({ todos, categories, tombstones }) {
  const oldByNotif = new Map(state.todos.map((t) => [t.id, t.notification_id]));
  const used = new Set();
  for (const t of todos) {
    let nid = oldByNotif.get(t.id) || (Number.isInteger(t.notification_id) && t.notification_id > 0 ? t.notification_id : 0);
    if (!nid || used.has(nid)) nid = nextNotifId();
    used.add(nid);
    if (nid > state.lastNotifId) state.lastNotifId = nid;
    t.notification_id = nid;
  }
  state.todos = todos;
  state.categories = categories.length ? categories : DEFAULT_CATEGORIES();
  state.tombstones = tombstones;
  save(true);
}

// Hapus seluruh data lokal saat keluar dari akun (tanpa memicu sync)
export function clearLocalData() {
  state = { todos: [], categories: DEFAULT_CATEGORIES(), lastNotifId: 0, tombstones: { todos: {}, categories: {} } };
  localStorage.removeItem(KEY);
  localStorage.removeItem('saydo:draft');
  localStorage.removeItem('saydo:lastSync');
}
