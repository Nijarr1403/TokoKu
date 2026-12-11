// Tampilan pelanggan & supplier. Semua akses data lewat service.js.

import * as service from './service.js';
import { store } from '../../core/store.js';
import { noteField } from '../../core/note.js';
import { el, clear, toast, openDialog, confirmDialog, emptyState, icon } from '../../core/ui.js';
import { rupiah, formatDate } from '../../core/format.js';

const TYPE_LABEL = {
  customer: 'Pelanggan',
  supplier: 'Supplier'
};

let activeToken = 0;
let searchTimer = null;
let idCounter = 0;

function uid(prefix = 'kontak') {
  idCounter += 1;
  return `${prefix}-${idCounter}`;
}

function isAdmin() {
  return store.state.user?.role === 'admin';
}

function field(labelText, control, { span2 = false, hint = '' } = {}) {
  const wrapper = el('div', { class: `field${span2 ? ' span-2' : ''}` });
  if (!control.id) control.id = uid('f');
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

function loadingCard(text = 'Memuat kontak…') {
  return el('div', { class: 'card text-muted', text });
}

function statusChip(row) {
  return el('span', {
    class: `chip ${row.archived ? 'chip-neutral' : 'chip-success'}`,
    text: row.archived ? 'Arsip' : 'Aktif'
  });
}

function debtChip(row) {
  if (!row.openDebtCount) return el('span', { class: 'text-muted', text: '-' });
  return el('span', { class: 'chip chip-warning', text: rupiah(row.debtRemaining) });
}

export async function render(container) {
  const token = ++activeToken;
  clear(container);
  container.appendChild(loadingCard());

  try {
    clear(container);
    const state = { type: 'customer', search: '', status: 'active' };
    const page = el('div', { class: 'page' });

    const head = el('div', { class: 'page-head' });
    const headText = el('div', { class: 'page-head-text' });
    headText.appendChild(el('h1', { text: 'Pelanggan & supplier' }));
    headText.appendChild(el('p', { text: 'Simpan kontak, lihat utang, dan kelola riwayat transaksi.' }));
    head.appendChild(headText);

    const headActions = el('div', { class: 'btn-row' });
    const typeRow = el('div', { class: 'btn-row' });
    const customerMode = el('button', { type: 'button', class: 'chip-button selected', text: 'Pelanggan', 'aria-pressed': 'true' });
    const supplierMode = el('button', { type: 'button', class: 'chip-button', text: 'Supplier', 'aria-pressed': 'false' });
    typeRow.append(customerMode, supplierMode);
    headActions.appendChild(typeRow);

    const addButton = el('button', { type: 'button', class: 'btn btn-primary', text: 'Tambah pelanggan' });
    addButton.addEventListener('click', () => openContactForm({
      type: state.type,
      onSaved: () => refreshList()
    }));
    headActions.appendChild(addButton);
    head.appendChild(headActions);
    page.appendChild(head);

    const toolbar = el('div', { class: 'card toolbar' });
    const searchInput = el('input', {
      class: 'input',
      type: 'search',
      placeholder: 'Cari nama, telepon, atau alamat',
      'aria-label': 'Cari kontak'
    });
    const statusSelect = el('select', { class: 'select', 'aria-label': 'Status kontak' });
    statusSelect.append(
      el('option', { value: 'active', text: 'Aktif' }),
      el('option', { value: 'archived', text: 'Arsip' }),
      el('option', { value: 'all', text: 'Semua status' })
    );
    const toolbarRow = el('div', { class: 'toolbar-row' });
    toolbarRow.append(
      el('div', { class: 'toolbar-search', html: icon('search', 18) }),
      searchInput,
      statusSelect
    );
    toolbar.appendChild(toolbarRow);
    page.appendChild(toolbar);

    const listHost = el('div');
    page.appendChild(listHost);
    container.appendChild(page);

    function setType(type) {
      state.type = type;
      customerMode.classList.toggle('selected', type === 'customer');
      supplierMode.classList.toggle('selected', type === 'supplier');
      customerMode.setAttribute('aria-pressed', type === 'customer' ? 'true' : 'false');
      supplierMode.setAttribute('aria-pressed', type === 'supplier' ? 'true' : 'false');
      addButton.textContent = `Tambah ${TYPE_LABEL[type].toLowerCase()}`;
      refreshList();
    }

    let listToken = 0;

    async function refreshList() {
      const current = ++listToken;
      clear(listHost);
      listHost.appendChild(loadingCard());
      try {
        const rows = await service.listContacts(state.type, {
          search: state.search,
          status: state.status
        });
        if (current !== listToken || token !== activeToken) return;
        clear(listHost);
        listHost.appendChild(renderList(rows));
      } catch (error) {
        if (current !== listToken || token !== activeToken) return;
        clear(listHost);
        const card = el('div', { class: 'card' });
        card.appendChild(el('h2', { text: 'Kontak gagal dimuat' }));
        card.appendChild(el('p', { class: 'text-muted', text: error.message }));
        const retry = el('button', { type: 'button', class: 'btn btn-secondary', text: 'Coba lagi' });
        retry.addEventListener('click', refreshList);
        card.appendChild(retry);
        listHost.appendChild(card);
      }
    }

    function renderList(rows) {
      const card = el('div', { class: 'card' });
      const headRow = el('div', { class: 'card-head' });
      const text = el('div', { class: 'card-head-text' });
      text.appendChild(el('h2', { text: `Daftar ${TYPE_LABEL[state.type].toLowerCase()}` }));
      text.appendChild(el('p', {
        text: `${rows.length} kontak ditampilkan${state.type === 'customer' ? ' · Utang dari nota penjualan' : ' · Utang dari barang masuk'}`
      }));
      headRow.appendChild(text);
      card.appendChild(headRow);

      if (rows.length === 0) {
        card.appendChild(emptyState({
          title: `Belum ada ${TYPE_LABEL[state.type].toLowerCase()}`,
          message: state.type === 'customer'
            ? 'Tambahkan pelanggan untuk mencatat utang dari penjualan.'
            : 'Tambahkan supplier untuk mencatat barang masuk dan hutang.',
          iconName: 'kontak',
          action: {
            label: `Tambah ${TYPE_LABEL[state.type].toLowerCase()}`,
            onClick: () => openContactForm({ type: state.type, onSaved: refreshList })
          }
        }));
        return card;
      }

      const wrap = el('div', { class: 'table-wrap' });
      const table = el('table', { class: 'table' });
      const thead = el('thead');
      const tr = el('tr');
      for (const label of ['Nama', 'Telepon', 'Alamat', 'Utang terbuka', 'Status', 'Aksi']) {
        tr.appendChild(el('th', { text: label }));
      }
      thead.appendChild(tr);
      const tbody = el('tbody');

      for (const row of rows) {
        const trBody = el('tr');
        const nameCell = el('td');
        nameCell.appendChild(el('div', { class: 'product-name', text: row.name }));
        if (row.note) nameCell.appendChild(el('div', { class: 'product-sub', text: row.note }));
        trBody.appendChild(nameCell);
        trBody.appendChild(el('td', { text: row.phone || '-' }));
        trBody.appendChild(el('td', { text: row.address || '-' }));
        const debtCell = el('td', { class: 'num' });
        debtCell.appendChild(debtChip(row));
        trBody.appendChild(debtCell);
        const statusCell = el('td');
        statusCell.appendChild(statusChip(row));
        trBody.appendChild(statusCell);

        const actionCell = el('td', { class: 'col-actions' });
        const actions = el('div', { class: 'btn-row btn-row-end' });
        const viewButton = el('button', { type: 'button', class: 'btn btn-secondary btn-sm', text: 'Detail' });
        viewButton.addEventListener('click', () => showDetail(state.type, row.id));
        actions.appendChild(viewButton);

        if (isAdmin()) {
          const editButton = el('button', { type: 'button', class: 'btn btn-secondary btn-sm', text: 'Ubah' });
          editButton.addEventListener('click', () => openContactForm({
            type: state.type,
            contact: row,
            onSaved: refreshList
          }));
          actions.appendChild(editButton);

          const toggleButton = el('button', {
            type: 'button',
            class: `btn btn-sm ${row.archived ? 'btn-secondary' : 'btn-danger'}`,
            text: row.archived ? 'Aktifkan' : 'Arsipkan'
          });
          toggleButton.addEventListener('click', () => toggleArchive(state.type, row, refreshList));
          actions.appendChild(toggleButton);
        }

        actionCell.appendChild(actions);
        trBody.appendChild(actionCell);
        tbody.appendChild(trBody);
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
    statusSelect.addEventListener('change', () => {
      state.status = statusSelect.value;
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

export function openContactForm({ type = 'customer', contact = null, onSaved = null } = {}) {
  const isEdit = Boolean(contact);
  const label = TYPE_LABEL[type];
  const form = el('form', { class: 'form-grid', novalidate: true });
  form.addEventListener('submit', (event) => event.preventDefault());

  const nameInput = el('input', { class: 'input', value: contact?.name || '', maxlength: '60', required: true });
  const phoneInput = el('input', { class: 'input', type: 'tel', value: contact?.phone || '', maxlength: '30' });
  const addressInput = el('textarea', { class: 'textarea', maxlength: '200' });
  addressInput.value = contact?.address || '';
  const noteInput = noteField({ context: 'contact', label: 'Catatan singkat', value: contact?.note || '' });
  const errors = errorBox();

  form.append(
    field(`Nama ${label.toLowerCase()}`, nameInput, { span2: true }),
    field('Telepon', phoneInput),
    noteInput.node,
    field('Alamat', addressInput, { span2: true }),
    errors.node
  );

  const handle = openDialog({
    title: `${isEdit ? 'Ubah' : 'Tambah'} ${label.toLowerCase()}`,
    content: form,
    actions: [
      { label: 'Batal', kind: 'secondary' },
      {
        label: isEdit ? 'Simpan perubahan' : `Tambah ${label.toLowerCase()}`,
        kind: 'primary',
        onClick: async ({ button }) => {
          errors.hide();
          button.disabled = true;
          try {
            const payload = {
              name: nameInput.value,
              phone: phoneInput.value,
              address: addressInput.value,
              note: noteInput.value
            };
            const record = isEdit
              ? await service.updateContact(type, contact.id, payload)
              : type === 'supplier'
                ? await service.createSupplier(payload)
                : await service.createCustomer(payload);
            toast(`${label} disimpan`, 'success');
            if (typeof onSaved === 'function') onSaved(record);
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
  nameInput.focus();
  return handle;
}

async function toggleArchive(type, row, onDone) {
  const label = TYPE_LABEL[type].toLowerCase();
  if (row.archived) {
    try {
      await service.restoreContact(type, row.id);
      toast(`${TYPE_LABEL[type]} diaktifkan kembali`, 'success');
      if (typeof onDone === 'function') onDone();
    } catch (error) {
      toast(error.message, 'danger');
    }
    return;
  }
  const ok = await confirmDialog({
    title: `Arsipkan ${label}`,
    message: `Arsipkan ${row.name}? Kontak tidak tampil di pilihan baru, tetapi riwayat dan nota lama tetap tersimpan.`,
    confirmText: 'Arsipkan',
    danger: true
  });
  if (!ok) return;
  try {
    await service.archiveContact(type, row.id);
    toast(`${TYPE_LABEL[type]} diarsipkan`, 'success');
    if (typeof onDone === 'function') onDone();
  } catch (error) {
    toast(error.message, 'danger');
  }
}

async function showDetail(type, id) {
  try {
    const detail = await service.getContactDetail(type, id);
    const { contact, debts, transactions, openRemaining } = detail;
    const content = el('div', { class: 'detail-stack' });

    const meta = el('div', { class: 'detail-meta' });
    meta.append(
      el('div', { class: 'detail-item' }, [
        el('span', { text: 'Telepon' }),
        el('strong', { text: contact.phone || '-' })
      ]),
      el('div', { class: 'detail-item' }, [
        el('span', { text: 'Alamat' }),
        el('strong', { text: contact.address || '-' })
      ]),
      el('div', { class: 'detail-item' }, [
        el('span', { text: 'Status' }),
        el('strong', { text: contact.archived ? 'Arsip' : 'Aktif' })
      ]),
      el('div', { class: 'detail-item' }, [
        el('span', { text: 'Utang terbuka' }),
        el('strong', { text: rupiah(openRemaining) })
      ])
    );
    content.appendChild(meta);
    if (contact.note) content.appendChild(el('div', { class: 'inline-note', text: contact.note }));

    content.appendChild(el('h3', { text: 'Utang' }));
    if (debts.length === 0) {
      content.appendChild(el('p', { class: 'text-muted', text: 'Tidak ada utang tercatat.' }));
    } else {
      const wrap = el('div', { class: 'table-wrap' });
      const table = el('table', { class: 'table' });
      const thead = el('thead');
      const tr = el('tr');
      for (const label of ['Nomor', 'Tanggal', 'Sisa', 'Status']) tr.appendChild(el('th', { text: label }));
      thead.appendChild(tr);
      const tbody = el('tbody');
      for (const debt of debts) {
        const row = el('tr');
        row.appendChild(el('td', { class: 'mono', text: debt.number }));
        row.appendChild(el('td', { text: formatDate(debt.createdAt) }));
        row.appendChild(el('td', { class: 'num', text: rupiah(debt.remaining) }));
        const status = debt.status === 'open' ? 'Terbuka' : debt.status === 'paid' ? 'Lunas' : 'Void';
        const chipClass = debt.status === 'open' ? 'chip-warning' : debt.status === 'paid' ? 'chip-success' : 'chip-neutral';
        const cell = el('td');
        cell.appendChild(el('span', { class: `chip ${chipClass}`, text: status }));
        row.appendChild(cell);
        tbody.appendChild(row);
      }
      table.append(thead, tbody);
      wrap.appendChild(table);
      content.appendChild(wrap);
    }

    content.appendChild(el('h3', { text: 'Transaksi terakhir' }));
    if (transactions.length === 0) {
      content.appendChild(el('p', { class: 'text-muted', text: 'Belum ada transaksi.' }));
    } else {
      const wrap = el('div', { class: 'table-wrap' });
      const table = el('table', { class: 'table' });
      const thead = el('thead');
      const tr = el('tr');
      for (const label of ['Nomor', 'Tanggal', 'Total', 'Status']) tr.appendChild(el('th', { text: label }));
      thead.appendChild(tr);
      const tbody = el('tbody');
      for (const rowData of transactions.slice(0, 10)) {
        const row = el('tr');
        row.appendChild(el('td', { class: 'mono', text: rowData.number }));
        row.appendChild(el('td', { text: formatDate(rowData.at) }));
        row.appendChild(el('td', { class: 'num', text: rupiah(rowData.total) }));
        const cell = el('td');
        cell.appendChild(el('span', {
          class: `chip ${rowData.status === 'void' ? 'chip-danger' : 'chip-success'}`,
          text: rowData.status === 'void' ? 'Void' : type === 'supplier' ? 'Diterima' : 'Lunas'
        }));
        row.appendChild(cell);
        tbody.appendChild(row);
      }
      table.append(thead, tbody);
      wrap.appendChild(table);
      content.appendChild(wrap);
    }

    openDialog({ title: contact.name, content, wide: true, actions: [{ label: 'Tutup', kind: 'secondary' }] });
  } catch (error) {
    toast(error.message, 'danger');
  }
}

export function unmount() {
  activeToken += 1;
  if (searchTimer) {
    clearTimeout(searchTimer);
    searchTimer = null;
  }
}
