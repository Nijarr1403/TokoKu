// Tampilan modul Stok & barang. Semua akses data lewat service.js.

import * as service from './service.js';
import { CSV_TEMPLATE } from './csv.js';
import { store } from '../../core/store.js';
import { noteField } from '../../core/note.js';
import { icon, el, clear, toast, openDialog, confirmDialog, emptyState, bindThousands } from '../../core/ui.js';
import { rupiah, parseRupiah, formatDateTime, formatThousands } from '../../core/format.js';

const MOVEMENT_LABELS = {
  initial: 'Stok awal',
  import: 'Impor CSV',
  adjustment: 'Stok opname',
  purchase: 'Barang masuk',
  sale: 'Penjualan',
  void: 'Void'
};

let activeToken = 0;
let searchTimer = null;
let idCounter = 0;

function uid(prefix = 'stok') {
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

function selectControl(options, value) {
  const select = el('select', { class: 'select' });
  for (const [optionValue, label] of options) {
    const option = el('option', { value: optionValue, text: label });
    if (String(optionValue) === String(value)) option.selected = true;
    select.appendChild(option);
  }
  return select;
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

function loadingCard(text = 'Memuat barang…') {
  return el('div', { class: 'card text-muted', text });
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

function baseTier(product) {
  return (product?.unitTiers || []).find((tier) => tier.contains === 1) || product?.unitTiers?.[0] || null;
}

function categoryName(categories, product) {
  return categories.find((category) => category.id === product.categoryId)?.name || 'Tanpa kategori';
}

function errorCard(message, onRetry) {
  const card = el('div', { class: 'card' });
  card.appendChild(el('h2', { text: 'Barang gagal dimuat' }));
  card.appendChild(el('p', { class: 'text-muted', text: message }));
  const retry = el('button', { type: 'button', class: 'btn btn-secondary', text: 'Coba lagi' });
  retry.addEventListener('click', onRetry);
  card.appendChild(retry);
  return card;
}

export async function render(container) {
  const token = ++activeToken;
  clear(container);
  container.appendChild(loadingCard());

  try {
    let categories = await service.listCategories();
    let units = await service.listUnits();
    if (token !== activeToken) return;

    clear(container);
    const state = { search: '', categoryId: '', status: 'active' };
    const page = el('div', { class: 'page' });

    const head = el('div', { class: 'page-head' });
    const headText = el('div', { class: 'page-head-text' });
    headText.appendChild(el('h1', { text: 'Stok & barang' }));
    headText.appendChild(el('p', {
      text: 'Kelola barang, satuan bertingkat, stok, dan riwayat pergerakan.'
    }));
    head.appendChild(headText);

    const headActions = el('div', { class: 'btn-row' });
    if (isAdmin()) {
      const masterButton = el('button', { type: 'button', class: 'btn btn-secondary', text: 'Kategori & satuan' });
      masterButton.addEventListener('click', () => openMasterDialog({
        onChanged: async () => {
          await reloadMasters();
          await refreshList();
        }
      }));
      headActions.appendChild(masterButton);

      const importButton = el('button', { type: 'button', class: 'btn btn-secondary', text: 'Impor CSV' });
      importButton.addEventListener('click', () => openImportDialog({
        onImported: async () => {
          await reloadMasters();
          await refreshList();
        }
      }));
      headActions.appendChild(importButton);

      const addButton = el('button', { type: 'button', class: 'btn btn-primary', text: 'Tambah barang' });
      addButton.addEventListener('click', () => openProductDrawer({
        categories,
        units,
        onSaved: refreshList
      }));
      headActions.appendChild(addButton);
    }
    head.appendChild(headActions);
    page.appendChild(head);

    const toolbar = el('div', { class: 'card toolbar' });
    const searchInput = el('input', {
      class: 'input',
      type: 'search',
      placeholder: 'Cari nama atau kode barang',
      'aria-label': 'Cari barang'
    });
    const categorySelect = el('select', { class: 'select', 'aria-label': 'Filter kategori' });
    const statusSelect = selectControl([
      ['active', 'Barang aktif'],
      ['archived', 'Barang arsip'],
      ['all', 'Semua status']
    ], state.status);
    statusSelect.setAttribute('aria-label', 'Filter status');

    const filterRow = el('div', { class: 'toolbar-row' });
    filterRow.append(
      el('div', { class: 'toolbar-search', html: icon('search', 18) }),
      searchInput,
      categorySelect,
      statusSelect
    );
    toolbar.appendChild(filterRow);
    page.appendChild(toolbar);

    const listHost = el('div');
    page.appendChild(listHost);
    container.appendChild(page);

    function fillCategoryOptions() {
      clear(categorySelect);
      categorySelect.appendChild(el('option', { value: '', text: 'Semua kategori' }));
      for (const category of categories) {
        const label = category.archived ? `${category.name} (arsip)` : category.name;
        const option = el('option', { value: category.id, text: label });
        if (state.categoryId === category.id) option.selected = true;
        categorySelect.appendChild(option);
      }
      if (state.categoryId && !categories.some((category) => category.id === state.categoryId)) {
        state.categoryId = '';
        categorySelect.value = '';
      }
    }

    async function reloadMasters() {
      const [nextCategories, nextUnits] = await Promise.all([
        service.listCategories(),
        service.listUnits()
      ]);
      categories = nextCategories;
      units = nextUnits;
      fillCategoryOptions();
    }

    let listToken = 0;

    async function refreshList() {
      const current = ++listToken;
      clear(listHost);
      listHost.appendChild(loadingCard());
      try {
        const rows = await service.listProducts(state);
        if (current !== listToken || token !== activeToken) return;
        clear(listHost);
        listHost.appendChild(renderProductList(rows));
      } catch (error) {
        if (current !== listToken || token !== activeToken) return;
        clear(listHost);
        listHost.appendChild(errorCard(error.message, refreshList));
      }
    }

    function renderProductList(rows) {
      const card = el('div', { class: 'card' });
      const title = el('div', { class: 'card-head' });
      const text = el('div', { class: 'card-head-text' });
      text.appendChild(el('h2', { text: 'Daftar barang' }));
      text.appendChild(el('p', {
        text: `${rows.length} barang ditampilkan. Stok dalam satuan dasar.`
      }));
      title.appendChild(text);
      card.appendChild(title);

      if (rows.length === 0) {
        card.appendChild(emptyState({
          title: 'Belum ada barang',
          message: 'Tambahkan barang atau impor dari CSV untuk mulai mengelola stok.',
          iconName: 'stok',
          action: isAdmin() ? {
            label: 'Tambah barang',
            onClick: () => openProductDrawer({ categories, units, onSaved: refreshList })
          } : null
        }));
        return card;
      }

      const wrap = el('div', { class: 'table-wrap' });
      const table = el('table', { class: 'table' });
      const thead = el('thead');
      const headRow = el('tr');
      for (const label of ['Barang', 'Kategori', 'Stok', 'Min', 'Harga jual', 'Aksi']) {
        headRow.appendChild(el('th', { text: label }));
      }
      thead.appendChild(headRow);
      const tbody = el('tbody');

      for (const product of rows) {
        const row = el('tr');

        const productCell = el('td');
        productCell.appendChild(el('div', { class: 'product-name', text: product.name }));
        productCell.appendChild(el('div', { class: 'product-sub mono', text: product.code }));
        row.appendChild(productCell);

        row.appendChild(el('td', { text: categoryName(categories, product) }));

        const stockCell = el('td');
        const stockLine = el('div', { class: 'stock-line' });
        stockLine.appendChild(el('span', { text: `${product.stock} ${product.baseUnitName}` }));
        if (product.stock === 0) {
          stockLine.appendChild(el('span', { class: 'chip chip-danger', text: 'Habis' }));
        } else if (product.stock <= product.minStock) {
          stockLine.appendChild(el('span', { class: 'chip chip-warning', text: 'Menipis' }));
        }
        stockCell.appendChild(stockLine);
        row.appendChild(stockCell);

        row.appendChild(el('td', { class: 'num', text: `${product.minStock} ${product.baseUnitName}` }));
        row.appendChild(el('td', { class: 'num', text: rupiah(baseTier(product)?.sellPrice || 0) }));

        const actionCell = el('td', { class: 'col-actions' });
        const actions = el('div', { class: 'btn-row btn-row-end' });

        const historyButton = el('button', { type: 'button', class: 'btn btn-secondary btn-sm', text: 'Riwayat' });
        historyButton.addEventListener('click', () => openHistoryDialog(product));
        actions.appendChild(historyButton);

        if (isAdmin()) {
          const editButton = el('button', { type: 'button', class: 'btn btn-secondary btn-sm', text: 'Ubah' });
          editButton.addEventListener('click', () => openProductDrawer({
            product,
            categories,
            units,
            onSaved: refreshList
          }));
          actions.appendChild(editButton);

          const stockButton = el('button', { type: 'button', class: 'btn btn-secondary btn-sm', text: 'Stok' });
          stockButton.addEventListener('click', () => openOpnameDialog({ product, onSaved: refreshList }));
          actions.appendChild(stockButton);

          if (product.archived) {
            const restoreButton = el('button', { type: 'button', class: 'btn btn-secondary btn-sm', text: 'Aktifkan' });
            restoreButton.addEventListener('click', async () => {
              try {
                await service.restoreProduct(product.id);
                toast('Barang diaktifkan kembali', 'success');
                refreshList();
              } catch (error) {
                toast(error.message, 'danger');
              }
            });
            actions.appendChild(restoreButton);
          } else {
            const archiveButton = el('button', { type: 'button', class: 'btn btn-danger btn-sm', text: 'Arsipkan' });
            archiveButton.addEventListener('click', async () => {
              const ok = await confirmDialog({
                title: 'Arsipkan barang',
                message: `Arsipkan ${product.name}? Barang tidak tampil untuk dijual, tetapi riwayat dan nota lama tetap tersimpan.`,
                confirmText: 'Arsipkan',
                danger: true
              });
              if (!ok) return;
              try {
                await service.archiveProduct(product.id);
                toast('Barang diarsipkan', 'success');
                refreshList();
              } catch (error) {
                toast(error.message, 'danger');
              }
            });
            actions.appendChild(archiveButton);
          }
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

    searchInput.addEventListener('input', () => {
      state.search = searchInput.value;
      if (searchTimer) clearTimeout(searchTimer);
      searchTimer = setTimeout(refreshList, 150);
    });

    categorySelect.addEventListener('change', () => {
      state.categoryId = categorySelect.value;
      refreshList();
    });

    statusSelect.addEventListener('change', () => {
      state.status = statusSelect.value;
      refreshList();
    });

    fillCategoryOptions();
    refreshList();
  } catch (error) {
    if (token !== activeToken) return;
    clear(container);
    container.appendChild(errorCard(error.message, () => render(container)));
  }
}

export function unmount() {
  activeToken += 1;
  if (searchTimer) {
    clearTimeout(searchTimer);
    searchTimer = null;
  }
}

/* ===== Dialog samping (drawer) ===== */

function openSideDialog({ title, content, actions = [] }) {
  const root = document.getElementById('dialog-root');
  if (!root) return null;

  const dialog = el('dialog', { class: 'dialog drawer-dialog' });
  const body = el('div', { class: 'dialog-body' });
  if (title) body.appendChild(el('h2', { text: title }));
  body.appendChild(content);

  const footer = el('div', { class: 'dialog-actions' });
  let closed = false;

  const close = () => {
    if (closed) return;
    closed = true;
    if (dialog.open) dialog.close();
    dialog.remove();
  };

  for (const action of actions) {
    const button = el('button', {
      type: 'button',
      class: `btn btn-${action.kind || 'secondary'}`,
      text: action.label
    });
    button.addEventListener('click', async () => {
      if (typeof action.onClick === 'function') {
        const keepOpen = await action.onClick({ close, button });
        if (keepOpen === false) return;
      }
      close();
    });
    footer.appendChild(button);
  }

  dialog.append(body, footer);
  dialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    close();
  });
  root.appendChild(dialog);
  dialog.showModal();
  return { dialog, body, close };
}

/* ===== Form barang ===== */

function openProductDrawer({ product = null, categories, units, onSaved }) {
  const isEdit = Boolean(product);
  const form = el('form', { class: 'form-grid', novalidate: true });
  form.addEventListener('submit', (event) => event.preventDefault());

  const nameInput = el('input', { class: 'input', value: product?.name || '', maxlength: '80', required: true });
  const codeInput = el('input', { class: 'input', value: product?.code || '', maxlength: '40', required: true });

  const categoryOptions = categories
    .filter((category) => !category.archived || category.id === product?.categoryId)
    .map((category) => [category.id, category.archived ? `${category.name} (arsip)` : category.name]);
  if (categoryOptions.length === 0) categoryOptions.push(['', 'Belum ada kategori']);
  const categorySelect = selectControl(categoryOptions, product?.categoryId || categoryOptions[0][0]);

  const unitOptions = units
    .filter((unit) => !unit.archived || unit.id === product?.baseUnitId)
    .map((unit) => [unit.id, unit.archived ? `${unit.name} (arsip)` : unit.name]);
  if (unitOptions.length === 0) unitOptions.push(['', 'Belum ada satuan']);
  const unitSelect = selectControl(unitOptions, product?.baseUnitId || unitOptions[0][0]);
  if (isEdit && product.stock !== 0) unitSelect.disabled = true;

  const minStockInput = el('input', {
    class: 'input',
    inputmode: 'numeric',
    value: formatThousands(product?.minStock ?? 0)
  });
  const buyPriceInput = el('input', {
    class: 'input',
    inputmode: 'numeric',
    value: formatThousands(baseTier(product)?.buyPrice ?? 0)
  });
  const sellPriceInput = el('input', {
    class: 'input',
    inputmode: 'numeric',
    value: formatThousands(baseTier(product)?.sellPrice ?? 0)
  });
  const stockInput = el('input', { class: 'input', inputmode: 'numeric', value: '0' });
  for (const input of [minStockInput, buyPriceInput, sellPriceInput, stockInput]) {
    bindThousands(input);
  }

  form.append(
    field('Nama barang', nameInput, { span2: true }),
    field('Kode barang', codeInput),
    field('Kategori', categorySelect),
    field('Satuan dasar', unitSelect, {
      hint: isEdit && product.stock !== 0
        ? 'Tidak bisa diganti karena stok masih ada.'
        : 'Satuan terkecil. Stok disimpan dalam satuan ini.'
    }),
    field('Stok minimum', minStockInput),
    field('Harga beli', buyPriceInput),
    field('Harga jual', sellPriceInput)
  );

  if (isEdit) {
    form.appendChild(el('div', {
      class: 'inline-note span-2',
      text: `Stok saat ini ${product.stock} ${product.baseUnitName}. Ubah stok lewat tombol Stok (opname) agar tercatat.`
    }));
  } else {
    form.appendChild(field('Stok awal', stockInput, {
      hint: 'Stok dalam satuan dasar. Boleh 0.'
    }));
  }

  const tiersHost = el('div', { class: 'tier-editor span-2' });
  const baseInfo = el('div', { class: 'tier-base' });
  const updateBaseInfo = () => {
    const selected = unitOptions.find(([value]) => value === unitSelect.value);
    baseInfo.textContent = `Satuan dasar: ${selected ? selected[1] : '-'} (isi 1)`;
  };
  unitSelect.addEventListener('change', updateBaseInfo);

  const tierHead = el('div', { class: 'tier-head' });
  for (const label of ['Nama satuan', 'Isi (x satuan dasar)', 'Harga jual', 'Harga beli', '']) {
    tierHead.appendChild(el('span', { text: label }));
  }

  const tierRows = el('div', { class: 'tier-rows' });
  const addTierRow = (tier = null) => {
    const row = el('div', { class: 'tier-row' });
    const tierName = el('input', {
      class: 'input',
      placeholder: 'Contoh: dus',
      value: tier?.name || '',
      'aria-label': 'Nama satuan tambahan'
    });
    const tierContains = el('input', {
      class: 'input',
      inputmode: 'numeric',
      placeholder: '12',
      value: tier ? formatThousands(tier.contains) : '',
      'aria-label': 'Isi satuan tambahan'
    });
    const tierSell = el('input', {
      class: 'input',
      inputmode: 'numeric',
      placeholder: '0',
      value: tier ? formatThousands(tier.sellPrice) : '',
      'aria-label': 'Harga jual satuan tambahan'
    });
    const tierBuy = el('input', {
      class: 'input',
      inputmode: 'numeric',
      placeholder: '0',
      value: tier ? formatThousands(tier.buyPrice) : '',
      'aria-label': 'Harga beli satuan tambahan'
    });
    bindThousands(tierContains);
    bindThousands(tierSell);
    bindThousands(tierBuy);
    const removeButton = el('button', {
      type: 'button',
      class: 'btn btn-ghost btn-icon btn-sm',
      'aria-label': 'Hapus satuan tambahan'
    });
    removeButton.innerHTML = icon('x', 18);
    removeButton.addEventListener('click', () => row.remove());
    row.append(tierName, tierContains, tierSell, tierBuy, removeButton);
    tierRows.appendChild(row);
  };

  const existingTiers = (product?.unitTiers || []).filter((tier) => tier.contains !== 1);
  for (const tier of existingTiers) addTierRow(tier);

  const addTierButton = el('button', { type: 'button', class: 'btn btn-secondary btn-sm', text: 'Tambah satuan' });
  addTierButton.addEventListener('click', () => addTierRow());

  tiersHost.append(
    el('h3', { text: 'Satuan bertingkat' }),
    baseInfo,
    tierHead,
    tierRows,
    addTierButton
  );
  form.appendChild(tiersHost);

  const errors = errorBox();
  form.appendChild(errors.node);

  updateBaseInfo();

  function collectExtraTiers() {
    const result = [];
    for (const row of tierRows.querySelectorAll('.tier-row')) {
      const inputs = row.querySelectorAll('input');
      const name = inputs[0].value.trim();
      const containsRaw = inputs[1].value.trim();
      const sellRaw = inputs[2].value.trim();
      const buyRaw = inputs[3].value.trim();
      if (!name && !containsRaw && !sellRaw && !buyRaw) continue;
      result.push({
        name,
        contains: containsRaw,
        sellPrice: parseRupiah(sellRaw),
        buyPrice: parseRupiah(buyRaw)
      });
    }
    return result;
  }

  const content = el('div');
  content.appendChild(form);

  openSideDialog({
    title: isEdit ? 'Ubah barang' : 'Tambah barang',
    content,
    actions: [
      { label: 'Batal', kind: 'secondary' },
      {
        label: isEdit ? 'Simpan perubahan' : 'Simpan barang',
        kind: 'primary',
        onClick: async ({ button }) => {
          errors.hide();
          button.disabled = true;
          try {
            const payload = {
              name: nameInput.value,
              code: codeInput.value,
              categoryId: categorySelect.value,
              baseUnitId: unitSelect.value,
              minStock: minStockInput.value,
              baseBuyPrice: parseRupiah(buyPriceInput.value),
              baseSellPrice: parseRupiah(sellPriceInput.value),
              extraTiers: collectExtraTiers()
            };
            if (isEdit) {
              await service.updateProduct(product.id, payload);
              toast('Barang diperbarui', 'success');
            } else {
              payload.stock = stockInput.value;
              await service.createProduct(payload);
              toast('Barang ditambahkan', 'success');
            }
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

/* ===== Stok opname ===== */

function openOpnameDialog({ product, onSaved }) {
  const countInput = el('input', {
    class: 'input',
    inputmode: 'numeric',
    value: formatThousands(product.stock),
    required: true
  });
  bindThousands(countInput);
  const reasonInput = noteField({
    context: 'opname',
    label: 'Alasan',
    multiline: true,
    span2: true,
    required: true,
    placeholder: 'Contoh: hasil hitung fisik rak depan'
  });
  const errors = errorBox();

  const content = el('div', { class: 'form-grid' });
  content.append(
    el('div', {
      class: 'inline-note span-2',
      text: `${product.name} — stok sistem ${product.stock} ${product.baseUnitName}.`
    }),
    field('Hitungan fisik', countInput),
    reasonInput.node,
    errors.node
  );

  openDialog({
    title: 'Stok opname',
    content,
    actions: [
      { label: 'Batal', kind: 'secondary' },
      {
        label: 'Simpan penyesuaian',
        kind: 'primary',
        onClick: async ({ button }) => {
          errors.hide();
          button.disabled = true;
          try {
            const result = await service.adjustStock({
              productId: product.id,
              physicalCount: countInput.value,
              reason: reasonInput.value
            });
            if (result.changed) {
              toast('Stok disesuaikan', 'success');
            } else {
              toast(result.message || 'Stok tidak berubah', 'info');
            }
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

/* ===== Riwayat pergerakan stok ===== */

async function openHistoryDialog(product) {
  const content = el('div');
  content.appendChild(loadingCard('Memuat riwayat…'));
  openDialog({
    title: `Riwayat stok ${product.name}`,
    content,
    wide: true,
    actions: [{ label: 'Tutup', kind: 'primary' }]
  });

  try {
    const rows = await service.listMovements(product.id, 100);
    clear(content);
    if (rows.length === 0) {
      content.appendChild(emptyState({
        title: 'Belum ada pergerakan',
        message: 'Stok awal, penjualan, opname, dan impor akan tampil di sini.',
        iconName: 'activity'
      }));
      return;
    }
    const list = el('div', { class: 'movement-list' });
    for (const movement of rows) {
      const item = el('div', { class: 'movement-item' });
      const main = el('div', { class: 'movement-main' });
      main.appendChild(el('div', {
        class: 'movement-title',
        text: `${MOVEMENT_LABELS[movement.type] || movement.type} · ${movement.qty > 0 ? '+' : ''}${movement.qty} ${product.baseUnitName}`
      }));
      main.appendChild(el('div', {
        class: 'movement-meta',
        text: `${formatDateTime(movement.at)} · ${movement.userName || 'Sistem'}`
      }));
      if (movement.reason) main.appendChild(el('div', { class: 'movement-meta', text: movement.reason }));
      item.appendChild(main);
      item.appendChild(el('div', {
        class: 'movement-stock mono',
        text: `${movement.before} → ${movement.after}`
      }));
      list.appendChild(item);
    }
    content.appendChild(list);
  } catch (error) {
    clear(content);
    content.appendChild(el('p', { class: 'text-danger', text: error.message }));
  }
}

/* ===== Kategori & satuan ===== */

function openMasterDialog({ onChanged }) {
  const content = el('div', { class: 'master-grid' });

  const categorySection = createMasterSection({
    title: 'Kategori',
    placeholder: 'Nama kategori baru',
    listFn: service.listCategories,
    createFn: service.createCategory,
    updateFn: service.updateCategory,
    archiveFn: service.archiveCategory,
    restoreFn: service.restoreCategory,
    onChanged
  });

  const unitSection = createMasterSection({
    title: 'Satuan',
    placeholder: 'Nama satuan baru',
    listFn: service.listUnits,
    createFn: service.createUnit,
    updateFn: service.updateUnit,
    archiveFn: service.archiveUnit,
    restoreFn: service.restoreUnit,
    onChanged
  });

  content.append(categorySection.card, unitSection.card);
  openDialog({
    title: 'Kategori & satuan',
    content,
    wide: true,
    actions: [{ label: 'Selesai', kind: 'primary' }]
  });

  categorySection.reload();
  unitSection.reload();
}

function createMasterSection({ title, placeholder, listFn, createFn, updateFn, archiveFn, restoreFn, onChanged }) {
  const card = el('div', { class: 'master-card' });
  card.appendChild(el('h3', { text: title }));

  const addForm = el('form', { class: 'master-add' });
  const input = el('input', { class: 'input', placeholder, maxlength: '60', 'aria-label': placeholder });
  const addButton = el('button', { type: 'submit', class: 'btn btn-secondary btn-sm', text: 'Tambah' });
  addForm.append(input, addButton);
  card.appendChild(addForm);

  const listHost = el('div', { class: 'master-list' });
  card.appendChild(listHost);

  const errors = errorBox();
  card.appendChild(errors.node);

  let editingId = null;

  async function reload() {
    clear(listHost);
    listHost.appendChild(loadingCard('Memuat…'));
    try {
      const rows = await listFn();
      clear(listHost);
      if (rows.length === 0) {
        listHost.appendChild(el('p', { class: 'text-muted', text: `Belum ada ${title.toLowerCase()}.` }));
        return;
      }
      for (const row of rows) {
        listHost.appendChild(renderRow(row));
      }
    } catch (error) {
      clear(listHost);
      listHost.appendChild(el('p', { class: 'text-danger', text: error.message }));
    }
  }

  function renderRow(row) {
    const item = el('div', { class: 'master-row' });

    if (editingId === row.id) {
      const editInput = el('input', { class: 'input', value: row.name, maxlength: '60' });
      const save = el('button', { type: 'button', class: 'btn btn-primary btn-sm', text: 'Simpan' });
      const cancel = el('button', { type: 'button', class: 'btn btn-secondary btn-sm', text: 'Batal' });
      save.addEventListener('click', async () => {
        errors.hide();
        try {
          await updateFn(row.id, { name: editInput.value });
          toast(`${title} diperbarui`, 'success');
          editingId = null;
          await reload();
          if (typeof onChanged === 'function') onChanged();
        } catch (error) {
          errors.show(error.message);
        }
      });
      cancel.addEventListener('click', () => {
        editingId = null;
        reload();
      });
      editInput.addEventListener('keydown', (event) => {
        if (event.key === 'Enter') {
          event.preventDefault();
          save.click();
        }
      });
      item.append(editInput, save, cancel);
      return item;
    }

    const name = el('div', { class: 'master-name', text: row.name });
    item.appendChild(name);
    if (row.archived) item.appendChild(el('span', { class: 'chip chip-warning', text: 'Arsip' }));

    const actions = el('div', { class: 'btn-row' });
    const edit = el('button', { type: 'button', class: 'btn btn-secondary btn-sm', text: 'Ubah' });
    edit.addEventListener('click', () => {
      editingId = row.id;
      reload();
    });
    actions.appendChild(edit);

    if (row.archived) {
      const restore = el('button', { type: 'button', class: 'btn btn-secondary btn-sm', text: 'Aktifkan' });
      restore.addEventListener('click', async () => {
        try {
          await restoreFn(row.id);
          toast(`${title} diaktifkan`, 'success');
          await reload();
          if (typeof onChanged === 'function') onChanged();
        } catch (error) {
          toast(error.message, 'danger');
        }
      });
      actions.appendChild(restore);
    } else {
      const archive = el('button', { type: 'button', class: 'btn btn-danger btn-sm', text: 'Arsipkan' });
      archive.addEventListener('click', async () => {
        const ok = await confirmDialog({
          title: `Arsipkan ${title.toLowerCase()}`,
          message: `Arsipkan ${row.name}? Data ini tidak bisa dipakai untuk barang baru.`,
          confirmText: 'Arsipkan',
          danger: true
        });
        if (!ok) return;
        try {
          await archiveFn(row.id);
          toast(`${title} diarsipkan`, 'success');
          await reload();
          if (typeof onChanged === 'function') onChanged();
        } catch (error) {
          toast(error.message, 'danger');
        }
      });
      actions.appendChild(archive);
    }

    item.appendChild(actions);
    return item;
  }

  addForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    errors.hide();
    addButton.disabled = true;
    try {
      await createFn({ name: input.value });
      toast(`${title} ditambahkan`, 'success');
      input.value = '';
      editingId = null;
      await reload();
      if (typeof onChanged === 'function') onChanged();
    } catch (error) {
      errors.show(error.message);
    } finally {
      addButton.disabled = false;
    }
  });

  return { card, reload };
}

/* ===== Impor CSV ===== */

function openImportDialog({ onImported }) {
  let lastText = '';
  let preview = null;
  let busy = false;

  const content = el('div', { class: 'import-panel' });
  content.appendChild(el('p', {
    class: 'text-muted',
    text: 'Berkas CSV: satu baris satu barang. Pemisah koma, titik koma, atau tab dideteksi otomatis. Excel: simpan sebagai CSV UTF-8 dulu.'
  }));

  const templateButton = el('button', { type: 'button', class: 'btn btn-secondary', text: 'Unduh template CSV' });
  templateButton.addEventListener('click', () => downloadText(CSV_TEMPLATE, 'template-impor-barang.csv'));

  const fileInput = el('input', {
    type: 'file',
    accept: '.csv,.txt,text/csv,text/plain',
    hidden: true
  });
  const fileButton = el('button', { type: 'button', class: 'btn btn-primary', text: 'Pilih berkas CSV' });
  fileButton.addEventListener('click', () => fileInput.click());

  const buttonRow = el('div', { class: 'btn-row' });
  buttonRow.append(fileButton, templateButton, fileInput);
  content.appendChild(buttonRow);

  const summary = el('div', { class: 'import-summary' });
  const previewHost = el('div', { class: 'import-preview' });
  const errors = errorBox();
  content.append(summary, errors.node, previewHost);

  function renderPreview() {
    clear(summary);
    clear(previewHost);
    if (!preview) return;
    if (!preview.ok) {
      summary.appendChild(el('div', { class: 'inline-note danger', text: preview.message }));
      return;
    }
    const delimiterLabel = preview.delimiter === '\t' ? 'tab' : preview.delimiter === ';' ? 'titik koma' : 'koma';
    summary.appendChild(el('div', {
      class: preview.failedCount > 0 ? 'inline-note warning' : 'inline-note',
      text: `${preview.validCount} valid, ${preview.failedCount} gagal dari ${preview.total} baris. Pemisah: ${delimiterLabel}.`
    }));

    const wrap = el('div', { class: 'table-wrap' });
    const table = el('table', { class: 'table' });
    const thead = el('thead');
    const headRow = el('tr');
    for (const label of ['Baris', 'Kode', 'Nama', 'Status', 'Keterangan']) {
      headRow.appendChild(el('th', { text: label }));
    }
    thead.appendChild(headRow);
    const tbody = el('tbody');
    for (const row of preview.rows) {
      const tr = el('tr');
      tr.appendChild(el('td', { text: String(row.line) }));
      tr.appendChild(el('td', { class: 'mono', text: row.normalized.code || '-' }));
      tr.appendChild(el('td', { text: row.normalized.name || '-' }));
      const statusCell = el('td');
      statusCell.appendChild(el('span', {
        class: `chip ${row.valid ? 'chip-success' : 'chip-danger'}`,
        text: row.valid ? 'Valid' : 'Gagal'
      }));
      tr.appendChild(statusCell);
      tr.appendChild(el('td', { text: row.errors.join(' ') || '-' }));
      tbody.appendChild(tr);
    }
    table.append(thead, tbody);
    wrap.appendChild(table);
    previewHost.appendChild(wrap);
  }

  fileInput.addEventListener('change', async () => {
    const file = fileInput.files?.[0];
    if (!file) return;
    errors.hide();
    clear(summary);
    clear(previewHost);
    summary.appendChild(loadingCard('Membaca berkas…'));
    try {
      lastText = await file.text();
      preview = await service.previewImport(lastText);
      clear(summary);
      renderPreview();
    } catch (error) {
      preview = null;
      clear(summary);
      errors.show(error.message);
    } finally {
      fileInput.value = '';
    }
  });

  openDialog({
    title: 'Impor barang dari CSV',
    content,
    wide: true,
    actions: [
      { label: 'Batal', kind: 'secondary' },
      {
        label: 'Impor baris valid',
        kind: 'primary',
        onClick: async ({ button }) => {
          if (busy) return false;
          if (!preview || !preview.ok) {
            errors.show('Pilih berkas CSV yang valid dulu.');
            return false;
          }
          if (preview.validCount === 0) {
            errors.show('Tidak ada baris valid untuk diimpor.');
            return false;
          }
          busy = true;
          button.disabled = true;
          errors.hide();
          try {
            const result = await service.commitImport(lastText);
            toast(`${result.imported} barang diimpor`, 'success');
            if (result.createdCategories || result.createdUnits) {
              toast(`${result.createdCategories} kategori dan ${result.createdUnits} satuan dibuat`, 'info');
            }
            if (typeof onImported === 'function') onImported();
            if (result.failed.length > 0) {
              setTimeout(() => openImportFailureDialog(result.failed), 150);
            }
            return true;
          } catch (error) {
            errors.show(error.message);
            return false;
          } finally {
            busy = false;
            button.disabled = false;
          }
        }
      }
    ]
  });
}

function openImportFailureDialog(failed) {
  const content = el('div');
  content.appendChild(el('p', {
    class: 'text-muted',
    text: `${failed.length} baris tidak diimpor. Perbaiki berkas lalu impor ulang baris tersebut.`
  }));
  const wrap = el('div', { class: 'table-wrap' });
  const table = el('table', { class: 'table' });
  const thead = el('thead');
  const headRow = el('tr');
  for (const label of ['Baris', 'Kode', 'Nama', 'Alasan']) headRow.appendChild(el('th', { text: label }));
  thead.appendChild(headRow);
  const tbody = el('tbody');
  for (const row of failed) {
    const tr = el('tr');
    tr.appendChild(el('td', { text: String(row.line) }));
    tr.appendChild(el('td', { class: 'mono', text: row.code || '-' }));
    tr.appendChild(el('td', { text: row.name || '-' }));
    tr.appendChild(el('td', { text: row.errors.join(' ') }));
    tbody.appendChild(tr);
  }
  table.append(thead, tbody);
  wrap.appendChild(table);
  content.appendChild(wrap);
  openDialog({
    title: 'Baris gagal diimpor',
    content,
    wide: true,
    actions: [{ label: 'Tutup', kind: 'primary' }]
  });
}
