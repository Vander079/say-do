// Logika merge murni (tanpa jaringan) untuk Cloud Sync — "yang terbaru menang" per item.
// Item: { id, updated_at, ... }. Baris remote: { id, updated_at, deleted, ... }.

export function mergeCollection({ local, tombstones, remote }) {
  const localMap = new Map(local.map((x) => [x.id, x]));
  const remoteMap = new Map(remote.map((r) => [r.id, r]));
  const items = new Map(localMap);
  const tombs = { ...tombstones };
  const push = []; // baris yang perlu di-upload (item lokal atau penanda hapus)
  const pulled = []; // item yang diambil dari remote (baru / lebih baru)
  const removed = []; // item lokal yang dihapus karena dihapus di tempat lain

  const tombRow = (id, ts) => ({ id, deleted: true, updated_at: ts });

  for (const r of remote) {
    const l = localMap.get(r.id);
    const tomb = tombs[r.id];
    if (r.deleted) {
      if (l && l.updated_at > r.updated_at) {
        push.push(l); // lokal lebih baru -> hidupkan lagi
      } else {
        if (l) { items.delete(r.id); removed.push(l); }
        tombs[r.id] = Math.max(tomb || 0, r.updated_at);
      }
    } else if (tomb && tomb > r.updated_at) {
      push.push(tombRow(r.id, tomb)); // dihapus lokal setelah edit terakhir remote
      if (l) { items.delete(r.id); removed.push(l); }
    } else if (!l || r.updated_at > l.updated_at) {
      const { deleted, ...rest } = r;
      items.set(r.id, rest);
      pulled.push(rest);
      delete tombs[r.id];
    } else if (l.updated_at > r.updated_at) {
      push.push(l);
    }
  }

  for (const l of local) if (!remoteMap.has(l.id) && items.has(l.id)) push.push(l);
  for (const [id, ts] of Object.entries(tombs)) {
    if (!remoteMap.has(id) && !items.has(id)) push.push(tombRow(id, ts));
  }

  return { items: [...items.values()], tombstones: tombs, push, pulled, removed };
}
