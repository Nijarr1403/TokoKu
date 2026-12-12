// Tampilan utang & piutang. Semua akses data lewat service.js.

import * as service from './service.js';
import { openDebtPaymentReceipt } from '../nota/receipt.js';
import { store } from '../../core/store.js';
import { noteField } from '../../core/note.js';
import { el, clear, toast, openDialog, emptyState, icon, bindThousands } from '../../core/ui.js';
import { rupiah, parseRupiah, formatDate, formatDateTime, formatThousands } from '../../core/format.js';

const TYPE_LABEL = {
  customer: 'Pelanggan',
  supplier: 'Supplier'
};

let activeToken = 0;
let searchTimer = null;

function isAdmin() {
  return store.state.user?.role === 'admin';
}

function field(labelText, control, { span2 = false, hint = '' } = {}) {
  const wrapper = el('div', { class: `field${span2 ? ' span-2' : ''}` });
  if (!control.id) control.id = `utang-${Math.random().toString(36).slice(2, 8)}`;
  wrapper.appendChild(el('label', { for: control.id, text: labelText }));
  wrapper.appendChild(control);
  if (hint) wrapper.appendChild(el('div', { class: 'hint', text: hint }));
  return wrapper;
}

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

function loadingCard(text = 'Memuat utang…') {
  return el('div', { class: 'card text-muted', text });
}

function statusChip(status) {
  if (status === 'paid') return el('span', { class: 'chip chip-success', text: 'Lunas' });
  if (status === 'void') return el('span', { class: 'chip chip-neutral', text: 'Void' });
  return el('span', { class: 'chip chip-warning', text: 'Terbuka' });
}

function filterParams(filter) {
  if (filter === 'overdue') return { status: 'open', overdueOnly: true };
  if (filter === 'paid') return { status: 'paid' };
  if (filter === 'void') return { status: 'void' };
  if (filter === 'all') return { status: 'all' };
  return { status: 'open' };
}

export async function render(container) {
  const token = ++activeToken;
  clear(container);
  container.appendChild(loadingCard());

  try {
    clear(container);
    const state = { type: 'customer', filter: 'open', search: '' };
    const page = el('div', { class: 'page' });

    const head = el('div', { class: 'page-head' });
    const headText = el('div', { class: 'page-head-text' });
    headText.appendChild(el('h1', { text: 'Utang & piutang' }));
    headText.appendChild(el('p', {
      text: 'Pantau piutang pelanggan, hutang supplier, jatuh tempo, dan cicilan pembayaran.'
    }));
    head.appendChild(headText);

    const typeRow = el('div', { class: 'btn-row' });
    const customerMode = el('button', { type: 'button', class: 'chip-button selected', text: 'Piutang pelanggan', 'aria-pressed': 'true' });
    const supplierMode = el('button', { type: 'button', class: 'chip-button', text: 'Hutang supplier', 'aria-pressed': 'false' });
    typeRow.append(customerMode, supplierMode);
    if (!isAdmin()) supplierMode.hidden = true;
    head.appendChild(typeRow);
    page.appendChild(head);

    const toolbar = el('div', { class: 'card toolbar' });
    const searchInput = el('input', {
      class: 'input',
      type: 'search',
      placeholder: 'Cari nama atau nomor nota',
      'aria-label': 'Cari utang'
    });
    const filterSelect = el('select', { class: 'select', 'aria-label': 'Filter utang' });
    filterSelect.append(
      el('option', { value: 'open', text: 'Terbuka' }),
      el('option', { value: 'overdue', text: 'Lewat jatuh tempo' }),
      el('option', { value: 'paid', text: 'Lunas' }),
      el('option', { value: 'all', text: 'Semua status' }),
      el('option', { value: 'void', text: 'Void' })
    );
    const toolbarRow = el('div', { class: 'toolbar-row' });
    toolbarRow.append(
      el('div', { class: 'toolbar-search', html: icon('search', 18) }),
      searchInput,
      filterSelect
    );
    toolbar.appendChild(toolbarRow);
    page.appendChild(toolbar);

    const summaryHost = el('div', { class: 'debt-stats' });
    const listHost = el('div');
    page.append(summaryHost, listHost);
    container.appendChild(page);

    function setType(type) {
      state.type = type;
      customerMode.classList.toggle('selected', type === 'customer');
      supplierMode.classList.toggle('selected', type === 'supplier');
      customerMode.setAttribute('aria-pressed', type === 'customer' ? 'true' : 'false');
      supplierMode.setAttribute('aria-pressed', type === 'supplier' ? 'true' : 'false');
      refreshList();
    }

    let listToken = 0;

    async function refreshList() {
      const current = ++listToken;
      clear(listHost);
      listHost.appendChild(loadingCard());
      try {
        const params = { partyType: state.type, search: state.search, ...filterParams(state.filter) };
        const [rows, openRows] = await Promise.all([
          service.listDebts(params),
          service.listDebts({ partyType: state.type, status: 'open' })
        ]);
        if (current !== listToken || token !== activeToken) return;
        clear(listHost);
        summaryHost.replaceChildren(makeSummary(openRows));
        listHost.appendChild(renderList(rows));
      } catch (error) {
        if (current !== listToken || token !== activeToken) return;
        clear(listHost);
        summaryHost.replaceChildren();
        const card = el('div', { class: 'card' });
        card.appendChild(el('h2', { text: 'Utang gagal dimuat' }));
        card.appendChild(el('p', { class: 'text-muted', text: error.message }));
        const retry = el('button', { type: 'button', class: 'btn btn-secondary', text: 'Coba lagi' });
        retry.addEventListener('click', refreshList);
        card.appendChild(retry);
        listHost.appendChild(card);
      }
    }

    function makeSummary(openRows) {
      const total = openRows.reduce((sum, debt) => sum + Number(debt.remaining || 0), 0);
      const overdue = openRows.filter((debt) => debt.isOverdue).length;
      return el('div', { class: 'card debt-summary' }, [
        el('div', { class: 'debt-stat' }, [
          el('span', { text: 'Utang terbuka' }),
          el('strong', { text: rupiah(total) })
        ]),
        el('div', { class: 'debt-stat' }, [
          el('span', { text: 'Jumlah nota' }),
          el('strong', { text: String(openRows.length) })
        ]),
        el('div', { class: 'debt-stat' }, [
          el('span', { text: 'Lewat jatuh tempo' }),
          el('strong', { class: overdue ? 'text-danger' : '', text: String(overdue) })
        ])
      ]);
    }

    function renderList(rows) {
      const card = el('div', { class: 'card' });
      const headRow = el('div', { class: 'card-head' });
      const text = el('div', { class: 'card-head-text' });
      text.appendChild(el('h2', { text: `${TYPE_LABEL[state.type]}` }));
      text.appendChild(el('p', { text: `${rows.length} catatan ditampilkan.` }));
      headRow.appendChild(text);
      card.appendChild(headRow);

      if (rows.length === 0) {
        card.appendChild(emptyState({
          title: 'Tidak ada utang',
          message: state.type === 'customer'
            ? 'Piutang muncul otomatis dari nota penjualan dengan pembayaran utang.'
            : 'Hutang supplier muncul otomatis dari barang masuk yang belum dibayar.',
          iconName: 'utang'
        }));
        return card;
      }

      const wrap = el('div', { class: 'table-wrap' });
      const table = el('table', { class: 'table' });
      const thead = el('thead');
      const tr = el('tr');
      for (const label of ['Nama', 'Nota', 'Total', 'Dibayar', 'Sisa', 'Jatuh tempo', 'Status', 'Aksi']) {
        tr.appendChild(el('th', { text: label }));
      }
      thead.appendChild(tr);
      const tbody = el('tbody');

      for (const debt of rows) {
        const row = el('tr');
        const nameCell = el('td');
        nameCell.appendChild(el('div', { class: 'product-name', text: debt.partyName || '-' }));
        nameCell.appendChild(el('div', { class: 'product-sub', text: TYPE_LABEL[debt.partyType] }));
        row.appendChild(nameCell);
        row.appendChild(el('td', { class: 'mono', text: debt.number }));
        row.appendChild(el('td', { class: 'num', text: rupiah(debt.amount) }));
        row.appendChild(el('td', { class: 'num', text: rupiah(debt.paidAmount) }));
        row.appendChild(el('td', { class: 'num', text: rupiah(debt.remaining) }));
        const dueCell = el('td');
        if (debt.dueDate) {
          dueCell.appendChild(el('div', { text: formatDate(debt.dueDate) }));
          if (debt.isOverdue) dueCell.appendChild(el('span', { class: 'chip chip-danger', text: 'Lewat' }));
        } else {
          dueCell.textContent = '-';
        }
        row.appendChild(dueCell);
        const statusCell = el('td');
        statusCell.appendChild(statusChip(debt.status));
        row.appendChild(statusCell);

        const actionCell = el('td', { class: 'col-actions' });
        const actions = el('div', { class: 'btn-row btn-row-end' });
        const detailButton = el('button', { type: 'button', class: 'btn btn-secondary btn-sm', text: 'Detail' });
        detailButton.addEventListener('click', () => openDebtDetail(debt.id, refreshList));
        actions.appendChild(detailButton);
        if (debt.status === 'open') {
          const payButton = el('button', { type: 'button', class: 'btn btn-primary btn-sm', text: 'Bayar' });
          payButton.addEventListener('click', () => openPayDialog(debt.id, refreshList));
          actions.appendChild(payButton);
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

    customerMode.addEventListener('click', () => setType('customer'));
    supplierMode.addEventListener('click', () => setType('supplier'));
    searchInput.addEventListener('input', () => {
      state.search = searchInput.value;
      if (searchTimer) clearTimeout(searchTimer);
      searchTimer = setTimeout(refreshList, 150);
    });
    filterSelect.addEventListener('change', () => {
      state.filter = filterSelect.value;
      refreshList();
    });

    refreshList();
  } catch (error) {
    if (token !== activeToken) return;
    clear(container);
    const card = el('div', { class: 'card' });
    card.appendChild(el('h2', { text: 'Halaman gagal dimuat' }));
    card.appendChild(el('p', { class: 'text-muted', text: error.message }));
    container.appendChild(card);
  }
}

async function openDebtDetail(id, onChanged) {
  let debt;
  try {
    debt = await service.getDebt(id);
  } catch (error) {
    toast(error.message, 'danger');
    return;
  }

  const content = el('div', { class: 'detail-stack' });
  const meta = el('div', { class: 'detail-meta' });
  meta.append(
    detailItem('Nama', debt.partyName || '-'),
    detailItem('Jenis', TYPE_LABEL[debt.partyType]),
    detailItem('Nota', debt.number),
    detailItem('Total utang', rupiah(debt.amount)),
    detailItem('Sudah dibayar', rupiah(debt.paidAmount)),
    detailItem('Sisa', rupiah(debt.remaining)),
    detailItem('Jatuh tempo', debt.dueDate ? formatDate(debt.dueDate) : '-'),
    detailItem('Status', debt.status === 'paid' ? 'Lunas' : debt.status === 'void' ? 'Void' : 'Terbuka')
  );
  content.appendChild(meta);
  if (debt.isOverdue) {
    content.appendChild(el('div', { class: 'inline-note danger', text: 'Utang ini sudah lewat jatuh tempo.' }));
  }

  content.appendChild(el('h3', { text: 'Riwayat pembayaran' }));
  if (!debt.payments || debt.payments.length === 0) {
    content.appendChild(el('p', { class: 'text-muted', text: 'Belum ada pembayaran cicilan.' }));
  } else {
    const wrap = el('div', { class: 'table-wrap' });
    const table = el('table', { class: 'table' });
    const thead = el('thead');
    const tr = el('tr');
    for (const label of ['Nomor', 'Waktu', 'Jumlah', 'Kasir', 'Aksi']) tr.appendChild(el('th', { text: label }));
    thead.appendChild(tr);
    const tbody = el('tbody');
    for (const payment of debt.payments) {
      const row = el('tr');
      row.appendChild(el('td', { class: 'mono', text: payment.number }));
      row.appendChild(el('td', { text: formatDateTime(payment.at) }));
      row.appendChild(el('td', { class: 'num', text: rupiah(payment.amount) }));
      row.appendChild(el('td', { text: payment.userName || '-' }));
      const cell = el('td', { class: 'col-actions' });
      const printButton = el('button', { type: 'button', class: 'btn btn-secondary btn-sm', text: 'Cetak' });
      printButton.addEventListener('click', () => {
        const snapshot = { ...debt, remaining: debt.remaining };
        openDebtPaymentReceipt({
          payment,
          debt: snapshot,
          settings: store.state.settings
        });
      });
      cell.appendChild(printButton);
      row.appendChild(cell);
      tbody.appendChild(row);
    }
    table.append(thead, tbody);
    wrap.appendChild(table);
    content.appendChild(wrap);
  }

  const actions = [{ label: 'Tutup', kind: 'secondary' }];
  if (debt.status === 'open') {
    actions.push({
      label: 'Bayar',
      kind: 'primary',
      onClick: ({ close }) => {
        close();
        openPayDialog(debt.id, onChanged);
        return false;
      }
    });
  }
  openDialog({ title: `Utang ${debt.number}`, content, wide: true, actions });
}

function detailItem(label, value) {
  return el('div', { class: 'detail-item' }, [
    el('span', { text: label }),
    el('strong', { text: value })
  ]);
}

async function openPayDialog(debtId, onChanged) {
  let debt;
  try {
    debt = await service.getDebt(debtId);
  } catch (error) {
    toast(error.message, 'danger');
    return;
  }
  if (debt.status !== 'open') {
    toast('Utang ini sudah tidak terbuka.', 'info');
    return;
  }

  const amountInput = el('input', {
    class: 'input',
    inputmode: 'numeric',
    value: formatThousands(debt.remaining)
  });
  bindThousands(amountInput);
  const noteInput = noteField({ context: 'debtPayment', label: 'Catatan' });
  const errors = errorBox();
  const form = el('div', { class: 'form-grid' });
  form.append(
    el('div', {
      class: 'inline-note span-2',
      text: `${debt.partyName} · sisa ${rupiah(debt.remaining)} dari ${rupiah(debt.amount)}`
    }),
    field('Jumlah bayar', amountInput, { hint: 'Tidak boleh melebihi sisa utang.' }),
    noteInput.node,
    errors.node
  );

  openDialog({
    title: 'Bayar utang',
    content: form,
    actions: [
      { label: 'Batal', kind: 'secondary' },
      {
        label: 'Simpan pembayaran',
        kind: 'primary',
        onClick: async ({ button }) => {
          errors.hide();
          button.disabled = true;
          try {
            const amount = parseRupiah(amountInput.value);
            if (amount <= 0) throw new Error('Jumlah bayar harus lebih dari 0.');
            const result = await service.payDebt({
              debtId: debt.id,
              amount,
              note: noteInput.value
            });
            toast('Pembayaran disimpan', 'success');
            if (typeof onChanged === 'function') onChanged();
            openDebtPaymentReceipt({
              payment: result.payment,
              debt: result.debt,
              settings: store.state.settings
            });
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
