// Logika pelanggan & supplier: CRUD kontak, arsip, dan ringkasan utang.

import * as db from '../../core/db.js';
import * as audit from '../../core/audit.js';
import { newId } from '../../core/id.js';
import { store } from '../../core/store.js';

const TABLES = {
  customer: 'customers',
  supplier: 'suppliers'
};

const LABELS = {
  customer: 'Pelanggan',
  supplier: 'Supplier'
};

function requireUser() {
  const user = store.state.user;
  if (!user) throw new Error('Silakan masuk terlebih dahulu.');
  return user;
}

function requireAdmin() {
  const user = requireUser();
  if (user.role !== 'admin') throw new Error('Hanya Admin yang boleh mengelola kontak.');
  return user;
}

function normalizeType(type) {
  if (type === 'customer' || type === 'supplier') return type;
  throw new Error('Jenis kontak tidak dikenal.');
}

function tableFor(type) {
  return TABLES[normalizeType(type)];
}

function labelFor(type) {
  return LABELS[normalizeType(type)];
}

function clean(value) {
  return String(value ?? '').trim();
}

function cleanText(value, label, max = 200) {
  const text = clean(value);
  if (text.length > max) throw new Error(`${label} maksimal ${max} karakter.`);
  return text;
}

function cleanName(value, type) {
  const name = clean(value);
  if (!name) throw new Error(`Nama ${labelFor(type).toLowerCase()} wajib diisi.`);
  if (name.length > 60) throw new Error('Nama maksimal 60 karakter.');
  return name;
}

function nowIso() {
  return new Date().toISOString();
}

function normalizeInput(input, type) {
  return {
    name: cleanName(input?.name, type),
    phone: cleanText(input?.phone, 'Telepon', 30),
    address: cleanText(input?.address, 'Alamat', 200),
    note: cleanText(input?.note, 'Catatan', 200)
  };
}

async function openDebtTotals(type) {
  const rows = await db.getAll('debts');
  const map = new Map();
  for (const debt of rows) {
    if (debt.partyType !== type || debt.status !== 'open') continue;
    const current = map.get(debt.partyId) || { remaining: 0, count: 0 };
    current.remaining += Number(debt.remaining || 0);
    current.count += 1;
    map.set(debt.partyId, current);
  }
  return map;
}

export async function listContacts(type, { search = '', status = 'active' } = {}) {
  requireUser();
  const table = tableFor(type);
  const keyword = clean(search).toLowerCase();
  const totals = await openDebtTotals(type);
  let rows = await db.getAll(table);
  if (status === 'active') rows = rows.filter((row) => !row.archived);
  else if (status === 'archived') rows = rows.filter((row) => row.archived);
  if (keyword) {
    rows = rows.filter((row) => (
      clean(row.name).toLowerCase().includes(keyword)
      || clean(row.phone).toLowerCase().includes(keyword)
      || clean(row.address).toLowerCase().includes(keyword)
    ));
  }
  return rows
    .map((row) => {
      const debt = totals.get(row.id);
      return {
        ...row,
        debtRemaining: debt?.remaining || 0,
        openDebtCount: debt?.count || 0
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name, 'id'));
}

export function listCustomers(options) {
  return listContacts('customer', options);
}

export function listSuppliers(options) {
  return listContacts('supplier', options);
}

export async function getContact(type, id) {
  requireUser();
  const row = await db.get(tableFor(type), id);
  if (!row) throw new Error(`${labelFor(type)} tidak ditemukan.`);
  return row;
}

async function createContact(type, input, adminOnly) {
  const user = adminOnly ? requireAdmin() : requireUser();
  const data = normalizeInput(input, type);
  const now = nowIso();
  const record = {
    id: newId(),
    ...data,
    archived: false,
    createdAt: now,
    updatedAt: now
  };
  const log = audit.buildLog({
    action: `Tambah ${labelFor(type).toLowerCase()}`,
    target: record.id,
    after: { name: record.name, phone: record.phone, address: record.address },
    userId: user.id,
    userName: user.name
  });
  await db.runTransaction([tableFor(type), 'auditLog'], 'readwrite', (tx) => {
    tx.objectStore(tableFor(type)).put(record);
    tx.objectStore('auditLog').put(log);
  });
  return record;
}

export function createCustomer(input) {
  return createContact('customer', input, false);
}

export function createSupplier(input) {
  return createContact('supplier', input, true);
}

export async function updateContact(type, id, input) {
  const user = requireAdmin();
  const table = tableFor(type);
  const current = await db.get(table, id);
  if (!current) throw new Error(`${labelFor(type)} tidak ditemukan.`);
  const data = normalizeInput(input, type);
  const updated = { ...current, ...data, updatedAt: nowIso() };
  const log = audit.buildLog({
    action: `Ubah ${labelFor(type).toLowerCase()}`,
    target: id,
    before: {
      name: current.name,
      phone: current.phone,
      address: current.address,
      note: current.note
    },
    after: {
      name: updated.name,
      phone: updated.phone,
      address: updated.address,
      note: updated.note
    },
    userId: user.id,
    userName: user.name
  });
  await db.runTransaction([table, 'auditLog'], 'readwrite', (tx) => {
    tx.objectStore(table).put(updated);
    tx.objectStore('auditLog').put(log);
  });
  return updated;
}

async function openDebtCount(type, id) {
  const rows = await db.getAll('debts');
  return rows.filter((debt) => (
    debt.partyType === type
    && debt.partyId === id
    && debt.status === 'open'
    && Number(debt.remaining || 0) > 0
  )).length;
}

export async function archiveContact(type, id) {
  const user = requireAdmin();
  const table = tableFor(type);
  const current = await db.get(table, id);
  if (!current) throw new Error(`${labelFor(type)} tidak ditemukan.`);
  const open = await openDebtCount(type, id);
  if (open > 0) {
    throw new Error(`${labelFor(type)} masih punya ${open} utang terbuka. Selesaikan dulu.`);
  }
  const updated = { ...current, archived: true, updatedAt: nowIso() };
  const log = audit.buildLog({
    action: `Arsipkan ${labelFor(type).toLowerCase()}`,
    target: id,
    before: { archived: Boolean(current.archived) },
    after: { archived: true },
    userId: user.id,
    userName: user.name
  });
  await db.runTransaction([table, 'auditLog'], 'readwrite', (tx) => {
    tx.objectStore(table).put(updated);
    tx.objectStore('auditLog').put(log);
  });
  return updated;
}

export async function restoreContact(type, id) {
  const user = requireAdmin();
  const table = tableFor(type);
  const current = await db.get(table, id);
  if (!current) throw new Error(`${labelFor(type)} tidak ditemukan.`);
  const updated = { ...current, archived: false, updatedAt: nowIso() };
  const log = audit.buildLog({
    action: `Aktifkan ${labelFor(type).toLowerCase()}`,
    target: id,
    before: { archived: true },
    after: { archived: false },
    userId: user.id,
    userName: user.name
  });
  await db.runTransaction([table, 'auditLog'], 'readwrite', (tx) => {
    tx.objectStore(table).put(updated);
    tx.objectStore('auditLog').put(log);
  });
  return updated;
}

export async function getContactDetail(type, id) {
  requireAdmin();
  const contact = await getContact(type, id);
  const debts = (await db.getAll('debts'))
    .filter((debt) => debt.partyType === type && debt.partyId === id)
    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  const debtIds = new Set(debts.map((debt) => debt.id));
  const debtPayments = (await db.getAll('debtPayments'))
    .filter((payment) => debtIds.has(payment.debtId))
    .sort((a, b) => String(b.at).localeCompare(String(a.at)));
  const transactions = (await db.getAll(type === 'customer' ? 'sales' : 'purchases'))
    .filter((row) => (type === 'customer' ? row.customerId : row.supplierId) === id)
    .sort((a, b) => String(b.at).localeCompare(String(a.at)));
  const openRemaining = debts
    .filter((debt) => debt.status === 'open')
    .reduce((sum, debt) => sum + Number(debt.remaining || 0), 0);
  return {
    contact,
    debts,
    debtPayments,
    transactions,
    openRemaining
  };
}

export async function contactName(type, id) {
  const row = await db.get(tableFor(type), id);
  return row?.name || '';
}
