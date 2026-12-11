// Logika murni e-money: nomor transaksi, total bayar, dan laba.

export function nextEmoneyNumber(dateKey, existingNumbers = [], prefix = 'EM') {
  const pattern = new RegExp(`^${prefix}-${dateKey}-(\\d+)$`);
  let max = 0;
  for (const number of existingNumbers) {
    const match = pattern.exec(String(number ?? ''));
    if (match) max = Math.max(max, parseInt(match[1], 10));
  }
  return `${prefix}-${dateKey}-${String(max + 1).padStart(4, '0')}`;
}

export function computeEmoneyTotals({ nominal = 0, adminFee = 0, basePrice = 0 } = {}) {
  const price = Math.max(0, Math.round(Number(nominal) || 0));
  const fee = Math.max(0, Math.round(Number(adminFee) || 0));
  const modal = Math.max(0, Math.round(Number(basePrice) || 0));
  const total = price + fee;
  return {
    nominal: price,
    adminFee: fee,
    basePrice: modal,
    total,
    profit: total - modal
  };
}

export function partnerBalanceAfter(balance, amount) {
  return Math.round(Number(balance) || 0) + Math.round(Number(amount) || 0);
}

export function paymentLabel(method) {
  return method === 'debt' ? 'Utang' : 'Tunai';
}
