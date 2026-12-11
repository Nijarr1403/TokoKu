// Tampilan Dashboard: ringkasan hari ini, grafik 7 hari, dan daftar perhatian.

import * as service from './service.js';
import { el, clear, emptyState, icon } from '../../core/ui.js';
import { rupiah, formatDate } from '../../core/format.js';

let activeToken = 0;

function metricCard(label, value, note, iconName) {
  const card = el('div', { class: 'card metric-card' });
  const top = el('div', { class: 'metric-top' });
  top.appendChild(el('span', { class: 'metric-label', text: label }));
  top.appendChild(el('span', { class: 'metric-icon', html: icon(iconName, 20) }));
  card.append(
    top,
    el('strong', { class: 'metric-value', text: value }),
    el('span', { class: 'metric-note', text: note })
  );
  return card;
}

function compactRupiah(value) {
  const amount = Math.round(Number(value) || 0);
  if (amount >= 1000000) return `${(amount / 1000000).toFixed(1).replace('.', ',')}jt`;
  if (amount >= 1000) return `${Math.round(amount / 1000)}rb`;
  return String(amount);
}

function svgNode(tag, attrs = {}) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
  return node;
}

function buildChart(rows) {
  const width = 680;
  const height = 240;
  const padding = { top: 28, right: 18, bottom: 44, left: 18 };
  const chartWidth = width - padding.left - padding.right;
  const chartHeight = height - padding.top - padding.bottom;
  const max = Math.max(1, ...rows.map((row) => row.total));
  const slot = chartWidth / Math.max(1, rows.length);
  const barWidth = Math.min(54, slot * 0.56);

  const svg = svgNode('svg', {
    viewBox: `0 0 ${width} ${height}`,
    role: 'img',
    'aria-label': 'Grafik penjualan tujuh hari terakhir'
  });
  svg.classList.add('dashboard-chart');

  for (let line = 0; line <= 2; line += 1) {
    const y = padding.top + (chartHeight / 2) * line;
    svg.appendChild(svgNode('line', {
      x1: padding.left,
      x2: width - padding.right,
      y1: y,
      y2: y,
      class: 'chart-grid'
    }));
  }

  rows.forEach((row, index) => {
    const x = padding.left + slot * index + (slot - barWidth) / 2;
    const barHeight = Math.max(row.total > 0 ? 4 : 0, (row.total / max) * (chartHeight - 18));
    const y = padding.top + chartHeight - barHeight;
    const bar = svgNode('rect', {
      x,
      y,
      width: barWidth,
      height: barHeight,
      rx: 5,
      class: row.total > 0 ? 'chart-bar' : 'chart-bar empty'
    });
    bar.appendChild(svgNode('title', {})).textContent = `${row.label}: ${rupiah(row.total)} dari ${row.count} transaksi`;
    svg.appendChild(bar);

    if (row.total > 0) {
      const value = svgNode('text', {
        x: x + barWidth / 2,
        y: y - 8,
        'text-anchor': 'middle',
        class: 'chart-value'
      });
      value.textContent = compactRupiah(row.total);
      svg.appendChild(value);
    }

    const label = svgNode('text', {
      x: x + barWidth / 2,
      y: height - 18,
      'text-anchor': 'middle',
      class: 'chart-label'
    });
    label.textContent = row.label;
    svg.appendChild(label);
  });

  return svg;
}

function attentionRow({ title, sub, value, kind }) {
  const row = el('div', { class: 'attention-row' });
  const text = el('div', { class: 'attention-text' });
  text.append(
    el('strong', { text: title }),
    el('span', { text: sub })
  );
  row.append(text, el('span', { class: `chip chip-${kind}`, text: value }));
  return row;
}

function attentionGroup(title, rows, emptyMessage) {
  const group = el('div', { class: 'attention-group' });
  group.appendChild(el('h3', { text: title }));
  if (rows.length === 0) {
    group.appendChild(el('p', { class: 'text-muted', text: emptyMessage }));
  } else {
    const list = el('div', { class: 'attention-list' });
    for (const row of rows) list.appendChild(row);
    group.appendChild(list);
  }
  return group;
}

function buildBody(data, onRefresh) {
  const page = el('div', { class: 'page dashboard-page' });
  const head = el('div', { class: 'page-head' });
  const headText = el('div', { class: 'page-head-text' });
  headText.appendChild(el('h1', { text: 'Dashboard' }));
  headText.appendChild(el('p', { text: `Ringkasan toko · ${formatDate(new Date().toISOString())}` }));
  head.appendChild(headText);

  const actions = el('div', { class: 'btn-row' });
  const refresh = el('button', { type: 'button', class: 'btn btn-secondary', text: 'Muat ulang' });
  actions.appendChild(refresh);
  head.appendChild(actions);
  page.appendChild(head);

  const metrics = el('div', { class: 'metric-grid' });
  metrics.append(
    metricCard('Omset hari ini', rupiah(data.sales.total), `${data.sales.count} transaksi penjualan`, 'kasir'),
    metricCard('Laba kotor', rupiah(data.totalProfit), `Penjualan ${rupiah(data.sales.profit)} · E-money ${rupiah(data.emoney.profit)}`, 'laporan'),
    metricCard('Transaksi', String(data.totalTransactions), `${data.sales.count} penjualan · ${data.emoney.count} e-money`, 'nota'),
    metricCard('Stok menipis', String(data.lowStock.length), `${data.overdueDebts.length} utang jatuh tempo`, 'stok')
  );
  page.appendChild(metrics);

  const grid = el('div', { class: 'dashboard-grid' });
  const chartCard = el('div', { class: 'card dashboard-chart-card' });
  const chartHead = el('div', { class: 'card-head' });
  const chartText = el('div', { class: 'card-head-text' });
  chartText.appendChild(el('h2', { text: 'Penjualan 7 hari terakhir' }));
  chartText.appendChild(el('p', { text: 'Nilai nota lunas per hari, termasuk hari ini.' }));
  chartHead.appendChild(chartText);
  chartCard.appendChild(chartHead);
  chartCard.appendChild(buildChart(data.weekly));
  if (data.weekly.every((row) => row.total === 0)) {
    chartCard.appendChild(el('p', { class: 'text-muted', text: 'Belum ada penjualan lunas pada tujuh hari terakhir.' }));
  }
  grid.appendChild(chartCard);

  const side = el('div', { class: 'dashboard-side' });

  const partnerCard = el('div', { class: 'card' });
  const partnerHead = el('div', { class: 'card-head' });
  const partnerText = el('div', { class: 'card-head-text' });
  partnerText.appendChild(el('h2', { text: 'Saldo mitra e-money' }));
  partnerText.appendChild(el('p', { text: 'Saldo modal yang tersedia saat ini.' }));
  partnerHead.appendChild(partnerText);
  partnerCard.appendChild(partnerHead);
  if (data.partnerBalances.length === 0) {
    partnerCard.appendChild(el('p', { class: 'text-muted', text: 'Belum ada mitra aktif.' }));
  } else {
    const list = el('div', { class: 'partner-balance-list' });
    for (const partner of data.partnerBalances) {
      const row = el('div', { class: 'partner-balance-row' });
      row.append(
        el('span', { text: partner.name }),
        el('strong', { class: partner.balance < 0 ? 'text-danger' : '', text: rupiah(partner.balance) })
      );
      list.appendChild(row);
    }
    partnerCard.appendChild(list);
  }
  side.appendChild(partnerCard);

  const attentionCard = el('div', { class: 'card' });
  const attentionHead = el('div', { class: 'card-head' });
  const attentionText = el('div', { class: 'card-head-text' });
  attentionText.appendChild(el('h2', { text: 'Perlu perhatian' }));
  attentionText.appendChild(el('p', { text: 'Stok menipis dan utang yang sudah lewat jatuh tempo.' }));
  attentionHead.appendChild(attentionText);
  attentionCard.appendChild(attentionHead);

  const stockRows = data.lowStock.slice(0, 5).map((product) => attentionRow({
    title: product.name,
    sub: `${product.code || 'Tanpa kode'} · sisa ${product.stock} ${product.baseUnitName} · min ${product.minStock}`,
    value: 'Stok menipis',
    kind: 'warning'
  }));
  const debtRows = data.overdueDebts.slice(0, 5).map((debt) => attentionRow({
    title: debt.partyName || 'Kontak',
    sub: `${debt.number} · jatuh tempo ${formatDate(debt.dueDate)}`,
    value: rupiah(debt.remaining),
    kind: 'danger'
  }));
  attentionCard.append(
    attentionGroup('Stok menipis', stockRows, 'Semua stok di atas batas minimum.'),
    attentionGroup('Utang jatuh tempo', debtRows, 'Tidak ada utang yang lewat jatuh tempo.')
  );
  side.appendChild(attentionCard);
  grid.appendChild(side);
  page.appendChild(grid);

  refresh.addEventListener('click', onRefresh);
  return page;
}

export async function render(container) {
  const token = ++activeToken;
  clear(container);
  container.appendChild(el('div', { class: 'card text-muted', text: 'Memuat dashboard…' }));

  try {
    const data = await service.getDashboard();
    if (token !== activeToken) return;
    clear(container);
    if (data.lowStock.length === 0 && data.sales.count === 0 && data.overdueDebts.length === 0) {
      const page = buildBody(data, () => render(container));
      const body = page.querySelector('.dashboard-grid');
      const empty = el('div', { class: 'card span-2' });
      empty.appendChild(emptyState({
        title: 'Toko masih sepi',
        message: 'Transaksi dan stok akan tampil di sini setelah mulai dipakai.',
        iconName: 'dashboard'
      }));
      body.prepend(empty);
      container.appendChild(page);
      return;
    }
    container.appendChild(buildBody(data, () => render(container)));
  } catch (error) {
    if (token !== activeToken) return;
    clear(container);
    const card = el('div', { class: 'card' });
    card.appendChild(el('h2', { text: 'Dashboard gagal dimuat' }));
    card.appendChild(el('p', { class: 'text-muted', text: error.message }));
    const retry = el('button', { type: 'button', class: 'btn btn-secondary', text: 'Coba lagi' });
    retry.addEventListener('click', () => render(container));
    card.appendChild(retry);
    container.appendChild(card);
  }
}

export function unmount() {
  activeToken += 1;
}
