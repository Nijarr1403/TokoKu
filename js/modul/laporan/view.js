// Tampilan Laporan: ringkasan, tabel penjualan, stok, utang, dan e-money.

import * as service from './service.js';
import { buildReportCsv, dateKeyToInput, inputToDateKey, monthLabel } from './logic.js';
import { el, clear, toast } from '../../core/ui.js';
import { rupiah, formatDate } from '../../core/format.js';

let activeToken = 0;

function keyLabel(key) {
  const iso = `${key.slice(0, 4)}-${key.slice(4, 6)}-${key.slice(6, 8)}T00:00:00+07:00`;
  return formatDate(iso);
}

function metricCard(label, value, note) {
  const card = el('div', { class: 'card metric-card' });
  card.append(
    el('span', { class: 'metric-label', text: label }),
    el('strong', { class: 'metric-value', text: value }),
    el('span', { class: 'metric-note', text: note })
  );
  return card;
}

function table(headers, rows, numericColumns = []) {
  const wrap = el('div', { class: 'table-wrap' });
  const tableNode = el('table', { class: 'table' });
  const thead = el('thead');
  const headRow = el('tr');
  headers.forEach((label, index) => {
    headRow.appendChild(el('th', {
      class: numericColumns.includes(index) ? 'num' : '',
      text: label
    }));
  });
  thead.appendChild(headRow);
  tableNode.appendChild(thead);

  const tbody = el('tbody');
  for (const row of rows) {
    const tr = el('tr');
    row.forEach((cell, index) => {
      const td = el('td', { class: numericColumns.includes(index) ? 'num' : '' });
      if (cell && typeof cell === 'object' && cell.nodeType) td.appendChild(cell);
      else td.textContent = String(cell ?? '');
      tr.appendChild(td);
    });
    tbody.appendChild(tr);
  }
  tableNode.appendChild(tbody);
  wrap.appendChild(tableNode);
  return wrap;
}

function section(title, description, content) {
  const card = el('div', { class: 'card report-section' });
  const head = el('div', { class: 'card-head' });
  const text = el('div', { class: 'card-head-text' });
  text.appendChild(el('h2', { text: title }));
  if (description) text.appendChild(el('p', { text: description }));
  head.appendChild(text);
  card.appendChild(head);
  card.appendChild(content);
  return card;
}

function emptyTable(message) {
  return el('p', { class: 'text-muted', text: message });
}

function downloadText(text, filename) {
  const blob = new Blob([text], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = el('a', { href: url, download: filename });
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function buildPage(container, report) {
  const page = el('div', { class: 'page report-page' });
  const head = el('div', { class: 'page-head' });
  const headText = el('div', { class: 'page-head-text' });
  headText.appendChild(el('h1', { text: 'Laporan' }));
  headText.appendChild(el('p', {
    text: `Periode ${keyLabel(report.range.from)} – ${keyLabel(report.range.to)} · dibuat ${formatDate(report.generatedAt)}`
  }));
  head.appendChild(headText);

  const headActions = el('div', { class: 'btn-row' });
  const exportButton = el('button', { type: 'button', class: 'btn btn-secondary', text: 'Ekspor CSV' });
  headActions.appendChild(exportButton);
  head.appendChild(headActions);
  page.appendChild(head);

  const filterCard = el('div', { class: 'card report-filter' });
  const filterRow = el('div', { class: 'toolbar-row' });
  const fromInput = el('input', { class: 'input', type: 'date', 'aria-label': 'Tanggal awal laporan' });
  const toInput = el('input', { class: 'input', type: 'date', 'aria-label': 'Tanggal akhir laporan' });
  fromInput.value = dateKeyToInput(report.range.from);
  toInput.value = dateKeyToInput(report.range.to);
  const apply = el('button', { type: 'button', class: 'btn btn-primary', text: 'Terapkan' });
  const preset = el('button', { type: 'button', class: 'btn btn-secondary', text: 'Bulan ini' });
  filterRow.append(
    el('label', { class: 'report-date-field' }, [el('span', { text: 'Dari' }), fromInput]),
    el('label', { class: 'report-date-field' }, [el('span', { text: 'Sampai' }), toInput]),
    apply,
    preset
  );
  filterCard.appendChild(filterRow);
  filterCard.appendChild(el('p', { class: 'hint', text: 'Rentang maksimal 366 hari. Data hanya mencakup nota lunas dan e-money berhasil.' }));
  page.appendChild(filterCard);

  const errors = el('div', { class: 'field error', hidden: true, role: 'alert' });
  page.appendChild(errors);

  function applyRange() {
    const from = inputToDateKey(fromInput.value);
    const to = inputToDateKey(toInput.value);
    if (!from || !to) {
      errors.textContent = 'Isi tanggal awal dan akhir.';
      errors.hidden = false;
      return;
    }
    if (from > to) {
      errors.textContent = 'Tanggal awal tidak boleh setelah tanggal akhir.';
      errors.hidden = false;
      return;
    }
    render(container, { from, to });
  }

  apply.addEventListener('click', applyRange);
  preset.addEventListener('click', () => render(container));
  exportButton.addEventListener('click', () => {
    const csv = buildReportCsv(report);
    downloadText(csv, `laporan-${report.range.from}-${report.range.to}.csv`);
    toast('Laporan diekspor sebagai CSV', 'success');
  });

  const metrics = el('div', { class: 'metric-grid' });
  metrics.append(
    metricCard('Omset penjualan', rupiah(report.summary.salesTotal), `${report.summary.salesCount} transaksi · rata-rata ${rupiah(report.summary.averageSale)}`),
    metricCard('Laba penjualan', rupiah(report.summary.salesProfit), 'Omzet dikurangi harga beli snapshot'),
    metricCard('Laba e-money', rupiah(report.summary.emoneyProfit), `${report.summary.emoneyCount} transaksi · nilai ${rupiah(report.summary.emoneyTotal)}`),
    metricCard('Total laba', rupiah(report.summary.totalProfit), 'Penjualan + e-money')
  );
  page.appendChild(metrics);

  const activeDays = report.daily.filter((row) => row.salesCount > 0 || row.emoneyCount > 0);
  page.appendChild(section(
    'Penjualan harian',
    'Hanya hari yang memiliki transaksi pada periode ini.',
    activeDays.length === 0
      ? emptyTable('Tidak ada penjualan atau e-money pada periode ini.')
      : table(
        ['Tanggal', 'Transaksi', 'Omset', 'Laba Jual', 'E-money', 'Laba E-money', 'Total Laba'],
        activeDays.map((row) => [
          keyLabel(row.dateKey),
          row.salesCount,
          rupiah(row.salesTotal),
          rupiah(row.salesProfit),
          row.emoneyCount,
          rupiah(row.emoneyTotal),
          rupiah(row.totalProfit)
        ]),
        [1, 2, 3, 4, 5, 6]
      )
  ));

  page.appendChild(section(
    'Rekap bulanan',
    'Akumulasi per bulan dalam periode laporan.',
    report.monthly.length === 0
      ? emptyTable('Belum ada data bulanan.')
      : table(
        ['Bulan', 'Transaksi', 'Omset', 'Laba Jual', 'E-money', 'Laba E-money', 'Total Laba'],
        report.monthly.map((row) => [
          monthLabel(row.monthKey),
          row.salesCount,
          rupiah(row.salesTotal),
          rupiah(row.salesProfit),
          row.emoneyCount,
          rupiah(row.emoneyTotal),
          rupiah(row.totalProfit)
        ]),
        [1, 2, 3, 4, 5, 6]
      )
  ));

  page.appendChild(section(
    'Barang terlaris',
    'Diurutkan berdasarkan omzet barang pada periode ini.',
    report.topProducts.length === 0
      ? emptyTable('Belum ada barang terjual.')
      : table(
        ['Peringkat', 'Barang', 'Qty Dasar', 'Omzet'],
        report.topProducts.map((row, index) => [
          index + 1,
          row.productName,
          row.qtyBase,
          rupiah(row.revenue)
        ]),
        [0, 2, 3]
      )
  ));

  page.appendChild(section(
    'Stok menipis',
    'Stok aktif yang sudah menyentuh atau melewati batas minimum.',
    report.lowStock.length === 0
      ? emptyTable('Semua stok di atas batas minimum.')
      : table(
        ['Barang', 'Kode', 'Stok', 'Minimum', 'Satuan'],
        report.lowStock.map((row) => [row.name, row.code || '-', row.stock, row.minStock, row.baseUnitName]),
        [2, 3]
      )
  ));

  page.appendChild(section(
    'Utang dan piutang',
    'Utang terbuka saat laporan dibuat, termasuk yang sudah lewat jatuh tempo.',
    report.debts.length === 0
      ? emptyTable('Tidak ada utang terbuka.')
      : table(
        ['Jenis', 'Kontak', 'Nomor', 'Sisa', 'Jatuh Tempo', 'Status'],
        report.debts.map((row) => [
          row.partyType === 'supplier' ? 'Hutang supplier' : 'Piutang pelanggan',
          row.partyName || '-',
          row.number || '-',
          rupiah(row.remaining),
          row.dueDate ? formatDate(row.dueDate) : '-',
          el('span', {
            class: `chip ${row.isOverdue ? 'chip-danger' : 'chip-neutral'}`,
            text: row.isOverdue ? 'Lewat jatuh tempo' : 'Terbuka'
          })
        ]),
        [3]
      )
  ));

  const emoneyGrid = el('div', { class: 'report-grid' });
  emoneyGrid.append(
    section(
      'E-money per mitra',
      'Transaksi berhasil pada periode ini.',
      report.emoneyByPartner.length === 0
        ? emptyTable('Belum ada transaksi e-money.')
        : table(
          ['Mitra', 'Transaksi', 'Total', 'Laba'],
          report.emoneyByPartner.map((row) => [row.name, row.count, rupiah(row.total), rupiah(row.profit)]),
          [1, 2, 3]
        )
    ),
    section(
      'E-money per kategori',
      'Transaksi berhasil pada periode ini.',
      report.emoneyByCategory.length === 0
        ? emptyTable('Belum ada transaksi e-money.')
        : table(
          ['Kategori', 'Transaksi', 'Total', 'Laba'],
          report.emoneyByCategory.map((row) => [row.name, row.count, rupiah(row.total), rupiah(row.profit)]),
          [1, 2, 3]
        )
    )
  );
  page.appendChild(emoneyGrid);

  return page;
}

export async function render(container, params = {}) {
  const token = ++activeToken;
  clear(container);
  container.appendChild(el('div', { class: 'card text-muted', text: 'Memuat laporan…' }));

  try {
    const report = await service.getReport(params);
    if (token !== activeToken) return;
    clear(container);
    container.appendChild(buildPage(container, report));
  } catch (error) {
    if (token !== activeToken) return;
    clear(container);
    const card = el('div', { class: 'card' });
    card.appendChild(el('h2', { text: 'Laporan gagal dimuat' }));
    card.appendChild(el('p', { class: 'text-muted', text: error.message }));
    const reset = el('button', { type: 'button', class: 'btn btn-secondary', text: 'Kembali ke bulan ini' });
    reset.addEventListener('click', () => render(container));
    card.appendChild(reset);
    container.appendChild(card);
  }
}

export function unmount() {
  activeToken += 1;
}
