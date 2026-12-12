// Tampilan modul Kasir: katalog, keranjang, pembayaran, tahan, tutup kasir.

import * as service from './service.js';
import { computeCartTotals, validatePayment } from './logic.js';
import { openSaleReceipt, openShiftReceipt } from '../nota/receipt.js';
import { store } from '../../core/store.js';
import { noteField } from '../../core/note.js';
import { icon, el, clear, toast, openDialog, bindThousands, setThousands } from '../../core/ui.js';
import { rupiah, parseRupiah, formatDateTime, formatThousands } from '../../core/format.js';

let activeToken = 0;
let searchTimer = null;
let idCounter = 0;

function uid(prefix = 'kasir') {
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

function loadingCard(text = 'Memuat…') {
  return el('div', { class: 'card text-muted', text });
}

function baseTier(product) {
  return (product.unitTiers || []).find((tier) => tier.contains === 1) || product.unitTiers?.[0] || null;
}

function tierFor(product, tierId) {
  return (product.unitTiers || []).find((tier) => tier.id === tierId) || baseTier(product);
}

export async function render(container) {
  const token = ++activeToken;
  clear(container);
  container.appendChild(loadingCard('Memuat kasir…'));

  try {
    const categories = await service.listCategories();
    if (token !== activeToken) return;

    clear(container);
    const page = el('div', { class: 'page kasir-page' });
    const state = { search: '', categoryId: '' };
    let products = [];
    let cart = [];
    let noteDiscount = { type: 'nominal', value: 0 };
    let listToken = 0;

    const head = el('div', { class: 'page-head' });
    const headText = el('div', { class: 'page-head-text' });
    headText.appendChild(el('h1', { text: 'Kasir' }));
    headText.appendChild(el('p', { text: 'Pilih barang, atur jumlah dan diskon, lalu bayar.' }));
    head.appendChild(headText);

    const headActions = el('div', { class: 'btn-row' });
    const holdsButton = el('button', { type: 'button', class: 'btn btn-secondary', text: 'Transaksi ditahan' });
    holdsButton.addEventListener('click', () => openHoldsDialog({
      products: () => service.listCatalog({}),
      onResume: (hold) => {
        cart = hold.cart;
        noteDiscount = hold.noteDiscount;
        renderCart();
      }
    }));
    headActions.appendChild(holdsButton);
    head.appendChild(headActions);
    page.appendChild(head);

    const layout = el('div', { class: 'kasir-layout' });

    /* Panel kiri: katalog */
    const catalog = el('section', { class: 'card kasir-catalog', 'aria-label': 'Daftar barang' });
    const searchInput = el('input', {
      class: 'input',
      type: 'search',
      placeholder: 'Cari nama atau kode barang',
      'aria-label': 'Cari barang'
    });
    const categorySelect = el('select', { class: 'select', 'aria-label': 'Filter kategori' });
    const categoryOptions = [['', 'Semua kategori'], ...categories.map((category) => [category.id, category.name])];
    for (const [value, label] of categoryOptions) {
      categorySelect.appendChild(el('option', { value, text: label }));
    }

    const catalogTop = el('div', { class: 'kasir-toolbar' });
    catalogTop.append(searchInput, categorySelect);
    catalog.appendChild(catalogTop);

    const gridHost = el('div', { class: 'product-grid' });
    catalog.appendChild(gridHost);
    layout.appendChild(catalog);

    /* Panel kanan: keranjang */
    const cartPanel = el('section', { class: 'card kasir-cart', 'aria-label': 'Keranjang' });
    const cartHead = el('div', { class: 'cart-head' });
    cartHead.appendChild(el('h2', { text: 'Keranjang' }));
    const closeShiftButton = el('button', { type: 'button', class: 'btn btn-secondary btn-sm', text: 'Tutup kasir' });
    closeShiftButton.addEventListener('click', openCloseShiftDialog);
    cartHead.appendChild(closeShiftButton);
    cartPanel.appendChild(cartHead);

    const cartList = el('div', { class: 'cart-list' });
    cartPanel.appendChild(cartList);

    const noteDiscountRow = el('div', { class: 'discount-row cart-note-discount' });
    const noteType = el('select', { class: 'select', 'aria-label': 'Jenis diskon nota' });
    noteType.append(
      el('option', { value: 'nominal', text: 'Rp' }),
      el('option', { value: 'percent', text: '%' })
    );
    const noteValue = el('input', {
      class: 'input',
      inputmode: 'numeric',
      placeholder: 'Diskon nota',
      'aria-label': 'Diskon nota'
    });
    noteDiscountRow.append(el('span', { class: 'discount-label', text: 'Diskon nota' }), noteType, noteValue);
    bindThousands(noteValue, {
      onChange: () => {
        noteDiscount.value = parseRupiah(noteValue.value);
        renderTotals();
      }
    });
    cartPanel.appendChild(noteDiscountRow);

    const totalsBox = el('div', { class: 'cart-totals' });
    cartPanel.appendChild(totalsBox);

    const cartActions = el('div', { class: 'cart-actions' });
    const holdButton = el('button', { type: 'button', class: 'btn btn-secondary', text: 'Tahan' });
    holdButton.addEventListener('click', openHoldDialog);
    const payButton = el('button', { type: 'button', class: 'btn btn-primary pay-button', text: 'Bayar' });
    payButton.addEventListener('click', openPaymentDialog);
    cartActions.append(holdButton, payButton);
    cartPanel.appendChild(cartActions);

    layout.appendChild(cartPanel);
    page.appendChild(layout);
    container.appendChild(page);

    /* ===== Katalog ===== */

    async function loadProducts() {
      const current = ++listToken;
      clear(gridHost);
      gridHost.appendChild(loadingCard('Memuat barang…'));
      try {
        const rows = await service.listCatalog(state);
        if (current !== listToken || token !== activeToken) return;
        products = rows;
        clear(gridHost);
        if (rows.length === 0) {
          gridHost.appendChild(el('p', { class: 'text-muted', text: 'Barang tidak ditemukan.' }));
          return;
        }
        for (const product of rows) {
          gridHost.appendChild(renderProductCard(product));
        }
      } catch (error) {
        if (current !== listToken || token !== activeToken) return;
        clear(gridHost);
        gridHost.appendChild(el('p', { class: 'text-danger', text: error.message }));
      }
    }

    function renderProductCard(product) {
      const tier = baseTier(product);
      const card = el('button', {
        type: 'button',
        class: 'product-card',
        'aria-label': `Tambah ${product.name}`
      });
      card.appendChild(el('div', { class: 'product-card-name', text: product.name }));
      card.appendChild(el('div', { class: 'product-card-price', text: rupiah(tier?.sellPrice || 0) }));
      const foot = el('div', { class: 'product-card-foot' });
      foot.appendChild(el('span', { text: `Stok ${product.stock} ${product.baseUnitName}` }));
      if (product.stock === 0) foot.appendChild(el('span', { class: 'chip chip-danger', text: 'Habis' }));
      else if (product.stock <= product.minStock) foot.appendChild(el('span', { class: 'chip chip-warning', text: 'Menipis' }));
      card.appendChild(foot);
      card.addEventListener('click', () => {
        addToCart(product, tier);
      });
      return card;
    }

    function addToCart(product, tier) {
      if (!tier) {
        toast('Barang ini belum punya satuan.', 'danger');
        return;
      }
      const existing = cart.find((line) => line.product.id === product.id && line.tierId === tier.id);
      if (existing) {
        existing.qty += 1;
      } else {
        cart.push({
          lineId: uid('line'),
          product,
          tierId: tier.id,
          qty: 1,
          discountType: 'nominal',
          discountValue: 0
        });
      }
      renderCart();
    }

    /* ===== Keranjang ===== */

    function cartLinesForTotals() {
      return cart.map((line) => {
        const tier = tierFor(line.product, line.tierId);
        return {
          ...line,
          unitPrice: tier?.sellPrice || 0,
          discountType: line.discountType,
          discountValue: line.discountValue
        };
      });
    }

    function currentTotals() {
      return computeCartTotals(cartLinesForTotals(), noteDiscount);
    }

    function renderCart() {
      clear(cartList);
      if (cart.length === 0) {
        cartList.appendChild(el('div', {
          class: 'empty-state cart-empty',
          html: `${icon('kasir', 28)}<p>Keranjang kosong.</p><p class="text-muted">Ketuk barang di kiri untuk menambah.</p>`
        }));
      } else {
        for (const line of cart) {
          cartList.appendChild(renderCartLine(line));
        }
      }
      renderTotals();
    }

    function renderCartLine(line) {
      const tier = tierFor(line.product, line.tierId);
      const computed = computeCartTotals([{
        qty: line.qty,
        unitPrice: tier?.sellPrice || 0,
        discountType: line.discountType,
        discountValue: line.discountValue
      }], { type: 'nominal', value: 0 }).lines[0];

      const row = el('div', { class: 'cart-line' });
      const top = el('div', { class: 'cart-line-top' });
      const info = el('div', { class: 'cart-line-info' });
      info.appendChild(el('div', { class: 'cart-line-name', text: line.product.name }));
      info.appendChild(el('div', {
        class: 'cart-line-sub',
        text: `Stok ${line.product.stock} ${line.product.baseUnitName}`
      }));
      top.appendChild(info);
      const remove = el('button', {
        type: 'button',
        class: 'btn btn-ghost btn-icon btn-sm',
        'aria-label': `Hapus ${line.product.name}`
      });
      remove.innerHTML = icon('trash', 16);
      remove.addEventListener('click', () => {
        cart = cart.filter((item) => item.lineId !== line.lineId);
        renderCart();
      });
      top.appendChild(remove);
      row.appendChild(top);

      const controls = el('div', { class: 'cart-line-controls' });
      const unitSelect = el('select', { class: 'select', 'aria-label': `Satuan ${line.product.name}` });
      for (const item of line.product.unitTiers || []) {
        const option = el('option', { value: item.id, text: `${item.name} (isi ${item.contains})` });
        if (item.id === line.tierId) option.selected = true;
        unitSelect.appendChild(option);
      }
      unitSelect.addEventListener('change', () => {
        line.tierId = unitSelect.value;
        renderCart();
      });
      controls.appendChild(unitSelect);

      const qtyBox = el('div', { class: 'qty-control' });
      const minus = el('button', { type: 'button', class: 'btn btn-secondary btn-sm', text: '−', 'aria-label': 'Kurangi jumlah' });
      minus.addEventListener('click', () => {
        line.qty = Math.max(1, line.qty - 1);
        renderCart();
      });
      const qtyText = el('span', { class: 'qty-value', text: String(line.qty) });
      const plus = el('button', { type: 'button', class: 'btn btn-secondary btn-sm', text: '+', 'aria-label': 'Tambah jumlah' });
      plus.addEventListener('click', () => {
        line.qty += 1;
        renderCart();
      });
      qtyBox.append(minus, qtyText, plus);
      controls.appendChild(qtyBox);

      row.appendChild(controls);

      const discountRow = el('div', { class: 'discount-row' });
      const typeSelect = el('select', { class: 'select', 'aria-label': `Jenis diskon ${line.product.name}` });
      typeSelect.append(
        el('option', { value: 'nominal', text: 'Rp' }),
        el('option', { value: 'percent', text: '%' })
      );
      typeSelect.value = line.discountType;
      const valueInput = el('input', {
        class: 'input',
        inputmode: 'numeric',
        placeholder: 'Diskon',
        value: line.discountValue ? formatThousands(line.discountValue) : '',
        'aria-label': `Diskon ${line.product.name}`
      });
      typeSelect.addEventListener('change', () => {
        line.discountType = typeSelect.value;
        renderCart();
      });
      bindThousands(valueInput, {
        onChange: () => {
          line.discountValue = parseRupiah(valueInput.value);
          renderTotals();
        }
      });
      discountRow.append(el('span', { class: 'discount-label', text: 'Diskon' }), typeSelect, valueInput);
      row.appendChild(discountRow);

      const lineFoot = el('div', { class: 'cart-line-foot' });
      lineFoot.appendChild(el('span', {
        class: 'text-muted',
        text: `${line.qty} × ${rupiah(tier?.sellPrice || 0)}`
      }));
      if (computed.discount > 0) {
        lineFoot.appendChild(el('span', { class: 'text-danger', text: `−${rupiah(computed.discount)}` }));
      }
      lineFoot.appendChild(el('strong', { text: rupiah(computed.total) }));
      row.appendChild(lineFoot);
      return row;
    }

    function renderTotals() {
      const totals = currentTotals();
      clear(totalsBox);
      const sub = el('div', { class: 'total-row' });
      sub.append(el('span', { text: 'Subtotal' }), el('span', { text: rupiah(totals.subtotal) }));
      totalsBox.appendChild(sub);
      if (totals.lineDiscount > 0) {
        const line = el('div', { class: 'total-row' });
        line.append(el('span', { text: 'Diskon item' }), el('span', { text: `−${rupiah(totals.lineDiscount)}` }));
        totalsBox.appendChild(line);
      }
      if (totals.noteDiscount > 0) {
        const note = el('div', { class: 'total-row' });
        note.append(el('span', { text: 'Diskon nota' }), el('span', { text: `−${rupiah(totals.noteDiscount)}` }));
        totalsBox.appendChild(note);
      }
      const grand = el('div', { class: 'total-row total-grand' });
      grand.append(el('span', { text: 'Total' }), el('strong', { text: rupiah(totals.total) }));
      totalsBox.appendChild(grand);
      payButton.disabled = cart.length === 0;
    }

    noteType.addEventListener('change', () => {
      noteDiscount.type = noteType.value;
      renderTotals();
    });

    searchInput.addEventListener('input', () => {
      state.search = searchInput.value;
      if (searchTimer) clearTimeout(searchTimer);
      searchTimer = setTimeout(loadProducts, 150);
    });
    categorySelect.addEventListener('change', () => {
      state.categoryId = categorySelect.value;
      loadProducts();
    });

    /* ===== Tahan & lanjutkan ===== */

    function openHoldDialog() {
      if (cart.length === 0) {
        toast('Keranjang masih kosong', 'danger');
        return;
      }
      const labelInput = el('input', {
        class: 'input',
        maxlength: '40',
        placeholder: `Tahan ${formatDateTime(new Date().toISOString())}`
      });
      const errors = errorBox();
      const content = el('div', { class: 'form-grid' });
      content.append(
        field('Nama tahanan (opsional)', labelInput, { span2: true }),
        errors.node
      );
      openDialog({
        title: 'Tahan transaksi',
        content,
        actions: [
          { label: 'Batal', kind: 'secondary' },
          {
            label: 'Tahan',
            kind: 'primary',
            onClick: async ({ button }) => {
              errors.hide();
              button.disabled = true;
              try {
                await service.saveHold({ label: labelInput.value, cart, noteDiscount });
                cart = [];
                noteDiscount = { type: 'nominal', value: 0 };
                noteType.value = 'nominal';
                noteValue.value = '';
                renderCart();
                toast('Transaksi ditahan', 'success');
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

    async function openHoldsDialog({ products: loadAll, onResume }) {
      const content = el('div');
      content.appendChild(loadingCard('Memuat tahanan…'));
      const handle = openDialog({
        title: 'Transaksi ditahan',
        content,
        wide: true,
        actions: [{ label: 'Tutup', kind: 'secondary' }]
      });
      try {
        const holds = await service.listHolds();
        const allProducts = await loadAll();
        clear(content);
        if (holds.length === 0) {
          content.appendChild(el('p', { class: 'text-muted', text: 'Belum ada transaksi ditahan.' }));
          return;
        }
        for (const hold of holds) {
          const itemCount = hold.cart.reduce((sum, line) => sum + Number(line.qty || 0), 0);
          const row = el('div', { class: 'hold-row' });
          const info = el('div', { class: 'hold-info' });
          info.appendChild(el('div', { class: 'hold-title', text: hold.label }));
          info.appendChild(el('div', {
            class: 'hold-meta',
            text: `${itemCount} item · ${formatDateTime(hold.createdAt)} · ${hold.cashierName || '-'}`
          }));
          row.appendChild(info);

          const resume = el('button', { type: 'button', class: 'btn btn-primary btn-sm', text: 'Lanjutkan' });
          resume.addEventListener('click', () => {
            const lines = [];
            for (const line of hold.cart) {
              const product = allProducts.find((item) => item.id === line.productId);
              if (!product) continue;
              lines.push({
                lineId: uid('line'),
                product,
                tierId: line.tierId,
                qty: line.qty,
                discountType: line.discountType,
                discountValue: line.discountValue
              });
            }
            if (lines.length === 0) {
              toast('Barang pada tahanan sudah tidak tersedia.', 'danger');
              return;
            }
            cart = lines;
            noteDiscount = hold.noteDiscount || { type: 'nominal', value: 0 };
            noteType.value = noteDiscount.type;
            setThousands(noteValue, noteDiscount.value || '');
            renderCart();
            handle.close();
            service.removeHold(hold.id).catch(() => {});
            toast('Transaksi dilanjutkan', 'success');
          });
          row.appendChild(resume);

          const remove = el('button', { type: 'button', class: 'btn btn-danger btn-sm', text: 'Hapus' });
          remove.addEventListener('click', async () => {
            try {
              await service.removeHold(hold.id);
              row.remove();
              toast('Tahanan dihapus', 'success');
            } catch (error) {
              toast(error.message, 'danger');
            }
          });
          row.appendChild(remove);
          content.appendChild(row);
        }
      } catch (error) {
        clear(content);
        content.appendChild(el('p', { class: 'text-danger', text: error.message }));
      }
    }

    /* ===== Pembayaran ===== */

    function openPaymentDialog() {
      if (cart.length === 0) return;
      const totals = currentTotals();
      if (totals.total <= 0) {
        toast('Total nota Rp0. Periksa diskon.', 'danger');
        return;
      }

      let method = 'cash';
      let previousMethod = 'cash';
      let customerId = '';
      let customers = [];
      let pendingReceipt = null;

      const summary = el('div', { class: 'pay-summary' });
      summary.appendChild(el('span', { text: 'Total bayar' }));
      summary.appendChild(el('strong', { text: rupiah(totals.total) }));

      const methodRow = el('div', { class: 'method-row' });
      const methodButtons = new Map();
      for (const [value, label] of [['cash', 'Tunai'], ['transfer', 'QRIS/Transfer'], ['debt', 'Utang']]) {
        const button = el('button', { type: 'button', class: 'chip-button', text: label });
        button.setAttribute('aria-pressed', value === 'cash' ? 'true' : 'false');
        button.addEventListener('click', () => {
          method = value;
          updateMethods();
        });
        methodButtons.set(value, button);
        methodRow.appendChild(button);
      }

      const dynamic = el('div', { class: 'pay-dynamic' });
      const errors = errorBox();

      const moneyField = field('Uang tunai diterima', el('input', {
        class: 'input money-input',
        inputmode: 'numeric',
        placeholder: '0'
      }));
      const moneyInput = moneyField.querySelector('input');
      bindThousands(moneyInput, { onChange: () => updateMoney() });
      const changeBox = el('div', { class: 'pay-change' });
      const quickRow = el('div', { class: 'btn-row' });
      const pasButton = el('button', { type: 'button', class: 'btn btn-secondary btn-sm', text: 'Pas' });
      pasButton.addEventListener('click', () => {
        if (method === 'debt') setThousands(moneyInput, 0);
        else setThousands(moneyInput, totals.total);
        updateMoney();
      });
      const fiftyButton = el('button', { type: 'button', class: 'btn btn-secondary btn-sm', text: '50.000' });
      fiftyButton.addEventListener('click', () => {
        setThousands(moneyInput, 50000);
        updateMoney();
      });
      const hundredButton = el('button', { type: 'button', class: 'btn btn-secondary btn-sm', text: '100.000' });
      hundredButton.addEventListener('click', () => {
        setThousands(moneyInput, 100000);
        updateMoney();
      });
      quickRow.append(pasButton, fiftyButton, hundredButton);

      const keypad = el('div', { class: 'pay-keypad' });
      for (const digit of ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0']) {
        const button = el('button', { type: 'button', text: digit });
        button.addEventListener('click', () => {
          const digits = moneyInput.value.replace(/\D/g, '');
          setThousands(moneyInput, `${digits}${digit}`);
          updateMoney();
        });
        keypad.appendChild(button);
      }
      const backspace = el('button', { type: 'button', 'aria-label': 'Hapus angka' });
      backspace.innerHTML = icon('x', 18);
      backspace.addEventListener('click', () => {
        const digits = moneyInput.value.replace(/\D/g, '');
        setThousands(moneyInput, digits.slice(0, -1));
        updateMoney();
      });
      keypad.appendChild(backspace);

      const customerSelect = el('select', { class: 'select', id: 'pay-customer', 'aria-label': 'Pelanggan' });
      const newCustomerButton = el('button', { type: 'button', class: 'btn btn-secondary btn-sm', text: 'Pelanggan baru' });
      const customerBox = el('div', { class: 'customer-picker' });
      const customerRow = el('div', { class: 'btn-row' });
      customerRow.append(customerSelect, newCustomerButton);
      customerBox.appendChild(customerRow);

      const newCustomerHost = el('div', { class: 'new-customer-form', hidden: true });
      const newName = el('input', { class: 'input', placeholder: 'Nama pelanggan', maxlength: '60' });
      const newPhone = el('input', { class: 'input', placeholder: 'Telepon (opsional)', maxlength: '30', inputmode: 'tel' });
      const saveCustomer = el('button', { type: 'button', class: 'btn btn-secondary btn-sm', text: 'Simpan pelanggan' });
      const cancelCustomer = el('button', { type: 'button', class: 'btn btn-ghost btn-sm', text: 'Batal' });
      const newCustomerActions = el('div', { class: 'btn-row' });
      newCustomerActions.append(saveCustomer, cancelCustomer);
      newCustomerHost.append(newName, newPhone, newCustomerActions);
      customerBox.appendChild(newCustomerHost);

      const customerField = el('div', { class: 'field span-2' });
      customerField.append(el('label', { for: 'pay-customer', text: 'Pelanggan untuk utang' }), customerBox);
      const dueInput = el('input', { class: 'input', type: 'date' });
      const dueField = field('Jatuh tempo utang (opsional)', dueInput, { span2: true });
      const debtNote = el('div', { class: 'inline-note span-2' });

      async function reloadCustomers() {
        customers = await service.listCustomers();
        clear(customerSelect);
        customerSelect.appendChild(el('option', { value: '', text: 'Pilih pelanggan' }));
        for (const customer of customers) {
          const option = el('option', { value: customer.id, text: customer.name });
          if (customer.id === customerId) option.selected = true;
          customerSelect.appendChild(option);
        }
      }

      customerSelect.addEventListener('change', () => {
        customerId = customerSelect.value;
        updateMoney();
      });
      newCustomerButton.addEventListener('click', () => {
        newCustomerHost.hidden = false;
        newName.focus();
      });
      cancelCustomer.addEventListener('click', () => {
        newCustomerHost.hidden = true;
        newName.value = '';
        newPhone.value = '';
      });
      saveCustomer.addEventListener('click', async () => {
        errors.hide();
        try {
          const customer = await service.createCustomer({ name: newName.value, phone: newPhone.value });
          customerId = customer.id;
          await reloadCustomers();
          newCustomerHost.hidden = true;
          newName.value = '';
          newPhone.value = '';
          updateMoney();
          toast('Pelanggan ditambahkan', 'success');
        } catch (error) {
          errors.show(error.message);
        }
      });

      const content = el('div', { class: 'pay-grid' });
      content.append(summary, methodRow);
      dynamic.appendChild(moneyField);
      dynamic.appendChild(quickRow);
      dynamic.appendChild(keypad);
      dynamic.appendChild(changeBox);
      dynamic.appendChild(customerField);
      dynamic.appendChild(dueField);
      dynamic.appendChild(debtNote);
      content.appendChild(dynamic);
      content.appendChild(errors.node);

      function paymentState() {
        const cash = parseRupiah(moneyInput.value);
        if (method === 'cash') {
          return validatePayment({ total: totals.total, method, cashTendered: cash });
        }
        if (method === 'debt') {
          return validatePayment({
            total: totals.total,
            method,
            cashTendered: cash,
            debtAmount: Math.max(0, totals.total - cash),
            customerId
          });
        }
        return validatePayment({ total: totals.total, method });
      }

      function updateMoney() {
        const cash = parseRupiah(moneyInput.value);
        clear(changeBox);
        if (method === 'cash') {
          const diff = cash - totals.total;
          if (diff >= 0) {
            changeBox.appendChild(el('span', { text: 'Kembalian' }));
            changeBox.appendChild(el('strong', { text: rupiah(diff) }));
          } else {
            changeBox.appendChild(el('span', { text: 'Kurang' }));
            changeBox.appendChild(el('strong', { class: 'text-danger', text: rupiah(-diff) }));
          }
        } else if (method === 'debt') {
          const debt = Math.max(0, totals.total - cash);
          changeBox.appendChild(el('span', { text: 'Sisa utang' }));
          changeBox.appendChild(el('strong', { text: rupiah(debt) }));
          if (cash > totals.total) {
            debtNote.textContent = 'Uang tunai melebihi total. Kurangi nominalnya.';
          } else if (debt > 0 && !customerId) {
            debtNote.textContent = 'Pilih pelanggan karena ada sisa utang.';
          } else {
            debtNote.textContent = debt > 0
              ? 'Sisa akan dicatat sebagai utang pelanggan.'
              : 'Lunas dengan uang tunai.';
          }
        }
        updatePayButton();
      }

      let payButtonRef = null;

      function updateMethods() {
        for (const [value, button] of methodButtons.entries()) {
          button.classList.toggle('selected', value === method);
          button.setAttribute('aria-pressed', value === method ? 'true' : 'false');
        }
        moneyField.hidden = method === 'transfer';
        quickRow.hidden = method === 'transfer';
        keypad.hidden = method === 'transfer';
        customerField.hidden = method !== 'debt';
        dueField.hidden = method !== 'debt';
        debtNote.hidden = method !== 'debt';
        changeBox.hidden = method === 'transfer';
        if (method === 'transfer') {
          changeBox.hidden = true;
        }
        if (method === 'cash') {
          setThousands(moneyInput, totals.total);
        } else if (method === 'debt' && previousMethod !== 'debt') {
          setThousands(moneyInput, 0);
        }
        previousMethod = method;
        updateMoney();
      }

      function updatePayButton() {
        if (!payButtonRef) return;
        const state = paymentState();
        payButtonRef.disabled = !state.ok;
      }

      reloadCustomers().catch(() => {});

      const handle = openDialog({
        title: 'Pembayaran',
        content,
        wide: true,
        onClose: () => {
          if (pendingReceipt) {
            setTimeout(() => onPaymentSuccess(pendingReceipt), 0);
          }
        },
        actions: [
          { label: 'Batal', kind: 'secondary' },
          {
            label: 'Bayar & simpan',
            kind: 'primary',
            onClick: async ({ button }) => {
              errors.hide();
              const state = paymentState();
              if (!state.ok) {
                errors.show(state.message);
                return false;
              }
              button.disabled = true;
              try {
                const result = await service.createSale({
                  items: cart.map((line) => ({
                    productId: line.product.id,
                    tierId: line.tierId,
                    qty: line.qty,
                    discountType: line.discountType,
                    discountValue: line.discountValue
                  })),
                  noteDiscount,
                  payment: {
                    method,
                    cashTendered: parseRupiah(moneyInput.value),
                    debtAmount: method === 'debt' ? Math.max(0, totals.total - parseRupiah(moneyInput.value)) : 0,
                    dueDate: method === 'debt' ? dueInput.value : '',
                    customerId
                  }
                });
                pendingReceipt = result;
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
      payButtonRef = handle.dialog.querySelector('.dialog-actions .btn-primary');
      updateMethods();
    }

    function onPaymentSuccess(result) {
      cart = [];
      noteDiscount = { type: 'nominal', value: 0 };
      noteType.value = 'nominal';
      noteValue.value = '';
      renderCart();
      loadProducts();
      toast('Transaksi disimpan', 'success');
      openSaleReceipt({
        sale: result.sale,
        items: result.items,
        settings: store.state.settings
      });
    }

    /* ===== Tutup kasir ===== */

    async function openCloseShiftDialog() {
      const content = el('div');
      content.appendChild(loadingCard('Menghitung kas…'));
      const handle = openDialog({
        title: 'Tutup kasir',
        content,
        wide: true,
        actions: [{ label: 'Batal', kind: 'secondary' }]
      });

      let preview;
      try {
        preview = await service.getShiftPreview();
      } catch (error) {
        clear(content);
        content.appendChild(el('p', { class: 'text-danger', text: error.message }));
        return;
      }

      clear(content);
      if (preview.existing) {
        const shift = preview.existing;
        const box = el('div', { class: 'form-grid' });
        box.appendChild(el('div', {
          class: 'inline-note span-2',
          text: `Kasir hari ini sudah ditutup oleh ${shift.cashierName}.`
        }));
        const summary = el('div', { class: 'shift-summary span-2' });
        const shiftRows = [
          lineItem('Modal awal', rupiah(shift.openingCash)),
          lineItem('Tunai penjualan', rupiah(shift.cashSales ?? shift.cashIn ?? 0))
        ];
        if (shift.cashCustomerDebt > 0) shiftRows.push(lineItem('Terima piutang', rupiah(shift.cashCustomerDebt)));
        if (shift.cashEmoney > 0) shiftRows.push(lineItem('E-money tunai', rupiah(shift.cashEmoney)));
        if (shift.cashPurchases > 0) shiftRows.push(lineItem('Bayar pembelian', `-${rupiah(shift.cashPurchases)}`));
        if (shift.cashSupplierDebt > 0) shiftRows.push(lineItem('Bayar hutang supplier', `-${rupiah(shift.cashSupplierDebt)}`));
        shiftRows.push(
          lineItem('Total sistem', rupiah(shift.systemCash)),
          lineItem('Uang fisik', rupiah(shift.physicalCash)),
          lineItem(
            shift.difference < 0 ? 'Kurang' : shift.difference > 0 ? 'Lebih' : 'Sesuai',
            rupiah(Math.abs(shift.difference))
          )
        );
        summary.append(...shiftRows);
        box.appendChild(summary);
        content.appendChild(box);
        handle.dialog.querySelector('.dialog-actions').appendChild(
          (() => {
            const print = el('button', { type: 'button', class: 'btn btn-primary', text: 'Cetak laporan' });
            print.addEventListener('click', () => {
              handle.close();
              openShiftReceipt({ shift, settings: store.state.settings });
            });
            return print;
          })()
        );
        return;
      }

      const openingInput = el('input', { class: 'input', inputmode: 'numeric', value: formatThousands(0) });
      const physicalInput = el('input', { class: 'input', inputmode: 'numeric', value: formatThousands(0) });
      const shiftNote = noteField({ context: 'shift', label: 'Catatan', multiline: true, span2: true });
      const live = el('div', { class: 'shift-summary span-2' });
      const errors = errorBox();

      function renderLive() {
        const opening = parseRupiah(openingInput.value);
        const physical = parseRupiah(physicalInput.value);
        const system = opening + preview.cashIn - preview.cashOut;
        const diff = physical - system;
        clear(live);
        const rows = [
          lineItem('Penjualan', `${preview.salesCount} nota · ${rupiah(preview.totalSales)}`),
          lineItem('Tunai penjualan', rupiah(preview.cashSales))
        ];
        if (preview.cashCustomerDebt > 0) rows.push(lineItem('Terima piutang', rupiah(preview.cashCustomerDebt)));
        if (preview.cashEmoney > 0) rows.push(lineItem('E-money tunai', rupiah(preview.cashEmoney)));
        if (preview.cashPurchases > 0) rows.push(lineItem('Bayar pembelian', `-${rupiah(preview.cashPurchases)}`));
        if (preview.cashSupplierDebt > 0) rows.push(lineItem('Bayar hutang supplier', `-${rupiah(preview.cashSupplierDebt)}`));
        rows.push(
          lineItem('Modal awal', rupiah(opening)),
          lineItem('Total sistem', rupiah(system)),
          lineItem('Uang fisik', rupiah(physical)),
          lineItem(diff < 0 ? 'Kurang' : diff > 0 ? 'Lebih' : 'Sesuai', rupiah(Math.abs(diff)))
        );
        live.append(...rows);
      }
      bindThousands(openingInput, { onChange: renderLive });
      bindThousands(physicalInput, { onChange: renderLive });

      const form = el('div', { class: 'form-grid' });
      form.append(
        el('div', {
          class: 'inline-note span-2',
          text: `Tutup kasir untuk ${preview.dateKey}. Pastikan semua transaksi hari ini sudah dimasukkan.`
        }),
        field('Modal awal laci', openingInput),
        field('Uang fisik dihitung', physicalInput),
        live,
        shiftNote.node,
        errors.node
      );
      content.appendChild(form);
      renderLive();

      const footer = handle.dialog.querySelector('.dialog-actions');
      const save = el('button', { type: 'button', class: 'btn btn-primary', text: 'Simpan & cetak' });
      footer.appendChild(save);
      save.addEventListener('click', async () => {
        errors.hide();
        save.disabled = true;
        try {
          const shift = await service.closeShift({
            openingCash: openingInput.value,
            physicalCash: physicalInput.value,
            note: shiftNote.value
          });
          handle.close();
          toast('Kasir ditutup', 'success');
          setTimeout(() => openShiftReceipt({ shift, settings: store.state.settings }), 0);
        } catch (error) {
          errors.show(error.message);
          save.disabled = false;
        }
      });
    }

    function lineItem(label, value) {
      const row = el('div', { class: 'total-row' });
      row.append(el('span', { text: label }), el('strong', { text: value }));
      return row;
    }

    renderCart();
    loadProducts();
  } catch (error) {
    if (token !== activeToken) return;
    clear(container);
    const card = el('div', { class: 'card' });
    card.appendChild(el('h2', { text: 'Kasir gagal dimuat' }));
    card.appendChild(el('p', { class: 'text-muted', text: error.message }));
    const retry = el('button', { type: 'button', class: 'btn btn-secondary', text: 'Coba lagi' });
    retry.addEventListener('click', () => render(container));
    card.appendChild(retry);
    container.appendChild(card);
  }
}

export function unmount() {
  activeToken += 1;
  if (searchTimer) {
    clearTimeout(searchTimer);
    searchTimer = null;
  }
}
