// Ringkasan Dashboard: penjualan, laba, stok menipis, utang, dan saldo mitra.

import * as db from '../../core/db.js';
import { store } from '../../core/store.js';
import { dateKey } from '../../core/format.js';
import { isOverdue } from '../utang/logic.js';

function requireAdmin() {
  const user = store.state.user;
  if (!user) throw new Error('Silakan masuk terlebih dahulu.');
  if (user.role !== 'admin') throw new Error('Hanya Admin yang boleh membuka Dashboard.');
  return user;
}

function number(value) {
  return Math.round(Number(value) || 0);
}

function shortDateLabel(key) {
  const date = new Date(`${key.slice(0, 4)}-${key.slice(4, 6)}-${key.slice(6, 8)}T00:00:00+07:00`);
  return new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    day: '2-digit',
    month: 'short'
  }).format(date);
}

function lastSevenKeys(today) {
  const keys = [];
  const todayDate = new Date(`${today.slice(0, 4)}-${today.slice(4, 6)}-${today.slice(6, 8)}T12:00:00+07:00`);
  for (let offset = 6; offset >= 0; offset -= 1) {
    keys.push(dateKey(new Date(todayDate.getTime() - offset * 86400000)));
  }
  return keys;
}

export async function getDashboard() {
  requireAdmin();
  const today = dateKey();
  const [sales, emoneyTransactions, products, debts, partners] = await Promise.all([
    db.getAll('sales'),
    db.getAll('emoneyTransactions'),
    db.getAll('products'),
    db.getAll('debts'),
    db.getAll('emoneyPartners')
  ]);

  const paidSales = sales.filter((sale) => sale.status === 'paid');
  const todaySales = paidSales.filter((sale) => sale.dateKey === today);
  const todayEmoney = emoneyTransactions.filter((row) => row.status === 'success' && row.dateKey === today);

  const salesTotal = todaySales.reduce((sum, row) => sum + number(row.total), 0);
  const salesProfit = todaySales.reduce((sum, row) => sum + number(row.profit), 0);
  const emoneyTotal = todayEmoney.reduce((sum, row) => sum + number(row.total), 0);
  const emoneyProfit = todayEmoney.reduce((sum, row) => sum + number(row.profit), 0);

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

  const overdueDebts = debts
    .filter((debt) => debt.status === 'open' && isOverdue(debt.dueDate, today))
    .map((debt) => ({
      id: debt.id,
      partyType: debt.partyType,
      partyName: debt.partyName,
      number: debt.number,
      remaining: number(debt.remaining),
      dueDate: debt.dueDate
    }))
    .sort((a, b) => String(a.dueDate).localeCompare(String(b.dueDate)));

  const partnerBalances = partners
    .filter((partner) => !partner.archived)
    .map((partner) => ({
      id: partner.id,
      name: partner.name,
      balance: number(partner.balance)
    }))
    .sort((a, b) => a.name.localeCompare(b.name, 'id'));

  const weekly = lastSevenKeys(today).map((key) => {
    const rows = paidSales.filter((sale) => sale.dateKey === key);
    return {
      dateKey: key,
      label: shortDateLabel(key),
      count: rows.length,
      total: rows.reduce((sum, row) => sum + number(row.total), 0),
      profit: rows.reduce((sum, row) => sum + number(row.profit), 0)
    };
  });

  return {
    dateKey: today,
    sales: {
      count: todaySales.length,
      total: salesTotal,
      profit: salesProfit
    },
    emoney: {
      count: todayEmoney.length,
      total: emoneyTotal,
      profit: emoneyProfit
    },
    totalTransactions: todaySales.length + todayEmoney.length,
    totalProfit: salesProfit + emoneyProfit,
    lowStock,
    overdueDebts,
    partnerBalances,
    weekly
  };
}
