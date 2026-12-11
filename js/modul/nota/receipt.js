// Pembuat pratinjau nota thermal 58 mm dan laporan shift.

import { el, openDialog, toast } from '../../core/ui.js';
import { rupiah, formatDateTime, formatDate } from '../../core/format.js';
import { paymentLabel } from '../kasir/logic.js';
import { getPrinterSettings, receiptToEscPos, sendToBridge } from '../../core/rawbt.js';

function rule() {
  return el('hr', { class: 'nota-rule' });
}

function line(label, value, className = '') {
  const node = el('div', { class: `nota-line${className ? ` ${className}` : ''}` });
  node.appendChild(el('span', { text: label }));
  node.appendChild(el('span', { text: value }));
  return node;
}

function center(text, className = '') {
  return el('div', { class: `nota-center${className ? ` ${className}` : ''}`, text });
}

export function buildSaleReceipt({ sale, items, settings, copy = false }) {
  const root = el('div', { class: 'nota' });

  if (copy) root.appendChild(center('SALINAN', 'nota-copy'));
  if (sale.status === 'void') root.appendChild(center('VOID', 'nota-void'));

  root.appendChild(center(settings?.storeName || 'TokoKu', 'nota-title'));
  if (settings?.receipt?.showAddress && settings.address) {
    root.appendChild(center(settings.address));
  }
  if (settings?.phone) root.appendChild(center(settings.phone));
  root.appendChild(rule());

  root.appendChild(line('No', sale.number));
  root.appendChild(line('Tanggal', formatDateTime(sale.at)));
  root.appendChild(line('Kasir', sale.cashierName || '-'));
  if (sale.customerName) root.appendChild(line('Pelanggan', sale.customerName));
  root.appendChild(rule());

  for (const item of items) {
    root.appendChild(el('div', { class: 'nota-item-name', text: item.productName }));
    root.appendChild(line(
      `${item.qty} ${item.unitName} x ${rupiah(item.unitPrice)}`,
      rupiah(item.lineTotal)
    ));
    if (item.discountAmount > 0) {
      root.appendChild(line('  Diskon', `-${rupiah(item.discountAmount)}`));
    }
  }

  root.appendChild(rule());
  if (sale.lineDiscount > 0) root.appendChild(line('Diskon item', `-${rupiah(sale.lineDiscount)}`));
  if (sale.noteDiscount > 0) root.appendChild(line('Diskon nota', `-${rupiah(sale.noteDiscount)}`));
  root.appendChild(line('TOTAL', rupiah(sale.total), 'nota-total'));

  const payment = sale.payment || {};
  const cashShown = payment.method === 'cash' ? payment.cashTendered : payment.cashPaid;
  if (cashShown > 0) {
    const cashLabel = payment.method === 'debt' ? 'Tunai' : paymentLabel(payment.method);
    root.appendChild(line(cashLabel, rupiah(cashShown)));
  }
  if (payment.nonCashPaid > 0) root.appendChild(line('QRIS/Transfer', rupiah(payment.nonCashPaid)));
  if (payment.debtAmount > 0) root.appendChild(line('Sisa utang', rupiah(payment.debtAmount)));
  if (payment.changeDue > 0) root.appendChild(line('Kembalian', rupiah(payment.changeDue)));
  if (sale.dueDate && payment.debtAmount > 0) root.appendChild(line('Jatuh tempo', formatDate(sale.dueDate)));

  if (sale.status === 'void') {
    root.appendChild(rule());
    root.appendChild(center('NOTA DIBATALKAN'));
    if (sale.voidReason) root.appendChild(center(sale.voidReason));
  }

  root.appendChild(rule());
  if (settings?.receipt?.footer) root.appendChild(center(settings.receipt.footer));
  root.appendChild(el('div', { class: 'nota-bottom-space' }));
  return root;
}

export function buildShiftReceipt({ shift, settings }) {
  const root = el('div', { class: 'nota' });
  root.appendChild(center(settings?.storeName || 'TokoKu', 'nota-title'));
  root.appendChild(center('LAPORAN TUTUP KASIR'));
  root.appendChild(rule());
  root.appendChild(line('Tanggal', formatDate(shift.at)));
  root.appendChild(line('Kasir', shift.cashierName || '-'));
  root.appendChild(rule());
  root.appendChild(line('Modal awal', rupiah(shift.openingCash)));
  root.appendChild(line(`Tunai penjualan (${shift.salesCount})`, rupiah(shift.cashSales ?? shift.cashIn ?? 0)));
  if (shift.cashCustomerDebt > 0) root.appendChild(line('Terima piutang', rupiah(shift.cashCustomerDebt)));
  if (shift.cashEmoney > 0) root.appendChild(line('E-money tunai', rupiah(shift.cashEmoney)));
  if (shift.cashPurchases > 0) root.appendChild(line('Bayar pembelian', `-${rupiah(shift.cashPurchases)}`));
  if (shift.cashSupplierDebt > 0) root.appendChild(line('Bayar hutang supplier', `-${rupiah(shift.cashSupplierDebt)}`));
  root.appendChild(line('Total sistem', rupiah(shift.systemCash)));
  root.appendChild(line('Uang fisik', rupiah(shift.physicalCash)));
  const differenceLabel = shift.difference < 0 ? 'Kurang' : shift.difference > 0 ? 'Lebih' : 'Sesuai';
  root.appendChild(line(
    differenceLabel,
    rupiah(Math.abs(shift.difference)),
    'nota-total'
  ));
  root.appendChild(rule());
  root.appendChild(line('Total penjualan', rupiah(shift.totalSales)));
  if (shift.note) {
    root.appendChild(rule());
    root.appendChild(el('div', { class: 'nota-center', text: shift.note }));
  }
  root.appendChild(rule());
  root.appendChild(center('Laporan tersimpan'));
  root.appendChild(el('div', { class: 'nota-bottom-space' }));
  return root;
}

function receiptDialog({ title, node, settings }) {
  const wrap = el('div', { class: 'receipt-preview' });
  wrap.appendChild(node);

  const printer = getPrinterSettings(settings || {});
  const printBrowser = () => {
    setTimeout(() => window.print(), 60);
    return false;
  };

  const actions = [{ label: 'Tutup', kind: 'secondary' }];

  if (printer.mode === 'bridge') {
    actions.push({
      label: 'Cetak browser',
      kind: 'secondary',
      onClick: printBrowser
    });
    actions.push({
      label: 'Cetak Bluetooth',
      kind: 'primary',
      onClick: async ({ button }) => {
        button.disabled = true;
        button.textContent = 'Mengirim…';
        try {
          const bytes = receiptToEscPos(node, { columns: printer.columns });
          const result = await sendToBridge(bytes, printer);
          toast(`Nota terkirim (${result.bytesSent} byte)`, 'success');
          return true;
        } catch (error) {
          toast(error.message, 'danger');
          button.disabled = false;
          button.textContent = 'Cetak Bluetooth';
          return false;
        }
      }
    });
  } else {
    actions.push({
      label: 'Cetak',
      kind: 'primary',
      onClick: printBrowser
    });
  }

  openDialog({ title, content: wrap, actions });
}

export function openSaleReceipt({ sale, items, settings, copy = false }) {
  const node = buildSaleReceipt({ sale, items, settings, copy });
  receiptDialog({
    title: copy ? `Salinan nota ${sale.number}` : `Nota ${sale.number}`,
    node,
    settings
  });
}

// Nota gabungan: satu struk untuk penjualan barang dan transaksi e-money.
// Data tetap dua transaksi terpisah; ini hanya tampilan cetak.
export function buildCombinedReceipt({ sale, items, emoney, settings, copy = false }) {
  const root = el('div', { class: 'nota' });
  const saleVoid = sale.status === 'void';
  const emoneyVoid = emoney.status === 'void' || emoney.status === 'failed';

  if (copy) root.appendChild(center('SALINAN', 'nota-copy'));
  if (saleVoid || emoneyVoid) root.appendChild(center('VOID', 'nota-void'));

  root.appendChild(center(settings?.storeName || 'TokoKu', 'nota-title'));
  root.appendChild(center('NOTA GABUNGAN'));
  if (settings?.receipt?.showAddress && settings.address) {
    root.appendChild(center(settings.address));
  }
  if (settings?.phone) root.appendChild(center(settings.phone));
  root.appendChild(rule());

  root.appendChild(line('No belanja', sale.number));
  root.appendChild(line('No e-money', emoney.number));
  root.appendChild(line('Tanggal', formatDateTime(sale.at)));
  root.appendChild(line('Kasir', sale.cashierName || '-'));
  if (sale.customerName) root.appendChild(line('Pelanggan', sale.customerName));
  root.appendChild(rule());

  root.appendChild(center('BELANJA'));
  for (const item of items) {
    root.appendChild(el('div', { class: 'nota-item-name', text: item.productName }));
    root.appendChild(line(
      `${item.qty} ${item.unitName} x ${rupiah(item.unitPrice)}`,
      rupiah(item.lineTotal)
    ));
    if (item.discountAmount > 0) {
      root.appendChild(line('  Diskon', `-${rupiah(item.discountAmount)}`));
    }
  }
  if (sale.lineDiscount > 0) root.appendChild(line('Diskon item', `-${rupiah(sale.lineDiscount)}`));
  if (sale.noteDiscount > 0) root.appendChild(line('Diskon nota', `-${rupiah(sale.noteDiscount)}`));
  root.appendChild(line('Subtotal belanja', rupiah(sale.total)));

  root.appendChild(rule());
  root.appendChild(center('E-MONEY'));
  root.appendChild(line('Layanan', emoney.serviceName || '-'));
  if (emoney.customerRef) root.appendChild(line('Nomor/ID', emoney.customerRef));
  if (emoney.nominal > 0) root.appendChild(line('Nominal', rupiah(emoney.nominal)));
  if (emoney.adminFee > 0) root.appendChild(line('Biaya admin', rupiah(emoney.adminFee)));
  root.appendChild(line('Subtotal e-money', rupiah(emoney.total)));

  root.appendChild(rule());
  const grandTotal = (saleVoid ? 0 : Number(sale.total || 0))
    + (emoneyVoid ? 0 : Number(emoney.total || 0));
  root.appendChild(line('TOTAL GABUNGAN', rupiah(grandTotal), 'nota-total'));

  if (sale.payment?.method && !saleVoid) {
    root.appendChild(line('Bayar belanja', paymentLabel(sale.payment.method)));
  }
  if (emoney.payment?.method && !emoneyVoid) {
    root.appendChild(line('Bayar e-money', paymentLabel(emoney.payment.method)));
  }

  if (saleVoid) {
    root.appendChild(rule());
    root.appendChild(center('BELANJA DIBATALKAN'));
    if (sale.voidReason) root.appendChild(center(sale.voidReason));
  }
  if (emoneyVoid) {
    root.appendChild(rule());
    root.appendChild(center('E-MONEY DIBATALKAN'));
    const note = emoney.voidReason || emoney.failedNote;
    if (note) root.appendChild(center(note));
  }

  root.appendChild(rule());
  if (settings?.receipt?.footer) root.appendChild(center(settings.receipt.footer));
  root.appendChild(el('div', { class: 'nota-bottom-space' }));
  return root;
}

export function openCombinedReceipt({ sale, items, emoney, settings, copy = false }) {
  const node = buildCombinedReceipt({ sale, items, emoney, settings, copy });
  receiptDialog({
    title: copy ? 'Salinan nota gabungan' : 'Nota gabungan',
    node,
    settings
  });
}

export function openShiftReceipt({ shift, settings }) {
  const node = buildShiftReceipt({ shift, settings });
  receiptDialog({
    title: `Laporan kasir ${formatDate(shift.at)}`,
    node,
    settings
  });
}


export function buildPurchaseReceipt({ purchase, items, settings, copy = false }) {
  const root = el('div', { class: 'nota' });
  if (copy) root.appendChild(center('SALINAN', 'nota-copy'));
  if (purchase.status === 'void') root.appendChild(center('VOID', 'nota-void'));

  root.appendChild(center(settings?.storeName || 'TokoKu', 'nota-title'));
  root.appendChild(center('NOTA BARANG MASUK'));
  if (settings?.receipt?.showAddress && settings.address) root.appendChild(center(settings.address));
  if (settings?.phone) root.appendChild(center(settings.phone));
  root.appendChild(rule());

  root.appendChild(line('No', purchase.number));
  root.appendChild(line('Tanggal', formatDateTime(purchase.at)));
  root.appendChild(line('Supplier', purchase.supplierName || '-'));
  if (purchase.createdByName) root.appendChild(line('Dicatat', purchase.createdByName));
  root.appendChild(rule());

  for (const item of items) {
    root.appendChild(el('div', { class: 'nota-item-name', text: item.productName }));
    root.appendChild(line(
      `${item.qty} ${item.unitName} x ${rupiah(item.unitBuyPrice)}`,
      rupiah(item.lineTotal)
    ));
  }

  root.appendChild(rule());
  root.appendChild(line('TOTAL', rupiah(purchase.total), 'nota-total'));
  const payment = purchase.payment || {};
  if (payment.method === 'debt') {
    root.appendChild(line('Belum dibayar', rupiah(payment.debtAmount)));
    if (payment.dueDate) root.appendChild(line('Jatuh tempo', formatDate(payment.dueDate)));
  } else {
    root.appendChild(line('Tunai', rupiah(payment.cashPaid)));
  }

  if (purchase.status === 'void') {
    root.appendChild(rule());
    root.appendChild(center('NOTA DIBATALKAN'));
    if (purchase.voidReason) root.appendChild(center(purchase.voidReason));
  }

  root.appendChild(rule());
  if (purchase.note) root.appendChild(center(purchase.note));
  if (settings?.receipt?.footer) root.appendChild(center(settings.receipt.footer));
  root.appendChild(el('div', { class: 'nota-bottom-space' }));
  return root;
}

export function buildDebtPaymentReceipt({ payment, debt, settings, copy = false }) {
  const root = el('div', { class: 'nota' });
  if (copy) root.appendChild(center('SALINAN', 'nota-copy'));
  root.appendChild(center(settings?.storeName || 'TokoKu', 'nota-title'));
  root.appendChild(center(payment.partyType === 'customer' ? 'BUKTI BAYAR PIUTANG' : 'BUKTI BAYAR HUTANG'));
  root.appendChild(rule());
  root.appendChild(line('No', payment.number));
  root.appendChild(line('Tanggal', formatDateTime(payment.at)));
  root.appendChild(line(
    payment.partyType === 'customer' ? 'Pelanggan' : 'Supplier',
    payment.partyName || '-'
  ));
  root.appendChild(line('Nota', payment.debtNumber || debt?.number || '-'));
  if (payment.userName) root.appendChild(line('Kasir', payment.userName));
  root.appendChild(rule());
  root.appendChild(line('Jumlah bayar', rupiah(payment.amount), 'nota-total'));
  const remaining = payment.remainingAfter ?? debt?.remaining;
  if (remaining !== undefined && remaining !== null) {
    root.appendChild(line(payment.partyType === 'customer' ? 'Sisa piutang' : 'Sisa hutang', rupiah(remaining)));
  }
  if (payment.note) root.appendChild(line('Catatan', payment.note));
  root.appendChild(rule());
  if (settings?.receipt?.footer) root.appendChild(center(settings.receipt.footer));
  root.appendChild(el('div', { class: 'nota-bottom-space' }));
  return root;
}


export function openPurchaseReceipt({ purchase, items, settings, copy = false }) {
  const node = buildPurchaseReceipt({ purchase, items, settings, copy });
  receiptDialog({
    title: copy ? `Salinan barang masuk ${purchase.number}` : `Barang masuk ${purchase.number}`,
    node,
    settings
  });
}

export function openDebtPaymentReceipt({ payment, debt, settings, copy = false }) {
  const node = buildDebtPaymentReceipt({ payment, debt, settings, copy });
  receiptDialog({
    title: copy ? `Salinan bukti ${payment.number}` : `Bukti bayar ${payment.number}`,
    node,
    settings
  });
}

export function buildEmoneyReceipt({ transaction, settings, copy = false }) {
  const root = el('div', { class: 'nota' });
  if (copy) root.appendChild(center('SALINAN', 'nota-copy'));
  if (transaction.status === 'void') root.appendChild(center('VOID', 'nota-void'));
  if (transaction.status === 'failed') root.appendChild(center('GAGAL', 'nota-void'));

  root.appendChild(center(settings?.storeName || 'TokoKu', 'nota-title'));
  root.appendChild(center('STRUK E-MONEY'));
  if (settings?.receipt?.showAddress && settings.address) root.appendChild(center(settings.address));
  if (settings?.phone) root.appendChild(center(settings.phone));
  root.appendChild(rule());

  root.appendChild(line('No', transaction.number));
  root.appendChild(line('Tanggal', formatDateTime(transaction.at)));
  root.appendChild(line('Kasir', transaction.userName || '-'));
  root.appendChild(line('Kategori', transaction.categoryName || '-'));
  root.appendChild(line('Layanan', transaction.serviceName || '-'));
  root.appendChild(line('Mitra', transaction.partnerName || '-'));
  root.appendChild(line('Nomor/ID', transaction.customerRef || '-'));
  if (transaction.customerName) root.appendChild(line('Pelanggan', transaction.customerName));
  root.appendChild(rule());

  if (transaction.nominal > 0) root.appendChild(line('Nominal', rupiah(transaction.nominal)));
  if (transaction.adminFee > 0) root.appendChild(line('Biaya admin', rupiah(transaction.adminFee)));
  root.appendChild(line('TOTAL', rupiah(transaction.total), 'nota-total'));

  const payment = transaction.payment || {};
  if (transaction.status === 'success') {
    if (payment.method === 'debt') {
      root.appendChild(line('Belum dibayar', rupiah(transaction.total)));
      if (payment.dueDate) root.appendChild(line('Jatuh tempo', formatDate(payment.dueDate)));
    } else {
      root.appendChild(line('Tunai', rupiah(transaction.total)));
    }
  }

  if (transaction.status === 'failed' || transaction.status === 'void') {
    const label = transaction.status === 'failed' ? 'TRANSAKSI GAGAL' : 'TRANSAKSI DIBATALKAN';
    root.appendChild(rule());
    root.appendChild(center(label));
    const note = transaction.failedNote || transaction.voidReason;
    if (note) root.appendChild(center(note));
  }

  root.appendChild(rule());
  if (transaction.note) root.appendChild(center(transaction.note));
  if (settings?.receipt?.footer) root.appendChild(center(settings.receipt.footer));
  root.appendChild(el('div', { class: 'nota-bottom-space' }));
  return root;
}

export function openEmoneyReceipt({ transaction, settings, copy = false }) {
  const node = buildEmoneyReceipt({ transaction, settings, copy });
  receiptDialog({
    title: copy ? `Salinan e-money ${transaction.number}` : `Struk e-money ${transaction.number}`,
    node,
    settings
  });
}
