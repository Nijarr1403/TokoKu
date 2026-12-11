// Backup dan restore data JSON. Restore memvalidasi isi dan membuat cadangan otomatis.

import * as db from './db.js';
import { dateKey } from './format.js';

function timestampForName() {
  const now = new Date();
  const time = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Jakarta',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  }).format(now).replace(':', '');
  return `${dateKey(now)}-${time}`;
}

export async function buildBackup() {
  const data = await db.exportAllData();
  return {
    app: 'TokoKu',
    schemaVersion: db.DB_VERSION,
    exportedAt: new Date().toISOString(),
    data
  };
}

export function downloadJson(payload, filename) {
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function downloadBackup(filename = null) {
  const payload = await buildBackup();
  const name = filename || `tokoku-backup-${timestampForName()}.json`;
  downloadJson(payload, name);
  return { payload, filename: name };
}

export function validateBackup(payload) {
  if (!payload || typeof payload !== 'object') {
    return { ok: false, message: 'Berkas tidak berisi data backup yang valid.' };
  }
  if (payload.app !== 'TokoKu') {
    return { ok: false, message: 'Berkas ini bukan backup TokoKu.' };
  }
  if (typeof payload.schemaVersion !== 'number') {
    return { ok: false, message: 'Versi skema backup tidak dikenali.' };
  }
  if (payload.schemaVersion > db.DB_VERSION) {
    return {
      ok: false,
      message: `Backup dibuat dengan versi aplikasi yang lebih baru (skema ${payload.schemaVersion}). Perbarui aplikasi lalu coba lagi.`
    };
  }
  if (!payload.data || typeof payload.data !== 'object') {
    return { ok: false, message: 'Isi data backup tidak ditemukan.' };
  }
  const missing = db.STORE_NAMES.find((name) => !Array.isArray(payload.data[name]));
  if (missing) {
    return { ok: false, message: `Backup tidak lengkap: tabel "${missing}" tidak ditemukan.` };
  }
  const activeUsers = payload.data.users.filter((user) => user && !user.archived);
  const activeAdmin = activeUsers.some((user) => user.role === 'admin');
  if (!activeAdmin) {
    return { ok: false, message: 'Backup tidak memiliki Admin aktif. Restore dibatalkan agar aplikasi tetap bisa dibuka.' };
  }
  const brokenUser = activeUsers.find((user) => (
    typeof user.id !== 'string'
    || typeof user.name !== 'string'
    || typeof user.salt !== 'string'
    || typeof user.pinHash !== 'string'
  ));
  if (brokenUser) {
    return { ok: false, message: 'Ada data pengguna yang tidak lengkap di backup. Restore dibatalkan.' };
  }
  const hasSettings = payload.data.settings.some((row) => row && row.id === 'app');
  if (!hasSettings) {
    return { ok: false, message: 'Backup tidak memuat pengaturan aplikasi.' };
  }
  return { ok: true };
}

/*
 * Restore menimpa seluruh data. Sebelum menimpa, cadangan data saat ini
 * otomatis diunduh agar pengguna punya jalan kembali.
 */
export async function restoreBackup(payload) {
  const validation = validateBackup(payload);
  if (!validation.ok) throw new Error(validation.message);

  const safety = await buildBackup();
  downloadJson(safety, `tokoku-cadangan-sebelum-restore-${timestampForName()}.json`);

  await db.importAllData(payload.data);
  await db.setMeta('schemaVersion', db.DB_VERSION);
  return { ok: true };
}

export function parseBackupText(text) {
  let payload;
  try {
    payload = JSON.parse(text);
  } catch {
    return { ok: false, message: 'Berkas bukan JSON yang valid.' };
  }
  return { ok: true, payload };
}
