// Logika modul Pengaturan: profil toko, pengguna, nota, kunci otomatis, backup.

import * as db from '../../core/db.js';
import * as auth from '../../core/auth.js';
import * as audit from '../../core/audit.js';
import * as backup from '../../core/backup.js';
import { store } from '../../core/store.js';
import { relativeDays } from '../../core/format.js';
import { buildDefaultEmoneyCatalog } from '../emoney/defaults.js';

const SETTINGS_ID = 'app';

export function defaultSettings() {
  return {
    id: SETTINGS_ID,
    storeName: 'TokoKu',
    address: '',
    phone: '',
    receipt: {
      footer: 'Terima kasih telah berbelanja.',
      showAddress: true
    },
    printer: {
      mode: 'browser',
      host: '127.0.0.1',
      port: 8080,
      paperWidth: 58
    },
    autoLockMinutes: 10,
    allowNegativeStock: false,
    lastBackupAt: null,
    createdAt: null,
    updatedAt: null
  };
}

function requireAdmin() {
  const user = store.state.user;
  if (!user || user.role !== 'admin') {
    throw new Error('Hanya Admin yang boleh melakukan aksi ini.');
  }
  return user;
}

export async function initialize() {
  const version = await db.getMeta('schemaVersion', null);
  if (version === null) {
    await db.setMeta('schemaVersion', db.DB_VERSION);
  }
}

export async function isFirstRun() {
  const users = await auth.listLoginUsers();
  return users.length === 0;
}

export async function getSettings() {
  const saved = await db.get('settings', SETTINGS_ID);
  if (!saved) return defaultSettings();
  return {
    ...defaultSettings(),
    ...saved,
    receipt: { ...defaultSettings().receipt, ...(saved.receipt || {}) },
    printer: { ...defaultSettings().printer, ...(saved.printer || {}) }
  };
}

export async function setupFirstRun({ storeName, adminName, pin, pinConfirm }) {
  const cleanStore = String(storeName ?? '').trim();
  if (!cleanStore) throw new Error('Nama toko wajib diisi.');
  if (String(pin) !== String(pinConfirm)) throw new Error('Ulangi PIN belum sama.');
  if (!auth.isValidPin(pin)) throw new Error('PIN harus 4 sampai 6 angka.');

  const admin = await auth.buildUser({ name: adminName, role: 'admin', pin });
  const now = new Date().toISOString();
  const settings = {
    ...defaultSettings(),
    storeName: cleanStore,
    createdAt: now,
    updatedAt: now
  };

  const emoneyDefaults = buildDefaultEmoneyCatalog(now);
  await db.runTransaction(
    ['users', 'settings', 'meta', 'emoneyCategories', 'emoneyPartners'],
    'readwrite',
    (tx) => {
      tx.objectStore('users').put(admin);
      tx.objectStore('settings').put(settings);
      tx.objectStore('meta').put({ key: 'schemaVersion', value: db.DB_VERSION });
      for (const category of emoneyDefaults.categories) {
        tx.objectStore('emoneyCategories').put(category);
      }
      for (const partner of emoneyDefaults.partners) {
        tx.objectStore('emoneyPartners').put(partner);
      }
    }
  );

  return { admin, settings };
}

export async function listUsers() {
  requireAdmin();
  const users = await db.getAll('users');
  return users.sort((a, b) => {
    if (a.archived !== b.archived) return a.archived ? 1 : -1;
    if (a.role !== b.role) return a.role === 'admin' ? -1 : 1;
    return a.name.localeCompare(b.name, 'id');
  });
}

function countActiveAdmins(users) {
  return users.filter((user) => user.role === 'admin' && !user.archived).length;
}

export async function createUser({ name, role, pin }) {
  requireAdmin();
  const user = await auth.buildUser({ name, role, pin });
  await db.put('users', user);
  await audit.log({
    action: 'Buat pengguna',
    target: user.id,
    after: { name: user.name, role: user.role }
  });
  return user;
}

export async function updateUser({ id, name, role }) {
  requireAdmin();
  const user = await db.get('users', id);
  if (!user) throw new Error('Pengguna tidak ditemukan.');
  const cleanName = String(name ?? '').trim();
  if (!cleanName) throw new Error('Nama pengguna wajib diisi.');
  if (!auth.ROLES[role]) throw new Error('Peran pengguna tidak dikenal.');

  const users = await db.getAll('users');
  if (user.role === 'admin' && role !== 'admin' && countActiveAdmins(users) <= 1) {
    throw new Error('Minimal harus ada satu Admin aktif.');
  }

  const updated = {
    ...user,
    name: cleanName,
    role,
    updatedAt: new Date().toISOString()
  };
  await db.put('users', updated);
  await audit.log({
    action: 'Ubah pengguna',
    target: user.id,
    before: { name: user.name, role: user.role },
    after: { name: updated.name, role: updated.role }
  });
  return updated;
}

export async function archiveUser(id) {
  const admin = requireAdmin();
  if (admin.id === id) throw new Error('Tidak bisa mengarsipkan akun yang sedang dipakai.');
  const user = await db.get('users', id);
  if (!user) throw new Error('Pengguna tidak ditemukan.');

  const users = await db.getAll('users');
  if (user.role === 'admin' && !user.archived && countActiveAdmins(users) <= 1) {
    throw new Error('Minimal harus ada satu Admin aktif.');
  }

  const updated = { ...user, archived: true, updatedAt: new Date().toISOString() };
  await db.put('users', updated);
  await audit.log({
    action: 'Arsipkan pengguna',
    target: user.id,
    before: { archived: Boolean(user.archived) },
    after: { archived: true }
  });
  return updated;
}

export async function restoreUser(id) {
  requireAdmin();
  const user = await db.get('users', id);
  if (!user) throw new Error('Pengguna tidak ditemukan.');
  const updated = { ...user, archived: false, updatedAt: new Date().toISOString() };
  await db.put('users', updated);
  await audit.log({
    action: 'Aktifkan pengguna',
    target: user.id,
    before: { archived: true },
    after: { archived: false }
  });
  return updated;
}

export async function resetPin(id, pin) {
  requireAdmin();
  if (!auth.isValidPin(pin)) throw new Error('PIN harus 4 sampai 6 angka.');
  const user = await db.get('users', id);
  if (!user) throw new Error('Pengguna tidak ditemukan.');
  const salt = auth.randomSalt();
  const pinHash = await auth.hashPin(pin, salt);
  const updated = { ...user, salt, pinHash, updatedAt: new Date().toISOString() };
  await db.put('users', updated);
  await audit.log({
    action: 'Ubah PIN',
    target: user.id,
    before: null,
    after: { pinDiubah: true }
  });
  return updated;
}

async function writeSettings(patch) {
  const current = await getSettings();
  const next = {
    ...current,
    ...patch,
    receipt: { ...current.receipt, ...(patch.receipt || {}) },
    printer: { ...current.printer, ...(patch.printer || {}) },
    updatedAt: new Date().toISOString()
  };
  await db.put('settings', next);
  store.set({ settings: next });
  return next;
}

export async function saveProfile({ storeName, address, phone }) {
  requireAdmin();
  const cleanStore = String(storeName ?? '').trim();
  if (!cleanStore) throw new Error('Nama toko wajib diisi.');
  return writeSettings({
    storeName: cleanStore,
    address: String(address ?? '').trim(),
    phone: String(phone ?? '').trim()
  });
}

export async function saveReceipt({ footer, showAddress }) {
  requireAdmin();
  return writeSettings({
    receipt: {
      footer: String(footer ?? '').trim(),
      showAddress: Boolean(showAddress)
    }
  });
}

export async function savePrinter({ mode, host, port, paperWidth }) {
  requireAdmin();
  if (!['browser', 'bridge'].includes(mode)) {
    throw new Error('Mode cetak tidak dikenal.');
  }
  const cleanHost = String(host ?? '').trim();
  if (!cleanHost) throw new Error('Host bridge wajib diisi.');
  if (/\s/.test(cleanHost)) throw new Error('Host tidak boleh mengandung spasi.');
  const cleanPort = Number(port);
  if (!Number.isInteger(cleanPort) || cleanPort < 1 || cleanPort > 65535) {
    throw new Error('Port harus antara 1 sampai 65535.');
  }
  const width = Number(paperWidth) === 80 ? 80 : 58;
  return writeSettings({
    printer: {
      mode,
      host: cleanHost,
      port: cleanPort,
      paperWidth: width
    }
  });
}

export async function saveAutoLock(minutes) {
  requireAdmin();
  const value = Number(minutes);
  if (!Number.isFinite(value) || value < 0 || value > 120) {
    throw new Error('Kunci otomatis harus antara 0 sampai 120 menit.');
  }
  return writeSettings({ autoLockMinutes: Math.round(value) });
}

export async function saveStockPolicy({ allowNegativeStock }) {
  requireAdmin();
  return writeSettings({ allowNegativeStock: Boolean(allowNegativeStock) });
}

export async function backupNow() {
  requireAdmin();
  const result = await backup.downloadBackup();
  const next = await writeSettings({ lastBackupAt: new Date().toISOString() });
  return { ...result, settings: next };
}

export async function inspectBackupFile(file) {
  requireAdmin();
  const text = await file.text();
  const parsed = backup.parseBackupText(text);
  if (!parsed.ok) throw new Error(parsed.message);
  const validation = backup.validateBackup(parsed.payload);
  if (!validation.ok) throw new Error(validation.message);
  return parsed.payload;
}

export async function restorePayload(payload) {
  requireAdmin();
  await backup.restoreBackup(payload);
  return payload;
}

// Frasa yang wajib diketik untuk menyetujui Reset aplikasi.
export const RESET_PHRASE = 'RESET TOKO';

export async function resetApp(phrase) {
  requireAdmin();
  const typed = String(phrase ?? '').trim().replace(/\s+/g, ' ').toUpperCase();
  if (typed !== RESET_PHRASE) {
    throw new Error(`Ketik ${RESET_PHRASE} untuk menyetujui reset.`);
  }
  await db.deleteDatabase();
}

export function backupReminder(settings) {
  const lastAt = settings?.lastBackupAt;
  if (!lastAt) {
    return { needed: true, days: null, message: 'Belum pernah backup data. Buat backup sekarang.' };
  }
  const days = relativeDays(lastAt);
  if (days > 7) {
    return { needed: true, days, message: `Backup terakhir ${days} hari lalu. Saatnya backup lagi.` };
  }
  return { needed: false, days, message: `Backup terakhir ${days} hari lalu.` };
}

export async function listAuditLogs(limit = 100) {
  requireAdmin();
  return audit.listLogs(limit);
}
