// Logika modul Nota: riwayat penjualan, detail, void, dan laporan shift.

import * as db from '../../core/db.js';
import * as audit from '../../core/audit.js';
import { newId } from '../../core/id.js';
import { store } from '../../core/store.js';

function requireUser() {
  const user = store.state.user;
  if (!user) throw new Error('Silakan masuk terlebih dahulu.');
  return user;
}

function requireAdmin(message = 'Hanya Admin yang boleh membuka riwayat nota.') {
  const user = requireUser();
  if (user.role !== 'admin') throw new Error(message);
  return user;
}

function clean(value) {
  return String(value ?? '').trim();
}

function nowIso() {
  return new Date().toISOString();
}

export async function listSales({ search = '', dateKey = '', status = 'all' } = {}) {
  requireAdmin();
  const keyword = clean(search).toLowerCase();
  let rows = await db.getAll('sales');
  if (status === 'paid' || status === 'void') {
    rows = rows.filter((sale) => sale.status === status);
  }
  if (dateKey) rows = rows.filter((sale) => sale.dateKey === dateKey);
  if (keyword) {
    rows = rows.filter((sale) => (
      clean(sale.number).toLowerCase().includes(keyword)
      || clean(sale.customerName).toLowerCase().includes(keyword)
      || clean(sale.cashierName).toLowerCase().includes(keyword)
    ));
  }
  return rows.sort((a, b) => String(b.at).localeCompare(String(a.at)));
}

export async function getSaleDetails(id) {
  requireAdmin();
  const sale = await db.get('sales', id);
  if (!sale) throw new Error('Nota tidak ditemukan.');
  const items = (await db.getAll('saleItems'))
    .filter((item) => item.saleId === id)
    .sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
  const debts = (await db.getAll('debts')).filter((debt) => debt.saleId === id);
  return { sale, items, debts };
}

export async function voidSale(id, reason) {
  const admin = requireAdmin('Hanya Admin yang boleh membatalkan transaksi.');
  const note = clean(reason);
  if (!note) throw new Error('Alasan void wajib diisi.');

  const sale = await db.get('sales', id);
  if (!sale) throw new Error('Nota tidak ditemukan.');
  if (sale.status === 'void') throw new Error('Nota ini sudah dibatalkan.');

  const items = (await db.getAll('saleItems')).filter((item) => item.saleId === id);
  const needed = new Map();
  for (const item of items) {
    needed.set(item.productId, (needed.get(item.productId) || 0) + Number(item.qtyBase || 0));
  }

  const now = nowIso();
  const updatedProducts = [];
  const movements = [];
  for (const [productId, qtyBase] of needed.entries()) {
    const product = await db.get('products', productId);
    if (!product) throw new Error('Barang pada nota ini tidak ditemukan. Void dibatalkan.');
    const before = product.stock;
    const after = before + qtyBase;
    updatedProducts.push({ ...product, stock: after, updatedAt: now });
    movements.push({
      id: newId(),
      productId,
      productName: product.name,
      type: 'void',
      qty: qtyBase,
      before,
      after,
      reason: `Void ${sale.number}: ${note}`,
      refId: sale.id,
      userId: admin.id,
      userName: admin.name,
      at: now,
      createdAt: now
    });
  }

  const debts = (await db.getAll('debts')).filter((debt) => debt.saleId === id);
  const updatedDebts = debts.map((debt) => ({
    ...debt,
    status: 'void',
    remaining: 0,
    updatedAt: now
  }));

  const payments = (await db.getAll('payments'))
    .filter((payment) => payment.refType === 'sale' && payment.refId === id);
  const updatedPayments = payments.map((payment) => ({
    ...payment,
    status: 'void',
    voidedAt: now,
    updatedAt: now
  }));

  const updatedSale = {
    ...sale,
    status: 'void',
    voidReason: note,
    voidedAt: now,
    voidedBy: admin.id,
    voidedByName: admin.name,
    updatedAt: now
  };

  const log = audit.buildLog({
    action: 'Void penjualan',
    target: sale.id,
    before: { status: sale.status, total: sale.total },
    after: { status: 'void', total: sale.total },
    note: `${sale.number}: ${note}`
  });

  await db.runTransaction(
    ['sales', 'debts', 'payments', 'stockMovements', 'products', 'auditLog'],
    'readwrite',
    (tx) => {
      tx.objectStore('sales').put(updatedSale);
      for (const debt of updatedDebts) tx.objectStore('debts').put(debt);
      for (const payment of updatedPayments) tx.objectStore('payments').put(payment);
      for (const product of updatedProducts) tx.objectStore('products').put(product);
      for (const movement of movements) tx.objectStore('stockMovements').put(movement);
      tx.objectStore('auditLog').put(log);
    }
  );

  return { sale: updatedSale, restored: movements.length };
}

export async function listShifts() {
  requireAdmin();
  const rows = await db.getAll('shifts');
  return rows.sort((a, b) => String(b.dateKey).localeCompare(String(a.dateKey)));
}

export async function getShift(id) {
  requireAdmin();
  const shift = await db.get('shifts', id);
  if (!shift) throw new Error('Laporan shift tidak ditemukan.');
  return shift;
}
