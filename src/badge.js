// Badge angka di ikon aplikasi (launcher Android) = jumlah tugas lewat deadline
import { Capacitor } from '@capacitor/core';
import { Badge } from '@capawesome/capacitor-badge';

let permAsked = false;

export async function setBadge(count) {
  if (!Capacitor.isNativePlatform()) return;
  try {
    const { isSupported } = await Badge.isSupported();
    if (!isSupported) return;
    if (!permAsked) {
      permAsked = true;
      try { await Badge.requestPermissions(); } catch { /* abaikan */ }
    }
    if (count > 0) await Badge.set({ count });
    else await Badge.clear();
  } catch (e) {
    console.warn('[SayDo] Badge gagal', e);
  }
}
