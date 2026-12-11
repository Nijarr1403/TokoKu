// Logika modul Kasir: katalog, keranjang tahan, penjualan, pelanggan, shift.
// Pembuatan nota dan void ada di modul Nota.

import * as db from '../../core/db.js';
import * as audit from '../../core/audit.js';
import { newId } from '../../core/id.js';
import { store } from '../../core/store.js';
import { dateKey } from '../../core/format.js';
import { getSettings } from '../pengaturan/service.js';
import * as stockService from '../stok/service.js';
import { listCustomers, createCustomer } from '../kontak/service.js';
import { computeCartTotals, nextSaleNumber, validatePayment } from './logic.js';

const HOLD_KEY = 'heldSales';

function requireUser() {
  const user = store.state.user;
  if (!user) throw new Error('Silakan masuk terlebih dahulu.');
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

/* ===== Katalog & pelanggan ===== */

export async function listCatalog({ search = '', categoryId = '' } = {}) {
  requireUser();
  return stockService.listProducts({ search, categoryId, status: 'active' });
}

export async function listCategories() {
  requireUser();
  return stockService.listCategories();
}

export { listCustomers, createCustomer };

/* ===== Tahan & lanjutkan transaksi ===== */

export async function listHolds() {
  requireUser();
  const rows = await db.getMeta(HOLD_KEY, []);
  return Array.isArray(rows)
    ? [...rows].sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
    : [];
}

export async function saveHold({ label = '', cart = [], noteDiscount = { type: 'nominal', value: 0 } }) {
  const user = requireUser();
  if (!Array.isArray(cart) || cart.length === 0) {
    throw new Error('Keranjang masih kosong.');
  }
  const lines = cart.map((line) => {
    const productId = clean(line.productId || line.product?.id);
    const tierId = clean(line.tierId);
    if (!productId) throw new Error('Ada barang pada tahanan yang tidak lengkap.');
    if (!tierId) throw new Error('Satuan barang pada tahanan tidak lengkap.');
    return {
      productId,
      tierId,
      qty: requireInt(line.qty, 'Jumlah', 1),
      discountType: line.discountType === 'percent' ? 'percent' : 'nominal',
      discountValue: requireInt(line.discountValue, 'Diskon', 0)
    };
  });
  const holds = await listHolds();
  const record = {
    id: newId(),
    label: clean(label) || `Tahan ${holds.length + 1}`,
    cart: lines,
    noteDiscount: {
      type: noteDiscount?.type === 'percent' ? 'percent' : 'nominal',
      value: requireInt(noteDiscount?.value, 'Diskon nota', 0)
    },
    cashierId: user.id,
    cashierName: user.name,
    createdAt: nowIso()
  };
  await db.setMeta(HOLD_KEY, [record, ...holds]);
  return record;
}

export async function removeHold(id) {
  requireUser();
  const holds = await listHolds();
  await db.setMeta(HOLD_KEY, holds.filter((hold) => hold.id !== id));
}

/* ===== Penjualan ===== */

function buildSaleItem(saleId, product, tier, rawLine, computed, now) {
  return {
    id: newId(),
    saleId,
    productId: product.id,
    productName: product.name,
    productCode: product.code,
    unitTierId: tier.id,
    unitName: tier.name,
    contains: tier.contains,
    qty: computed.qty,
    qtyBase: computed.qty * tier.contains,
    unitPrice: tier.sellPrice,
    unitBuyPrice: tier.buyPrice,
    discountType: rawLine.discountType,
    discountValue: rawLine.discountValue,
    lineBase: computed.base,
    discountAmount: computed.discount,
    lineTotal: computed.total,
    createdAt: now
  };
}

export async function createSale(input) {
  const user = requireUser();
  const rawItems = Array.isArray(input?.items) ? input.items : [];
  if (rawItems.length === 0) throw new Error('Keranjang masih kosong.');

  const now = nowIso();
  const dk = dateKey();
  const cartLines = [];

  for (const raw of rawItems) {
    if (!raw || !raw.productId) throw new Error('Ada barang di keranjang yang tidak lengkap.');
    const product = await db.get('products', raw.productId);
    if (!product) throw new Error('Ada barang di keranjang yang tidak ditemukan.');
    if (product.archived) throw new Error(`${product.name} sudah diarsipkan. Hapus dari keranjang.`);
    const tier = (product.unitTiers || []).find((item) => item.id === raw.tierId);
    if (!tier) throw new Error(`Satuan untuk ${product.name} tidak ditemukan. Muat ulang keranjang.`);
    const qty = requireInt(raw.qty, `Jumlah ${product.name}`, 1);
    cartLines.push({
      product,
      tier,
      qty,
      unitPrice: tier.sellPrice,
      discountType: raw.discountType === 'percent' ? 'percent' : 'nominal',
      discountValue: requireInt(raw.discountValue, `Diskon ${product.name}`, 0)
    });
  }

  const totals = computeCartTotals(cartLines, input?.noteDiscount);
  const payment = validatePayment({
    total: totals.total,
    method: input?.payment?.method,
    cashTendered: input?.payment?.cashTendered,
    debtAmount: input?.payment?.debtAmount,
    customerId: input?.payment?.customerId
  });
  if (!payment.ok) throw new Error(payment.message);

  let customer = null;
  if (payment.debtAmount > 0 || input?.payment?.customerId) {
    customer = await db.get('customers', input.payment.customerId);
    if (!customer || customer.archived) throw new Error('Pelanggan tidak ditemukan.');
    if (payment.debtAmount > 0 && !customer) throw new Error('Pilih pelanggan untuk transaksi utang.');
  }

  const stockNeeded = new Map();
  for (const line of cartLines) {
    const entry = stockNeeded.get(line.product.id) || { product: line.product, totalBase: 0 };
    entry.totalBase += line.qty * line.tier.contains;
    stockNeeded.set(line.product.id, entry);
  }

  const settings = await getSettings();
  if (!settings.allowNegativeStock) {
    for (const entry of stockNeeded.values()) {
      if (entry.product.stock < entry.totalBase) {
        throw new Error(
          `Stok ${entry.product.name} tidak cukup. Sisa ${entry.product.stock} ${entry.product.baseUnitName}, butuh ${entry.totalBase}.`
        );
      }
    }
  }

  const allSales = await db.getAll('sales');
  const number = nextSaleNumber(dk, allSales.map((sale) => sale.number));
  const saleId = newId();

  const saleItems = cartLines.map((line, index) => buildSaleItem(
    saleId,
    line.product,
    line.tier,
    line,
    totals.lines[index],
    now
  ));

  const totalCost = saleItems.reduce((sum, item) => sum + item.unitBuyPrice * item.qty, 0);
  const sale = {
    id: saleId,
    number,
    dateKey: dk,
    at: now,
    status: 'paid',
    cashierId: user.id,
    cashierName: user.name,
    customerId: customer?.id || null,
    customerName: customer?.name || '',
    lineCount: saleItems.length,
    dueDate: payment.debtAmount > 0 ? normalizeDate(input?.payment?.dueDate) : null,
    subtotal: totals.subtotal,
    lineDiscount: totals.lineDiscount,
    noteDiscount: totals.noteDiscount,
    total: totals.total,
    totalCost,
    profit: totals.total - totalCost,
    payment: {
      method: payment.method,
      cashTendered: payment.cashTendered,
      cashPaid: payment.cashPaid,
      nonCashPaid: payment.nonCashPaid,
      debtAmount: payment.debtAmount,
      changeDue: payment.changeDue
    },
    createdAt: now,
    updatedAt: now
  };

  const movements = [];
  const updatedProducts = [];
  for (const entry of stockNeeded.values()) {
    const before = entry.product.stock;
    const after = before - entry.totalBase;
    updatedProducts.push({ ...entry.product, stock: after, updatedAt: now });
    movements.push({
      id: newId(),
      productId: entry.product.id,
      productName: entry.product.name,
      type: 'sale',
      qty: -entry.totalBase,
      before,
      after,
      reason: `Penjualan ${number}`,
      refId: saleId,
      userId: user.id,
      userName: user.name,
      at: now,
      createdAt: now
    });
  }

  const paymentRecord = {
    id: newId(),
    refType: 'sale',
    refId: saleId,
    method: payment.method,
    amount: totals.total,
    cashPaid: payment.cashPaid,
    nonCashPaid: payment.nonCashPaid,
    debtAmount: payment.debtAmount,
    changeDue: payment.changeDue,
    at: now,
    userId: user.id,
    userName: user.name,
    createdAt: now
  };

  const debt = payment.debtAmount > 0
    ? {
      id: newId(),
      partyType: 'customer',
      partyId: customer.id,
      partyName: customer.name,
      saleId,
      number,
      amount: payment.debtAmount,
      paidAmount: 0,
      remaining: payment.debtAmount,
      status: 'open',
      dueDate: payment.debtAmount > 0 ? normalizeDate(input?.payment?.dueDate) : null,
      createdAt: now,
      updatedAt: now
    }
    : null;

  const log = audit.buildLog({
    action: 'Penjualan',
    target: saleId,
    after: {
      number,
      total: sale.total,
      method: payment.method,
      debtAmount: payment.debtAmount
    }
  });

  await db.runTransaction(
    ['sales', 'saleItems', 'stockMovements', 'payments', 'debts', 'products', 'auditLog'],
    'readwrite',
    (tx) => {
      tx.objectStore('sales').put(sale);
      for (const item of saleItems) tx.objectStore('saleItems').put(item);
      for (const movement of movements) tx.objectStore('stockMovements').put(movement);
      for (const product of updatedProducts) tx.objectStore('products').put(product);
      tx.objectStore('payments').put(paymentRecord);
      if (debt) tx.objectStore('debts').put(debt);
      tx.objectStore('auditLog').put(log);
    }
  );

  return { sale, items: saleItems, debt };
}

/* ===== Tutup kasir ===== */

export async function getShiftPreview() {
  requireUser();
  const today = dateKey();
  const [sales, purchases, debtPayments, emoneyTransactions, shifts] = await Promise.all([
    db.getAll('sales'),
    db.getAll('purchases'),
    db.getAll('debtPayments'),
    db.getAll('emoneyTransactions'),
    db.getAll('shifts')
  ]);
  const todaySales = sales.filter((sale) => sale.dateKey === today && sale.status === 'paid');
  const cashSales = todaySales.reduce((sum, sale) => sum + Number(sale.payment?.cashPaid || 0), 0);
  const totalSales = todaySales.reduce((sum, sale) => sum + Number(sale.total || 0), 0);
  const cashCustomerDebt = debtPayments
    .filter((payment) => payment.dateKey === today && payment.partyType === 'customer')
    .reduce((sum, payment) => sum + Number(payment.amount || 0), 0);
  const cashSupplierDebt = debtPayments
    .filter((payment) => payment.dateKey === today && payment.partyType === 'supplier')
    .reduce((sum, payment) => sum + Number(payment.amount || 0), 0);
  const cashPurchases = purchases
    .filter((purchase) => purchase.dateKey === today && purchase.status === 'received' && purchase.payment?.method === 'cash')
    .reduce((sum, purchase) => sum + Number(purchase.payment?.cashPaid || 0), 0);
  const cashEmoney = emoneyTransactions
    .filter((row) => row.status === 'success' && row.cashDateKey === today && row.payment?.method === 'cash')
    .reduce((sum, row) => sum + Number(row.payment?.cashPaid || 0), 0);
  const cashIn = cashSales + cashCustomerDebt + cashEmoney;
  const cashOut = cashPurchases + cashSupplierDebt;
  const existing = shifts.find((shift) => shift.dateKey === today) || null;
  return {
    dateKey: today,
    salesCount: todaySales.length,
    cashSales,
    cashCustomerDebt,
    cashEmoney,
    cashPurchases,
    cashSupplierDebt,
    cashIn,
    cashOut,
    totalSales,
    existing
  };
}

export async function closeShift({ openingCash, physicalCash, note = '' }) {
  const user = requireUser();
  const preview = await getShiftPreview();
  if (preview.existing) throw new Error('Kasir hari ini sudah ditutup.');
  const opening = requireInt(openingCash, 'Modal awal');
  const physical = requireInt(physicalCash, 'Uang fisik');
  const systemCash = opening + preview.cashIn - preview.cashOut;
  const now = nowIso();

  const shift = {
    id: newId(),
    dateKey: preview.dateKey,
    at: now,
    status: 'closed',
    cashierId: user.id,
    cashierName: user.name,
    openingCash: opening,
    cashSales: preview.cashSales,
    cashCustomerDebt: preview.cashCustomerDebt,
    cashEmoney: preview.cashEmoney,
    cashPurchases: preview.cashPurchases,
    cashSupplierDebt: preview.cashSupplierDebt,
    cashIn: preview.cashIn,
    cashOut: preview.cashOut,
    systemCash,
    physicalCash: physical,
    difference: physical - systemCash,
    note: clean(note),
    salesCount: preview.salesCount,
    totalSales: preview.totalSales,
    createdAt: now,
    updatedAt: now
  };

  const log = audit.buildLog({
    action: 'Tutup kasir',
    target: shift.id,
    after: {
      dateKey: shift.dateKey,
      systemCash: shift.systemCash,
      physicalCash: shift.physicalCash,
      difference: shift.difference
    },
    note: shift.note
  });

  await db.runTransaction(['shifts', 'auditLog'], 'readwrite', (tx) => {
    tx.objectStore('shifts').put(shift);
    tx.objectStore('auditLog').put(log);
  });

  return shift;
}
