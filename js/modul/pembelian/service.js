// Logika barang masuk: pembelian, harga beli, stok, utang supplier, dan void.

import * as db from '../../core/db.js';
import * as audit from '../../core/audit.js';
import { newId } from '../../core/id.js';
import { store } from '../../core/store.js';
import { dateKey } from '../../core/format.js';
import { averageBaseBuyPrice, computePurchaseTotals, nextPurchaseNumber } from './logic.js';

function requireUser() {
  const user = store.state.user;
  if (!user) throw new Error('Silakan masuk terlebih dahulu.');
  return user;
}

function requireAdmin() {
  const user = requireUser();
  if (user.role !== 'admin') throw new Error('Hanya Admin yang boleh mencatat barang masuk.');
  return user;
}

function clean(value) {
  return String(value ?? '').trim();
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

export async function listPurchases({ search = '', status = 'all', dateKey: filterDate = '' } = {}) {
  requireAdmin();
  const keyword = clean(search).toLowerCase();
  let rows = await db.getAll('purchases');
  if (status === 'received' || status === 'void') {
    rows = rows.filter((purchase) => purchase.status === status);
  }
  if (filterDate) rows = rows.filter((purchase) => purchase.dateKey === filterDate);
  if (keyword) {
    rows = rows.filter((purchase) => (
      clean(purchase.number).toLowerCase().includes(keyword)
      || clean(purchase.supplierName).toLowerCase().includes(keyword)
    ));
  }
  return rows.sort((a, b) => String(b.at).localeCompare(String(a.at)));
}

export async function getPurchaseDetails(id) {
  requireAdmin();
  const purchase = await db.get('purchases', id);
  if (!purchase) throw new Error('Nota barang masuk tidak ditemukan.');
  const items = (await db.getAll('purchaseItems'))
    .filter((item) => item.purchaseId === id)
    .sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
  const debts = (await db.getAll('debts')).filter((debt) => debt.purchaseId === id);
  return { purchase, items, debts };
}

export async function createPurchase(input) {
  const admin = requireAdmin();
  if (!input?.supplierId) throw new Error('Supplier wajib dipilih.');
  const supplier = await db.get('suppliers', input.supplierId);
  if (!supplier) throw new Error('Supplier tidak ditemukan.');
  if (supplier.archived) throw new Error('Supplier yang dipilih sudah diarsipkan.');

  const rawItems = Array.isArray(input?.items) ? input.items : [];
  if (rawItems.length === 0) throw new Error('Tambahkan minimal satu barang.');

  const cartLines = [];
  for (const raw of rawItems) {
    if (!raw || !raw.productId) throw new Error('Ada baris barang yang tidak lengkap.');
    const product = await db.get('products', raw.productId);
    if (!product) throw new Error('Ada barang yang tidak ditemukan.');
    if (product.archived) throw new Error(`${product.name} sudah diarsipkan.`);
    const tier = (product.unitTiers || []).find((item) => item.id === raw.tierId);
    if (!tier) throw new Error(`Satuan untuk ${product.name} tidak ditemukan.`);
    const qty = requireInt(raw.qty, `Jumlah ${product.name}`, 1);
    const unitBuyPrice = requireInt(raw.unitBuyPrice, `Harga beli ${product.name}`);
    cartLines.push({ product, tier, qty, unitBuyPrice });
  }

  const totals = computePurchaseTotals(cartLines);
  const method = input?.payment?.method === 'debt' ? 'debt' : 'cash';
  const dueDate = method === 'debt' ? normalizeDate(input?.payment?.dueDate) : null;
  const now = nowIso();
  const dk = dateKey();
  const allPurchases = await db.getAll('purchases');
  const number = nextPurchaseNumber(dk, allPurchases.map((purchase) => purchase.number));
  const purchaseId = newId();

  const purchaseItems = cartLines.map((line, index) => {
    const computed = totals.lines[index];
    return {
      id: newId(),
      purchaseId,
      productId: line.product.id,
      productName: line.product.name,
      productCode: line.product.code,
      unitTierId: line.tier.id,
      unitName: line.tier.name,
      contains: line.tier.contains,
      qty: computed.qty,
      qtyBase: computed.qty * computed.contains,
      unitBuyPrice: computed.unitBuyPrice,
      previousBuyPrice: Number(line.tier.buyPrice || 0),
      lineTotal: computed.lineTotal,
      createdAt: now
    };
  });

  const grouped = new Map();
  for (let index = 0; index < cartLines.length; index += 1) {
    const line = cartLines[index];
    const entry = grouped.get(line.product.id) || {
      product: line.product,
      lines: [],
      incomingBase: 0,
      incomingCost: 0
    };
    entry.lines.push(line);
    entry.incomingBase += line.qty * line.tier.contains;
    entry.incomingCost += line.qty * line.unitBuyPrice;
    grouped.set(line.product.id, entry);
  }

  const updatedProducts = [];
  const movements = [];
  const priceLogs = [];
  for (const entry of grouped.values()) {
    const product = entry.product;
    const oldTiers = (product.unitTiers || []).map((tier) => ({ ...tier }));
    const baseTier = oldTiers.find((tier) => tier.contains === 1) || oldTiers[0];
    const oldBaseBuyPrice = Number(baseTier?.buyPrice || 0);
    let tiers = oldTiers.map((tier) => ({ ...tier }));

    if (input?.recalculateAverage) {
      const average = averageBaseBuyPrice({
        oldStock: product.stock,
        oldBaseBuyPrice,
        incomingBaseQty: entry.incomingBase,
        incomingTotal: entry.incomingCost
      });
      tiers = tiers.map((tier) => ({ ...tier, buyPrice: Math.round(average * tier.contains) }));
    } else {
      for (const line of entry.lines) {
        const target = tiers.find((tier) => tier.id === line.tier.id);
        if (target) target.buyPrice = line.unitBuyPrice;
      }
      const last = entry.lines[entry.lines.length - 1];
      const lastBase = Math.round(last.unitBuyPrice / Math.max(1, last.tier.contains));
      const base = tiers.find((tier) => tier.contains === 1) || tiers[0];
      if (base) base.buyPrice = lastBase;
    }

    const newStock = product.stock + entry.incomingBase;
    updatedProducts.push({
      ...product,
      stock: newStock,
      unitTiers: tiers,
      updatedAt: now
    });
    movements.push({
      id: newId(),
      productId: product.id,
      productName: product.name,
      type: 'purchase',
      qty: entry.incomingBase,
      before: product.stock,
      after: newStock,
      reason: `Barang masuk ${number}`,
      refId: purchaseId,
      userId: admin.id,
      userName: admin.name,
      at: now,
      createdAt: now
    });

    const changed = tiers.some((tier) => {
      const before = oldTiers.find((item) => item.id === tier.id);
      return before && before.buyPrice !== tier.buyPrice;
    });
    if (changed) {
      priceLogs.push(audit.buildLog({
        action: 'Ubah harga beli',
        target: product.id,
        before: { unitTiers: oldTiers },
        after: { unitTiers: tiers },
        note: `Barang masuk ${number}`
      }));
    }
  }

  const total = totals.total;
  const cashPaid = method === 'cash' ? total : 0;
  const debtAmount = method === 'debt' ? total : 0;
  const purchase = {
    id: purchaseId,
    number,
    dateKey: dk,
    at: now,
    status: 'received',
    supplierId: supplier.id,
    supplierName: supplier.name,
    createdBy: admin.id,
    createdByName: admin.name,
    lineCount: purchaseItems.length,
    totalBase: totals.totalBase,
    total,
    payment: {
      method,
      cashPaid,
      debtAmount,
      dueDate
    },
    note: clean(input?.note),
    createdAt: now,
    updatedAt: now
  };

  const paymentRecord = {
    id: newId(),
    refType: 'purchase',
    refId: purchaseId,
    method,
    amount: total,
    cashPaid,
    nonCashPaid: 0,
    debtAmount,
    changeDue: 0,
    at: now,
    userId: admin.id,
    userName: admin.name,
    createdAt: now
  };

  const debt = debtAmount > 0
    ? {
      id: newId(),
      partyType: 'supplier',
      partyId: supplier.id,
      partyName: supplier.name,
      purchaseId,
      number,
      amount: debtAmount,
      paidAmount: 0,
      remaining: debtAmount,
      status: 'open',
      dueDate,
      createdAt: now,
      updatedAt: now
    }
    : null;

  const log = audit.buildLog({
    action: 'Barang masuk',
    target: purchaseId,
    after: {
      number,
      supplierName: supplier.name,
      total,
      method,
      recalculateAverage: Boolean(input?.recalculateAverage)
    },
    note: purchase.note
  });

  await db.runTransaction(
    ['purchases', 'purchaseItems', 'stockMovements', 'products', 'payments', 'debts', 'auditLog'],
    'readwrite',
    (tx) => {
      tx.objectStore('purchases').put(purchase);
      for (const item of purchaseItems) tx.objectStore('purchaseItems').put(item);
      for (const movement of movements) tx.objectStore('stockMovements').put(movement);
      for (const product of updatedProducts) tx.objectStore('products').put(product);
      tx.objectStore('payments').put(paymentRecord);
      if (debt) tx.objectStore('debts').put(debt);
      for (const priceLog of priceLogs) tx.objectStore('auditLog').put(priceLog);
      tx.objectStore('auditLog').put(log);
    }
  );

  return { purchase, items: purchaseItems, debt };
}

export async function voidPurchase(id, reason) {
  const admin = requireAdmin();
  const note = clean(reason);
  if (!note) throw new Error('Alasan void wajib diisi.');
  const purchase = await db.get('purchases', id);
  if (!purchase) throw new Error('Nota barang masuk tidak ditemukan.');
  if (purchase.status === 'void') throw new Error('Nota ini sudah dibatalkan.');

  const items = (await db.getAll('purchaseItems')).filter((item) => item.purchaseId === id);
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
    const after = before - qtyBase;
    updatedProducts.push({ ...product, stock: after, updatedAt: now });
    movements.push({
      id: newId(),
      productId,
      productName: product.name,
      type: 'void',
      qty: -qtyBase,
      before,
      after,
      reason: `Void ${purchase.number}: ${note}`,
      refId: purchase.id,
      userId: admin.id,
      userName: admin.name,
      at: now,
      createdAt: now
    });
  }

  const updatedPurchase = {
    ...purchase,
    status: 'void',
    voidReason: note,
    voidedAt: now,
    voidedBy: admin.id,
    voidedByName: admin.name,
    updatedAt: now
  };

  const payments = (await db.getAll('payments'))
    .filter((payment) => payment.refType === 'purchase' && payment.refId === id);
  const updatedPayments = payments.map((payment) => ({
    ...payment,
    status: 'void',
    voidedAt: now,
    updatedAt: now
  }));

  const debts = (await db.getAll('debts')).filter((debt) => debt.purchaseId === id);
  const updatedDebts = debts.map((debt) => ({
    ...debt,
    status: 'void',
    remaining: 0,
    updatedAt: now
  }));

  const log = audit.buildLog({
    action: 'Void barang masuk',
    target: purchase.id,
    before: { status: purchase.status, total: purchase.total },
    after: { status: 'void', total: purchase.total },
    note: `${purchase.number}: ${note}`
  });

  await db.runTransaction(
    ['purchases', 'debts', 'payments', 'stockMovements', 'products', 'auditLog'],
    'readwrite',
    (tx) => {
      tx.objectStore('purchases').put(updatedPurchase);
      for (const debt of updatedDebts) tx.objectStore('debts').put(debt);
      for (const payment of updatedPayments) tx.objectStore('payments').put(payment);
      for (const product of updatedProducts) tx.objectStore('products').put(product);
      for (const movement of movements) tx.objectStore('stockMovements').put(movement);
      tx.objectStore('auditLog').put(log);
    }
  );

  return { purchase: updatedPurchase, restored: movements.length };
}
