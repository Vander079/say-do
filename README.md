# Say Do

To-Do List & Reminder offline (Vite + Vanilla JS + Capacitor). Semua data tersimpan di `localStorage`.

## Preview di browser
```bash
npm install
npm run dev
```

## Build ke Android APK
```bash
npm run cap:add:android   # sekali saja, membuat folder android/
npm run android           # build web -> cap sync -> buka Android Studio
```
Lalu di Android Studio: **Build > Build APK(s)**.

Catatan Android:
- Izin notifikasi (Android 13+) diminta otomatis saat menjadwalkan pengingat.
- Untuk alarm tepat waktu di Android 12+, pastikan izin *Alarms & reminders* diaktifkan untuk aplikasi.
- Export JSON di Android membuka menu Share (via `@capacitor/filesystem` + `@capacitor/share`).

## Struktur
- `src/store.js` – data (todo, kategori, tema), validasi import/export
- `src/notifications.js` – Local Notifications + fallback browser
- `src/main.js` – UI & logika
- `src/style.css` – tema Light/Dark via CSS Variables
