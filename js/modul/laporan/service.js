// Laporan penjualan, laba, barang terlaris, stok, utang, dan e-money.

import * as db from '../../core/db.js';
import { store } from '../../core/store.js';
import { dateKey } from '../../core/format.js';
import { isOverdue } from '../utang/logic.js';
import { normalizeRange, monthKeyOf } from './logic.js';

function requireAdmin() {
  const user = store.state.user;
  if (!user) throw new Error('Silakan masuk terlebih dahulu.');
  if (user.role !== 'admin') throw new Error('Hanya Admin yang boleh membuka Laporan.');
  return user;
}

function number(value) {
  return Math.round(Number(value) || 0);
}

function rangeKeys(from, to) {
  const keys = [];
  let cursor = new Date(`${from.slice(0, 4)}-${from.slice(4, 6)}-${from.slice(6, 8)}T12:00:00+07:00`);
  while (dateKey(cursor) <= to) {
    keys.push(dateKey(cursor));
    if (dateKey(cursor) === to) break;
    cursor = new Date(cursor.getTime() + 86400000);
  }
  return keys;
}

function aggregateEmoney(rows, keyName) {
  const map = new Map();
  for (const row of rows) {
    const id = row[keyName === 'partner' ? 'partnerId' : 'categoryId'] || '';
    const name = row[keyName === 'partner' ? 'partnerName' : 'categoryName'] || 'Tanpa nama';
    const entry = map.get(id) || {
      id,
      name,
      count: 0,
      total: 0,
      basePrice: 0,
      profit: 0
    };
    entry.count += 1;
    entry.total += number(row.total);
    entry.basePrice += number(row.basePrice);
    entry.profit += number(row.profit);
    map.set(id, entry);
  }
  return [...map.values()].sort((a, b) => b.profit - a.profit || a.name.localeCompare(b.name, 'id'));
}

export async function getReport({ from = '', to = '' } = {}) {
  requireAdmin();
  const range = normalizeRange(from, to, dateKey());
  const today = dateKey();
  const [sales, saleItems, emoneyTransactions, products, debts] = await Promise.all([
    db.getAll('sales'),
    db.getAll('saleItems'),
    db.getAll('emoneyTransactions'),
    db.getAll('products'),
    db.getAll('debts')
  ]);

  const paidSales = sales.filter((sale) => sale.status === 'paid' && sale.dateKey >= range.from && sale.dateKey <= range.to);
  const emoneyRows = emoneyTransactions.filter((row) => row.status === 'success' && row.dateKey >= range.from && row.dateKey <= range.to);
  const saleById = new Map(paidSales.map((sale) => [sale.id, sale]));

  const daily = rangeKeys(range.from, range.to).map((key) => {
    const daySales = paidSales.filter((sale) => sale.dateKey === key);
    const dayEmoney = emoneyRows.filter((row) => row.dateKey === key);
    const salesTotal = daySales.reduce((sum, row) => sum + number(row.total), 0);
    const salesProfit = daySales.reduce((sum, row) => sum + number(row.profit), 0);
    const emoneyTotal = dayEmoney.reduce((sum, row) => sum + number(row.total), 0);
    const emoneyProfit = dayEmoney.reduce((sum, row) => sum + number(row.profit), 0);
    return {
      dateKey: key,
      salesCount: daySales.length,
      salesTotal,
      salesProfit,
      emoneyCount: dayEmoney.length,
      emoneyTotal,
      emoneyProfit,
      totalProfit: salesProfit + emoneyProfit
    };
  });

  const monthlyMap = new Map();
  for (const row of daily) {
    const monthKey = monthKeyOf(row.dateKey);
    const entry = monthlyMap.get(monthKey) || {
      monthKey,
      salesCount: 0,
      salesTotal: 0,
      salesProfit: 0,
      emoneyCount: 0,
      emoneyTotal: 0,
      emoneyProfit: 0,
      totalProfit: 0
    };
    entry.salesCount += row.salesCount;
    entry.salesTotal += row.salesTotal;
    entry.salesProfit += row.salesProfit;
    entry.emoneyCount += row.emoneyCount;
    entry.emoneyTotal += row.emoneyTotal;
    entry.emoneyProfit += row.emoneyProfit;
    entry.totalProfit += row.totalProfit;
    monthlyMap.set(monthKey, entry);
  }
  const monthly = [...monthlyMap.values()].sort((a, b) => a.monthKey.localeCompare(b.monthKey));

  const productMap = new Map();
  for (const item of saleItems) {
    if (!saleById.has(item.saleId)) continue;
    const entry = productMap.get(item.productId) || {
      productId: item.productId,
      productName: item.productName || 'Barang',
      qtyBase: 0,
      revenue: 0
    };
    entry.qtyBase += number(item.qtyBase);
    entry.revenue += number(item.lineTotal);
    productMap.set(item.productId, entry);
  }
  const topProducts = [...productMap.values()]
    .sort((a, b) => b.revenue - a.revenue || a.productName.localeCompare(b.productName, 'id'))
    .slice(0, 10);

  const lowStock = products
    .filter((product) => !product.archived && number(product.stock) <= number(product.minStock))
    .map((product) => ({
      id: product.id,
      name: product.name,
      code: product.code,
      stock: number(product.stock),
      minStock: number(product.minStock),
      baseUnitName: product.baseUnitName || 'satuan'
    }))
    .sort((a, b) => (a.stock - a.minStock) - (b.stock - b.minStock) || a.name.localeCompare(b.name, 'id'));

  const openDebts = debts
    .filter((debt) => debt.status === 'open')
    .map((debt) => ({
      id: debt.id,
      partyType: debt.partyType,
      partyName: debt.partyName,
      number: debt.number,
      remaining: number(debt.remaining),
      dueDate: debt.dueDate || '',
      isOverdue: isOverdue(debt.dueDate, today)
    }))
    .sort((a, b) => {
      if (a.isOverdue !== b.isOverdue) return a.isOverdue ? -1 : 1;
      if (a.dueDate && b.dueDate && a.dueDate !== b.dueDate) return a.dueDate.localeCompare(b.dueDate);
      if (a.dueDate && !b.dueDate) return -1;
      if (!a.dueDate && b.dueDate) return 1;
      return a.partyName.localeCompare(b.partyName, 'id');
    });

  const salesTotal = paidSales.reduce((sum, row) => sum + number(row.total), 0);
  const salesProfit = paidSales.reduce((sum, row) => sum + number(row.profit), 0);
  const emoneyTotal = emoneyRows.reduce((sum, row) => sum + number(row.total), 0);
  const emoneyProfit = emoneyRows.reduce((sum, row) => sum + number(row.profit), 0);

  return {
    range: {
      from: range.from,
      to: range.to,
      days: range.days
    },
    generatedAt: new Date().toISOString(),
    summary: {
      salesCount: paidSales.length,
      salesTotal,
      salesProfit,
      emoneyCount: emoneyRows.length,
      emoneyTotal,
      emoneyProfit,
      totalProfit: salesProfit + emoneyProfit,
      averageSale: paidSales.length ? Math.round(salesTotal / paidSales.length) : 0
    },
    daily,
    monthly,
    topProducts,
    lowStock,
    debts: openDebts,
    emoneyByPartner: aggregateEmoney(emoneyRows, 'partner'),
    emoneyByCategory: aggregateEmoney(emoneyRows, 'category')
  };
}
