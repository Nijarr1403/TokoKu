// Logika E-Money: katalog, mitra, saldo/ledger, transaksi, status, dan void.

import * as db from '../../core/db.js';
import * as audit from '../../core/audit.js';
import { newId } from '../../core/id.js';
import { store } from '../../core/store.js';
import { dateKey } from '../../core/format.js';
import { computeEmoneyTotals, nextEmoneyNumber, partnerBalanceAfter } from './logic.js';

function requireUser() {
  const user = store.state.user;
  if (!user) throw new Error('Silakan masuk terlebih dahulu.');
  return user;
}

function requireAdmin() {
  const user = requireUser();
  if (user.role !== 'admin') throw new Error('Hanya Admin yang boleh mengelola E-Money.');
  return user;
}

function clean(value) {
  return String(value ?? '').trim();
}

function cleanText(value, label, max = 200) {
  const text = clean(value);
  if (text.length > max) throw new Error(`${label} maksimal ${max} karakter.`);
  return text;
}

function cleanName(value, label) {
  const name = clean(value);
  if (!name) throw new Error(`${label} wajib diisi.`);
  if (name.length > 80) throw new Error(`${label} maksimal 80 karakter.`);
  return name;
}

function parseWhole(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? Math.round(value) : NaN;
  const digits = String(value ?? '').replace(/[^\d-]/g, '');
  if (!digits) return 0;
  if (digits === '-') return NaN;
  return parseInt(digits, 10);
}

function requireInt(value, label, min = 0) {
  const number = parseWhole(value);
  if (!Number.isFinite(number) || number < min) {
    throw new Error(`${label} harus angka bulat ${min} atau lebih.`);
  }
  return number;
}

function nowIso() {
  return new Date().toISOString();
}

function normalizeDate(value) {
  const text = clean(value);
  if (!text) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) throw new Error('Tanggal jatuh tempo tidak valid.');
  const parsed = new Date(`${text}T00:00:00+07:00`);
  if (Number.isNaN(parsed.getTime()) || dateKey(parsed) !== text.replace(/-/g, '')) {
    throw new Error('Tanggal jatuh tempo tidak valid.');
  }
  return text;
}

function normalizeStatus(status) {
  if (status === 'success' || status === 'pending' || status === 'failed') return status;
  throw new Error('Status transaksi tidak dikenal.');
}

function normalizeMethod(method) {
  return method === 'debt' ? 'debt' : 'cash';
}

function tableFor(kind) {
  if (kind === 'category') return 'emoneyCategories';
  if (kind === 'service') return 'emoneyServices';
  if (kind === 'partner') return 'emoneyPartners';
  throw new Error('Jenis katalog tidak dikenal.');
}

function labelFor(kind) {
  if (kind === 'category') return 'Kategori';
  if (kind === 'service') return 'Layanan';
  return 'Mitra';
}

function sameName(a, b) {
  return clean(a).toLowerCase() === clean(b).toLowerCase();
}

/* ===== Katalog ===== */

export async function listCategories({ status = 'active' } = {}) {
  requireUser();
  let rows = await db.getAll('emoneyCategories');
  if (status === 'active') rows = rows.filter((row) => !row.archived);
  else if (status === 'archived') rows = rows.filter((row) => row.archived);
  return rows.sort((a, b) => a.name.localeCompare(b.name, 'id'));
}

export async function listServices({ categoryId = '', search = '', status = 'active' } = {}) {
  requireUser();
  const keyword = clean(search).toLowerCase();
  let rows = await db.getAll('emoneyServices');
  if (categoryId) rows = rows.filter((row) => row.categoryId === categoryId);
  if (status === 'active') rows = rows.filter((row) => !row.archived);
  else if (status === 'archived') rows = rows.filter((row) => row.archived);
  if (keyword) {
    rows = rows.filter((row) => clean(row.name).toLowerCase().includes(keyword));
  }
  return rows.sort((a, b) => a.name.localeCompare(b.name, 'id'));
}

export async function listPartners({ status = 'active' } = {}) {
  requireUser();
  let rows = await db.getAll('emoneyPartners');
  if (status === 'active') rows = rows.filter((row) => !row.archived);
  else if (status === 'archived') rows = rows.filter((row) => row.archived);
  return rows.sort((a, b) => a.name.localeCompare(b.name, 'id'));
}

export async function listLedger({ partnerId = '', limit = 80 } = {}) {
  requireAdmin();
  let rows = await db.getAll('emoneyLedger');
  if (partnerId) rows = rows.filter((row) => row.partnerId === partnerId);
  return rows
    .sort((a, b) => String(b.at).localeCompare(String(a.at)))
    .slice(0, Math.max(1, Number(limit) || 80));
}

async function createCatalogItem(type, input) {
  const admin = requireAdmin();
  const table = tableFor(type);
  const label = labelFor(type);
  const name = cleanName(input?.name, `Nama ${label.toLowerCase()}`);
  const rows = await db.getAll(table);
  if (rows.some((row) => sameName(row.name, name))) {
    throw new Error(`Nama ${label.toLowerCase()} sudah dipakai.`);
  }

  let record;
  const now = nowIso();
  if (type === 'service') {
    const category = await db.get('emoneyCategories', clean(input?.categoryId));
    if (!category) throw new Error('Kategori layanan tidak ditemukan.');
    if (category.archived) throw new Error('Kategori yang dipilih sudah diarsipkan.');
    record = {
      id: newId(),
      name,
      categoryId: category.id,
      categoryName: category.name,
      basePrice: requireInt(input?.basePrice, 'Harga modal'),
      sellPrice: requireInt(input?.sellPrice, 'Harga jual'),
      adminFee: requireInt(input?.adminFee, 'Biaya admin'),
      archived: false,
      createdAt: now,
      updatedAt: now
    };
  } else if (type === 'partner') {
    record = {
      id: newId(),
      name,
      balance: 0,
      archived: false,
      createdAt: now,
      updatedAt: now
    };
  } else {
    record = {
      id: newId(),
      name,
      archived: false,
      createdAt: now,
      updatedAt: now
    };
  }

  const log = audit.buildLog({
    action: `Tambah ${label.toLowerCase()} e-money`,
    target: record.id,
    after: { name: record.name, categoryName: record.categoryName || null }
  });
  await db.runTransaction([table, 'auditLog'], 'readwrite', (tx) => {
    tx.objectStore(table).put(record);
    tx.objectStore('auditLog').put(log);
  });
  return record;
}

export function createCategory(input) {
  return createCatalogItem('category', input);
}

export function createService(input) {
  return createCatalogItem('service', input);
}

export function createPartner(input) {
  return createCatalogItem('partner', input);
}

export async function updateCatalogItem(type, id, input) {
  const admin = requireAdmin();
  const table = tableFor(type);
  const label = labelFor(type);
  const current = await db.get(table, id);
  if (!current) throw new Error(`${label} tidak ditemukan.`);
  const name = cleanName(input?.name, `Nama ${label.toLowerCase()}`);
  const rows = await db.getAll(table);
  if (rows.some((row) => row.id !== id && sameName(row.name, name))) {
    throw new Error(`Nama ${label.toLowerCase()} sudah dipakai.`);
  }

  let updated = { ...current, name, updatedAt: nowIso() };
  if (type === 'service') {
    const category = await db.get('emoneyCategories', clean(input?.categoryId));
    if (!category) throw new Error('Kategori layanan tidak ditemukan.');
    if (category.archived) throw new Error('Kategori yang dipilih sudah diarsipkan.');
    updated = {
      ...updated,
      categoryId: category.id,
      categoryName: category.name,
      basePrice: requireInt(input?.basePrice, 'Harga modal'),
      sellPrice: requireInt(input?.sellPrice, 'Harga jual'),
      adminFee: requireInt(input?.adminFee, 'Biaya admin')
    };
  }

  const log = audit.buildLog({
    action: `Ubah ${label.toLowerCase()} e-money`,
    target: id,
    before: {
      name: current.name,
      categoryName: current.categoryName || null,
      basePrice: current.basePrice ?? null,
      sellPrice: current.sellPrice ?? null,
      adminFee: current.adminFee ?? null
    },
    after: {
      name: updated.name,
      categoryName: updated.categoryName || null,
      basePrice: updated.basePrice ?? null,
      sellPrice: updated.sellPrice ?? null,
      adminFee: updated.adminFee ?? null
    }
  });
  await db.runTransaction([table, 'auditLog'], 'readwrite', (tx) => {
    tx.objectStore(table).put(updated);
    tx.objectStore('auditLog').put(log);
  });
  return updated;
}

export function updateCategory(id, input) {
  return updateCatalogItem('category', id, input);
}

export function updateService(id, input) {
  return updateCatalogItem('service', id, input);
}

export function updatePartner(id, input) {
  return updateCatalogItem('partner', id, input);
}

async function activeServicesUsingCategory(categoryId) {
  return (await db.getAll('emoneyServices')).filter((row) => !row.archived && row.categoryId === categoryId).length;
}

export async function archiveCatalogItem(type, id) {
  requireAdmin();
  const table = tableFor(type);
  const label = labelFor(type);
  const current = await db.get(table, id);
  if (!current) throw new Error(`${label} tidak ditemukan.`);
  if (type === 'category') {
    const used = await activeServicesUsingCategory(id);
    if (used > 0) throw new Error(`Kategori masih dipakai ${used} layanan aktif.`);
  }
  if (type === 'partner' && Number(current.balance || 0) !== 0) {
    throw new Error('Mitra masih punya saldo. Rekonsiliasi ke nol sebelum diarsipkan.');
  }

  const updated = { ...current, archived: true, updatedAt: nowIso() };
  const log = audit.buildLog({
    action: `Arsipkan ${label.toLowerCase()} e-money`,
    target: id,
    before: { archived: Boolean(current.archived) },
    after: { archived: true }
  });
  await db.runTransaction([table, 'auditLog'], 'readwrite', (tx) => {
    tx.objectStore(table).put(updated);
    tx.objectStore('auditLog').put(log);
  });
  return updated;
}

export async function restoreCatalogItem(type, id) {
  requireAdmin();
  const table = tableFor(type);
  const label = labelFor(type);
  const current = await db.get(table, id);
  if (!current) throw new Error(`${label} tidak ditemukan.`);
  const updated = { ...current, archived: false, updatedAt: nowIso() };
  const log = audit.buildLog({
    action: `Aktifkan ${label.toLowerCase()} e-money`,
    target: id,
    before: { archived: true },
    after: { archived: false }
  });
  await db.runTransaction([table, 'auditLog'], 'readwrite', (tx) => {
    tx.objectStore(table).put(updated);
    tx.objectStore('auditLog').put(log);
  });
  return updated;
}

export function archiveCategory(id) {
  return archiveCatalogItem('category', id);
}

export function restoreCategory(id) {
  return restoreCatalogItem('category', id);
}

export function archiveService(id) {
  return archiveCatalogItem('service', id);
}

export function restoreService(id) {
  return restoreCatalogItem('service', id);
}

export function archivePartner(id) {
  return archiveCatalogItem('partner', id);
}

export function restorePartner(id) {
  return restoreCatalogItem('partner', id);
}

/* ===== Saldo mitra ===== */

export async function topUpPartner({ partnerId, amount, note = '' }) {
  const admin = requireAdmin();
  const partner = await db.get('emoneyPartners', partnerId);
  if (!partner) throw new Error('Mitra tidak ditemukan.');
  if (partner.archived) throw new Error('Mitra sudah diarsipkan.');
  const value = requireInt(amount, 'Jumlah top up', 1);
  const before = Number(partner.balance || 0);
  const after = partnerBalanceAfter(before, value);
  const now = nowIso();
  const updated = { ...partner, balance: after, updatedAt: now };
  const ledger = {
    id: newId(),
    partnerId: partner.id,
    partnerName: partner.name,
    type: 'topup',
    amount: value,
    balanceBefore: before,
    balanceAfter: after,
    refType: null,
    refId: null,
    note: clean(note),
    userId: admin.id,
    userName: admin.name,
    at: now,
    createdAt: now
  };
  const log = audit.buildLog({
    action: 'Top up saldo e-money',
    target: partner.id,
    before: { balance: before },
    after: { balance: after },
    note: `${partner.name}: ${ledger.note || 'Top up'}`
  });
  await db.runTransaction(['emoneyPartners', 'emoneyLedger', 'auditLog'], 'readwrite', (tx) => {
    tx.objectStore('emoneyPartners').put(updated);
    tx.objectStore('emoneyLedger').put(ledger);
    tx.objectStore('auditLog').put(log);
  });
  return { partner: updated, ledger };
}

export async function reconcilePartner({ partnerId, actualBalance, note = '' }) {
  const admin = requireAdmin();
  const partner = await db.get('emoneyPartners', partnerId);
  if (!partner) throw new Error('Mitra tidak ditemukan.');
  if (partner.archived) throw new Error('Mitra sudah diarsipkan.');
  const actual = requireInt(actualBalance, 'Saldo aktual');
  const before = Number(partner.balance || 0);
  if (actual === before) throw new Error('Saldo aktual sama dengan saldo sistem.');
  const difference = actual - before;
  const now = nowIso();
  const updated = { ...partner, balance: actual, updatedAt: now };
  const ledger = {
    id: newId(),
    partnerId: partner.id,
    partnerName: partner.name,
    type: 'reconciliation',
    amount: difference,
    balanceBefore: before,
    balanceAfter: actual,
    refType: null,
    refId: null,
    note: clean(note) || 'Rekonsiliasi saldo',
    userId: admin.id,
    userName: admin.name,
    at: now,
    createdAt: now
  };
  const log = audit.buildLog({
    action: 'Rekonsiliasi saldo e-money',
    target: partner.id,
    before: { balance: before },
    after: { balance: actual },
    note: `${partner.name}: ${difference > 0 ? '+' : ''}${difference}`
  });
  await db.runTransaction(['emoneyPartners', 'emoneyLedger', 'auditLog'], 'readwrite', (tx) => {
    tx.objectStore('emoneyPartners').put(updated);
    tx.objectStore('emoneyLedger').put(ledger);
    tx.objectStore('auditLog').put(log);
  });
  return { partner: updated, ledger };
}

/* ===== Transaksi ===== */

export async function listTransactions({ search = '', status = 'all', dateKey: filterDate = '' } = {}) {
  requireUser();
  const keyword = clean(search).toLowerCase();
  let rows = await db.getAll('emoneyTransactions');
  if (status === 'success' || status === 'pending' || status === 'failed' || status === 'void') {
    rows = rows.filter((row) => row.status === status);
  }
  if (filterDate) rows = rows.filter((row) => row.dateKey === filterDate);
  if (keyword) {
    rows = rows.filter((row) => (
      clean(row.number).toLowerCase().includes(keyword)
      || clean(row.serviceName).toLowerCase().includes(keyword)
      || clean(row.partnerName).toLowerCase().includes(keyword)
      || clean(row.customerRef).toLowerCase().includes(keyword)
      || clean(row.customerName).toLowerCase().includes(keyword)
    ));
  }
  return rows.sort((a, b) => String(b.at).localeCompare(String(a.at)));
}

export async function getTransaction(id) {
  requireUser();
  const transaction = await db.get('emoneyTransactions', id);
  if (!transaction) throw new Error('Transaksi e-money tidak ditemukan.');
  const payments = (await db.getAll('payments')).filter((row) => row.refType === 'emoney' && row.refId === id);
  const debts = (await db.getAll('debts')).filter((row) => row.emoneyId === id);
  const ledger = (await db.getAll('emoneyLedger')).filter((row) => row.refType === 'emoney' && row.refId === id);
  const sale = transaction.saleId ? await db.get('sales', transaction.saleId) : null;
  const saleItems = sale
    ? (await db.getAll('saleItems')).filter((row) => row.saleId === sale.id)
    : [];
  return { transaction, payments, debts, ledger, sale, saleItems };
}

// Nota kasir hari yang sama, untuk dipilih saat menggabung nota.
export async function listCombineSales(dateKeyFilter) {
  requireUser();
  const key = clean(dateKeyFilter);
  if (!key) throw new Error('Tanggal transaksi tidak diketahui.');
  const rows = (await db.getAll('sales'))
    .filter((sale) => sale.dateKey === key && sale.status !== 'void')
    .sort((a, b) => String(b.at).localeCompare(String(a.at)))
    .slice(0, 20);
  return rows.map((sale) => ({
    id: sale.id,
    number: sale.number,
    at: sale.at,
    total: sale.total,
    cashierName: sale.cashierName || ''
  }));
}

// Transaksi e-money beserta nota kasir yang digabung.
export async function getCombinedData(transactionId) {
  requireUser();
  const transaction = await db.get('emoneyTransactions', transactionId);
  if (!transaction) throw new Error('Transaksi e-money tidak ditemukan.');
  if (!transaction.saleId) return { transaction, sale: null, items: [] };
  const sale = await db.get('sales', transaction.saleId);
  if (!sale) return { transaction, sale: null, items: [] };
  const items = (await db.getAll('saleItems')).filter((row) => row.saleId === sale.id);
  return { transaction, sale, items };
}

// Simpan atau lepas pasangan transaksi e-money dengan nota kasir.
export async function linkSale(transactionId, saleId) {
  requireUser();
  const transaction = await db.get('emoneyTransactions', transactionId);
  if (!transaction) throw new Error('Transaksi e-money tidak ditemukan.');
  if (transaction.status !== 'success') throw new Error('Hanya transaksi berhasil yang bisa digabung.');
  const now = nowIso();

  if (!saleId) {
    const updated = { ...transaction, saleId: null, updatedAt: now };
    await db.put('emoneyTransactions', updated);
    await audit.log({
      action: 'Lepas nota gabungan',
      target: transactionId,
      after: { saleId: null }
    });
    return updated;
  }

  const sale = await db.get('sales', saleId);
  if (!sale) throw new Error('Nota kasir tidak ditemukan.');
  if (sale.status === 'void') throw new Error('Nota kasir itu sudah dibatalkan.');
  if (sale.dateKey !== transaction.dateKey) throw new Error('Nota kasir harus dari hari yang sama.');

  const used = (await db.getAll('emoneyTransactions'))
    .find((row) => row.saleId === saleId && row.id !== transactionId);
  if (used) throw new Error(`Nota itu sudah digabung ke ${used.number}.`);

  const updated = { ...transaction, saleId, updatedAt: now };
  await db.put('emoneyTransactions', updated);
  await audit.log({
    action: 'Gabung nota e-money',
    target: transactionId,
    after: { saleId, saleNumber: sale.number }
  });
  return updated;
}

function makePayment(transaction, debt) {
  const total = Number(transaction.total || 0);
  const method = transaction.payment?.method === 'debt' ? 'debt' : 'cash';
  const cashPaid = method === 'cash' ? total : 0;
  const debtAmount = method === 'debt' ? total : 0;
  return {
    id: newId(),
    refType: 'emoney',
    refId: transaction.id,
    method,
    amount: total,
    cashPaid,
    nonCashPaid: 0,
    debtAmount,
    changeDue: 0,
    at: transaction.at,
    userId: transaction.userId,
    userName: transaction.userName,
    createdAt: transaction.createdAt,
    status: 'paid'
  };
}

function makeDebt(transaction) {
  if (transaction.payment?.method !== 'debt') return null;
  const total = Number(transaction.total || 0);
  if (total <= 0) return null;
  const now = nowIso();
  return {
    id: newId(),
    partyType: 'customer',
    partyId: transaction.customerId,
    partyName: transaction.customerName,
    emoneyId: transaction.id,
    number: transaction.number,
    amount: total,
    paidAmount: 0,
    remaining: total,
    status: 'open',
    dueDate: transaction.payment?.dueDate || null,
    createdAt: now,
    updatedAt: now
  };
}

async function requireActiveCatalog(serviceId, partnerId) {
  const service = await db.get('emoneyServices', serviceId);
  if (!service) throw new Error('Layanan tidak ditemukan.');
  if (service.archived) throw new Error('Layanan sudah diarsipkan.');
  const category = await db.get('emoneyCategories', service.categoryId);
  if (!category) throw new Error('Kategori layanan tidak ditemukan.');
  if (category.archived) throw new Error('Kategori layanan sudah diarsipkan.');
  const partner = await db.get('emoneyPartners', partnerId);
  if (!partner) throw new Error('Mitra tidak ditemukan.');
  if (partner.archived) throw new Error('Mitra sudah diarsipkan.');
  return { service, category, partner };
}

export async function createEmoneyTransaction(input) {
  const user = requireUser();
  const { service, category, partner } = await requireActiveCatalog(input?.serviceId, input?.partnerId);
  const status = normalizeStatus(input?.status || 'success');
  const method = normalizeMethod(input?.payment?.method);
  const customerRef = cleanText(input?.customerRef, 'Nomor/ID pelanggan', 80);
  if (!customerRef) throw new Error('Nomor/ID pelanggan wajib diisi.');

  const nominal = input?.nominal === undefined || input?.nominal === null || input?.nominal === ''
    ? service.sellPrice
    : requireInt(input.nominal, 'Nominal');
  const totals = computeEmoneyTotals({
    nominal,
    adminFee: service.adminFee,
    basePrice: service.basePrice
  });

  let customer = null;
  if (method === 'debt') {
    if (!input?.customerId) throw new Error('Pelanggan wajib dipilih untuk pembayaran utang.');
    customer = await db.get('customers', input.customerId);
    if (!customer) throw new Error('Pelanggan tidak ditemukan.');
    if (customer.archived) throw new Error('Pelanggan yang dipilih sudah diarsipkan.');
  }
  const dueDate = method === 'debt' ? normalizeDate(input?.payment?.dueDate) : null;

  const deduct = status === 'success' || status === 'pending';
  if (deduct && Number(partner.balance || 0) < totals.basePrice) {
    throw new Error(`Saldo ${partner.name} tidak cukup. Sisa ${partner.balance || 0}.`);
  }

  const now = nowIso();
  const dk = dateKey();
  const allTransactions = await db.getAll('emoneyTransactions');
  const number = nextEmoneyNumber(dk, allTransactions.map((row) => row.number));
  const id = newId();
  const transaction = {
    id,
    number,
    dateKey: dk,
    at: now,
    status,
    categoryId: category.id,
    categoryName: category.name,
    serviceId: service.id,
    serviceName: service.name,
    partnerId: partner.id,
    partnerName: partner.name,
    customerId: customer?.id || null,
    customerName: customer?.name || '',
    customerRef,
    nominal: totals.nominal,
    basePrice: totals.basePrice,
    adminFee: totals.adminFee,
    total: totals.total,
    profit: totals.profit,
    payment: {
      method,
      cashPaid: status === 'success' && method === 'cash' ? totals.total : 0,
      debtAmount: status === 'success' && method === 'debt' ? totals.total : 0,
      dueDate
    },
    balanceDeducted: deduct,
    refunded: false,
    cashDateKey: status === 'success' ? dk : null,
    settledAt: status === 'success' ? now : null,
    userId: user.id,
    userName: user.name,
    note: cleanText(input?.note, 'Catatan', 200),
    createdAt: now,
    updatedAt: now
  };

  const updatedPartner = deduct
    ? { ...partner, balance: partnerBalanceAfter(partner.balance, -totals.basePrice), updatedAt: now }
    : partner;
  const ledger = deduct
    ? {
      id: newId(),
      partnerId: partner.id,
      partnerName: partner.name,
      type: 'usage',
      amount: -totals.basePrice,
      balanceBefore: Number(partner.balance || 0),
      balanceAfter: updatedPartner.balance,
      refType: 'emoney',
      refId: id,
      note: `${number} · ${service.name}`,
      userId: user.id,
      userName: user.name,
      at: now,
      createdAt: now
    }
    : null;
  const payment = status === 'success' ? makePayment(transaction) : null;
  const debt = status === 'success' ? makeDebt(transaction) : null;
  const log = audit.buildLog({
    action: 'Transaksi e-money',
    target: id,
    after: {
      number,
      serviceName: service.name,
      partnerName: partner.name,
      total: totals.total,
      status
    },
    note: transaction.note
  });

  await db.runTransaction(
    ['emoneyTransactions', 'emoneyPartners', 'emoneyLedger', 'payments', 'debts', 'auditLog'],
    'readwrite',
    (tx) => {
      tx.objectStore('emoneyTransactions').put(transaction);
      if (deduct) tx.objectStore('emoneyPartners').put(updatedPartner);
      if (ledger) tx.objectStore('emoneyLedger').put(ledger);
      if (payment) tx.objectStore('payments').put(payment);
      if (debt) tx.objectStore('debts').put(debt);
      tx.objectStore('auditLog').put(log);
    }
  );
  return { transaction, partner: updatedPartner, payment, debt };
}

async function refundPartner(transaction, type, note) {
  if (!transaction.balanceDeducted || transaction.refunded) return null;
  const partner = await db.get('emoneyPartners', transaction.partnerId);
  if (!partner) throw new Error('Mitra transaksi tidak ditemukan.');
  const before = Number(partner.balance || 0);
  const after = partnerBalanceAfter(before, transaction.basePrice);
  const now = nowIso();
  const updated = { ...partner, balance: after, updatedAt: now };
  const ledger = {
    id: newId(),
    partnerId: partner.id,
    partnerName: partner.name,
    type,
    amount: Number(transaction.basePrice || 0),
    balanceBefore: before,
    balanceAfter: after,
    refType: 'emoney',
    refId: transaction.id,
    note: clean(note),
    userId: store.state.user?.id ?? null,
    userName: store.state.user?.name ?? 'Sistem',
    at: now,
    createdAt: now
  };
  return { partner: updated, ledger };
}

async function voidRelated(transaction, now) {
  const payments = (await db.getAll('payments'))
    .filter((row) => row.refType === 'emoney' && row.refId === transaction.id)
    .map((row) => ({ ...row, status: 'void', voidedAt: now, updatedAt: now }));
  const debts = (await db.getAll('debts'))
    .filter((row) => row.emoneyId === transaction.id)
    .map((row) => ({ ...row, status: 'void', remaining: 0, updatedAt: now }));
  return { payments, debts };
}

export async function markEmoneySuccess(id) {
  const admin = requireAdmin();
  const transaction = await db.get('emoneyTransactions', id);
  if (!transaction) throw new Error('Transaksi e-money tidak ditemukan.');
  if (transaction.status !== 'pending') throw new Error('Hanya transaksi pending yang bisa ditandai berhasil.');
  const now = nowIso();
  const dk = dateKey();
  const updated = {
    ...transaction,
    status: 'success',
    cashDateKey: transaction.payment?.method === 'cash' ? dk : null,
    settledAt: now,
    updatedAt: now
  };
  const payment = makePayment(updated);
  const debt = makeDebt(updated);
  const log = audit.buildLog({
    action: 'Transaksi e-money berhasil',
    target: id,
    before: { status: transaction.status },
    after: { status: 'success' },
    note: updated.number
  });
  await db.runTransaction(['emoneyTransactions', 'payments', 'debts', 'auditLog'], 'readwrite', (tx) => {
    tx.objectStore('emoneyTransactions').put(updated);
    tx.objectStore('payments').put(payment);
    if (debt) tx.objectStore('debts').put(debt);
    tx.objectStore('auditLog').put(log);
  });
  return { transaction: updated, payment, debt };
}

export async function markEmoneyFailed(id, note = '') {
  requireAdmin();
  const transaction = await db.get('emoneyTransactions', id);
  if (!transaction) throw new Error('Transaksi e-money tidak ditemukan.');
  if (transaction.status === 'failed' || transaction.status === 'void') {
    throw new Error('Transaksi ini sudah gagal atau dibatalkan.');
  }
  const now = nowIso();
  const refund = await refundPartner(transaction, 'refund', note || `Gagal ${transaction.number}`);
  const related = await voidRelated(transaction, now);
  const updated = {
    ...transaction,
    status: 'failed',
    refunded: Boolean(transaction.balanceDeducted && !transaction.refunded) || Boolean(transaction.refunded),
    cashDateKey: null,
    failedAt: now,
    failedNote: clean(note),
    updatedAt: now
  };
  const log = audit.buildLog({
    action: 'Transaksi e-money gagal',
    target: id,
    before: { status: transaction.status },
    after: { status: 'failed' },
    note: `${updated.number}: ${clean(note) || '-'}`
  });
  await db.runTransaction(
    ['emoneyTransactions', 'emoneyPartners', 'emoneyLedger', 'payments', 'debts', 'auditLog'],
    'readwrite',
    (tx) => {
      tx.objectStore('emoneyTransactions').put(updated);
      if (refund) {
        tx.objectStore('emoneyPartners').put(refund.partner);
        tx.objectStore('emoneyLedger').put(refund.ledger);
      }
      for (const payment of related.payments) tx.objectStore('payments').put(payment);
      for (const debt of related.debts) tx.objectStore('debts').put(debt);
      tx.objectStore('auditLog').put(log);
    }
  );
  return { transaction: updated, refund };
}

export async function voidEmoneyTransaction(id, reason) {
  const admin = requireAdmin();
  const note = clean(reason);
  if (!note) throw new Error('Alasan void wajib diisi.');
  const transaction = await db.get('emoneyTransactions', id);
  if (!transaction) throw new Error('Transaksi e-money tidak ditemukan.');
  if (transaction.status === 'void') throw new Error('Transaksi ini sudah dibatalkan.');
  const now = nowIso();
  const refund = await refundPartner(transaction, 'void', note);
  const related = await voidRelated(transaction, now);
  const updated = {
    ...transaction,
    status: 'void',
    refunded: Boolean(transaction.refunded) || Boolean(refund),
    cashDateKey: null,
    voidReason: note,
    voidedAt: now,
    voidedBy: admin.id,
    voidedByName: admin.name,
    updatedAt: now
  };
  const log = audit.buildLog({
    action: 'Void transaksi e-money',
    target: id,
    before: { status: transaction.status, total: transaction.total },
    after: { status: 'void', total: transaction.total },
    note: `${transaction.number}: ${note}`
  });
  await db.runTransaction(
    ['emoneyTransactions', 'emoneyPartners', 'emoneyLedger', 'payments', 'debts', 'auditLog'],
    'readwrite',
    (tx) => {
      tx.objectStore('emoneyTransactions').put(updated);
      if (refund) {
        tx.objectStore('emoneyPartners').put(refund.partner);
        tx.objectStore('emoneyLedger').put(refund.ledger);
      }
      for (const payment of related.payments) tx.objectStore('payments').put(payment);
      for (const debt of related.debts) tx.objectStore('debts').put(debt);
      tx.objectStore('auditLog').put(log);
    }
  );
  return { transaction: updated, refund };
}

export function transactionStatusLabel(status) {
  if (status === 'success') return 'Berhasil';
  if (status === 'pending') return 'Pending';
  if (status === 'failed') return 'Gagal';
  if (status === 'void') return 'Void';
  return status;
}
