// Logika murni Laporan: validasi periode, label bulan, dan ekspor CSV.

import { dateKey } from '../../core/format.js';

export function normalizeDateKey(value) {
  const digits = String(value ?? '').replace(/[^\d]/g, '');
  if (digits.length !== 8) throw new Error('Tanggal laporan tidak valid.');
  const date = new Date(`${digits.slice(0, 4)}-${digits.slice(4, 6)}-${digits.slice(6, 8)}T12:00:00+07:00`);
  if (Number.isNaN(date.getTime()) || dateKey(date) !== digits) {
    throw new Error('Tanggal laporan tidak valid.');
  }
  return digits;
}

export function normalizeRange(from, to, today = dateKey()) {
  const end = to ? normalizeDateKey(to) : today;
  const start = from ? normalizeDateKey(from) : `${end.slice(0, 6)}01`;
  if (start > end) throw new Error('Tanggal awal tidak boleh setelah tanggal akhir.');
  const days = Math.round(
    (new Date(`${end.slice(0, 4)}-${end.slice(4, 6)}-${end.slice(6, 8)}T12:00:00+07:00`)
      - new Date(`${start.slice(0, 4)}-${start.slice(4, 6)}-${start.slice(6, 8)}T12:00:00+07:00`))
    / 86400000
  ) + 1;
  if (days > 366) throw new Error('Rentang laporan maksimal 366 hari.');
  return { from: start, to: end, days };
}

export function dateKeyToInput(key) {
  return key ? `${key.slice(0, 4)}-${key.slice(4, 6)}-${key.slice(6, 8)}` : '';
}

export function inputToDateKey(value) {
  return String(value ?? '').replace(/[^\d]/g, '');
}

export function monthKeyOf(key) {
  return String(key ?? '').slice(0, 6);
}

export function monthLabel(monthKey) {
  const key = String(monthKey ?? '');
  if (key.length !== 6) return key;
  const date = new Date(`${key.slice(0, 4)}-${key.slice(4, 6)}-01T12:00:00+07:00`);
  return new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    month: 'long',
    year: 'numeric'
  }).format(date);
}

export function csvCell(value) {
  const text = String(value ?? '');
  if (/[",\n\r]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

function csvRows(rows) {
  return rows.map((row) => row.map(csvCell).join(',')).join('\r\n');
}

export function buildReportCsv(report) {
  const lines = [];
  const add = (...cells) => lines.push(cells);
  add('Laporan TokoKu');
  add('Periode', dateKeyToInput(report.range.from), dateKeyToInput(report.range.to));
  add('');
  add('Ringkasan');
  add('Jumlah penjualan', report.summary.salesCount);
  add('Omset penjualan', report.summary.salesTotal);
  add('Laba penjualan', report.summary.salesProfit);
  add('Transaksi e-money', report.summary.emoneyCount);
  add('Nilai e-money', report.summary.emoneyTotal);
  add('Laba e-money', report.summary.emoneyProfit);
  add('Total laba', report.summary.totalProfit);
  add('');
  add('Penjualan Harian');
  add('Tanggal', 'Transaksi', 'Omset', 'Laba Penjualan', 'Transaksi E-money', 'Nilai E-money', 'Laba E-money', 'Total Laba');
  for (const row of report.daily) {
    add(row.dateKey, row.salesCount, row.salesTotal, row.salesProfit, row.emoneyCount, row.emoneyTotal, row.emoneyProfit, row.totalProfit);
  }
  add('');
  add('Rekap Bulanan');
  add('Bulan', 'Transaksi', 'Omset', 'Laba Penjualan', 'Transaksi E-money', 'Nilai E-money', 'Laba E-money', 'Total Laba');
  for (const row of report.monthly) {
    add(monthLabel(row.monthKey), row.salesCount, row.salesTotal, row.salesProfit, row.emoneyCount, row.emoneyTotal, row.emoneyProfit, row.totalProfit);
  }
  add('');
  add('Barang Terlaris');
  add('Peringkat', 'Barang', 'Qty Dasar', 'Omzet');
  report.topProducts.forEach((row, index) => {
    add(index + 1, row.productName, row.qtyBase, row.revenue);
  });
  add('');
  add('Stok Menipis');
  add('Barang', 'Kode', 'Stok', 'Minimum', 'Satuan');
  for (const row of report.lowStock) {
    add(row.name, row.code, row.stock, row.minStock, row.baseUnitName);
  }
  add('');
  add('Utang Piutang');
  add('Jenis', 'Kontak', 'Nomor', 'Sisa', 'Jatuh Tempo', 'Status');
  for (const row of report.debts) {
    add(row.partyType === 'supplier' ? 'Hutang supplier' : 'Piutang pelanggan', row.partyName, row.number, row.remaining, row.dueDate || '-', row.isOverdue ? 'Lewat jatuh tempo' : 'Terbuka');
  }
  add('');
  add('E-money per Mitra');
  add('Mitra', 'Transaksi', 'Total', 'Modal', 'Laba');
  for (const row of report.emoneyByPartner) {
    add(row.name, row.count, row.total, row.basePrice, row.profit);
  }
  add('');
  add('E-money per Kategori');
  add('Kategori', 'Transaksi', 'Total', 'Modal', 'Laba');
  for (const row of report.emoneyByCategory) {
    add(row.name, row.count, row.total, row.basePrice, row.profit);
  }
  return `\uFEFF${csvRows(lines)}`;
}
