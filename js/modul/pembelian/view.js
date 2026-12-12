// Tampilan barang masuk. Semua akses data lewat service.js.

import * as service from './service.js';
import { computePurchaseTotals } from './logic.js';
import * as kontakService from '../kontak/service.js';
import { openContactForm } from '../kontak/view.js';
import * as stokService from '../stok/service.js';
import { openPurchaseReceipt } from '../nota/receipt.js';
import { store } from '../../core/store.js';
import { noteField } from '../../core/note.js';
import { el, clear, toast, openDialog, confirmDialog, emptyState, icon, bindThousands, setThousands } from '../../core/ui.js';
import { rupiah, parseRupiah, formatDate, formatDateTime, formatThousands } from '../../core/format.js';

let activeToken = 0;
let searchTimer = null;
let idCounter = 0;

function uid(prefix = 'beli') {
  idCounter += 1;
  return `${prefix}-${idCounter}`;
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

function loadingCard(text = 'Memuat barang masuk…') {
  return el('div', { class: 'card text-muted', text });
}

function paymentLabel(method) {
  return method === 'debt' ? 'Utang' : 'Tunai';
}

function statusChip(purchase) {
  return el('span', {
    class: `chip ${purchase.status === 'void' ? 'chip-danger' : 'chip-success'}`,
    text: purchase.status === 'void' ? 'Void' : 'Diterima'
  });
}

export async function render(container) {
  const token = ++activeToken;
  clear(container);
  if (store.state.user?.role !== 'admin') {
    container.appendChild(el('div', {
      class: 'card',
      text: 'Hanya Admin yang boleh membuka barang masuk.'
    }));
    return;
  }
  container.appendChild(loadingCard());

  try {
    clear(container);
    const state = { search: '', status: 'all', dateKey: '' };
    const page = el('div', { class: 'page' });

    const head = el('div', { class: 'page-head' });
    const headText = el('div', { class: 'page-head-text' });
    headText.appendChild(el('h1', { text: 'Barang masuk' }));
    headText.appendChild(el('p', {
      text: 'Catat pembelian dari supplier, perbarui harga beli, stok, dan hutang supplier.'
    }));
    head.appendChild(headText);

    const headActions = el('div', { class: 'btn-row' });
    const addButton = el('button', { type: 'button', class: 'btn btn-primary', text: 'Catat barang masuk' });
    addButton.addEventListener('click', () => openPurchaseForm({ onSaved: refreshList }));
    headActions.appendChild(addButton);
    head.appendChild(headActions);
    page.appendChild(head);

    const toolbar = el('div', { class: 'card toolbar' });
    const searchInput = el('input', {
      class: 'input',
      type: 'search',
      placeholder: 'Cari nomor atau supplier',
      'aria-label': 'Cari barang masuk'
    });
    const dateInput = el('input', { class: 'input', type: 'date', 'aria-label': 'Tanggal barang masuk' });
    const statusSelect = el('select', { class: 'select', 'aria-label': 'Status barang masuk' });
    statusSelect.append(
      el('option', { value: 'all', text: 'Semua status' }),
      el('option', { value: 'received', text: 'Diterima' }),
      el('option', { value: 'void', text: 'Void' })
    );
    const toolbarRow = el('div', { class: 'toolbar-row' });
    toolbarRow.append(
      el('div', { class: 'toolbar-search', html: icon('search', 18) }),
      searchInput,
      dateInput,
      statusSelect
    );
    toolbar.appendChild(toolbarRow);
    page.appendChild(toolbar);

    const listHost = el('div');
    page.appendChild(listHost);
    container.appendChild(page);

    let listToken = 0;

    async function refreshList() {
      const current = ++listToken;
      clear(listHost);
      listHost.appendChild(loadingCard());
      try {
        const rows = await service.listPurchases(state);
        if (current !== listToken || token !== activeToken) return;
        clear(listHost);
        listHost.appendChild(renderList(rows));
      } catch (error) {
        if (current !== listToken || token !== activeToken) return;
        clear(listHost);
        const card = el('div', { class: 'card' });
        card.appendChild(el('h2', { text: 'Barang masuk gagal dimuat' }));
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
      text.appendChild(el('h2', { text: 'Riwayat barang masuk' }));
      text.appendChild(el('p', { text: `${rows.length} nota ditampilkan.` }));
      headRow.appendChild(text);
      card.appendChild(headRow);

      if (rows.length === 0) {
        card.appendChild(emptyState({
          title: 'Belum ada barang masuk',
          message: 'Catat pembelian pertama untuk menambah stok dan memperbarui harga beli.',
          iconName: 'pembelian',
          action: { label: 'Catat barang masuk', onClick: () => openPurchaseForm({ onSaved: refreshList }) }
        }));
        return card;
      }

      const wrap = el('div', { class: 'table-wrap' });
      const table = el('table', { class: 'table' });
      const thead = el('thead');
      const tr = el('tr');
      for (const label of ['Nomor', 'Waktu', 'Supplier', 'Item', 'Total', 'Bayar', 'Status', 'Aksi']) {
        tr.appendChild(el('th', { text: label }));
      }
      thead.appendChild(tr);
      const tbody = el('tbody');

      for (const purchase of rows) {
        const row = el('tr');
        row.appendChild(el('td', { class: 'mono', text: purchase.number }));
        row.appendChild(el('td', { text: formatDateTime(purchase.at) }));
        row.appendChild(el('td', { text: purchase.supplierName || '-' }));
        row.appendChild(el('td', { class: 'num', text: String(purchase.lineCount || 0) }));
        row.appendChild(el('td', { class: 'num', text: rupiah(purchase.total) }));
        row.appendChild(el('td', { text: paymentLabel(purchase.payment?.method) }));
        const statusCell = el('td');
        statusCell.appendChild(statusChip(purchase));
        row.appendChild(statusCell);

        const actionCell = el('td', { class: 'col-actions' });
        const actions = el('div', { class: 'btn-row btn-row-end' });
        const detailButton = el('button', { type: 'button', class: 'btn btn-secondary btn-sm', text: 'Detail' });
        detailButton.addEventListener('click', () => openPurchaseDetail(purchase.id, refreshList));
        actions.appendChild(detailButton);
        actionCell.appendChild(actions);
        row.appendChild(actionCell);
        tbody.appendChild(row);
      }

      table.append(thead, tbody);
      wrap.appendChild(table);
      card.appendChild(wrap);
      return card;
    }

    searchInput.addEventListener('input', () => {
      state.search = searchInput.value;
      if (searchTimer) clearTimeout(searchTimer);
      searchTimer = setTimeout(refreshList, 150);
    });
    dateInput.addEventListener('change', () => {
      state.dateKey = dateInput.value ? dateInput.value.replace(/-/g, '') : '';
      refreshList();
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

async function openPurchaseForm({ onSaved = null } = {}) {
  let suppliers;
  let products;
  try {
    [suppliers, products] = await Promise.all([
      kontakService.listSuppliers({ status: 'active' }),
      stokService.listProducts({ status: 'active' })
    ]);
  } catch (error) {
    toast(error.message, 'danger');
    return;
  }

  const form = el('form', { class: 'form-grid', novalidate: true });
  form.addEventListener('submit', (event) => event.preventDefault());

  const supplierSelect = el('select', { class: 'select' });
  function fillSuppliers(selectedId = '') {
    clear(supplierSelect);
    supplierSelect.appendChild(el('option', { value: '', text: 'Pilih supplier' }));
    for (const supplier of suppliers) {
      const option = el('option', { value: supplier.id, text: supplier.name });
      if (supplier.id === selectedId) option.selected = true;
      supplierSelect.appendChild(option);
    }
  }
  fillSuppliers();

  const addSupplierButton = el('button', {
    type: 'button',
    class: 'btn btn-secondary btn-sm',
    text: 'Supplier baru'
  });
  const supplierRow = el('div', { class: 'input-row' }, [supplierSelect, addSupplierButton]);

  const linesHost = el('div', { class: 'purchase-lines' });
  const totalText = el('strong', { text: rupiah(0) });
  const totalLine = el('div', { class: 'purchase-total' }, [
    el('span', { text: 'Total barang masuk' }),
    totalText
  ]);

  function currentLines() {
    const rows = [];
    for (const row of linesHost.children) {
      if (!row._collect) continue;
      rows.push(row._collect());
    }
    return rows;
  }

  function refreshTotal() {
    const lines = currentLines().filter((line) => line.product && line.tier);
    const totals = computePurchaseTotals(lines);
    totalText.textContent = rupiah(totals.total);
    return totals;
  }

  function addLine() {
    const row = el('div', { class: 'purchase-line' });
    const productSelect = el('select', { class: 'select' });
    const tierSelect = el('select', { class: 'select' });
    const qtyInput = el('input', { class: 'input', inputmode: 'numeric', value: formatThousands(1), 'aria-label': 'Jumlah' });
    const priceInput = el('input', { class: 'input', inputmode: 'numeric', value: formatThousands(0), 'aria-label': 'Harga beli per satuan' });
    bindThousands(qtyInput, { onChange: () => updateSubtotal() });
    bindThousands(priceInput, { onChange: () => updateSubtotal() });
    const subtotal = el('strong', { text: rupiah(0) });
    const lineTotal = el('div', { class: 'purchase-line-subtotal' }, [
      el('span', { text: 'Subtotal' }),
      subtotal
    ]);

    function selectedProduct() {
      return products.find((product) => product.id === productSelect.value) || null;
    }

    function fillProducts() {
      clear(productSelect);
      productSelect.appendChild(el('option', { value: '', text: 'Pilih barang' }));
      for (const product of products) {
        productSelect.appendChild(el('option', {
          value: product.id,
          text: `${product.name} (${product.stock} ${product.baseUnitName})`
        }));
      }
    }

    function fillTiers(tierId = '') {
      const product = selectedProduct();
      clear(tierSelect);
      if (!product) {
        tierSelect.appendChild(el('option', { value: '', text: 'Pilih barang dulu' }));
        setThousands(priceInput, 0);
        return;
      }
      for (const tier of product.unitTiers || []) {
        const option = el('option', {
          value: tier.id,
          text: `${tier.name} (isi ${tier.contains})`
        });
        if (tier.id === tierId) option.selected = true;
        tierSelect.appendChild(option);
      }
      updatePriceFromTier();
    }

    function currentTier() {
      const product = selectedProduct();
      return product?.unitTiers?.find((tier) => tier.id === tierSelect.value) || null;
    }

    function updatePriceFromTier() {
      const tier = currentTier();
      setThousands(priceInput, tier?.buyPrice ?? 0);
      updateSubtotal();
    }

    function updateSubtotal() {
      const qty = parseRupiah(qtyInput.value);
      const price = parseRupiah(priceInput.value);
      subtotal.textContent = rupiah(qty * price);
      refreshTotal();
    }

    productSelect.addEventListener('change', () => {
      fillTiers();
      updateSubtotal();
    });
    tierSelect.addEventListener('change', updatePriceFromTier);

    const removeButton = el('button', {
      type: 'button',
      class: 'btn btn-ghost btn-icon btn-sm',
      'aria-label': 'Hapus baris barang'
    });
    removeButton.innerHTML = icon('x', 18);
    removeButton.addEventListener('click', () => {
      row.remove();
      refreshTotal();
    });

    row._collect = () => {
      const product = selectedProduct();
      const tier = currentTier();
      return {
        product,
        tier,
        qty: parseRupiah(qtyInput.value),
        unitBuyPrice: parseRupiah(priceInput.value)
      };
    };

    fillProducts();
    row.append(
      field('Barang', productSelect),
      field('Satuan', tierSelect),
      field('Jumlah', qtyInput),
      field('Harga beli / satuan', priceInput),
      lineTotal,
      removeButton
    );
    linesHost.appendChild(row);
    fillTiers();
    updateSubtotal();
  }

  const addLineButton = el('button', { type: 'button', class: 'btn btn-secondary btn-sm', text: 'Tambah baris' });
  addLineButton.addEventListener('click', addLine);

  const recalcInput = el('input', { type: 'checkbox' });
  const recalcField = el('label', { class: 'check-row span-2' }, [
    recalcInput,
    el('span', {
      text: 'Hitung rata-rata harga beli (stok lama + barang masuk) dan perbarui semua satuan.'
    })
  ]);

  const methodSelect = el('select', { class: 'select' });
  methodSelect.append(
    el('option', { value: 'cash', text: 'Tunai' }),
    el('option', { value: 'debt', text: 'Belum dibayar (hutang)' })
  );
  const dueInput = el('input', { class: 'input', type: 'date' });
  const dueField = field('Jatuh tempo hutang (opsional)', dueInput);
  const purchaseNote = noteField({ context: 'purchase', label: 'Catatan', multiline: true, span2: true });
  const errors = errorBox();

  methodSelect.addEventListener('change', () => {
    dueField.hidden = methodSelect.value !== 'debt';
  });

  form.append(
    field('Supplier', supplierRow, { span2: true }),
    el('div', { class: 'field span-2 purchase-lines-field' }, [
      el('div', { class: 'field-label', text: 'Barang yang masuk' }),
      linesHost,
      el('div', { class: 'btn-row' }, [addLineButton])
    ]),
    recalcField,
    totalLine,
    field('Pembayaran', methodSelect),
    dueField,
    purchaseNote.node,
    errors.node
  );

  addSupplierButton.addEventListener('click', () => {
    openContactForm({
      type: 'supplier',
      onSaved: (record) => {
        suppliers = [...suppliers, record].sort((a, b) => a.name.localeCompare(b.name, 'id'));
        fillSuppliers(record.id);
      }
    });
  });

  addLine();
  dueField.hidden = true;
  refreshTotal();

  openDialog({
    title: 'Catat barang masuk',
    content: form,
    wide: true,
    actions: [
      { label: 'Batal', kind: 'secondary' },
      {
        label: 'Simpan barang masuk',
        kind: 'primary',
        onClick: async ({ button }) => {
          errors.hide();
          button.disabled = true;
          try {
            if (!supplierSelect.value) throw new Error('Supplier wajib dipilih.');
            const items = currentLines()
              .filter((line) => line.product && line.tier)
              .map((line) => ({
                productId: line.product.id,
                tierId: line.tier.id,
                qty: line.qty,
                unitBuyPrice: line.unitBuyPrice
              }));
            if (items.length === 0) throw new Error('Tambahkan minimal satu barang.');
            await service.createPurchase({
              supplierId: supplierSelect.value,
              items,
              recalculateAverage: recalcInput.checked,
              payment: {
                method: methodSelect.value,
                dueDate: methodSelect.value === 'debt' ? dueInput.value : ''
              },
              note: purchaseNote.value
            });
            toast('Barang masuk disimpan', 'success');
            if (typeof onSaved === 'function') onSaved();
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

async function openPurchaseDetail(id, onChanged) {
  let details;
  try {
    details = await service.getPurchaseDetails(id);
  } catch (error) {
    toast(error.message, 'danger');
    return;
  }
  const { purchase, items } = details;
  const content = el('div', { class: 'detail-stack' });

  const meta = el('div', { class: 'detail-meta' });
  meta.append(
    detailItem('Nomor', purchase.number),
    detailItem('Tanggal', formatDateTime(purchase.at)),
    detailItem('Supplier', purchase.supplierName || '-'),
    detailItem('Dicatat oleh', purchase.createdByName || '-'),
    detailItem('Pembayaran', paymentLabel(purchase.payment?.method)),
    detailItem('Status', purchase.status === 'void' ? 'Void' : 'Diterima')
  );
  content.appendChild(meta);

  const wrap = el('div', { class: 'table-wrap' });
  const table = el('table', { class: 'table' });
  const thead = el('thead');
  const tr = el('tr');
  for (const label of ['Barang', 'Jumlah', 'Harga beli', 'Subtotal']) tr.appendChild(el('th', { text: label }));
  thead.appendChild(tr);
  const tbody = el('tbody');
  for (const item of items) {
    const row = el('tr');
    const nameCell = el('td');
    nameCell.appendChild(el('div', { class: 'product-name', text: item.productName }));
    nameCell.appendChild(el('div', { class: 'product-sub mono', text: item.productCode }));
    row.appendChild(nameCell);
    row.appendChild(el('td', { text: `${item.qty} ${item.unitName}` }));
    row.appendChild(el('td', { class: 'num', text: rupiah(item.unitBuyPrice) }));
    row.appendChild(el('td', { class: 'num', text: rupiah(item.lineTotal) }));
    tbody.appendChild(row);
  }
  table.append(thead, tbody);
  wrap.appendChild(table);
  content.appendChild(wrap);

  const totals = el('div', { class: 'detail-totals' }, [
    el('span', { text: 'Total' }),
    el('strong', { text: rupiah(purchase.total) })
  ]);
  content.appendChild(totals);

  if (purchase.payment?.method === 'debt') {
    content.appendChild(el('div', {
      class: 'inline-note warning',
      text: `Hutang supplier ${rupiah(purchase.payment.debtAmount)}${purchase.payment.dueDate ? ` · jatuh tempo ${formatDate(purchase.payment.dueDate)}` : ''}`
    }));
  }
  if (purchase.note) content.appendChild(el('div', { class: 'inline-note', text: purchase.note }));
  if (purchase.status === 'void') {
    content.appendChild(el('div', {
      class: 'inline-note danger',
      text: `Void: ${purchase.voidReason || '-'}`
    }));
  }

  const actions = [
    { label: 'Tutup', kind: 'secondary' },
    {
      label: 'Salinan',
      kind: 'secondary',
      onClick: () => {
        openPurchaseReceipt({ purchase, items, settings: store.state.settings, copy: true });
        return false;
      }
    },
    {
      label: 'Cetak',
      kind: 'primary',
      onClick: () => {
        openPurchaseReceipt({ purchase, items, settings: store.state.settings });
        return false;
      }
    }
  ];
  if (purchase.status !== 'void') {
    actions.push({
      label: 'Void',
      kind: 'danger-solid',
      onClick: ({ close }) => {
        close();
        openVoidPurchase(purchase, onChanged);
        return false;
      }
    });
  }

  openDialog({ title: `Barang masuk ${purchase.number}`, content, wide: true, actions });
}

function detailItem(label, value) {
  return el('div', { class: 'detail-item' }, [
    el('span', { text: label }),
    el('strong', { text: value })
  ]);
}

function openVoidPurchase(purchase, onChanged) {
  const reason = noteField({
    context: 'voidPurchase',
    label: 'Alasan void',
    multiline: true,
    span2: true,
    required: true,
    placeholder: 'Contoh: salah input jumlah barang'
  });
  const errors = errorBox();
  const content = el('div', { class: 'form-grid' });
  content.append(
    el('p', {
      class: 'inline-note danger span-2',
      text: `Void ${purchase.number} akan mengurangi stok yang pernah masuk dan membatalkan hutang supplier terkait. Harga beli tidak dikembalikan.`
    }),
    reason.node,
    errors.node
  );

  openDialog({
    title: 'Void barang masuk',
    content,
    actions: [
      { label: 'Batal', kind: 'secondary' },
      {
        label: 'Void barang masuk',
        kind: 'danger-solid',
        onClick: async ({ button }) => {
          errors.hide();
          button.disabled = true;
          try {
            const ok = await confirmDialog({
              title: 'Konfirmasi void',
              message: `Void ${purchase.number} (${rupiah(purchase.total)}): stok dikurangi dan hutang supplier dibatalkan. Lanjutkan?`,
              confirmText: 'Ya, void',
              danger: true
            });
            if (!ok) return false;
            await service.voidPurchase(purchase.id, reason.value);
            toast('Barang masuk dibatalkan', 'success');
            if (typeof onChanged === 'function') onChanged();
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
