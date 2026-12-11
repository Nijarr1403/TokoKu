// Log audit untuk perubahan penting: harga, stok manual, void, PIN, pengguna.

import * as db from './db.js';
import { newId } from './id.js';
import { store } from './store.js';

// Susun record audit tanpa menulis ke database.
// Dipakai agar pencatatan audit bisa ikut dalam satu transaksi atomik.
export function buildLog({ action, target = null, before = null, after = null, note = '' }) {
  const user = store.state.user;
  return {
    id: newId(),
    at: new Date().toISOString(),
    userId: user?.id ?? null,
    userName: user?.name ?? 'Sistem',
    action,
    target,
    before,
    after,
    note
  };
}

export async function log(fields) {
  const record = buildLog(fields);
  await db.put('auditLog', record);
  return record;
}

export async function listLogs(limit = 100) {
  const rows = await db.getAll('auditLog');
  return rows.sort((a, b) => b.at.localeCompare(a.at)).slice(0, limit);
}
