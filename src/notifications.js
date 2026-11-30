// Notifikasi pintar: Capacitor Local Notifications (native) + fallback aman di browser
import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';

const isNative = () => Capacitor.isNativePlatform();
const webTimers = new Map(); // notification_id -> timeout handle (hanya saat tab terbuka)

async function ensurePermission(interactive) {
  try {
    if (isNative()) {
      let perm = await LocalNotifications.checkPermissions();
      if (perm.display !== 'granted') perm = await LocalNotifications.requestPermissions();
      return perm.display === 'granted';
    }
    if (typeof Notification === 'undefined') return false;
    // Browser hanya boleh meminta izin lewat aksi pengguna (mis. tombol Simpan)
    if (Notification.permission === 'default' && interactive) await Notification.requestPermission();
    return Notification.permission === 'granted';
  } catch (e) {
    console.warn('[SayDo] Izin notifikasi gagal', e);
    return false;
  }
}

function shouldBeScheduled(todo) {
  if (!todo || todo.status === 'selesai' || !todo.reminder_at) return false;
  const t = new Date(todo.reminder_at).getTime();
  return !isNaN(t) && t > Date.now();
}

export async function cancelReminder(todo) {
  if (!todo) return;
  try {
    if (isNative()) {
      await LocalNotifications.cancel({ notifications: [{ id: todo.notification_id }] });
    } else {
      clearTimeout(webTimers.get(todo.notification_id));
      webTimers.delete(todo.notification_id);
      console.log('[SayDo] Pengingat dibatalkan:', todo.title);
    }
  } catch (e) {
    console.warn('[SayDo] Gagal membatalkan pengingat', e);
  }
}

async function scheduleReminder(todo, interactive) {
  const at = new Date(todo.reminder_at);
  try {
    if (isNative()) {
      if (!(await ensurePermission(interactive))) return;
      await LocalNotifications.schedule({
        notifications: [
          {
            id: todo.notification_id,
            title: 'Say Do — Pengingat',
            body: todo.title,
            schedule: { at, allowWhileIdle: true }
          }
        ]
      });
    } else {
      clearTimeout(webTimers.get(todo.notification_id));
      const delay = at.getTime() - Date.now();
      // setTimeout maks ~24.8 hari; abaikan yang lebih jauh (hanya preview)
      if (delay > 2147483647) {
        console.log('[SayDo] (preview) Pengingat terlalu jauh, tidak dijadwalkan di browser:', todo.title);
        return;
      }
      const granted = await ensurePermission(interactive);
      webTimers.set(
        todo.notification_id,
        setTimeout(() => {
          webTimers.delete(todo.notification_id);
          if (granted && typeof Notification !== 'undefined') {
            try { new Notification('Say Do — Pengingat', { body: todo.title }); } catch { /* abaikan */ }
          }
          console.log('[SayDo] 🔔 Pengingat:', todo.title);
        }, delay)
      );
      console.log('[SayDo] (preview) Pengingat dijadwalkan:', todo.title, at.toLocaleString());
    }
  } catch (e) {
    console.warn('[SayDo] Gagal menjadwalkan pengingat', e);
  }
}

// Sinkronkan notifikasi dengan kondisi todo saat ini:
// - selesai / tanpa reminder / sudah lewat -> batalkan
// - belum/sebagian & reminder di masa depan -> (jadwalkan ulang)
export async function syncReminder(todo, interactive = true) {
  await cancelReminder(todo);
  if (shouldBeScheduled(todo)) await scheduleReminder(todo, interactive);
}

export async function syncAll(todos) {
  for (const t of todos) await syncReminder(t, false);
}

// Hapus semua notifikasi terjadwal (dipakai saat import/timpa data)
export async function cancelMany(todos) {
  for (const t of todos) await cancelReminder(t);
}
