// Logika murni kasir: diskon, total keranjang, pembayaran, dan nomor nota.
// Tanpa DOM/IndexedDB agar mudah diuji.

export function clampDiscount(base, type = 'nominal', value = 0) {
  const amount = Math.max(0, Number(base) || 0);
  const raw = String(type) === 'percent'
    ? (amount * (Number(value) || 0)) / 100
    : Number(value) || 0;
  return Math.min(amount, Math.max(0, Math.round(raw)));
}

export function computeLine({ qty = 0, unitPrice = 0, discountType = 'nominal', discountValue = 0 } = {}) {
  const quantity = Math.max(0, Math.round(Number(qty) || 0));
  const price = Math.max(0, Math.round(Number(unitPrice) || 0));
  const base = quantity * price;
  const discount = clampDiscount(base, discountType, discountValue);
  return { qty: quantity, unitPrice: price, base, discount, total: base - discount };
}

export function computeCartTotals(lines = [], noteDiscount = { type: 'nominal', value: 0 }) {
  let subtotal = 0;
  let lineDiscount = 0;
  const computedLines = lines.map((line) => {
    const computed = computeLine(line);
    subtotal += computed.base;
    lineDiscount += computed.discount;
    return { ...line, ...computed };
  });
  const afterLines = subtotal - lineDiscount;
  const noteAmount = clampDiscount(afterLines, noteDiscount?.type, noteDiscount?.value);
  return {
    subtotal,
    lineDiscount,
    noteDiscount: noteAmount,
    total: Math.max(0, afterLines - noteAmount),
    lines: computedLines
  };
}

export function validatePayment({
  total = 0,
  method = 'cash',
  cashTendered = 0,
  debtAmount = 0,
  customerId = null
} = {}) {
  const saleTotal = Math.max(0, Math.round(Number(total) || 0));

  if (method === 'cash') {
    const tendered = Math.max(0, Math.round(Number(cashTendered) || 0));
    if (tendered < saleTotal) {
      return { ok: false, message: 'Uang tunai kurang dari total.' };
    }
    return {
      ok: true,
      method,
      cashTendered: tendered,
      cashPaid: saleTotal,
      nonCashPaid: 0,
      debtAmount: 0,
      changeDue: tendered - saleTotal
    };
  }

  if (method === 'transfer') {
    return {
      ok: true,
      method,
      cashTendered: 0,
      cashPaid: 0,
      nonCashPaid: saleTotal,
      debtAmount: 0,
      changeDue: 0
    };
  }

  if (method === 'debt') {
    const debt = Math.max(0, Math.round(Number(debtAmount) || 0));
    const cash = Math.max(0, Math.round(Number(cashTendered) || 0));
    if (debt > saleTotal) {
      return { ok: false, message: 'Utang tidak boleh melebihi total nota.' };
    }
    if (cash > saleTotal) {
      return { ok: false, message: 'Uang tunai melebihi total nota. Kurangi nominalnya.' };
    }
    if (cash + debt !== saleTotal) {
      return { ok: false, message: 'Tunai + utang harus sama dengan total nota.' };
    }
    if (debt > 0 && !customerId) {
      return { ok: false, message: 'Pilih pelanggan untuk transaksi utang.' };
    }
    return {
      ok: true,
      method,
      cashTendered: cash,
      cashPaid: cash,
      nonCashPaid: 0,
      debtAmount: debt,
      changeDue: 0
    };
  }

  return { ok: false, message: 'Metode pembayaran tidak dikenal.' };
}

export function nextSaleNumber(dateKey, existingNumbers = [], prefix = 'TK') {
  const pattern = new RegExp(`^${prefix}-${dateKey}-(\\d+)$`);
  let max = 0;
  for (const number of existingNumbers) {
    const match = pattern.exec(String(number ?? ''));
    if (match) max = Math.max(max, parseInt(match[1], 10));
  }
  return `${prefix}-${dateKey}-${String(max + 1).padStart(4, '0')}`;
}

export function parseSaleNumber(number) {
  const match = /^(TK)-(\d{8})-(\d{4,})$/.exec(String(number ?? ''));
  if (!match) return null;
  return { prefix: match[1], dateKey: match[2], sequence: parseInt(match[3], 10) };
}

export function paymentLabel(method) {
  if (method === 'cash') return 'Tunai';
  if (method === 'transfer') return 'QRIS/Transfer';
  if (method === 'debt') return 'Utang';
  return method || '-';
}
