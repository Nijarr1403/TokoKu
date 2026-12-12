// Tampilan E-Money: transaksi, riwayat, saldo mitra, dan panel admin.

import * as service from './service.js';
import { openEmoneyReceipt, openCombinedReceipt } from '../nota/receipt.js';
import * as kontakService from '../kontak/service.js';
import { openContactForm } from '../kontak/view.js';
import { store } from '../../core/store.js';
import { noteField } from '../../core/note.js';
import { el, clear, toast, openDialog, confirmDialog, emptyState, icon, bindThousands } from '../../core/ui.js';
import { rupiah, parseRupiah, formatDate, formatDateTime, formatThousands } from '../../core/format.js';
import { paymentLabel } from '../kasir/logic.js';

let activeToken = 0;
let searchTimer = null;
let idCounter = 0;

function uid(prefix = 'emoney') {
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

function selectControl(options, value = '') {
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

function loadingCard(text = 'Memuat e-money…') {
  return el('div', { class: 'card text-muted', text });
}

function statusChip(status) {
  const labels = {
    success: 'Berhasil',
    pending: 'Pending',
    failed: 'Gagal',
    void: 'Void'
  };
  const classes = {
    success: 'chip-success',
    pending: 'chip-warning',
    failed: 'chip-danger',
    void: 'chip-neutral'
  };
  return el('span', { class: `chip ${classes[status] || 'chip-neutral'}`, text: labels[status] || status });
}

function formatBalance(value) {
  return rupiah(value);
}

export async function render(container) {
  const token = ++activeToken;
  clear(container);
  container.appendChild(loadingCard());

  try {
    const [categories, services, partners, customers] = await Promise.all([
      service.listCategories({ status: 'all' }),
      service.listServices({ status: 'all' }),
      service.listPartners({ status: 'all' }),
      kontakService.listCustomers({ status: 'active' })
    ]);
    if (token !== activeToken) return;

    const catalog = {
      categories,
      services,
      partners,
      customers
    };
    const state = {
      mode: 'transaksi',
      categoryId: categories.find((row) => !row.archived)?.id || '',
      selectedService: null,
      history: { search: '', dateKey: '', status: 'all' }
    };

    clear(container);
    const page = el('div', { class: 'page' });

    const head = el('div', { class: 'page-head' });
    const headText = el('div', { class: 'page-head-text' });
    headText.appendChild(el('h1', { text: 'E-money' }));
    headText.appendChild(el('p', {
      text: 'Jual pulsa, paket data, WiFi, dan tagihan. Saldo mitra terpotong otomatis.'
    }));
    head.appendChild(headText);

    const modeRow = el('div', { class: 'btn-row' });
    const transaksiMode = el('button', { type: 'button', class: 'chip-button selected', text: 'Transaksi', 'aria-pressed': 'true' });
    const riwayatMode = el('button', { type: 'button', class: 'chip-button', text: 'Riwayat', 'aria-pressed': 'false' });
    const panelMode = el('button', { type: 'button', class: 'chip-button', text: 'Panel Admin', 'aria-pressed': 'false' });
    modeRow.append(transaksiMode, riwayatMode);
    if (isAdmin()) modeRow.appendChild(panelMode);
    head.appendChild(modeRow);
    page.appendChild(head);

    const transaksiHost = el('div');
    const riwayatHost = el('div', { hidden: true });
    const panelHost = el('div', { hidden: true });
    page.append(transaksiHost, riwayatHost, panelHost);
    container.appendChild(page);

    function setMode(mode) {
      state.mode = mode;
      transaksiHost.hidden = mode !== 'transaksi';
      riwayatHost.hidden = mode !== 'riwayat';
      panelHost.hidden = mode !== 'panel';
      for (const [button, buttonMode] of [
        [transaksiMode, 'transaksi'],
        [riwayatMode, 'riwayat'],
        [panelMode, 'panel']
      ]) {
        button.classList.toggle('selected', buttonMode === mode);
        button.setAttribute('aria-pressed', buttonMode === mode ? 'true' : 'false');
      }
      if (mode === 'riwayat') loadHistory();
      if (mode === 'panel') loadPanel();
    }

    /* ===== Katalog transaksi ===== */

    const transaksiLayout = el('div', { class: 'emoney-layout' });
    const transaksiMain = el('div', { class: 'emoney-main' });
    const categoryCard = el('div', { class: 'card' });
    const categoryHead = el('div', { class: 'card-head' });
    const categoryText = el('div', { class: 'card-head-text' });
    categoryText.appendChild(el('h2', { text: 'Pilih kategori' }));
    categoryText.appendChild(el('p', { text: 'Ketuk kategori lalu pilih layanan yang dijual.' }));
    categoryHead.appendChild(categoryText);
    categoryCard.appendChild(categoryHead);
    const categoryRow = el('div', { class: 'emoney-categories' });
    categoryCard.appendChild(categoryRow);

    const serviceCard = el('div', { class: 'card' });
    const serviceHead = el('div', { class: 'card-head' });
    const serviceText = el('div', { class: 'card-head-text' });
    const serviceTitle = el('h2', { text: 'Layanan' });
    serviceText.append(serviceTitle, el('p', { text: 'Pilih layanan untuk mengisi form transaksi.' }));
    serviceHead.appendChild(serviceText);
    serviceCard.appendChild(serviceHead);
    const serviceRow = el('div', { class: 'emoney-services' });
    serviceCard.appendChild(serviceRow);

    const formHost = el('div');
    transaksiMain.append(categoryCard, serviceCard, formHost);
    const sideCard = el('div', { class: 'card emoney-side-card' });
    const sideHead = el('div', { class: 'card-head' });
    const sideText = el('div', { class: 'card-head-text' });
    sideText.appendChild(el('h2', { text: 'Saldo mitra' }));
    sideText.appendChild(el('p', { text: 'Saldo sistem yang dipakai untuk modal transaksi.' }));
    sideHead.appendChild(sideText);
    sideCard.appendChild(sideHead);
    const partnerBalanceHost = el('div', { class: 'partner-balance-list' });
    sideCard.appendChild(partnerBalanceHost);
    transaksiLayout.append(transaksiMain, sideCard);
    transaksiHost.appendChild(transaksiLayout);

    function activeCategories() {
      return catalog.categories.filter((row) => !row.archived);
    }

    function activeServices() {
      return catalog.services.filter((row) => !row.archived);
    }

    function activePartners() {
      return catalog.partners.filter((row) => !row.archived);
    }

    function activeCustomers() {
      return catalog.customers.filter((row) => !row.archived);
    }

    function renderCategoryButtons() {
      clear(categoryRow);
      const rows = activeCategories();
      if (rows.length === 0) {
        categoryRow.appendChild(emptyState({
          title: 'Belum ada kategori',
          message: isAdmin() ? 'Tambahkan kategori di Panel Admin.' : 'Minta Admin menambahkan kategori e-money.',
          iconName: 'emoney',
          action: isAdmin() ? { label: 'Buka Panel Admin', onClick: () => setMode('panel') } : null
        }));
        return;
      }
      for (const category of rows) {
        const count = activeServices().filter((row) => row.categoryId === category.id).length;
        const button = el('button', {
          type: 'button',
          class: `emoney-category${state.categoryId === category.id ? ' selected' : ''}`,
          'aria-pressed': state.categoryId === category.id ? 'true' : 'false'
        });
        button.append(
          el('strong', { text: category.name }),
          el('span', { text: `${count} layanan` })
        );
        button.addEventListener('click', () => {
          state.categoryId = category.id;
          renderCategoryButtons();
          renderServiceCards();
        });
        categoryRow.appendChild(button);
      }
    }

    function renderServiceCards() {
      clear(serviceRow);
      state.selectedService = null;
      const category = activeCategories().find((row) => row.id === state.categoryId);
      serviceTitle.textContent = category ? `Layanan · ${category.name}` : 'Layanan';
      if (!category) {
        serviceRow.appendChild(el('p', { class: 'text-muted', text: 'Pilih kategori terlebih dahulu.' }));
        renderServiceForm();
        return;
      }
      const rows = activeServices().filter((row) => row.categoryId === category.id);
      if (rows.length === 0) {
        serviceRow.appendChild(emptyState({
          title: 'Belum ada layanan',
          message: isAdmin() ? 'Tambahkan layanan di Panel Admin.' : 'Minta Admin menambahkan layanan.',
          iconName: 'emoney',
          action: isAdmin() ? { label: 'Buka Panel Admin', onClick: () => setMode('panel') } : null
        }));
        renderServiceForm();
        return;
      }
      for (const item of rows) {
        const total = Number(item.sellPrice || 0) + Number(item.adminFee || 0);
        const button = el('button', {
          type: 'button',
          class: 'emoney-service',
          'aria-label': `${item.name}, total ${rupiah(total)}`
        });
        button.append(
          el('strong', { text: item.name }),
          el('span', { text: rupiah(total) }),
          el('small', { text: `Admin ${rupiah(item.adminFee || 0)}` })
        );
        button.addEventListener('click', () => {
          state.selectedService = item;
          for (const node of serviceRow.querySelectorAll('.emoney-service')) {
            node.classList.toggle('selected', node === button);
          }
          renderServiceForm();
        });
        serviceRow.appendChild(button);
      }
      renderServiceForm();
    }

    function renderPartnerBalanceList() {
      clear(partnerBalanceHost);
      const rows = activePartners();
      if (rows.length === 0) {
        partnerBalanceHost.appendChild(el('p', { class: 'text-muted', text: 'Belum ada mitra.' }));
        return;
      }
      for (const partner of rows) {
        const row = el('div', { class: 'partner-balance-row' });
        row.append(
          el('span', { text: partner.name }),
          el('strong', { class: Number(partner.balance) <= 0 ? 'text-danger' : '', text: formatBalance(partner.balance) })
        );
        partnerBalanceHost.appendChild(row);
      }
    }

    function renderServiceForm() {
      clear(formHost);
      const selected = state.selectedService;
      if (!selected) {
        formHost.appendChild(el('div', {
          class: 'card text-muted',
          text: 'Pilih layanan di atas untuk mulai transaksi.'
        }));
        return;
      }
      const serviceRowItem = activeServices().find((row) => row.id === selected.id);
      if (!serviceRowItem) return;

      const partners = activePartners();
      const customers = activeCustomers();
      const form = el('form', { class: 'form-grid' });
      form.addEventListener('submit', (event) => event.preventDefault());

      const partnerSelect = selectControl(
        [['', 'Pilih mitra'], ...partners.map((partner) => [partner.id, `${partner.name} · ${rupiah(partner.balance)}`])],
        partners[0]?.id || ''
      );
      const refInput = el('input', {
        class: 'input',
        placeholder: 'Contoh: 081234567890',
        maxlength: '80',
        required: true
      });
      const nominalInput = el('input', {
        class: 'input',
        inputmode: 'numeric',
        value: formatThousands(serviceRowItem.sellPrice || 0)
      });
      const methodSelect = selectControl([
        ['cash', 'Tunai'],
        ['debt', 'Utang']
      ]);
      const customerSelect = selectControl(
        [['', 'Pilih pelanggan'], ...customers.map((customer) => [customer.id, customer.name])]
      );
      const newCustomerButton = el('button', { type: 'button', class: 'btn btn-secondary btn-sm', text: 'Pelanggan baru' });
      const customerRow = el('div', { class: 'input-row' }, [customerSelect, newCustomerButton]);
      const dueInput = el('input', { class: 'input', type: 'date' });
      const dueField = field('Jatuh tempo (opsional)', dueInput);
      const statusSelect = selectControl([
        ['success', 'Berhasil'],
        ['pending', 'Pending'],
        ['failed', 'Gagal']
      ], 'success');
      const txNote = noteField({ context: 'emoney', label: 'Catatan', multiline: true, span2: true });
      const summary = el('div', { class: 'emoney-summary span-2' });
      const errors = errorBox();

      const customerField = field('Pelanggan untuk utang', customerRow);
      const totalLabel = el('strong');

      function currentNominal() {
        return parseRupiah(nominalInput.value);
      }

      function updateSummary() {
        const nominal = currentNominal();
        const adminFee = Number(serviceRowItem.adminFee || 0);
        const total = nominal + adminFee;
        const profit = total - Number(serviceRowItem.basePrice || 0);
        clear(summary);
        summary.append(
          el('div', { class: 'emoney-summary-row' }, [el('span', { text: 'Nominal' }), el('strong', { text: rupiah(nominal) })]),
          el('div', { class: 'emoney-summary-row' }, [el('span', { text: 'Biaya admin' }), el('strong', { text: rupiah(adminFee) })]),
          el('div', { class: 'emoney-summary-row total' }, [el('span', { text: 'Total bayar' }), totalLabel])
        );
        totalLabel.textContent = rupiah(total);
        if (isAdmin()) {
          summary.append(
            el('div', { class: 'emoney-summary-row' }, [el('span', { text: 'Harga modal' }), el('strong', { text: rupiah(serviceRowItem.basePrice || 0) })]),
            el('div', { class: `emoney-summary-row${profit < 0 ? ' danger' : ''}` }, [el('span', { text: 'Laba' }), el('strong', { text: rupiah(profit) })])
          );
        }
      }

      function updateMethod() {
        const debt = methodSelect.value === 'debt';
        customerField.hidden = !debt;
        dueField.hidden = !debt;
        updateSummary();
      }

      methodSelect.addEventListener('change', updateMethod);
      bindThousands(nominalInput, { onChange: updateSummary });
      newCustomerButton.addEventListener('click', () => {
        openContactForm({
          type: 'customer',
          onSaved: async (record) => {
            catalog.customers = [...activeCustomers(), record].sort((a, b) => a.name.localeCompare(b.name, 'id'));
            const option = el('option', { value: record.id, text: record.name });
            customerSelect.appendChild(option);
            customerSelect.value = record.id;
            updateMethod();
          }
        });
      });

      form.append(
        el('div', { class: 'emoney-form-title span-2' }, [
          el('div', {}, [
            el('strong', { text: serviceRowItem.name }),
            el('span', { text: serviceRowItem.categoryName || '' })
          ])
        ]),
        field('Nomor/ID pelanggan', refInput),
        field('Mitra', partnerSelect),
        field('Nominal', nominalInput),
        field('Status transaksi', statusSelect),
        field('Pembayaran', methodSelect),
        customerField,
        dueField,
        txNote.node,
        summary,
        errors.node
      );

      const submit = el('button', { type: 'button', class: 'btn btn-primary span-2', text: 'Simpan transaksi' });
      submit.addEventListener('click', async () => {
        errors.hide();
        submit.disabled = true;
        try {
          const result = await service.createEmoneyTransaction({
            serviceId: serviceRowItem.id,
            partnerId: partnerSelect.value,
            customerRef: refInput.value,
            nominal: nominalInput.value,
            status: statusSelect.value,
            payment: {
              method: methodSelect.value,
              customerId: methodSelect.value === 'debt' ? customerSelect.value : '',
              dueDate: methodSelect.value === 'debt' ? dueInput.value : ''
            },
            note: txNote.value
          });
          toast('Transaksi e-money disimpan', 'success');
          await reloadCatalog();
          state.selectedService = null;
          renderCategoryButtons();
          renderServiceCards();
          renderPartnerBalanceList();
          openEmoneyReceipt({ transaction: result.transaction, settings: store.state.settings });
        } catch (error) {
          errors.show(error.message);
        } finally {
          submit.disabled = false;
        }
      });
      form.appendChild(submit);
      formHost.appendChild(el('div', { class: 'card emoney-form-card' }, [form]));
      updateMethod();
      updateSummary();
    }

    /* ===== Riwayat transaksi ===== */

    const historyCard = el('div', { class: 'card' });
    const historyHead = el('div', { class: 'card-head' });
    const historyText = el('div', { class: 'card-head-text' });
    historyText.appendChild(el('h2', { text: 'Riwayat transaksi e-money' }));
    historyText.appendChild(el('p', { text: 'Cari transaksi, cetak ulang, atau ubah status sesuai kewenangan.' }));
    historyHead.appendChild(historyText);
    historyCard.appendChild(historyHead);

    const historyToolbar = el('div', { class: 'toolbar-row' });
    const historySearch = el('input', {
      class: 'input',
      type: 'search',
      placeholder: 'Cari nomor, layanan, mitra, atau nomor pelanggan',
      'aria-label': 'Cari transaksi e-money'
    });
    const historyDate = el('input', { class: 'input', type: 'date', 'aria-label': 'Tanggal transaksi e-money' });
    const historyStatus = selectControl([
      ['all', 'Semua status'],
      ['success', 'Berhasil'],
      ['pending', 'Pending'],
      ['failed', 'Gagal'],
      ['void', 'Void']
    ]);
    historyToolbar.append(historySearch, historyDate, historyStatus);
    historyCard.appendChild(el('div', { class: 'toolbar' }, [historyToolbar]));
    const historyBody = el('div');
    historyCard.appendChild(historyBody);
    riwayatHost.appendChild(historyCard);

    let historyToken = 0;

    async function loadHistory() {
      const current = ++historyToken;
      clear(historyBody);
      historyBody.appendChild(loadingCard('Memuat riwayat…'));
      try {
        const rows = await service.listTransactions(state.history);
        if (current !== historyToken || token !== activeToken) return;
        clear(historyBody);
        historyBody.appendChild(renderHistory(rows));
      } catch (error) {
        if (current !== historyToken || token !== activeToken) return;
        clear(historyBody);
        const card = el('div', { class: 'card' });
        card.appendChild(el('p', { class: 'text-danger', text: error.message }));
        const retry = el('button', { type: 'button', class: 'btn btn-secondary btn-sm', text: 'Coba lagi' });
        retry.addEventListener('click', loadHistory);
        card.appendChild(retry);
        historyBody.appendChild(card);
      }
    }

    function renderHistory(rows) {
      if (rows.length === 0) {
        return emptyState({
          title: 'Belum ada transaksi e-money',
          message: 'Transaksi yang disimpan akan muncul di sini.',
          iconName: 'emoney'
        });
      }
      const wrap = el('div', { class: 'table-wrap' });
      const table = el('table', { class: 'table' });
      const thead = el('thead');
      const tr = el('tr');
      for (const label of ['Nomor', 'Waktu', 'Layanan', 'Mitra', 'Nomor/ID', 'Total', 'Pembayaran', 'Status', 'Aksi']) {
        tr.appendChild(el('th', { text: label }));
      }
      thead.appendChild(tr);
      const tbody = el('tbody');
      for (const row of rows) {
        const trBody = el('tr');
        trBody.appendChild(el('td', { class: 'mono', text: row.number }));
        trBody.appendChild(el('td', { text: formatDateTime(row.at) }));
        trBody.appendChild(el('td', { text: row.serviceName || '-' }));
        trBody.appendChild(el('td', { text: row.partnerName || '-' }));
        trBody.appendChild(el('td', { text: row.customerRef || '-' }));
        trBody.appendChild(el('td', { class: 'num', text: rupiah(row.total) }));
        trBody.appendChild(el('td', { text: paymentLabel(row.payment?.method) }));
        const statusCell = el('td');
        statusCell.appendChild(statusChip(row.status));
        trBody.appendChild(statusCell);
        const actionCell = el('td', { class: 'col-actions' });
        const actions = el('div', { class: 'btn-row btn-row-end' });
        const detailButton = el('button', { type: 'button', class: 'btn btn-secondary btn-sm', text: 'Detail' });
        detailButton.addEventListener('click', () => openTransactionDetail(row.id));
        actions.appendChild(detailButton);
        const printButton = el('button', { type: 'button', class: 'btn btn-secondary btn-sm', text: 'Cetak' });
        printButton.addEventListener('click', () => {
          openEmoneyReceipt({ transaction: row, settings: store.state.settings });
        });
        actions.appendChild(printButton);
        if (row.status === 'success') {
          const combineButton = el('button', {
            type: 'button',
            class: 'btn btn-secondary btn-sm',
            text: row.saleId ? 'Gabungan' : 'Gabung'
          });
          combineButton.addEventListener('click', () => {
            if (row.saleId) openCombinedFor(row);
            else openCombinePicker(row);
          });
          actions.appendChild(combineButton);
        }
        actionCell.appendChild(actions);
        trBody.appendChild(actionCell);
        tbody.appendChild(trBody);
      }
      table.append(thead, tbody);
      wrap.appendChild(table);
      return wrap;
    }

    async function openCombinedFor(transaction) {
      try {
        const data = await service.getCombinedData(transaction.id);
        if (!data.sale) throw new Error('Nota kasir tidak ditemukan.');
        openCombinedReceipt({
          sale: data.sale,
          items: data.items,
          emoney: data.transaction,
          settings: store.state.settings
        });
      } catch (error) {
        toast(error.message, 'danger');
      }
    }

    async function openCombinePicker(transaction) {
      let candidates;
      try {
        candidates = await service.listCombineSales(transaction.dateKey);
      } catch (error) {
        toast(error.message, 'danger');
        return;
      }
      if (candidates.length === 0) {
        toast('Tidak ada nota kasir hari ini.', 'info');
        return;
      }

      const select = el('select', { class: 'select' });
      select.appendChild(el('option', { value: '', text: 'Pilih nota kasir' }));
      for (const sale of candidates) {
        select.appendChild(el('option', {
          value: sale.id,
          text: `${sale.number} · ${formatDateTime(sale.at)} · ${rupiah(sale.total)}`
        }));
      }
      const preview = el('div', { class: 'inline-note span-2', hidden: true });
      const updatePreview = () => {
        const sale = candidates.find((item) => item.id === select.value);
        preview.hidden = !sale;
        if (sale) {
          preview.textContent = `${sale.number} oleh ${sale.cashierName || '-'} · ${rupiah(sale.total)}. Total gabungan ${rupiah(Number(sale.total || 0) + Number(transaction.total || 0))}.`;
        }
      };
      select.addEventListener('change', updatePreview);

      const errors = errorBox();
      const form = el('div', { class: 'form-grid' });
      form.append(
        el('p', {
          class: 'inline-note span-2',
          text: `Transaksi ${transaction.number} (${rupiah(transaction.total)}) akan dicetak bersama satu nota kasir hari ini.`
        }),
        field('Nota kasir', select, { span2: true }),
        preview,
        errors.node
      );

      openDialog({
        title: 'Gabung nota kasir',
        content: form,
        actions: [
          { label: 'Batal', kind: 'secondary' },
          {
            label: 'Gabung & cetak',
            kind: 'primary',
            onClick: async ({ button }) => {
              errors.hide();
              if (!select.value) {
                errors.show('Pilih nota kasir dulu.');
                return false;
              }
              button.disabled = true;
              try {
                await service.linkSale(transaction.id, select.value);
                toast('Nota digabung', 'success');
                await loadHistory();
                await openCombinedFor(transaction);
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

    async function openTransactionDetail(id) {
      let detail;
      try {
        detail = await service.getTransaction(id);
      } catch (error) {
        toast(error.message, 'danger');
        return;
      }
      const transaction = detail.transaction;
      const content = el('div', { class: 'detail-stack' });
      const meta = el('div', { class: 'detail-meta' });
      meta.append(
        detailItem('Nomor', transaction.number),
        detailItem('Waktu', formatDateTime(transaction.at)),
        detailItem('Status', service.transactionStatusLabel(transaction.status)),
        detailItem('Kategori', transaction.categoryName || '-'),
        detailItem('Layanan', transaction.serviceName || '-'),
        detailItem('Mitra', transaction.partnerName || '-'),
        detailItem('Nomor/ID pelanggan', transaction.customerRef || '-'),
        detailItem('Pelanggan', transaction.customerName || '-'),
        detailItem('Total', rupiah(transaction.total)),
        detailItem('Pembayaran', paymentLabel(transaction.payment?.method))
      );
      if (isAdmin()) {
        meta.append(
          detailItem('Harga modal', rupiah(transaction.basePrice)),
          detailItem('Laba', rupiah(transaction.profit))
        );
      }
      content.appendChild(meta);
      if (transaction.note) content.appendChild(el('div', { class: 'inline-note', text: transaction.note }));
      if (transaction.failedNote) content.appendChild(el('div', { class: 'inline-note danger', text: `Alasan gagal: ${transaction.failedNote}` }));
      if (transaction.voidReason) content.appendChild(el('div', { class: 'inline-note danger', text: `Void: ${transaction.voidReason}` }));
      if (detail.debts.length > 0) {
        const debt = detail.debts[0];
        content.appendChild(el('div', {
          class: 'inline-note warning',
          text: `Utang pelanggan ${rupiah(debt.remaining)} · ${debt.status === 'open' ? 'belum lunas' : debt.status}`
        }));
      }

      if (detail.sale) {
        content.appendChild(el('div', {
          class: 'inline-note',
          text: `Digabung dengan nota ${detail.sale.number} (${rupiah(detail.sale.total)}).`
        }));
      }

      const actions = [
        { label: 'Tutup', kind: 'secondary' },
        {
          label: 'Salinan',
          kind: 'secondary',
          onClick: () => {
            openEmoneyReceipt({ transaction, settings: store.state.settings, copy: true });
            return false;
          }
        },
        {
          label: 'Cetak',
          kind: 'primary',
          onClick: () => {
            openEmoneyReceipt({ transaction, settings: store.state.settings });
            return false;
          }
        }
      ];
      if (transaction.status === 'success') {
        if (detail.sale) {
          actions.push({
            label: 'Cetak gabungan',
            kind: 'secondary',
            onClick: () => {
              openCombinedFor(transaction);
              return false;
            }
          });
          actions.push({
            label: 'Lepas gabung',
            kind: 'secondary',
            onClick: async () => {
              try {
                await service.linkSale(transaction.id, null);
                toast('Gabungan dilepas', 'success');
                await loadHistory();
                return true;
              } catch (error) {
                toast(error.message, 'danger');
                return false;
              }
            }
          });
        } else {
          actions.push({
            label: 'Gabung nota',
            kind: 'secondary',
            onClick: () => {
              openCombinePicker(transaction);
              return false;
            }
          });
        }
      }
      if (isAdmin() && transaction.status === 'pending') {
        actions.push({
          label: 'Tandai berhasil',
          kind: 'primary',
          onClick: async () => {
            try {
              await service.markEmoneySuccess(transaction.id);
              toast('Transaksi ditandai berhasil', 'success');
              await loadHistory();
              return true;
            } catch (error) {
              toast(error.message, 'danger');
              return false;
            }
          }
        });
        actions.push({
          label: 'Tandai gagal',
          kind: 'danger',
          onClick: ({ close }) => {
            close();
            openFailedDialog(transaction, loadHistory);
            return false;
          }
        });
      }
      if (isAdmin() && transaction.status === 'success') {
        actions.push({
          label: 'Tandai gagal',
          kind: 'danger',
          onClick: ({ close }) => {
            close();
            openFailedDialog(transaction, loadHistory);
            return false;
          }
        });
      }
      if (isAdmin() && transaction.status !== 'void' && transaction.status !== 'failed') {
        actions.push({
          label: 'Void',
          kind: 'danger-solid',
          onClick: ({ close }) => {
            close();
            openVoidDialog(transaction, loadHistory);
            return false;
          }
        });
      }
      openDialog({ title: `Transaksi ${transaction.number}`, content, wide: true, actions });
    }

    function openFailedDialog(transaction, onDone) {
      const note = noteField({
        context: 'emoneyFailed',
        label: 'Alasan gagal',
        multiline: true,
        span2: true,
        placeholder: 'Contoh: pulsa gagal dari mitra'
      });
      const errors = errorBox();
      const content = el('div', { class: 'form-grid' });
      content.append(
        el('p', {
          class: 'inline-note danger span-2',
          text: 'Tandai gagal akan mengembalikan saldo mitra dan membatalkan pembayaran/utang terkait.'
        }),
        note.node,
        errors.node
      );
      openDialog({
        title: 'Tandai transaksi gagal',
        content,
        actions: [
          { label: 'Batal', kind: 'secondary' },
          {
            label: 'Tandai gagal',
            kind: 'danger-solid',
            onClick: async ({ button }) => {
              errors.hide();
              button.disabled = true;
              try {
                await service.markEmoneyFailed(transaction.id, note.value);
                toast('Transaksi ditandai gagal; saldo mitra dikembalikan', 'success');
                if (typeof onDone === 'function') await onDone();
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

    function openVoidDialog(transaction, onDone) {
      const reason = noteField({
        context: 'voidEmoney',
        label: 'Alasan void',
        multiline: true,
        span2: true,
        required: true,
        placeholder: 'Contoh: salah input nominal'
      });
      const errors = errorBox();
      const content = el('div', { class: 'form-grid' });
      content.append(
        el('p', {
          class: 'inline-note danger span-2',
          text: `Void ${transaction.number} akan mengembalikan saldo mitra dan membatalkan pembayaran atau utang terkait.`
        }),
        reason.node,
        errors.node
      );
      openDialog({
        title: 'Void transaksi e-money',
        content,
        actions: [
          { label: 'Batal', kind: 'secondary' },
          {
            label: 'Void transaksi',
            kind: 'danger-solid',
            onClick: async ({ button }) => {
              errors.hide();
              button.disabled = true;
              try {
                await service.voidEmoneyTransaction(transaction.id, reason.value);
                toast('Transaksi e-money dibatalkan', 'success');
                if (typeof onDone === 'function') await onDone();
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

    /* ===== Panel Admin ===== */

    let panelToken = 0;

    async function loadPanel() {
      const current = ++panelToken;
      clear(panelHost);
      panelHost.appendChild(loadingCard('Memuat panel admin…'));
      try {
        const [categories, services, partners] = await Promise.all([
          service.listCategories({ status: 'all' }),
          service.listServices({ status: 'all' }),
          service.listPartners({ status: 'all' })
        ]);
        if (current !== panelToken || token !== activeToken) return;
        catalog.categories = categories;
        catalog.services = services;
        catalog.partners = partners;
        clear(panelHost);
        panelHost.appendChild(renderPanel(categories, services, partners));
      } catch (error) {
        if (current !== panelToken || token !== activeToken) return;
        clear(panelHost);
        panelHost.appendChild(el('div', { class: 'card text-danger', text: error.message }));
      }
    }

    function renderPanel(categories, services, partners) {
      const grid = el('div', { class: 'emoney-admin-grid' });

      const categoryCardPanel = el('div', { class: 'card' });
      const categoryHeadPanel = el('div', { class: 'card-head' });
      const categoryTextPanel = el('div', { class: 'card-head-text' });
      categoryTextPanel.appendChild(el('h2', { text: 'Kategori' }));
      categoryTextPanel.appendChild(el('p', { text: 'Kategori tampil sebagai tombol di halaman transaksi.' }));
      categoryHeadPanel.appendChild(categoryTextPanel);
      const addCategory = el('button', { type: 'button', class: 'btn btn-primary btn-sm', text: 'Tambah' });
      addCategory.addEventListener('click', () => openCatalogForm('category', null, refreshAfterAdmin));
      categoryHeadPanel.appendChild(addCategory);
      categoryCardPanel.appendChild(categoryHeadPanel);
      const categoryList = el('div', { class: 'list' });
      for (const category of categories) {
        categoryList.appendChild(adminRow({
          title: category.name,
          sub: category.archived ? 'Arsip' : 'Aktif',
          archived: category.archived,
          onEdit: () => openCatalogForm('category', category, refreshAfterAdmin),
          onArchive: () => toggleCatalog('category', category, refreshAfterAdmin)
        }));
      }
      categoryCardPanel.appendChild(categoryList);
      grid.appendChild(categoryCardPanel);

      const serviceCardPanel = el('div', { class: 'card' });
      const serviceHeadPanel = el('div', { class: 'card-head' });
      const serviceTextPanel = el('div', { class: 'card-head-text' });
      serviceTextPanel.appendChild(el('h2', { text: 'Layanan' }));
      serviceTextPanel.appendChild(el('p', { text: 'Harga modal, harga jual, dan biaya admin.' }));
      serviceHeadPanel.appendChild(serviceTextPanel);
      const addService = el('button', { type: 'button', class: 'btn btn-primary btn-sm', text: 'Tambah' });
      addService.addEventListener('click', () => openCatalogForm('service', null, refreshAfterAdmin));
      serviceHeadPanel.appendChild(addService);
      serviceCardPanel.appendChild(serviceHeadPanel);
      const serviceList = el('div', { class: 'list' });
      for (const item of services) {
        serviceList.appendChild(adminRow({
          title: item.name,
          sub: `${item.categoryName || 'Tanpa kategori'} · modal ${rupiah(item.basePrice)} · jual ${rupiah(item.sellPrice)} · admin ${rupiah(item.adminFee)}`,
          archived: item.archived,
          onEdit: () => openCatalogForm('service', item, refreshAfterAdmin),
          onArchive: () => toggleCatalog('service', item, refreshAfterAdmin)
        }));
      }
      serviceCardPanel.appendChild(serviceList);
      grid.appendChild(serviceCardPanel);

      const partnerCardPanel = el('div', { class: 'card emoney-admin-partners' });
      const partnerHeadPanel = el('div', { class: 'card-head' });
      const partnerTextPanel = el('div', { class: 'card-head-text' });
      partnerTextPanel.appendChild(el('h2', { text: 'Mitra & saldo' }));
      partnerTextPanel.appendChild(el('p', { text: 'Top up, rekonsiliasi, dan arsipkan mitra.' }));
      partnerHeadPanel.appendChild(partnerTextPanel);
      const addPartner = el('button', { type: 'button', class: 'btn btn-primary btn-sm', text: 'Tambah' });
      addPartner.addEventListener('click', () => openCatalogForm('partner', null, refreshAfterAdmin));
      partnerHeadPanel.appendChild(addPartner);
      partnerCardPanel.appendChild(partnerHeadPanel);
      const partnerList = el('div', { class: 'list' });
      for (const partner of partners) {
        const row = el('div', { class: 'list-row' });
        const main = el('div', { class: 'list-row-main' });
        main.appendChild(el('div', { class: 'list-row-title', text: partner.name }));
        main.appendChild(el('div', {
          class: 'list-row-sub',
          text: `${partner.archived ? 'Arsip' : 'Aktif'} · saldo ${rupiah(partner.balance)}`
        }));
        row.appendChild(main);
        const actions = el('div', { class: 'btn-row btn-row-end' });
        if (!partner.archived) {
          const topUp = el('button', { type: 'button', class: 'btn btn-secondary btn-sm', text: 'Top up' });
          topUp.addEventListener('click', () => openTopUpDialog(partner, refreshAfterAdmin));
          actions.appendChild(topUp);
          const reconcile = el('button', { type: 'button', class: 'btn btn-secondary btn-sm', text: 'Rekonsiliasi' });
          reconcile.addEventListener('click', () => openReconcileDialog(partner, refreshAfterAdmin));
          actions.appendChild(reconcile);
          const ledger = el('button', { type: 'button', class: 'btn btn-secondary btn-sm', text: 'Riwayat saldo' });
          ledger.addEventListener('click', () => openLedgerDialog(partner));
          actions.appendChild(ledger);
        }
        const edit = el('button', { type: 'button', class: 'btn btn-secondary btn-sm', text: 'Ubah' });
        edit.addEventListener('click', () => openCatalogForm('partner', partner, refreshAfterAdmin));
        actions.appendChild(edit);
        const toggle = el('button', {
          type: 'button',
          class: `btn btn-sm ${partner.archived ? 'btn-secondary' : 'btn-danger'}`,
          text: partner.archived ? 'Aktifkan' : 'Arsipkan'
        });
        toggle.addEventListener('click', () => toggleCatalog('partner', partner, refreshAfterAdmin));
        actions.appendChild(toggle);
        row.appendChild(actions);
        partnerList.appendChild(row);
      }
      partnerCardPanel.appendChild(partnerList);
      grid.appendChild(partnerCardPanel);
      return grid;
    }

    function adminRow({ title, sub, archived, onEdit, onArchive }) {
      const row = el('div', { class: 'list-row' });
      const main = el('div', { class: 'list-row-main' });
      main.appendChild(el('div', { class: 'list-row-title', text: title }));
      main.appendChild(el('div', { class: 'list-row-sub', text: sub }));
      row.appendChild(main);
      const actions = el('div', { class: 'btn-row btn-row-end' });
      const edit = el('button', { type: 'button', class: 'btn btn-secondary btn-sm', text: 'Ubah' });
      edit.addEventListener('click', onEdit);
      actions.appendChild(edit);
      const toggle = el('button', {
        type: 'button',
        class: `btn btn-sm ${archived ? 'btn-secondary' : 'btn-danger'}`,
        text: archived ? 'Aktifkan' : 'Arsipkan'
      });
      toggle.addEventListener('click', onArchive);
      actions.appendChild(toggle);
      row.appendChild(actions);
      return row;
    }

    async function reloadCatalog() {
      const [categories, services, partners, customers] = await Promise.all([
        service.listCategories({ status: 'all' }),
        service.listServices({ status: 'all' }),
        service.listPartners({ status: 'all' }),
        kontakService.listCustomers({ status: 'active' })
      ]);
      catalog.categories = categories;
      catalog.services = services;
      catalog.partners = partners;
      catalog.customers = customers;
      if (state.categoryId && !categories.some((row) => row.id === state.categoryId && !row.archived)) {
        state.categoryId = categories.find((row) => !row.archived)?.id || '';
      }
    }

    async function refreshAfterAdmin() {
      await reloadCatalog();
      renderCategoryButtons();
      renderServiceCards();
      renderPartnerBalanceList();
      if (state.mode === 'panel') await loadPanel();
      if (state.mode === 'riwayat') await loadHistory();
    }

    function openCatalogForm(type, item, onDone) {
      const isEdit = Boolean(item);
      const label = type === 'category' ? 'kategori' : type === 'service' ? 'layanan' : 'mitra';
      const form = el('form', { class: 'form-grid' });
      form.addEventListener('submit', (event) => event.preventDefault());
      const nameInput = el('input', { class: 'input', value: item?.name || '', maxlength: '80', required: true });
      const errors = errorBox();
      const controls = [field('Nama', nameInput, { span2: true })];

      let categorySelect = null;
      let baseInput = null;
      let sellInput = null;
      let adminInput = null;
      if (type === 'service') {
        const options = catalog.categories
          .filter((row) => !row.archived || row.id === item?.categoryId)
          .map((row) => [row.id, row.archived ? `${row.name} (arsip)` : row.name]);
        if (options.length === 0) options.push(['', 'Belum ada kategori']);
        categorySelect = selectControl(options, item?.categoryId || options[0][0]);
        baseInput = el('input', { class: 'input', inputmode: 'numeric', value: formatThousands(item?.basePrice ?? 0) });
        sellInput = el('input', { class: 'input', inputmode: 'numeric', value: formatThousands(item?.sellPrice ?? 0) });
        adminInput = el('input', { class: 'input', inputmode: 'numeric', value: formatThousands(item?.adminFee ?? 0) });
        bindThousands(baseInput);
        bindThousands(sellInput);
        bindThousands(adminInput);
        controls.push(
          field('Kategori', categorySelect),
          field('Harga modal', baseInput),
          field('Harga jual', sellInput),
          field('Biaya admin', adminInput)
        );
      }
      controls.push(errors.node);
      form.append(...controls);

      openDialog({
        title: `${isEdit ? 'Ubah' : 'Tambah'} ${label} e-money`,
        content: form,
        wide: type === 'service',
        actions: [
          { label: 'Batal', kind: 'secondary' },
          {
            label: isEdit ? 'Simpan perubahan' : 'Tambah',
            kind: 'primary',
            onClick: async ({ button }) => {
              errors.hide();
              button.disabled = true;
              try {
                const payload = {
                  name: nameInput.value,
                  categoryId: categorySelect?.value || '',
                  basePrice: baseInput?.value ?? 0,
                  sellPrice: sellInput?.value ?? 0,
                  adminFee: adminInput?.value ?? 0
                };
                if (isEdit) {
                  if (type === 'category') await service.updateCategory(item.id, payload);
                  else if (type === 'service') await service.updateService(item.id, payload);
                  else await service.updatePartner(item.id, payload);
                } else if (type === 'category') await service.createCategory(payload);
                else if (type === 'service') await service.createService(payload);
                else await service.createPartner(payload);
                toast(`${label[0].toUpperCase()}${label.slice(1)} disimpan`, 'success');
                await onDone();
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

    async function toggleCatalog(type, item, onDone) {
      if (item.archived) {
        try {
          if (type === 'category') await service.restoreCategory(item.id);
          else if (type === 'service') await service.restoreService(item.id);
          else await service.restorePartner(item.id);
          toast('Data diaktifkan kembali', 'success');
          await onDone();
        } catch (error) {
          toast(error.message, 'danger');
        }
        return;
      }
      const label = type === 'category' ? 'kategori' : type === 'service' ? 'layanan' : 'mitra';
      const ok = await confirmDialog({
        title: `Arsipkan ${label}`,
        message: `Arsipkan ${item.name}? Data lama tetap tersimpan.`,
        confirmText: 'Arsipkan',
        danger: true
      });
      if (!ok) return;
      try {
        if (type === 'category') await service.archiveCategory(item.id);
        else if (type === 'service') await service.archiveService(item.id);
        else await service.archivePartner(item.id);
        toast(`${label[0].toUpperCase()}${label.slice(1)} diarsipkan`, 'success');
        await onDone();
      } catch (error) {
        toast(error.message, 'danger');
      }
    }

    function openTopUpDialog(partner, onDone) {
      const amount = el('input', { class: 'input', inputmode: 'numeric', value: '0' });
      bindThousands(amount);
      const note = noteField({ context: 'topup', label: 'Catatan' });
      const errors = errorBox();
      const form = el('div', { class: 'form-grid' });
      form.append(
        el('div', { class: 'inline-note span-2', text: `Saldo ${partner.name} saat ini ${rupiah(partner.balance)}.` }),
        field('Jumlah top up', amount),
        note.node,
        errors.node
      );
      openDialog({
        title: `Top up ${partner.name}`,
        content: form,
        actions: [
          { label: 'Batal', kind: 'secondary' },
          {
            label: 'Simpan top up',
            kind: 'primary',
            onClick: async ({ button }) => {
              errors.hide();
              button.disabled = true;
              try {
                await service.topUpPartner({ partnerId: partner.id, amount: amount.value, note: note.value });
                toast('Saldo mitra ditambah', 'success');
                await onDone();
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

    function openReconcileDialog(partner, onDone) {
      const actual = el('input', { class: 'input', inputmode: 'numeric', value: formatThousands(partner.balance || 0) });
      bindThousands(actual);
      const note = noteField({ context: 'reconcile', label: 'Catatan', placeholder: 'Contoh: hitung ulang aplikasi mitra' });
      const errors = errorBox();
      const form = el('div', { class: 'form-grid' });
      form.append(
        el('div', {
          class: 'inline-note warning span-2',
          text: `Saldo sistem ${partner.name} ${rupiah(partner.balance)}. Isi saldo aktual hasil rekonsiliasi.`
        }),
        field('Saldo aktual', actual),
        note.node,
        errors.node
      );
      openDialog({
        title: `Rekonsiliasi ${partner.name}`,
        content: form,
        actions: [
          { label: 'Batal', kind: 'secondary' },
          {
            label: 'Simpan rekonsiliasi',
            kind: 'primary',
            onClick: async ({ button }) => {
              errors.hide();
              button.disabled = true;
              try {
                await service.reconcilePartner({ partnerId: partner.id, actualBalance: actual.value, note: note.value });
                toast('Saldo mitra direkonsiliasi', 'success');
                await onDone();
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

    async function openLedgerDialog(partner) {
      let rows;
      try {
        rows = await service.listLedger({ partnerId: partner.id, limit: 100 });
      } catch (error) {
        toast(error.message, 'danger');
        return;
      }
      const content = el('div', { class: 'detail-stack' });
      if (rows.length === 0) {
        content.appendChild(el('p', { class: 'text-muted', text: 'Belum ada mutasi saldo.' }));
      } else {
        const wrap = el('div', { class: 'table-wrap' });
        const table = el('table', { class: 'table' });
        const thead = el('thead');
        const tr = el('tr');
        for (const label of ['Waktu', 'Tipe', 'Jumlah', 'Saldo', 'Catatan']) tr.appendChild(el('th', { text: label }));
        thead.appendChild(tr);
        const tbody = el('tbody');
        for (const row of rows) {
          const trBody = el('tr');
          trBody.appendChild(el('td', { text: formatDateTime(row.at) }));
          trBody.appendChild(el('td', { text: ledgerTypeLabel(row.type) }));
          trBody.appendChild(el('td', {
            class: `num ${row.amount < 0 ? 'text-danger' : ''}`,
            text: `${row.amount > 0 ? '+' : ''}${rupiah(row.amount)}`
          }));
          trBody.appendChild(el('td', { class: 'num', text: rupiah(row.balanceAfter) }));
          trBody.appendChild(el('td', { text: row.note || '-' }));
          tbody.appendChild(trBody);
        }
        table.append(thead, tbody);
        wrap.appendChild(table);
        content.appendChild(wrap);
      }
      openDialog({ title: `Riwayat saldo ${partner.name}`, content, wide: true, actions: [{ label: 'Tutup', kind: 'secondary' }] });
    }

    /* ===== Event & muat awal ===== */

    transaksiMode.addEventListener('click', () => setMode('transaksi'));
    riwayatMode.addEventListener('click', () => setMode('riwayat'));
    panelMode.addEventListener('click', () => setMode('panel'));
    historySearch.addEventListener('input', () => {
      state.history.search = historySearch.value;
      if (searchTimer) clearTimeout(searchTimer);
      searchTimer = setTimeout(loadHistory, 150);
    });
    historyDate.addEventListener('change', () => {
      state.history.dateKey = historyDate.value ? historyDate.value.replace(/-/g, '') : '';
      loadHistory();
    });
    historyStatus.addEventListener('change', () => {
      state.history.status = historyStatus.value;
      loadHistory();
    });

    renderCategoryButtons();
    renderServiceCards();
    renderPartnerBalanceList();
  } catch (error) {
    if (token !== activeToken) return;
    clear(container);
    const card = el('div', { class: 'card' });
    card.appendChild(el('h2', { text: 'E-money gagal dimuat' }));
    card.appendChild(el('p', { class: 'text-muted', text: error.message }));
    const retry = el('button', { type: 'button', class: 'btn btn-secondary', text: 'Coba lagi' });
    retry.addEventListener('click', () => render(container));
    card.appendChild(retry);
    container.appendChild(card);
  }
}

function detailItem(label, value) {
  return el('div', { class: 'detail-item' }, [
    el('span', { text: label }),
    el('strong', { text: value })
  ]);
}

function ledgerTypeLabel(type) {
  if (type === 'topup') return 'Top up';
  if (type === 'usage') return 'Pemakaian';
  if (type === 'refund') return 'Refund';
  if (type === 'reconciliation') return 'Rekonsiliasi';
  if (type === 'void') return 'Void';
  return type;
}

export function unmount() {
  activeToken += 1;
  if (searchTimer) {
    clearTimeout(searchTimer);
    searchTimer = null;
  }
}
