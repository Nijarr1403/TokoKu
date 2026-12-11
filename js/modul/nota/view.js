// Tampilan modul Nota: riwayat penjualan, cetak ulang, void, dan shift.

import * as service from './service.js';
import { openSaleReceipt, openShiftReceipt } from './receipt.js';
import { store } from '../../core/store.js';
import { el, clear, toast, openDialog, confirmDialog, emptyState, icon } from '../../core/ui.js';
import { rupiah, formatDateTime, formatDate } from '../../core/format.js';
import { paymentLabel } from '../kasir/logic.js';

let activeToken = 0;
let searchTimer = null;

function errorBox() {
  const node = el('div', { class: 'field error', hidden: true, role: 'alert' });
  return {
    node,
    show(message) {
      node.textContent = message;
      node.hidden = false;
    },
    hide() {
      node.hidden = true;
    }
  };
}

function loadingCard(text = 'Memuat…') {
  return el('div', { class: 'card text-muted', text });
}

export async function render(container) {
  const token = ++activeToken;
  clear(container);
  container.appendChild(loadingCard('Memuat nota…'));

  try {
    clear(container);
    const state = { mode: 'sales', search: '', dateKey: '', status: 'all' };
    const page = el('div', { class: 'page' });

    const head = el('div', { class: 'page-head' });
    const headText = el('div', { class: 'page-head-text' });
    headText.appendChild(el('h1', { text: 'Nota' }));
    headText.appendChild(el('p', { text: 'Riwayat penjualan, cetak ulang, void, dan laporan tutup kasir.' }));
    head.appendChild(headText);

    const modeRow = el('div', { class: 'btn-row' });
    const salesMode = el('button', { type: 'button', class: 'chip-button selected', text: 'Penjualan', 'aria-pressed': 'true' });
    const shiftMode = el('button', { type: 'button', class: 'chip-button', text: 'Tutup kasir', 'aria-pressed': 'false' });
    modeRow.append(salesMode, shiftMode);
    head.appendChild(modeRow);
    page.appendChild(head);

    const toolbar = el('div', { class: 'card toolbar' });
    const searchInput = el('input', {
      class: 'input',
      type: 'search',
      placeholder: 'Cari nomor, pelanggan, atau kasir',
      'aria-label': 'Cari nota'
    });
    const dateInput = el('input', { class: 'input', type: 'date', 'aria-label': 'Tanggal nota' });
    const statusSelect = el('select', { class: 'select', 'aria-label': 'Status nota' });
    statusSelect.append(
      el('option', { value: 'all', text: 'Semua status' }),
      el('option', { value: 'paid', text: 'Lunas' }),
      el('option', { value: 'void', text: 'Void' })
    );
    const toolbarRow = el('div', { class: 'toolbar-row' });
    toolbarRow.append(searchInput, dateInput, statusSelect);
    toolbar.appendChild(toolbarRow);
    page.appendChild(toolbar);

    const listHost = el('div');
    page.appendChild(listHost);
    container.appendChild(page);

    let listToken = 0;

    function setMode(mode) {
      state.mode = mode;
      salesMode.classList.toggle('selected', mode === 'sales');
      shiftMode.classList.toggle('selected', mode === 'shifts');
      salesMode.setAttribute('aria-pressed', mode === 'sales' ? 'true' : 'false');
      shiftMode.setAttribute('aria-pressed', mode === 'shifts' ? 'true' : 'false');
      toolbar.hidden = mode === 'shifts';
      dateInput.hidden = mode === 'shifts';
      statusSelect.hidden = mode === 'shifts';
      searchInput.hidden = mode === 'shifts';
      loadList();
    }

    async function loadList() {
      const current = ++listToken;
      clear(listHost);
      listHost.appendChild(loadingCard());
      try {
        if (state.mode === 'shifts') {
          const shifts = await service.listShifts();
          if (current !== listToken || token !== activeToken) return;
          clear(listHost);
          listHost.appendChild(renderShifts(shifts));
        } else {
          const sales = await service.listSales(state);
          if (current !== listToken || token !== activeToken) return;
          clear(listHost);
          listHost.appendChild(renderSales(sales));
        }
      } catch (error) {
        if (current !== listToken || token !== activeToken) return;
        clear(listHost);
        const card = el('div', { class: 'card' });
        card.appendChild(el('h2', { text: 'Gagal memuat data' }));
        card.appendChild(el('p', { class: 'text-muted', text: error.message }));
        const retry = el('button', { type: 'button', class: 'btn btn-secondary', text: 'Coba lagi' });
        retry.addEventListener('click', loadList);
        card.appendChild(retry);
        listHost.appendChild(card);
      }
    }

    function renderSales(sales) {
      const card = el('div', { class: 'card' });
      const headRow = el('div', { class: 'card-head' });
      const text = el('div', { class: 'card-head-text' });
      text.appendChild(el('h2', { text: 'Nota penjualan' }));
      text.appendChild(el('p', { text: `${sales.length} nota ditampilkan.` }));
      headRow.appendChild(text);
      card.appendChild(headRow);

      if (sales.length === 0) {
        card.appendChild(emptyState({
          title: 'Belum ada nota',
          message: 'Nota penjualan akan muncul di sini setelah transaksi pertama.',
          iconName: 'nota'
        }));
        return card;
      }

      const wrap = el('div', { class: 'table-wrap' });
      const table = el('table', { class: 'table' });
      const thead = el('thead');
      const tr = el('tr');
      for (const label of ['Nomor', 'Waktu', 'Pelanggan', 'Total', 'Pembayaran', 'Status', 'Aksi']) {
        tr.appendChild(el('th', { text: label }));
      }
      thead.appendChild(tr);
      const tbody = el('tbody');
      for (const sale of sales) {
        const row = el('tr');
        row.appendChild(el('td', { class: 'mono', text: sale.number }));
        row.appendChild(el('td', { text: formatDateTime(sale.at) }));
        row.appendChild(el('td', { text: sale.customerName || '-' }));
        row.appendChild(el('td', { class: 'num', text: rupiah(sale.total) }));
        row.appendChild(el('td', { text: paymentLabel(sale.payment?.method) }));
        const statusCell = el('td');
        statusCell.appendChild(el('span', {
          class: `chip ${sale.status === 'void' ? 'chip-danger' : 'chip-success'}`,
          text: sale.status === 'void' ? 'Void' : 'Lunas'
        }));
        row.appendChild(statusCell);

        const actionCell = el('td', { class: 'col-actions' });
        const actions = el('div', { class: 'btn-row btn-row-end' });

        const viewButton = el('button', { type: 'button', class: 'btn btn-secondary btn-sm', text: 'Lihat' });
        viewButton.addEventListener('click', () => showReceipt(sale.id, false));
        actions.appendChild(viewButton);

        const printButton = el('button', { type: 'button', class: 'btn btn-secondary btn-sm', text: 'Cetak' });
        printButton.addEventListener('click', () => showReceipt(sale.id, true));
        actions.appendChild(printButton);

        if (sale.status !== 'void' && store.state.user?.role === 'admin') {
          const voidButton = el('button', { type: 'button', class: 'btn btn-danger btn-sm', text: 'Void' });
          voidButton.addEventListener('click', () => openVoidDialog(sale, loadList));
          actions.appendChild(voidButton);
        }

        actionCell.appendChild(actions);
        row.appendChild(actionCell);
        tbody.appendChild(row);
      }
      table.append(thead, tbody);
      wrap.appendChild(table);
      card.appendChild(wrap);
      return card;
    }

    async function showReceipt(id, copy) {
      try {
        const details = await service.getSaleDetails(id);
        openSaleReceipt({
          sale: details.sale,
          items: details.items,
          settings: store.state.settings,
          copy
        });
      } catch (error) {
        toast(error.message, 'danger');
      }
    }

    function renderShifts(shifts) {
      const card = el('div', { class: 'card' });
      const headRow = el('div', { class: 'card-head' });
      const text = el('div', { class: 'card-head-text' });
      text.appendChild(el('h2', { text: 'Laporan tutup kasir' }));
      text.appendChild(el('p', { text: `${shifts.length} laporan tersimpan.` }));
      headRow.appendChild(text);
      card.appendChild(headRow);

      if (shifts.length === 0) {
        card.appendChild(emptyState({
          title: 'Belum ada laporan kasir',
          message: 'Tutup kasir dari halaman Kasir untuk membuat laporan harian.',
          iconName: 'laporan'
        }));
        return card;
      }

      const wrap = el('div', { class: 'table-wrap' });
      const table = el('table', { class: 'table' });
      const thead = el('thead');
      const tr = el('tr');
      for (const label of ['Tanggal', 'Kasir', 'Penjualan', 'Sistem', 'Fisik', 'Selisih', 'Aksi']) {
        tr.appendChild(el('th', { text: label }));
      }
      thead.appendChild(tr);
      const tbody = el('tbody');
      for (const shift of shifts) {
        const row = el('tr');
        row.appendChild(el('td', { text: formatDate(shift.at) }));
        row.appendChild(el('td', { text: shift.cashierName || '-' }));
        row.appendChild(el('td', { class: 'num', text: `${shift.salesCount} · ${rupiah(shift.totalSales)}` }));
        row.appendChild(el('td', { class: 'num', text: rupiah(shift.systemCash) }));
        row.appendChild(el('td', { class: 'num', text: rupiah(shift.physicalCash) }));
        row.appendChild(el('td', {
          class: `num ${shift.difference < 0 ? 'text-danger' : ''}`,
          text: `${shift.difference < 0 ? '−' : ''}${rupiah(Math.abs(shift.difference))}`
        }));
        const actionCell = el('td', { class: 'col-actions' });
        const printButton = el('button', { type: 'button', class: 'btn btn-secondary btn-sm' });
        printButton.innerHTML = `${icon('nota', 16)}<span>Cetak</span>`;
        printButton.addEventListener('click', () => {
          openShiftReceipt({ shift, settings: store.state.settings });
        });
        actionCell.appendChild(printButton);
        row.appendChild(actionCell);
        tbody.appendChild(row);
      }
      table.append(thead, tbody);
      wrap.appendChild(table);
      card.appendChild(wrap);
      return card;
    }

    salesMode.addEventListener('click', () => setMode('sales'));
    shiftMode.addEventListener('click', () => setMode('shifts'));

    searchInput.addEventListener('input', () => {
      state.search = searchInput.value;
      if (searchTimer) clearTimeout(searchTimer);
      searchTimer = setTimeout(loadList, 150);
    });
    dateInput.addEventListener('change', () => {
      state.dateKey = dateInput.value ? dateInput.value.replace(/-/g, '') : '';
      loadList();
    });
    statusSelect.addEventListener('change', () => {
      state.status = statusSelect.value;
      loadList();
    });

    loadList();
  } catch (error) {
    if (token !== activeToken) return;
    clear(container);
    const card = el('div', { class: 'card' });
    card.appendChild(el('h2', { text: 'Nota gagal dimuat' }));
    card.appendChild(el('p', { class: 'text-muted', text: error.message }));
    container.appendChild(card);
  }
}

function openVoidDialog(sale, onDone) {
  const reason = el('textarea', {
    class: 'textarea',
    maxlength: '200',
    placeholder: 'Contoh: salah input barang'
  });
  const errors = errorBox();
  const content = el('div', { class: 'form-grid' });
  content.append(
    el('p', {
      class: 'inline-note danger span-2',
      text: `Void ${sale.number} akan mengembalikan stok dan membatalkan utang terkait. Tindakan ini tidak bisa dibatalkan.`
    }),
    el('div', { class: 'field span-2' }, [el('label', { for: 'void-reason', text: 'Alasan void' }), reason]),
    errors.node
  );
  reason.id = 'void-reason';

  openDialog({
    title: 'Void nota',
    content,
    actions: [
      { label: 'Batal', kind: 'secondary' },
      {
        label: 'Void nota',
        kind: 'danger-solid',
        onClick: async ({ button }) => {
          errors.hide();
          button.disabled = true;
          try {
            const ok = await confirmDialog({
              title: 'Konfirmasi void',
              message: `Void ${sale.number} (${rupiah(sale.total)}): stok dikembalikan dan utang terkait dibatalkan. Lanjutkan?`,
              confirmText: 'Ya, void',
              danger: true
            });
            if (!ok) return false;
            await service.voidSale(sale.id, reason.value);
            toast('Nota dibatalkan', 'success');
            if (typeof onDone === 'function') onDone();
            return true;
          } catch (error) {
            errors.show(error.message);
            return false;
          } finally {
            button.disabled = false;
          }
        }
      }
    ]
  });
}

export function unmount() {
  activeToken += 1;
  if (searchTimer) {
    clearTimeout(searchTimer);
    searchTimer = null;
  }
}
