import './style.css';
import { Capacitor } from '@capacitor/core';
import { Filesystem, Directory, Encoding } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import * as store from './store.js';
import { App as CapApp } from '@capacitor/app';
import { syncReminder, cancelReminder, syncAll, cancelMany } from './notifications.js';
import { setBadge } from './badge.js';
import { cloud, initAuth, signIn, signUp, signOut, syncNow, onCloudChange } from './cloud.js';

const REPEAT_LABEL = { none: 'Tidak berulang', daily: 'Setiap hari', weekdays: 'Hari kerja (Sen–Jum)', weekly: 'Setiap minggu', monthly: 'Setiap bulan' };
const REPEAT_SHORT = { daily: 'Harian', weekdays: 'Hari kerja', weekly: 'Mingguan', monthly: 'Bulanan' };
const MONTHS = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
const dayKey = (d) => {
  const x = new Date(d);
  const p = (n) => String(n).padStart(2, '0');
  return `${x.getFullYear()}-${p(x.getMonth() + 1)}-${p(x.getDate())}`;
};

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
  check: '<svg viewBox="0 0 24 24" style="width:18px;height:18px"><path d="M5 12l5 5L20 7"/></svg>',
  chevron: '<svg viewBox="0 0 24 24"><path d="M6 9l6 6 6-6"/></svg>'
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
const savedSort = store.getPref('sort', 'order');
const today = new Date();
const ui = {
  tab: 'todo', // 'todo' | 'cal' | 'done'
  category: 'all',
  query: '',
  sort: SORT_LABEL[savedSort] ? savedSort : 'order', // tersimpan permanen
  sortMenu: false,
  calMonth: new Date(today.getFullYear(), today.getMonth(), 1),
  calDate: dayKey(today)
};

// ---------- Popover kaca ala iOS (pengganti <select> bawaan HTML) ----------
let activePopover = null;
function closeGlassPopover() {
  if (!activePopover) return;
  activePopover.anchor?.classList.remove('open');
  activePopover.el.remove();
  activePopover = null;
}

function openGlassPopover(anchor, options, currentVal, onSelect) {
  if (activePopover && activePopover.anchor === anchor) {
    closeGlassPopover();
    return;
  }
  closeGlassPopover();
  const pop = document.createElement('div');
  pop.className = 'glass-popover';
  pop.setAttribute('role', 'listbox');
  pop.innerHTML = options
    .map((o) => `<button type="button" role="option" data-val="${esc(o.value)}" class="${o.value === currentVal ? 'active' : ''}"><span class="opt-left">${o.dot ? `<i class="opt-dot ${o.dot}"></i>` : ''}<span>${esc(o.label)}</span></span>${o.value === currentVal ? ICON.check : ''}</button>`)
    .join('');
  document.body.appendChild(pop);
  anchor.classList.add('open');

  const r = anchor.getBoundingClientRect();
  const pw = Math.max(pop.offsetWidth, Math.min(r.width, 300));
  pop.style.width = pw + 'px';
  const ph = pop.offsetHeight;
  let left = r.right - pw;
  if (left < 12) left = Math.max(12, r.left);
  if (left + pw > window.innerWidth - 12) left = window.innerWidth - pw - 12;
  let top = r.bottom + 6;
  if (top + ph > window.innerHeight - 16) {
    top = Math.max(12, r.top - ph - 6);
    pop.style.transformOrigin = 'bottom right';
  }
  pop.style.left = left + 'px';
  pop.style.top = top + 'px';

  pop.addEventListener('click', (e) => {
    e.stopPropagation();
    const btn = e.target.closest('[data-val]');
    if (!btn) return;
    const val = btn.dataset.val;
    closeGlassPopover();
    onSelect(val);
  });
  activePopover = { el: pop, anchor };
}

// ---------- Tema ----------
function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  const meta = $('meta[name="theme-color"]');
  if (meta) meta.content = theme === 'dark' ? '#0b0d11' : '#f7f9fc';
}

// ---------- Query & sort ----------
function visibleTodos() {
  const q = ui.query.trim().toLowerCase();
  let list = store.getTodos().filter((t) => {
    if (ui.tab === 'cal') return t.reminder_at && dayKey(t.reminder_at) === ui.calDate;
    return ui.tab === 'done' ? t.status === 'selesai' : t.status !== 'selesai';
  });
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
  <main id="auth-gate" class="auth-gate hidden"></main>
  <main id="home" class="screen hidden"></main>
  <main id="settings" class="screen hidden"></main>
  <div id="detail" class="overlay-screen hidden"></div>`;
const elAuthGate = $('#auth-gate');
const elHome = $('#home');
const elSettings = $('#settings');
const elDetail = $('#detail');

function buildHome() {
  elHome.innerHTML = `
    <div class="sticky-head">
    <header class="topbar">
      <h1 class="brand">Say <span>Do</span></h1>
      <button class="icon-btn" id="btn-settings" aria-label="Pengaturan">${ICON.gear}</button>
    </header>
    <div class="searchbar">
      <label class="search">${ICON.search}<input id="search" type="search" placeholder="Cari tugas..." autocomplete="off" /></label>
      <button class="sort-btn" id="btn-sort" aria-haspopup="true">${ICON.sort}<span>Sortir</span></button>
      <div class="menu hidden" id="sort-menu"></div>
    </div>
    </div>
    <div id="draft-banner"></div>
    <div class="summary" id="summary"></div>
    <div class="chips" id="chips"></div>
    <div class="tabs" id="tabs"></div>
    <div id="calendar"></div>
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
    store.setPref('sort', ui.sort);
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
    renderCalendar();
    renderList();
  });
  $('#calendar', elHome).addEventListener('click', (e) => {
    const nav = e.target.closest('[data-cal-nav]');
    if (nav) {
      const m = ui.calMonth;
      ui.calMonth = new Date(m.getFullYear(), m.getMonth() + Number(nav.dataset.calNav), 1);
      renderCalendar();
      return;
    }
    if (e.target.closest('[data-cal-today]')) {
      const n = new Date();
      ui.calMonth = new Date(n.getFullYear(), n.getMonth(), 1);
      ui.calDate = dayKey(n);
      renderCalendar();
      renderList();
      return;
    }
    const day = e.target.closest('[data-day]');
    if (day) {
      ui.calDate = day.dataset.day;
      renderCalendar();
      renderList();
      return;
    }
    if (e.target.closest('[data-cal-add]')) {
      const [y, m, d] = ui.calDate.split('-').map(Number);
      openDetail(null, { reminder_at: new Date(y, m - 1, d, 9, 0).toISOString() });
    }
  });
  $('#draft-banner', elHome).addEventListener('click', (e) => {
    const d = store.getDraft();
    if (e.target.closest('[data-draft-discard]')) { store.clearDraft(); renderDraftBanner(); }
    else if (e.target.closest('[data-draft-open]') && d) openDetail(d.key === 'new' ? null : d.key);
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
    const st = e.target.closest('[data-status-btn]');
    if (st) {
      e.stopPropagation();
      const id = st.dataset.statusBtn;
      const cur = store.getTodo(id);
      if (!cur) return;
      openGlassPopover(
        st,
        Object.entries(STATUS_LABEL).map(([k, v]) => ({ value: k, label: v, dot: k })),
        cur.status,
        (val) => { if (val !== cur.status) changeStatus(id, val); }
      );
      return;
    }
    const main = e.target.closest('[data-open]');
    if (main) openDetail(main.dataset.open);
  });
}

// Tugas berulang: saat selesai, geser pengingat ke periode berikutnya & status kembali "belum"
function applyRecurrence(t) {
  if (t.status !== 'selesai' || !t.reminder_at || !t.repeat || t.repeat === 'none') return null;
  const next = store.nextOccurrence(t.reminder_at, t.repeat);
  if (!next) return null;
  return store.updateTodo(t.id, { status: 'belum', reminder_at: next });
}

async function changeStatus(id, status) {
  const prev = store.getTodo(id);
  if (!prev) return;
  let t = store.updateTodo(id, { status });
  const rolled = applyRecurrence(t);
  if (rolled) {
    t = rolled;
    await syncReminder(t);
    toast('Berulang: jadwal berikutnya ' + formatReminder(t.reminder_at));
    renderHome();
    return;
  }
  // selesai -> batalkan notif; kembali belum/sebagian & belum lewat -> jadwalkan ulang
  await syncReminder(t);
  if (status === 'selesai') toast('Dipindah ke tab Selesai');
  else if (prev.status === 'selesai') toast('Dikembalikan ke tab To-Do');
  renderHome();
}

function renderSortMenu() {
  const menu = $('#sort-menu', elHome);
  menu.classList.toggle('hidden', !ui.sortMenu);
  $('#btn-sort', elHome)?.classList.toggle('open', ui.sortMenu);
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
    <button class="tab ${ui.tab === 'cal' ? 'active' : ''}" data-tab="cal">Kalender</button>
    <button class="tab ${ui.tab === 'done' ? 'active' : ''}" data-tab="done">Selesai<span class="count">${nDone}</span></button>`;
  $('#done-actions', elHome).innerHTML =
    ui.tab === 'done' && nDone > 0 ? '<button class="btn danger block delete-all" id="btn-delete-all">Hapus Semua</button>' : '';
}

function renderList() {
  const list = visibleTodos();
  const el = $('#list', elHome);
  if (!list.length) {
    const searching = ui.query.trim() || ui.category !== 'all';
    el.innerHTML = `<div class="empty"><div class="big">${ui.tab === 'done' ? '🎉' : ui.tab === 'cal' ? '🗓️' : '📝'}</div>${
      searching ? 'Tidak ada tugas yang cocok.' : ui.tab === 'done' ? 'Belum ada tugas selesai.' : ui.tab === 'cal' ? 'Tidak ada jadwal di tanggal ini.' : 'Belum ada tugas. Ketuk + untuk menambah.'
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
            ${t.repeat && t.repeat !== 'none' ? `<span class="badge">↻ ${REPEAT_SHORT[t.repeat]}</span>` : ''}
            ${t.reminder_at ? `<span class="reminder ${overdue ? 'overdue' : ''}">${ICON.bell}${esc(formatReminder(t.reminder_at))}</span>` : ''}
          </span>
        </button>
        <div class="side">
          <button type="button" class="status-pill ${t.status}" data-status-btn="${esc(t.id)}" aria-haspopup="listbox" aria-label="Status: ${STATUS_LABEL[t.status]}">
            <i class="opt-dot ${t.status}"></i><span>${STATUS_LABEL[t.status]}</span>${ICON.chevron}
          </button>
        </div>
      </article>`;
    })
    .join('');
}

function renderSummary() {
  const act = store.getTodos().filter((t) => t.status !== 'selesai');
  const n = (p) => act.filter((t) => t.priority === p).length;
  $('#summary', elHome).innerHTML = [['high', 'Tinggi'], ['medium', 'Sedang'], ['low', 'Ringan']]
    .map(([k, l]) => `<div class="sum-tile ${k}"><strong>${n(k)}</strong><span>${l}</span></div>`)
    .join('');
}

function renderDraftBanner() {
  const d = store.getDraft();
  const valid = d && (d.key === 'new' || store.getTodo(d.key));
  if (d && !valid) store.clearDraft();
  $('#draft-banner', elHome).innerHTML = valid
    ? `<div class="draft-banner"><span>📝 Draft belum disimpan${d.data?.title ? `: <b>${esc(d.data.title)}</b>` : ''}</span><button class="link" data-draft-open>Lanjutkan</button><button class="link muted" data-draft-discard>Buang</button></div>`
    : '';
}

function renderCalendar() {
  const el = $('#calendar', elHome);
  if (ui.tab !== 'cal') { el.innerHTML = ''; return; }
  const y = ui.calMonth.getFullYear(), m = ui.calMonth.getMonth();
  const first = new Date(y, m, 1).getDay();
  const days = new Date(y, m + 1, 0).getDate();
  const marks = {};
  for (const t of store.getTodos()) {
    if (!t.reminder_at || t.status === 'selesai') continue;
    (marks[dayKey(t.reminder_at)] ||= new Set()).add(t.priority);
  }
  const todayKey = dayKey(new Date());
  let cells = '';
  for (let i = 0; i < first; i++) cells += '<span class="cal-cell empty"></span>';
  for (let d = 1; d <= days; d++) {
    const k = dayKey(new Date(y, m, d));
    const dots = marks[k] ? '<i class="dot mark"></i>' : '';
    cells += `<button class="cal-cell ${k === ui.calDate ? 'sel' : ''} ${k === todayKey ? 'today' : ''}" data-day="${k}"><span>${d}</span><span class="dots">${dots}</span></button>`;
  }
  const [sy, sm, sd] = ui.calDate.split('-').map(Number);
  el.innerHTML = `
    <div class="cal glass">
      <div class="cal-head">
        <button class="icon-btn" data-cal-nav="-1" aria-label="Bulan sebelumnya">${ICON.back}</button>
        <button class="cal-title" data-cal-today>${MONTHS[m]} ${y}</button>
        <button class="icon-btn flip" data-cal-nav="1" aria-label="Bulan berikutnya">${ICON.back}</button>
      </div>
      <div class="cal-grid dow">${['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'].map((d) => `<span>${d}</span>`).join('')}</div>
      <div class="cal-grid">${cells}</div>
    </div>
    <div class="cal-day-head"><strong>${sd} ${MONTHS[sm - 1]} ${sy}</strong><button class="btn primary small" data-cal-add>+ Tambah</button></div>`;
}

function overdueCount() {
  const now = Date.now();
  return store.getTodos().filter((t) => t.status !== 'selesai' && t.reminder_at && new Date(t.reminder_at).getTime() < now).length;
}

function renderHome() {
  renderSummary();
  renderDraftBanner();
  renderSortMenu();
  renderChips();
  renderTabs();
  renderCalendar();
  renderList();
  setBadge(overdueCount());
}

// tutup menu sortir & popover kaca saat klik di luar atau scroll
document.addEventListener('click', (e) => {
  if (ui.sortMenu && !e.target.closest('#sort-menu') && !e.target.closest('#btn-sort')) {
    ui.sortMenu = false;
    if ($('#sort-menu')) renderSortMenu();
  }
  if (activePopover && !e.target.closest('.glass-popover') && !activePopover.anchor?.contains(e.target)) {
    closeGlassPopover();
  }
});
window.addEventListener('scroll', closeGlassPopover, true);
window.addEventListener('resize', closeGlassPopover);

// ---------- Navigasi (mendukung tombol Back Android) ----------
function show(view) {
  closeGlassPopover();
  if (!cloud.user) {
    elHome.classList.add('hidden');
    elSettings.classList.add('hidden');
    elDetail.classList.add('hidden');
    elAuthGate.classList.remove('hidden');
    return;
  }
  elAuthGate.classList.add('hidden');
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
function openDetail(id, preset) {
  elDetail._cleanup?.();
  const t = id ? store.getTodo(id) : null;
  const cats = store.getCategories();
  const base = t || { title: '', description: '', category_id: cats[0]?.id || '', priority: 'medium', status: 'belum', reminder_at: preset?.reminder_at || null, repeat: 'none' };
  const draftKey = t ? t.id : 'new';
  const baseForm = {
    title: base.title, description: base.description || '', category_id: base.category_id || '',
    priority: base.priority, status: base.status, rem: toLocalInput(base.reminder_at), repeat: base.repeat || 'none'
  };
  const draft = store.getDraft();
  const restored = !preset && draft && draft.key === draftKey ? draft.data : null;
  const f = { ...baseForm, ...(restored || {}) };
  const cur = { title: f.title, description: f.description, category_id: f.category_id, priority: f.priority, status: f.status, reminder_at: f.rem ? new Date(f.rem).toISOString() : null, repeat: f.repeat };

  elDetail.innerHTML = `
    <form class="screen" id="form" novalidate>
      <header class="topbar">
        <button type="button" class="icon-btn" id="d-back" aria-label="Kembali">${ICON.back}</button>
        <h2 class="page-title">${t ? 'Detail Tugas' : 'Tugas Baru'}</h2>
        <span class="draft-ind" id="draft-ind">${restored ? 'Draft dipulihkan' : ''}</span>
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
        <span class="label">Kategori</span>
        <input type="hidden" id="f-cat" value="${esc(cur.category_id)}" />
        <button type="button" class="glass-trigger" id="f-cat-btn" aria-haspopup="listbox">
          <span class="opt-left"><span id="f-cat-lbl">${esc(cats.find((c) => c.id === cur.category_id)?.name || 'Tanpa kategori')}</span></span>${ICON.chevron}
        </button>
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
        <span class="label">Ulangi Pengingat</span>
        <input type="hidden" id="f-repeat" value="${esc(cur.repeat)}" />
        <button type="button" class="glass-trigger" id="f-repeat-btn" aria-haspopup="listbox">
          <span class="opt-left"><span id="f-repeat-lbl">${esc(REPEAT_LABEL[cur.repeat] || REPEAT_LABEL.none)}</span></span>${ICON.chevron}
        </button>
      </div>
      <div class="field">
        <span class="label">Status</span>
        <input type="hidden" id="f-status" value="${esc(cur.status)}" />
        <button type="button" class="glass-trigger" id="f-status-btn" aria-haspopup="listbox">
          <span class="opt-left"><i class="opt-dot ${cur.status}" id="f-status-dot"></i><span id="f-status-lbl">${STATUS_LABEL[cur.status]}</span></span>${ICON.chevron}
        </button>
      </div>
      <div class="actions">
        <button type="submit" class="btn primary block">Simpan</button>
        ${t || restored ? '<button type="button" class="btn outline-danger block" id="d-delete">' + (t ? 'Hapus' : 'Buang Draft') + '</button>' : ''}
      </div>
    </form>`;

  history.pushState({ v: 'detail' }, '');
  show('detail');
  if (!t) setTimeout(() => $('#f-title', elDetail)?.focus(), 50);

  const form = $('#form', elDetail);
  const readForm = () => ({
    title: $('#f-title', elDetail).value,
    description: $('#f-desc', elDetail).value,
    category_id: $('#f-cat', elDetail).value,
    priority: $('input[name="prio"]:checked', elDetail)?.value || 'medium',
    status: $('#f-status', elDetail).value,
    rem: $('#f-rem', elDetail).value,
    repeat: $('#f-repeat', elDetail).value
  });
  // Auto-save draft: tersimpan otomatis, baru masuk daftar saat "Simpan"
  let draftTimer;
  const saveDraft = () => {
    clearTimeout(draftTimer);
    draftTimer = setTimeout(() => {
      const cur2 = readForm();
      if (JSON.stringify(cur2) === JSON.stringify(baseForm)) {
        store.clearDraft();
        $('#draft-ind', elDetail).textContent = '';
      } else {
        store.setDraft({ key: draftKey, data: cur2, ts: Date.now() });
        $('#draft-ind', elDetail).textContent = 'Draft tersimpan';
      }
    }, 0);
  };
  form.addEventListener('input', saveDraft);
  form.addEventListener('change', saveDraft);
  $('#f-rem-clear', elDetail).addEventListener('click', saveDraft);
  // simpan segera saat app dibekukan/ditutup
  const flush = () => { if (!elDetail.classList.contains('hidden')) { clearTimeout(draftTimer); const c = readForm(); if (JSON.stringify(c) !== JSON.stringify(baseForm)) store.setDraft({ key: draftKey, data: c, ts: Date.now() }); } };
  document.addEventListener('visibilitychange', flush);
  elDetail.dataset.flush = '1';
  const cleanup = () => document.removeEventListener('visibilitychange', flush);
  elDetail._cleanup = cleanup;
  $('#d-back', elDetail).addEventListener('click', () => history.back());
  $('#f-rem-clear', elDetail).addEventListener('click', () => { $('#f-rem', elDetail).value = ''; saveDraft(); });
  // Picker kaca untuk Kategori, Ulangi Pengingat, dan Status di form Detail
  $('#f-cat-btn', elDetail).addEventListener('click', (e) => {
    e.stopPropagation();
    const opts = [{ value: '', label: 'Tanpa kategori' }, ...cats.map((c) => ({ value: c.id, label: c.name }))];
    openGlassPopover(e.currentTarget, opts, $('#f-cat', elDetail).value, (val) => {
      $('#f-cat', elDetail).value = val;
      $('#f-cat-lbl', elDetail).textContent = opts.find((o) => o.value === val)?.label || 'Tanpa kategori';
      saveDraft();
    });
  });
  $('#f-repeat-btn', elDetail).addEventListener('click', (e) => {
    e.stopPropagation();
    const opts = Object.entries(REPEAT_LABEL).map(([k, v]) => ({ value: k, label: v }));
    openGlassPopover(e.currentTarget, opts, $('#f-repeat', elDetail).value, (val) => {
      $('#f-repeat', elDetail).value = val;
      $('#f-repeat-lbl', elDetail).textContent = REPEAT_LABEL[val];
      saveDraft();
    });
  });
  $('#f-status-btn', elDetail).addEventListener('click', (e) => {
    e.stopPropagation();
    const opts = Object.entries(STATUS_LABEL).map(([k, v]) => ({ value: k, label: v, dot: k }));
    openGlassPopover(e.currentTarget, opts, $('#f-status', elDetail).value, (val) => {
      $('#f-status', elDetail).value = val;
      $('#f-status-lbl', elDetail).textContent = STATUS_LABEL[val];
      $('#f-status-dot', elDetail).className = `opt-dot ${val}`;
      saveDraft();
    });
  });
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
    const rep = $('#f-repeat', elDetail).value;
    if (rep !== 'none' && !remVal) { toast('Pilih tanggal pengingat dulu untuk pengulangan'); return; }
    const data = {
      title,
      description: $('#f-desc', elDetail).value,
      category_id: $('#f-cat', elDetail).value,
      priority: $('input[name="prio"]:checked', elDetail)?.value || 'medium',
      status: $('#f-status', elDetail).value,
      reminder_at: remVal ? new Date(remVal).toISOString() : null,
      repeat: rep
    };
    clearTimeout(draftTimer);
    store.clearDraft();
    let saved = t ? store.updateTodo(t.id, data) : store.addTodo(data);
    const rolled = applyRecurrence(saved);
    if (rolled) { saved = rolled; toast('Berulang: jadwal berikutnya ' + formatReminder(saved.reminder_at)); }
    await syncReminder(saved);
    if (rolled) { /* toast sudah ditampilkan */ }
    else if (data.reminder_at && data.status !== 'selesai' && new Date(data.reminder_at).getTime() <= Date.now()) {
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
      if (!t) {
        clearTimeout(draftTimer);
        store.clearDraft();
        toast('Draft dibuang');
        history.back();
        return;
      }
      const ok = await confirmDialog({
        title: 'Hapus tugas ini?',
        message: `"${t.title}" akan dihapus permanen.`,
        confirmText: 'Hapus',
        danger: true
      });
      if (!ok) return;
      clearTimeout(draftTimer);
      store.clearDraft();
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

    <section class="section" id="cloud-box"></section>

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
  renderCloudBox();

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

// ---------- Akun & Cloud Sync (Supabase) ----------
let cloudRenderedFor = undefined;

function cloudStatusText() {
  if (cloud.status === 'syncing') return 'Menyinkronkan…';
  if (cloud.status === 'error') return 'Gagal sync: ' + cloud.error;
  if (cloud.last) return 'Terakhir sync: ' + new Date(cloud.last).toLocaleString('id-ID', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  return 'Belum pernah sync';
}

function updateCloudStatus() {
  const el = $('#cloud-status', elSettings);
  if (!el) return;
  el.textContent = cloudStatusText();
  el.classList.toggle('err', cloud.status === 'error');
  const b = $('#cloud-sync', elSettings);
  if (b) b.disabled = cloud.status === 'syncing';
}

function renderCloudBox() {
  const box = $('#cloud-box', elSettings);
  if (!box) return;
  cloudRenderedFor = cloud.user?.id || null;
  if (cloud.user) {
    box.innerHTML = `
      <h2>Akun &amp; Cloud Sync</h2>
      <div><strong>${esc(cloud.user.email)}</strong><div class="hint cloud-status" id="cloud-status"></div></div>
      <div class="stack" style="margin-top:12px">
        <button class="btn primary block" id="cloud-sync">Sync Sekarang</button>
        <button class="btn block" id="cloud-out">Keluar</button>
      </div>
      <p class="hint">Data tersimpan di HP dulu, lalu otomatis sinkron saat ada internet.</p>
      <details class="reg-box">
        <summary>Daftarkan Akun Baru</summary>
        <form id="reg-form" novalidate style="margin-top:12px">
          <div class="field"><input class="input" id="reg-email" type="email" placeholder="Email akun baru" autocomplete="off" /></div>
          <div class="field"><input class="input" id="reg-pass" type="password" placeholder="Password (min. 6 karakter)" autocomplete="new-password" /></div>
          <div class="error hidden" id="reg-err"></div>
          <button type="submit" class="btn block" id="reg-submit" style="margin-top:10px">Daftar Akun Baru</button>
        </form>
        <p class="hint">Pastikan "Allow new users to sign up" di Supabase sedang aktif saat mendaftarkan akun baru.</p>
      </details>`;
    updateCloudStatus();
    $('#reg-form', box).addEventListener('submit', async (e) => {
      e.preventDefault();
      const email = $('#reg-email', box).value.trim();
      const pass = $('#reg-pass', box).value;
      const errEl = $('#reg-err', box);
      const setErr = (m) => { errEl.textContent = m; errEl.classList.toggle('hidden', !m); };
      if (!/^\S+@\S+\.\S+$/.test(email)) { setErr('Format email tidak valid.'); return; }
      if (pass.length < 6) { setErr('Password minimal 6 karakter.'); return; }
      setErr('');
      const btn = $('#reg-submit', box);
      btn.disabled = true;
      btn.textContent = 'Mendaftar…';
      try {
        const loggedIn = await signUp(email, pass);
        $('#reg-email', box).value = '';
        $('#reg-pass', box).value = '';
        if (loggedIn) toast('Akun baru dibuat & langsung masuk');
        else toast('Akun dibuat! Cek inbox email untuk verifikasi');
      } catch (ex) {
        setErr(ex.message);
      } finally {
        if (document.body.contains(btn)) {
          btn.disabled = false;
          btn.textContent = 'Daftar Akun Baru';
        }
      }
    });
    $('#cloud-sync', box).addEventListener('click', async () => {
      const r = await runSync();
      if (cloud.status === 'ok') toast(r?.changed ? 'Sinkron selesai, data diperbarui' : 'Sudah yang terbaru');
    });
    $('#cloud-out', box).addEventListener('click', async () => {
      const ok = await confirmDialog({
        title: 'Keluar dari akun?',
        message: 'Data tugas lokal di perangkat ini akan dibersihkan. Pastikan sudah tersinkronisasi agar tidak ada perubahan yang hilang.',
        confirmText: 'Keluar',
        danger: true
      });
      if (!ok) return;
      const btnOut = $('#cloud-out', box);
      const btnSync = $('#cloud-sync', box);
      if (btnOut) { btnOut.disabled = true; btnOut.textContent = 'Keluar…'; }
      if (btnSync) btnSync.disabled = true;
      if (navigator.onLine) {
        try { await runSync(); } catch { /* tetap lanjut logout */ }
      }
      await cancelMany(store.getTodos());
      store.clearLocalData();
      setBadge(0);
      ui.category = 'all';
      ui.query = '';
      ui.tab = 'todo';
      const si = $('#search', elHome);
      if (si) si.value = '';
      await signOut();
      toast('Berhasil keluar & data lokal dibersihkan');
    });
  } else {
    box.innerHTML = `
      <h2>Akun &amp; Cloud Sync</h2>
      <form id="auth-form" novalidate>
        <div class="field"><input class="input" id="auth-email" type="email" placeholder="Email" autocomplete="email" /></div>
        <div class="field"><input class="input" id="auth-pass" type="password" placeholder="Password (min. 6 karakter)" autocomplete="current-password" /></div>
        <div class="error hidden" id="auth-err"></div>
        <button type="submit" class="btn primary block" id="auth-in" style="margin-top:10px">Masuk</button>
      </form>`;
    const err = (m) => { const e = $('#auth-err', box); e.textContent = m; e.classList.toggle('hidden', !m); };
    $('#auth-form', box).addEventListener('submit', async (e) => {
      e.preventDefault();
      const email = $('#auth-email', box).value.trim();
      const pass = $('#auth-pass', box).value;
      if (!/^\S+@\S+\.\S+$/.test(email)) { err('Format email tidak valid.'); return; }
      if (pass.length < 6) { err('Password minimal 6 karakter.'); return; }
      err('');
      const btn = $('#auth-in', box);
      btn.disabled = true;
      try {
        await signIn(email, pass);
        toast('Berhasil masuk');
        runSync();
      } catch (ex) { err(ex.message); } finally { btn.disabled = false; }
    });
  }
}

// ---------- Layar Login (Auth Gate) ----------
let wasLoggedIn = null;

function renderAuthGate() {
  elAuthGate.innerHTML = `
    <div class="auth-card">
      <div class="auth-head">
        <h1 class="brand auth-brand">Say <span>Do</span></h1>
        <p class="auth-sub">Masuk untuk mengakses daftar tugas lo</p>
      </div>
      <form id="gate-form" novalidate>
        <div class="field">
          <label for="gate-email">Email</label>
          <input class="input" id="gate-email" type="email" placeholder="nama@email.com" autocomplete="email" />
        </div>
        <div class="field">
          <label for="gate-pass">Password</label>
          <input class="input" id="gate-pass" type="password" placeholder="Minimal 6 karakter" autocomplete="current-password" />
        </div>
        <div class="error hidden" id="gate-err"></div>
        <button type="submit" class="btn primary block" id="gate-submit" style="margin-top:14px">Masuk</button>
      </form>
    </div>`;

  const err = (m) => { const e = $('#gate-err', elAuthGate); e.textContent = m; e.classList.toggle('hidden', !m); };
  $('#gate-form', elAuthGate).addEventListener('submit', async (e) => {
    e.preventDefault();
    const email = $('#gate-email', elAuthGate).value.trim();
    const pass = $('#gate-pass', elAuthGate).value;
    if (!/^\S+@\S+\.\S+$/.test(email)) { err('Format email tidak valid.'); return; }
    if (pass.length < 6) { err('Password minimal 6 karakter.'); return; }
    err('');
    const btn = $('#gate-submit', elAuthGate);
    btn.disabled = true;
    btn.textContent = 'Masuk…';
    try {
      await signIn(email, pass);
      toast('Berhasil masuk');
    } catch (ex) {
      err(ex.message);
    } finally {
      if (document.body.contains(btn)) {
        btn.disabled = false;
        btn.textContent = 'Masuk';
      }
    }
  });
}

function updateAuthGate() {
  if (!cloud.ready) return;
  if (cloud.user) {
    elAuthGate.classList.add('hidden');
    if (wasLoggedIn !== true) {
      wasLoggedIn = true;
      history.replaceState({ v: 'home' }, '');
      show('home');
      syncAll(store.getTodos());
      runSync();
    }
  } else {
    closeGlassPopover();
    elHome.classList.add('hidden');
    elSettings.classList.add('hidden');
    elDetail.classList.add('hidden');
    elAuthGate.classList.remove('hidden');
    if (wasLoggedIn !== false) {
      wasLoggedIn = false;
      history.replaceState({ v: 'auth' }, '');
      renderAuthGate();
    }
  }
}

async function runSync() {
  const res = await syncNow();
  if (res) {
    for (const t of res.removed) await cancelReminder(t);
    for (const t of res.pulled) await syncReminder(store.getTodo(t.id) || t, false);
    if (res.changed && !elHome.classList.contains('hidden') && elDetail.classList.contains('hidden')) renderHome();
  }
  return res;
}

onCloudChange(() => {
  updateAuthGate();
  if (elSettings.classList.contains('hidden')) return;
  if ((cloud.user?.id || null) !== cloudRenderedFor) renderCloudBox();
  else updateCloudStatus();
});

let autoSyncTimer;
store.onChange(() => {
  if (!cloud.user) return;
  clearTimeout(autoSyncTimer);
  autoSyncTimer = setTimeout(runSync, 2500);
});
window.addEventListener('saydo:resync', runSync);
window.addEventListener('online', runSync);

// ---------- Init ----------
store.load();
applyTheme(store.getTheme());
buildHome();
initAuth();

// Tombol / gesture Back (swipe) Android: kembali satu level, bukan langsung keluar app
let lastBack = 0;
CapApp.addListener('backButton', () => {
  const dlg = $('.dialog-backdrop');
  if (dlg) { dlg.click(); return; }
  if (activePopover) { closeGlassPopover(); return; }
  if (!cloud.user) {
    if (Date.now() - lastBack < 2000) { CapApp.exitApp(); return; }
    lastBack = Date.now();
    toast('Geser sekali lagi untuk keluar');
    return;
  }
  if (ui.sortMenu) { ui.sortMenu = false; renderSortMenu(); return; }
  if (!elDetail.classList.contains('hidden') || !elSettings.classList.contains('hidden')) { history.back(); return; }
  if (ui.tab !== 'todo') { ui.tab = 'todo'; renderHome(); return; }
  if (Date.now() - lastBack < 2000) { CapApp.exitApp(); return; }
  lastBack = Date.now();
  toast('Geser sekali lagi untuk keluar');
});
CapApp.addListener('appStateChange', ({ isActive }) => {
  if (isActive && cloud.user) { renderHome(); runSync(); }
});

// Segarkan tampilan (status "terlewat") tiap menit
setInterval(() => {
  if (cloud.user && elDetail.classList.contains('hidden') && elSettings.classList.contains('hidden')) renderList();
}, 60000);
