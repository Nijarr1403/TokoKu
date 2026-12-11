// Logika murni utang: nomor bukti bayar dan status jatuh tempo.

export function nextDebtPaymentNumber(dateKey, existingNumbers = [], prefix = 'BY') {
  const pattern = new RegExp(`^${prefix}-${dateKey}-(\\d+)$`);
  let max = 0;
  for (const number of existingNumbers) {
    const match = pattern.exec(String(number ?? ''));
    if (match) max = Math.max(max, parseInt(match[1], 10));
  }
  return `${prefix}-${dateKey}-${String(max + 1).padStart(4, '0')}`;
}

export function dueKey(dueDate) {
  const text = String(dueDate ?? '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return '';
  return text.replace(/-/g, '');
}

export function isOverdue(dueDate, todayKey) {
  const key = dueKey(dueDate);
  return Boolean(key && todayKey && key < String(todayKey));
}

export function debtStatusAfter(remaining, amount) {
  const left = Math.max(0, Math.round(Number(remaining) || 0) - Math.max(0, Math.round(Number(amount) || 0)));
  return { remaining: left, status: left === 0 ? 'paid' : 'open' };
}
