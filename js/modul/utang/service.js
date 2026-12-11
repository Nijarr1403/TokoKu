// Logika utang-piutang: daftar, cicilan, bukti bayar, dan jatuh tempo.

import * as db from '../../core/db.js';
import * as audit from '../../core/audit.js';
import { newId } from '../../core/id.js';
import { store } from '../../core/store.js';
import { dateKey } from '../../core/format.js';
import { debtStatusAfter, dueKey, isOverdue, nextDebtPaymentNumber } from './logic.js';

function requireUser() {
  const user = store.state.user;
  if (!user) throw new Error('Silakan masuk terlebih dahulu.');
  return user;
}

function requireAdmin() {
  const user = requireUser();
  if (user.role !== 'admin') throw new Error('Hanya Admin yang boleh mengakses hutang supplier.');
  return user;
}

function normalizeType(type) {
  if (type === 'customer' || type === 'supplier') return type;
  throw new Error('Jenis utang tidak dikenal.');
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

function allowType(type) {
  const normalized = normalizeType(type);
  const user = requireUser();
  if (normalized === 'supplier' && user.role !== 'admin') {
    throw new Error('Hanya Admin yang boleh mengakses hutang supplier.');
  }
  return normalized;
}

function decorate(debt, todayKey) {
  return {
    ...debt,
    dueKey: dueKey(debt.dueDate),
    isOverdue: debt.status === 'open' && isOverdue(debt.dueDate, todayKey)
  };
}

export async function listDebts({ partyType = 'customer', status = 'open', search = '', overdueOnly = false } = {}) {
  const type = allowType(partyType);
  const keyword = clean(search).toLowerCase();
  const today = dateKey();
  let rows = await db.getAll('debts');
  rows = rows.filter((debt) => debt.partyType === type);
  if (status === 'open' || status === 'paid' || status === 'void') {
    rows = rows.filter((debt) => debt.status === status);
  }
  if (keyword) {
    rows = rows.filter((debt) => (
      clean(debt.partyName).toLowerCase().includes(keyword)
      || clean(debt.number).toLowerCase().includes(keyword)
    ));
  }
  let result = rows.map((debt) => decorate(debt, today));
  if (overdueOnly) result = result.filter((debt) => debt.isOverdue);

  return result.sort((a, b) => {
    if (a.status !== b.status) return a.status === 'open' ? -1 : 1;
    if (a.dueKey && b.dueKey && a.dueKey !== b.dueKey) return a.dueKey.localeCompare(b.dueKey);
    if (a.dueKey && !b.dueKey) return -1;
    if (!a.dueKey && b.dueKey) return 1;
    return String(b.createdAt).localeCompare(String(a.createdAt));
  });
}

async function getDebtForUser(id) {
  const user = requireUser();
  const debt = await db.get('debts', id);
  if (!debt) throw new Error('Utang tidak ditemukan.');
  if (debt.partyType === 'supplier' && user.role !== 'admin') {
    throw new Error('Hanya Admin yang boleh mengakses hutang supplier.');
  }
  return { debt, user };
}

export async function getDebt(id) {
  const { debt } = await getDebtForUser(id);
  const payments = (await db.getAll('debtPayments'))
    .filter((payment) => payment.debtId === id)
    .sort((a, b) => String(b.at).localeCompare(String(a.at)));
  return { ...decorate(debt, dateKey()), payments };
}

export async function listDebtPayments({ debtId = '' } = {}) {
  if (debtId) {
    await getDebtForUser(debtId);
    return (await db.getAll('debtPayments'))
      .filter((payment) => payment.debtId === debtId)
      .sort((a, b) => String(b.at).localeCompare(String(a.at)));
  }
  requireAdmin();
  return (await db.getAll('debtPayments'))
    .sort((a, b) => String(b.at).localeCompare(String(a.at)));
}

export async function payDebt({ debtId, amount, note = '' }) {
  const { debt, user } = await getDebtForUser(debtId);
  if (debt.status !== 'open') throw new Error('Utang ini sudah lunas atau dibatalkan.');
  const value = requireInt(amount, 'Jumlah bayar', 1);
  const remainingBefore = Number(debt.remaining || 0);
  if (value > remainingBefore) {
    throw new Error(`Jumlah bayar melebihi sisa utang ${remainingBefore}.`);
  }
  const after = debtStatusAfter(remainingBefore, value);
  const now = nowIso();
  const dk = dateKey();
  const allPayments = await db.getAll('debtPayments');
  const number = nextDebtPaymentNumber(dk, allPayments.map((payment) => payment.number));

  const payment = {
    id: newId(),
    number,
    debtId: debt.id,
    partyType: debt.partyType,
    partyId: debt.partyId,
    partyName: debt.partyName,
    debtNumber: debt.number,
    amount: value,
    remainingAfter: after.remaining,
    method: 'cash',
    note: clean(note),
    at: now,
    dateKey: dk,
    userId: user.id,
    userName: user.name,
    createdAt: now
  };

  const updatedDebt = {
    ...debt,
    paidAmount: Number(debt.paidAmount || 0) + value,
    remaining: after.remaining,
    status: after.status,
    updatedAt: now
  };

  const action = debt.partyType === 'customer' ? 'Terima piutang' : 'Bayar utang';
  const log = audit.buildLog({
    action,
    target: debt.id,
    before: { remaining: remainingBefore, status: debt.status },
    after: { remaining: after.remaining, status: after.status },
    note: `${debt.number}: ${clean(note) || 'Cicilan'}`
  });

  await db.runTransaction(['debts', 'debtPayments', 'auditLog'], 'readwrite', (tx) => {
    tx.objectStore('debts').put(updatedDebt);
    tx.objectStore('debtPayments').put(payment);
    tx.objectStore('auditLog').put(log);
  });

  return { debt: updatedDebt, payment };
}
