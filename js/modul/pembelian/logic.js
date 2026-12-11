// Logika murni barang masuk: nomor, total baris, dan harga modal rata-rata.

export function nextPurchaseNumber(dateKey, existingNumbers = [], prefix = 'BM') {
  const pattern = new RegExp(`^${prefix}-${dateKey}-(\\d+)$`);
  let max = 0;
  for (const number of existingNumbers) {
    const match = pattern.exec(String(number ?? ''));
    if (match) max = Math.max(max, parseInt(match[1], 10));
  }
  return `${prefix}-${dateKey}-${String(max + 1).padStart(4, '0')}`;
}

export function computePurchaseTotals(lines = []) {
  let total = 0;
  let totalBase = 0;
  const computed = lines.map((line) => {
    const qty = Math.max(0, Math.round(Number(line.qty) || 0));
    const contains = Math.max(1, Math.round(Number(line.contains ?? line.tier?.contains) || 1));
    const unitBuyPrice = Math.max(0, Math.round(Number(line.unitBuyPrice) || 0));
    const lineTotal = qty * unitBuyPrice;
    total += lineTotal;
    totalBase += qty * contains;
    return { ...line, qty, contains, unitBuyPrice, lineTotal };
  });
  return { total, totalBase, lines: computed };
}

export function averageBaseBuyPrice({ oldStock = 0, oldBaseBuyPrice = 0, incomingBaseQty = 0, incomingTotal = 0 } = {}) {
  const stock = Math.max(0, Math.round(Number(oldStock) || 0));
  const incoming = Math.max(0, Math.round(Number(incomingBaseQty) || 0));
  const denominator = stock + incoming;
  if (denominator <= 0) return 0;
  const oldValue = Math.max(0, Number(oldBaseBuyPrice) || 0) * stock;
  const incomingValue = Math.max(0, Number(incomingTotal) || 0);
  return Math.round((oldValue + incomingValue) / denominator);
}
