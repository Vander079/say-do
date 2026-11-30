import './style.css';
import { Capacitor } from '@capacitor/core';
import { Filesystem, Directory, Encoding } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import * as store from './store.js';
import { syncReminder, cancelReminder, syncAll, cancelMany } from './notifications.js';

// ---------- Konstanta & helper ----------
const STATUS_LABEL = { belum: 'Belum', sebagian: 'Sebagian', selesai: 'Selesai' };
const PRIORITY_LABEL = { high: 'Tinggi', medium: 'Sedang', low: 'Rendah' };
const PRIORITY_RANK = { high: 0, medium: 1, low: 2 };
const SORT_LABEL = { order: 'Urutan Asli', priority: 'Prioritas Tertinggi', reminder: 'Pengingat Terdekat' };

const ICON = {
  gear: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>',
  search: '<svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/></svg>',
  sort: '<svg viewBox="0 0 24 24"><path d="M7 4v16M7 20l-3-3M7 20l3-3M17 20V4M17 4l-3 3M17 4l3 3"/></svg>',
  plus: '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>',
  back: '<svg viewBox="0 0 24 24"><path d="M15 18l-6-6 6-6"/></svg>',
  trash: '<svg viewBox="0 0 24 24"><path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14M10 11v6M14 11v6"/></svg>',
  bell: '<svg viewBox="0 0 24 24"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9M13.7 21a2 2 0 0 1-3.4 0"/></svg>',
  check: '<svg viewBox="0 0 24 24" style="width:18px;height:18px"><path d="M5 12l5 5L20 7"/></svg>'
};

const $ = (sel, root = document) => root.querySelector(sel);
const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function toLocalInput(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (isNaN(d)) return '';
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

function formatReminder(iso) {
  const d = new Date(iso);
  const date = d.toLocaleDateString('id-ID', { weekday: 'short', day: 'numeric', month: 'short' });
  const time = d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }).replace('.', ':');
  return `${date} • ${time}`;
}

function toast(msg) {
  document.querySelectorAll('.toast').forEach((t) => t.remove());
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = msg;
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 2600);
}

// Dialog konfirmasi berbasis Promise
function confirmDialog({ title, message, confirmText = 'Ya', danger = false, cancel = true }) {
  return new Promise((resolve) => {
    const back = document.createElement('div');
    back.className = 'dialog-backdrop';
    back.innerHTML = `
      <div class="dialog" role="alertdialog" aria-modal="true">
        <h3>${esc(title)}</h3>
        <p>${esc(message)}</p>
        <div class="buttons">
          ${cancel ? '<button class="btn" data-r="0">Batal</button>' : ''}
          <button class="btn ${danger ? 'danger' : 'primary'}" data-r="1">${esc(confirmText)}</button>
        </div>
      </div>`;
    const done = (v) => { back.remove(); resolve(v); };
    back.addEventListener('click', (e) => {
      const r = e.target.closest('[data-r]');
      if (r) done(r.dataset.r === '1');
      else if (e.target === back && cancel) done(false);
    });
    document.body.appendChild(back);
  });
}

// ---------- State UI ----------
const ui = {
  tab: 'todo', // 'todo' | 'done'
  category: 'all',
  query: '',
  sort: 'order',
  sortMenu: false
};

// ---------- Tema ----------
function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  const meta = $('meta[name="theme-color"]');
  if (meta) meta.content = theme === 'dark' ? '#0f1117' : '#ffffff';
}

// ---------- Query & sort ----------
function visibleTodos() {
  const q = ui.query.trim().toLowerCase();
  let list = store.getTodos().filter((t) => (ui.tab === 'done' ? t.status === 'selesai' : t.status !== 'selesai'));
  if (ui.category !== 'all') list = list.filter((t) => t.category_id === ui.category);
  if (q) list = list.filter((t) => t.title.toLowerCase().includes(q) || (t.description || '').toLowerCase().includes(q));

  const byOrder = (a, b) => a.order_index - b.order_index;
  const now = Date.now();
  const bucket = (t) => {
    if (!t.reminder_at) return 2;
    return new Date(t.reminder_at).getTime() >= now ? 0 : 1;
  };
  if (ui.sort === 'priority') {
    list.sort((a, b) => PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] || byOrder(a, b));
  } else if (ui.sort === 'reminder') {
    list.sort((a, b) => {
      const ba = bucket(a), bb = bucket(b);
      if (ba !== bb) return ba - bb;
      const ta = a.reminder_at ? new Date(a.reminder_at).getTime() : 0;
      const tb = b.reminder_at ? new Date(b.reminder_at).getTime() : 0;
      if (ba === 0) return ta - tb || byOrder(a, b); // mendatang: terdekat dulu
      if (ba === 1) return tb - ta || byOrder(a, b); // terlewat: terbaru dulu
      return byOrder(a, b);
    });
  } else {
    list.sort(byOrder);
  }
  return list;
}

// ---------- Home ----------
const app = $('#app');
app.innerHTML = `
  <main id="home" class="screen"></main>
  <main id="settings" class="screen hidden"></main>
  <div id="detail" class="overlay-screen hidden"></div>`;
const elHome = $('#home');
const elSettings = $('#settings');
const elDetail = $('#detail');

function buildHome() {
  elHome.innerHTML = `
    <header class="topbar">
      <h1 class="brand">Say <span>Do</span></h1>
      <button class="icon-btn" id="btn-settings" aria-label="Pengaturan">${ICON.gear}</button>
    </header>
    <div class="searchbar">
      <label class="search">${ICON.search}<input id="search" type="search" placeholder="Cari tugas..." autocomplete="off" /></label>
      <button class="sort-btn" id="btn-sort" aria-haspopup="true">${ICON.sort}<span>Sortir</span></button>
      <div class="menu hidden" id="sort-menu"></div>
    </div>
    <div class="chips" id="chips"></div>
    <div class="tabs" id="tabs"></div>
    <div id="done-actions"></div>
    <div class="list" id="list"></div>
    <button class="fab" id="fab" aria-label="Tambah tugas">${ICON.plus}</button>`;

  $('#search', elHome).value = ui.query;
  $('#search', elHome).addEventListener('input', (e) => { ui.query = e.target.value; renderList(); });
  $('#btn-settings', elHome).addEventListener('click', () => navigate('settings'));
  $('#fab', elHome).addEventListener('click', () => openDetail(null));
  $('#btn-sort', elHome).addEventListener('click', (e) => {
    e.stopPropagation();
    ui.sortMenu = !ui.sortMenu;
    renderSortMenu();
  });
  $('#sort-menu', elHome).addEventListener('click', (e) => {
    const b = e.target.closest('[data-sort]');
    if (!b) return;
    ui.sort = b.dataset.sort;
    ui.sortMenu = false;
    renderSortMenu();
    renderList();
  });
  $('#chips', elHome).addEventListener('click', (e) => {
    const b = e.target.closest('[data-cat]');
    if (!b) return;
    ui.category = b.dataset.cat;
    renderChips();
    renderList();
  });
  $('#tabs', elHome).addEventListener('click', (e) => {
    const b = e.target.closest('[data-tab]');
    if (!b) return;
    ui.tab = b.dataset.tab;
    renderTabs();
    renderList();
  });
  $('#done-actions', elHome).addEventListener('click', async (e) => {
    if (!e.target.closest('#btn-delete-all')) return;
    const n = store.getTodos().filter((t) => t.status === 'selesai').length;
    const ok = await confirmDialog({
      title: 'Hapus semua tugas selesai?',
      message: `${n} tugas di tab Selesai akan dihapus permanen dan tidak bisa dikembalikan.`,
      confirmText: 'Hapus Semua',
      danger: true
    });
    if (!ok) return;
    const removed = store.deleteDone();
    await cancelMany(removed);
    toast(`${removed.length} tugas dihapus`);
    renderHome();
  });
  $('#list', elHome).addEventListener('click', (e) => {
    const main = e.target.closest('[data-open]');
    if (main) openDetail(main.dataset.open);
  });
  $('#list', elHome).addEventListener('change', async (e) => {
    const sel = e.target.closest('[data-status]');
    if (!sel) return;
    await changeStatus(sel.dataset.status, sel.value);
  });
}

async function changeStatus(id, status) {
  const prev = store.getTodo(id);
  if (!prev) return;
  const t = store.updateTodo(id, { status });
  // selesai -> batalkan notif; kembali belum/sebagian & belum lewat -> jadwalkan ulang
  await syncReminder(t);
  if (status === 'selesai') toast('Dipindah ke tab Selesai');
  else if (prev.status === 'selesai') toast('Dikembalikan ke tab To-Do');
  renderHome();
}

function renderSortMenu() {
  const menu = $('#sort-menu', elHome);
  menu.classList.toggle('hidden', !ui.sortMenu);
  menu.innerHTML = Object.entries(SORT_LABEL)
    .map(([k, v]) => `<button data-sort="${k}" class="${ui.sort === k ? 'active' : ''}"><span>${v}</span>${ui.sort === k ? ICON.check : ''}</button>`)
    .join('');
}

function renderChips() {
  if (ui.category !== 'all' && !store.getCategory(ui.category)) ui.category = 'all';
  const chips = [{ id: 'all', name: 'Semua' }, ...store.getCategories()];
  $('#chips', elHome).innerHTML = chips
    .map((c) => `<button class="chip ${ui.category === c.id ? 'active' : ''}" data-cat="${esc(c.id)}">${esc(c.name)}</button>`)
    .join('');
}

function renderTabs() {
  const todos = store.getTodos();
  const nDone = todos.filter((t) => t.status === 'selesai').length;
  const nTodo = todos.length - nDone;
  $('#tabs', elHome).innerHTML = `
    <button class="tab ${ui.tab === 'todo' ? 'active' : ''}" data-tab="todo">To-Do<span class="count">${nTodo}</span></button>
    <button class="tab ${ui.tab === 'done' ? 'active' : ''}" data-tab="done">Selesai<span class="count">${nDone}</span></button>`;
  $('#done-actions', elHome).innerHTML =
    ui.tab === 'done' && nDone > 0 ? '<button class="btn danger block delete-all" id="btn-delete-all">Hapus Semua</button>' : '';
}

function renderList() {
  const list = visibleTodos();
  const el = $('#list', elHome);
  if (!list.length) {
    const searching = ui.query.trim() || ui.category !== 'all';
    el.innerHTML = `<div class="empty"><div class="big">${ui.tab === 'done' ? '🎉' : '📝'}</div>${
      searching ? 'Tidak ada tugas yang cocok.' : ui.tab === 'done' ? 'Belum ada tugas selesai.' : 'Belum ada tugas. Ketuk + untuk menambah.'
    }</div>`;
    return;
  }
  const now = Date.now();
  el.innerHTML = list
    .map((t) => {
      const cat = store.getCategory(t.category_id);
      const overdue = t.reminder_at && t.status !== 'selesai' && new Date(t.reminder_at).getTime() < now;
      return `
      <article class="card ${t.status === 'selesai' ? 'done' : ''}">
        <div class="bar ${t.priority}" title="Prioritas ${PRIORITY_LABEL[t.priority]}"></div>
        <button class="main" data-open="${esc(t.id)}">
          <span class="title">${esc(t.title)}</span>
          <span class="meta">
            ${cat ? `<span class="badge cat">${esc(cat.name)}</span>` : ''}
            ${t.status === 'sebagian' ? '<span class="badge partial">Sebagian</span>' : ''}
            ${t.reminder_at ? `<span class="reminder ${overdue ? 'overdue' : ''}">${ICON.bell}${esc(formatReminder(t.reminder_at))}</span>` : ''}
          </span>
        </button>
        <div class="side">
          <select class="status-select ${t.status}" data-status="${esc(t.id)}" aria-label="Status">
            ${Object.entries(STATUS_LABEL).map(([k, v]) => `<option value="${k}" ${t.status === k ? 'selected' : ''}>${v}</option>`).join('')}
          </select>
        </div>
      </article>`;
    })
    .join('');
}

function renderHome() {
  renderSortMenu();
  renderChips();
  renderTabs();
  renderList();
}

// tutup menu sortir saat klik di luar
document.addEventListener('click', (e) => {
  if (ui.sortMenu && !e.target.closest('#sort-menu')) {
    ui.sortMenu = false;
    if ($('#sort-menu')) renderSortMenu();
  }
});

// ---------- Navigasi (mendukung tombol Back Android) ----------
function show(view) {
  elHome.classList.toggle('hidden', view !== 'home' && view !== 'detail');
  elSettings.classList.toggle('hidden', view !== 'settings');
  elDetail.classList.toggle('hidden', view !== 'detail');
  if (view === 'home') renderHome();
  if (view === 'settings') renderSettings();
  if (view === 'settings') window.scrollTo(0, 0);
}

function navigate(view) {
  history.pushState({ v: view }, '');
  show(view);
}

window.addEventListener('popstate', (e) => {
  show(e.state?.v || 'home');
});

// ---------- Detail / Edit / Tambah ----------
function openDetail(id) {
  const t = id ? store.getTodo(id) : null;
  const cats = store.getCategories();
  const cur = t || { title: '', description: '', category_id: cats[0]?.id || '', priority: 'medium', status: 'belum', reminder_at: null };

  elDetail.innerHTML = `
    <form class="screen" id="form" novalidate>
      <header class="topbar">
        <button type="button" class="icon-btn" id="d-back" aria-label="Kembali">${ICON.back}</button>
        <h2 class="page-title">${t ? 'Detail Tugas' : 'Tugas Baru'}</h2>
        <span style="width:44px"></span>
      </header>
      <div class="field">
        <label for="f-title">Judul *</label>
        <input class="input" id="f-title" maxlength="200" placeholder="Apa yang mau dikerjakan?" value="${esc(cur.title)}" />
        <div class="error hidden" id="f-title-err">Judul wajib diisi.</div>
      </div>
      <div class="field">
        <label for="f-desc">Deskripsi / Catatan</label>
        <textarea class="input" id="f-desc" placeholder="Opsional">${esc(cur.description)}</textarea>
      </div>
      <div class="field">
        <label for="f-cat">Kategori</label>
        <select class="input" id="f-cat">
          <option value="">Tanpa kategori</option>
          ${cats.map((c) => `<option value="${esc(c.id)}" ${cur.category_id === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}
        </select>
      </div>
      <div class="field">
        <span class="label">Prioritas</span>
        <div class="segmented">
          ${[['high', 'var(--high)'], ['medium', 'var(--medium)'], ['low', 'var(--low)']]
            .map(([k, c]) => `<input type="radio" name="prio" id="p-${k}" value="${k}" ${cur.priority === k ? 'checked' : ''} /><label for="p-${k}" style="--c:${c}">${PRIORITY_LABEL[k]}</label>`)
            .join('')}
        </div>
      </div>
      <div class="field">
        <label for="f-rem">Pengingat</label>
        <div class="row">
          <input class="input" type="datetime-local" id="f-rem" value="${toLocalInput(cur.reminder_at)}" />
          <button type="button" class="btn" id="f-rem-clear" aria-label="Hapus pengingat">Reset</button>
        </div>
      </div>
      <div class="field">
        <label for="f-status">Status</label>
        <select class="input" id="f-status">
          ${Object.entries(STATUS_LABEL).map(([k, v]) => `<option value="${k}" ${cur.status === k ? 'selected' : ''}>${v}</option>`).join('')}
        </select>
      </div>
      <div class="actions">
        <button type="submit" class="btn primary block">Simpan</button>
        ${t ? '<button type="button" class="btn outline-danger block" id="d-delete">Hapus</button>' : ''}
      </div>
    </form>`;

  history.pushState({ v: 'detail' }, '');
  show('detail');
  if (!t) setTimeout(() => $('#f-title', elDetail)?.focus(), 50);

  const form = $('#form', elDetail);
  $('#d-back', elDetail).addEventListener('click', () => history.back());
  $('#f-rem-clear', elDetail).addEventListener('click', () => { $('#f-rem', elDetail).value = ''; });
  $('#f-title', elDetail).addEventListener('input', () => {
    $('#f-title', elDetail).classList.remove('invalid');
    $('#f-title-err', elDetail).classList.add('hidden');
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const title = $('#f-title', elDetail).value.trim();
    if (!title) {
      $('#f-title', elDetail).classList.add('invalid');
      $('#f-title-err', elDetail).classList.remove('hidden');
      $('#f-title', elDetail).focus();
      return;
    }
    const remVal = $('#f-rem', elDetail).value;
    const data = {
      title,
      description: $('#f-desc', elDetail).value,
      category_id: $('#f-cat', elDetail).value,
      priority: $('input[name="prio"]:checked', elDetail)?.value || 'medium',
      status: $('#f-status', elDetail).value,
      reminder_at: remVal ? new Date(remVal).toISOString() : null
    };
    const saved = t ? store.updateTodo(t.id, data) : store.addTodo(data);
    await syncReminder(saved);
    if (data.reminder_at && data.status !== 'selesai' && new Date(data.reminder_at).getTime() <= Date.now()) {
      toast('Waktu pengingat sudah lewat, notifikasi tidak dijadwalkan');
    } else {
      toast(t ? 'Perubahan disimpan' : 'Tugas ditambahkan');
    }
    // pindahkan tab agar tugas yang baru disimpan langsung terlihat
    ui.tab = saved.status === 'selesai' ? 'done' : 'todo';
    history.back();
  });

  const del = $('#d-delete', elDetail);
  if (del) {
    del.addEventListener('click', async () => {
      const ok = await confirmDialog({
        title: 'Hapus tugas ini?',
        message: `"${t.title}" akan dihapus permanen.`,
        confirmText: 'Hapus',
        danger: true
      });
      if (!ok) return;
      const removed = store.deleteTodo(t.id);
      await cancelReminder(removed);
      toast('Tugas dihapus');
      history.back();
    });
  }
}

// ---------- Pengaturan ----------
function renderSettings() {
  const dark = store.getTheme() === 'dark';
  const cats = store.getCategories();
  elSettings.innerHTML = `
    <header class="topbar">
      <button class="icon-btn" id="s-back" aria-label="Kembali">${ICON.back}</button>
      <h2 class="page-title">Pengaturan</h2>
      <span style="width:44px"></span>
    </header>

    <section class="section">
      <h2>Tampilan</h2>
      <div class="setting-row">
        <div><strong>Mode Gelap</strong><div class="hint" style="margin:2px 0 0">${dark ? 'Dark Mode aktif' : 'Light Mode aktif'}</div></div>
        <label class="switch"><input type="checkbox" id="s-dark" ${dark ? 'checked' : ''} aria-label="Mode gelap" /><span></span></label>
      </div>
    </section>

    <section class="section">
      <h2>Kelola Kategori</h2>
      <form class="cat-row" id="cat-add">
        <input class="input" id="cat-new" placeholder="Nama kategori baru" maxlength="30" />
        <button class="btn primary" type="submit">Tambah</button>
      </form>
      <div id="cat-list">
        ${cats.map((c) => `
          <div class="cat-row" data-id="${esc(c.id)}">
            <input class="input" value="${esc(c.name)}" maxlength="30" data-rename="${esc(c.id)}" aria-label="Nama kategori" />
            <button class="icon-btn" data-del="${esc(c.id)}" aria-label="Hapus kategori">${ICON.trash}</button>
          </div>`).join('') || '<p class="hint">Belum ada kategori.</p>'}
      </div>
      <p class="hint">Ubah nama langsung pada kolom, lalu tekan Enter atau pindah fokus untuk menyimpan.</p>
    </section>

    <section class="section">
      <h2>Backup &amp; Restore</h2>
      <div class="stack">
        <button class="btn block" id="s-export">Export Data (JSON)</button>
        <button class="btn block" id="s-import">Import Data (JSON)</button>
        <input type="file" id="s-file" accept="application/json,.json" class="hidden" />
      </div>
      <p class="hint">Import akan menimpa seluruh tugas dan kategori saat ini.</p>
    </section>`;

  $('#s-back', elSettings).addEventListener('click', () => history.back());

  $('#s-dark', elSettings).addEventListener('change', (e) => {
    const theme = e.target.checked ? 'dark' : 'light';
    store.setTheme(theme);
    applyTheme(theme);
    renderSettings();
  });

  $('#cat-add', elSettings).addEventListener('submit', (e) => {
    e.preventDefault();
    const input = $('#cat-new', elSettings);
    const name = input.value.trim();
    if (!name) return toast('Nama kategori tidak boleh kosong');
    if (cats.some((c) => c.name.toLowerCase() === name.toLowerCase())) return toast('Kategori sudah ada');
    store.addCategory(name);
    renderSettings();
  });

  const commitRename = (input) => {
    const id = input.dataset.rename;
    const name = input.value.trim();
    const cur = store.getCategory(id);
    if (!cur || name === cur.name) return;
    if (!name) { input.value = cur.name; return toast('Nama kategori tidak boleh kosong'); }
    if (store.getCategories().some((c) => c.id !== id && c.name.toLowerCase() === name.toLowerCase())) {
      input.value = cur.name;
      return toast('Kategori sudah ada');
    }
    store.renameCategory(id, name);
    toast('Kategori diperbarui');
  };
  $('#cat-list', elSettings).addEventListener('change', (e) => {
    if (e.target.matches('[data-rename]')) commitRename(e.target);
  });
  $('#cat-list', elSettings).addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target.matches('[data-rename]')) e.target.blur();
  });
  $('#cat-list', elSettings).addEventListener('click', async (e) => {
    const b = e.target.closest('[data-del]');
    if (!b) return;
    const c = store.getCategory(b.dataset.del);
    const used = store.getTodos().filter((t) => t.category_id === c.id).length;
    const ok = await confirmDialog({
      title: 'Hapus kategori?',
      message: used
        ? `Kategori "${c.name}" dipakai ${used} tugas. Tugas tidak ikut terhapus, hanya menjadi tanpa kategori.`
        : `Kategori "${c.name}" akan dihapus.`,
      confirmText: 'Hapus',
      danger: true
    });
    if (!ok) return;
    store.deleteCategory(c.id);
    renderSettings();
  });

  $('#s-export', elSettings).addEventListener('click', exportData);
  $('#s-import', elSettings).addEventListener('click', () => $('#s-file', elSettings).click());
  $('#s-file', elSettings).addEventListener('change', async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (file) await importData(file);
  });
}

async function exportData() {
  const json = store.exportData();
  const name = `say-do-backup-${new Date().toISOString().slice(0, 10)}.json`;
  try {
    if (Capacitor.isNativePlatform()) {
      const res = await Filesystem.writeFile({ path: name, data: json, directory: Directory.Cache, encoding: Encoding.UTF8 });
      await Share.share({ title: 'Backup Say Do', url: res.uri, dialogTitle: 'Simpan / kirim backup' });
    } else {
      const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      toast('Data diekspor');
    }
  } catch (e) {
    console.warn('[SayDo] Export gagal', e);
    toast('Export dibatalkan / gagal');
  }
}

async function importData(file) {
  let parsed;
  try {
    parsed = store.parseImport(await file.text());
  } catch (e) {
    await confirmDialog({ title: 'File tidak valid', message: e.message, confirmText: 'OK', cancel: false });
    return;
  }
  const ok = await confirmDialog({
    title: 'Timpa data saat ini?',
    message: `Semua data sekarang akan diganti dengan isi file: ${parsed.todos.length} tugas dan ${parsed.categories.length} kategori.`,
    confirmText: 'Timpa Data',
    danger: true
  });
  if (!ok) return;
  await cancelMany(store.getTodos());
  store.replaceAll(parsed);
  await syncAll(store.getTodos());
  ui.category = 'all';
  toast('Data berhasil dipulihkan');
  renderSettings();
}

// ---------- Init ----------
store.load();
applyTheme(store.getTheme());
buildHome();
history.replaceState({ v: 'home' }, '');
show('home');
syncAll(store.getTodos());
// Segarkan tampilan (status "terlewat") tiap menit
setInterval(() => {
  if (elDetail.classList.contains('hidden') && elSettings.classList.contains('hidden')) renderList();
}, 60000);
