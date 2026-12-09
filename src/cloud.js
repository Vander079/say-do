// Cloud Sync Supabase (offline-first): data tetap di HP, disinkronkan saat login & ada internet.
import { createClient } from '@supabase/supabase-js';
import * as store from './store.js';
import { mergeCollection } from './merge.js';

// URL & publishable key memang aman berada di sisi klien (dilindungi Row Level Security).
const URL_ = import.meta.env.VITE_SUPABASE_URL || 'https://qooujffnbzuwpsfsxzma.supabase.co';
const KEY_ = import.meta.env.VITE_SUPABASE_KEY || 'sb_publishable_sSGA80qUdiP2DpU6OYpb3A_QE-zV0we';

export const supabase = createClient(URL_, KEY_, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false }
});

// ---- Status (untuk UI) ----
export const cloud = {
  ready: false,
  user: null, // { id, email } atau null
  status: 'idle', // idle | syncing | ok | error
  error: '',
  last: Number(store.getPref('lastSync', '0')) || 0
};
const subs = new Set();
export const onCloudChange = (fn) => { subs.add(fn); return () => subs.delete(fn); };
const emit = () => subs.forEach((fn) => { try { fn(cloud); } catch { /* abaikan */ } });

export async function initAuth() {
  const { data } = await supabase.auth.getSession();
  cloud.user = data.session ? { id: data.session.user.id, email: data.session.user.email } : null;
  cloud.ready = true;
  supabase.auth.onAuthStateChange((_e, session) => {
    cloud.user = session ? { id: session.user.id, email: session.user.email } : null;
    emit();
  });
  emit();
}

const friendly = (e) => {
  const m = String(e?.message || e || '');
  if (/invalid login/i.test(m)) return 'Email atau password salah.';
  if (/already registered|already been registered/i.test(m)) return 'Email sudah terdaftar, silakan Masuk.';
  if (/signups not allowed/i.test(m)) return 'Pendaftaran akun baru sedang dinonaktifkan.';
  if (/password should be at least/i.test(m)) return 'Password minimal 6 karakter.';
  if (/email not confirmed/i.test(m)) return 'Email belum diverifikasi. Cek inbox email lo.';
  if (/failed to fetch|network/i.test(m)) return 'Tidak ada koneksi internet.';
  if (/rate limit/i.test(m)) return 'Terlalu banyak percobaan, coba lagi nanti.';
  return m || 'Terjadi kesalahan.';
};

export async function signIn(email, password) {
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) throw new Error(friendly(error));
}

// return true jika langsung login, false jika perlu verifikasi email
export async function signUp(email, password) {
  const { data, error } = await supabase.auth.signUp({ email, password });
  if (error) throw new Error(friendly(error));
  return !!data.session;
}

export async function signOut() {
  await supabase.auth.signOut();
  cloud.user = null;
  cloud.status = 'idle';
  cloud.error = '';
  cloud.last = 0;
  emit();
}

// ---- Mapping baris ----
const TODO_COLS = ['id', 'created_at', 'order_index', 'title', 'description', 'category_id', 'priority', 'status', 'reminder_at', 'repeat', 'notification_id', 'updated_at'];

function todoToRow(t, uid) {
  if (t.deleted) {
    return { id: t.id, user_id: uid, created_at: 0, order_index: 0, title: '', description: '', category_id: '', priority: 'medium', status: 'belum', reminder_at: null, repeat: 'none', notification_id: 1, updated_at: t.updated_at, deleted: true };
  }
  const row = { user_id: uid, deleted: false };
  for (const c of TODO_COLS) row[c] = t[c] ?? (c === 'reminder_at' ? null : undefined);
  return row;
}
const catToRow = (c, uid) =>
  c.deleted
    ? { id: c.id, user_id: uid, name: '', updated_at: c.updated_at, deleted: true }
    : { id: c.id, user_id: uid, name: c.name, updated_at: c.updated_at, deleted: false };

function todoFromRow(r) {
  const t = { deleted: !!r.deleted, updated_at: Number(r.updated_at) || 0, id: r.id };
  if (r.deleted) return t;
  return {
    ...t,
    created_at: Number(r.created_at) || 0,
    order_index: Number(r.order_index) || 0,
    title: r.title,
    description: r.description || '',
    category_id: r.category_id || '',
    priority: r.priority,
    status: r.status,
    reminder_at: r.reminder_at || null,
    repeat: r.repeat || 'none',
    notification_id: Number(r.notification_id) || 0
  };
}
const catFromRow = (r) => ({ id: r.id, name: r.name, updated_at: Number(r.updated_at) || 0, deleted: !!r.deleted });

async function fetchAll(table) {
  const out = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase.from(table).select('*').range(from, from + 999);
    if (error) throw error;
    out.push(...data);
    if (data.length < 1000) break;
  }
  return out;
}

async function upsertChunks(table, rows) {
  for (let i = 0; i < rows.length; i += 200) {
    const { error } = await supabase.from(table).upsert(rows.slice(i, i + 200), { onConflict: 'user_id,id' });
    if (error) throw error;
  }
}

// ---- Sync ----
let running = false;
let again = false;

/** @returns {Promise<{pulled:object[], removed:object[]}|null>} */
export async function syncNow() {
  if (!cloud.user) return null;
  if (running) { again = true; return null; }
  running = true;
  cloud.status = 'syncing';
  cloud.error = '';
  emit();
  try {
    const uid = cloud.user.id;
    const [rTodos, rCats] = await Promise.all([fetchAll('todos'), fetchAll('categories')]);

    // Merge + terapkan secara sinkron (tanpa await) supaya edit pengguna tidak tertimpa
    const tomb = store.getTombstones();
    const cats = mergeCollection({
      local: store.getCategories(),
      tombstones: tomb.categories,
      remote: rCats.map(catFromRow)
    });
    const todos = mergeCollection({
      local: store.getTodos(),
      tombstones: tomb.todos,
      remote: rTodos.map(todoFromRow)
    });
    store.applyMerged({
      todos: todos.items,
      categories: cats.items,
      tombstones: { todos: todos.tombstones, categories: cats.tombstones }
    });

    // Upload hasil merge
    await upsertChunks('categories', cats.push.map((c) => catToRow(c, uid)));
    await upsertChunks('todos', todos.push.map((t) => todoToRow(t, uid)));

    cloud.status = 'ok';
    cloud.last = Date.now();
    store.setPref('lastSync', String(cloud.last));
    emit();
    return { pulled: todos.pulled, removed: todos.removed, changed: todos.pulled.length + todos.removed.length + cats.pulled.length + cats.removed.length };
  } catch (e) {
    console.warn('[SayDo] Sync gagal', e);
    cloud.status = 'error';
    cloud.error = friendly(e);
    emit();
    return null;
  } finally {
    running = false;
    if (again) { again = false; setTimeout(() => window.dispatchEvent(new Event('saydo:resync')), 500); }
  }
}
