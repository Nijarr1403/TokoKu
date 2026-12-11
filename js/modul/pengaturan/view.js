// Tampilan modul Pengaturan. Semua akses data lewat service.js.

import * as service from './service.js';
import { store } from '../../core/store.js';
import { ROLES } from '../../core/auth.js';
import { icon, el, clear, toast, openDialog, confirmDialog, emptyState } from '../../core/ui.js';
import { formatDateTime } from '../../core/format.js';
import { buildTestBytes, normalizePrinter, sendToBridge } from '../../core/rawbt.js';

let idCounter = 0;

function uid(prefix = 'f') {
  idCounter += 1;
  return `${prefix}-${idCounter}`;
}

function field(labelText, control, { span2 = false, hint = '' } = {}) {
  const wrapper = el('div', { class: `field${span2 ? ' span-2' : ''}` });
  if (!control.id) control.id = uid();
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

function cardHead(title, description, actionButton = null) {
  const head = el('div', { class: 'card-head' });
  const text = el('div', { class: 'card-head-text' });
  text.appendChild(el('h2', { text: title }));
  if (description) text.appendChild(el('p', { text: description }));
  head.appendChild(text);
  if (actionButton) head.appendChild(actionButton);
  return head;
}

function errorBox() {
  const node = el('div', { class: 'field error', hidden: true });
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

function loadingState() {
  return el('div', { class: 'card text-muted', text: 'Memuat data…' });
}

export function render(container) {
  clear(container);

  const sections = [
    { id: 'profil', label: 'Profil toko', iconName: 'store', build: buildProfile },
    { id: 'pengguna', label: 'Pengguna', iconName: 'kontak', build: buildUsers },
    { id: 'nota', label: 'Nota', iconName: 'nota', build: buildReceipt },
    { id: 'printer', label: 'Printer', iconName: 'printer', build: buildPrinter },
    { id: 'kasir', label: 'Kasir', iconName: 'kasir', build: buildCashierPolicy },
    { id: 'kunci', label: 'Kunci otomatis', iconName: 'lock', build: buildAutoLock },
    { id: 'backup', label: 'Backup & data', iconName: 'backup', build: buildBackup },
    { id: 'reset', label: 'Reset aplikasi', iconName: 'trash', build: buildReset },
    { id: 'log', label: 'Log aktivitas', iconName: 'activity', build: buildLogs }
  ];

  const nav = el('nav', { class: 'settings-nav', 'aria-label': 'Bagian pengaturan' });
  const body = el('div', { class: 'settings-body' });
  const page = el('div', { class: 'page' });
  const grid = el('div', { class: 'settings-grid' });
  grid.append(nav, body);
  page.appendChild(grid);
  container.appendChild(page);

  let token = 0;

  async function show(id) {
    const section = sections.find((item) => item.id === id) || sections[0];
    for (const button of nav.querySelectorAll('button')) {
      button.classList.toggle('active', button.dataset.section === section.id);
    }
    const currentToken = ++token;
    clear(body);
    body.appendChild(loadingState());
    try {
      const node = await section.build({ refresh: () => show(section.id) });
      if (currentToken !== token) return;
      clear(body);
      body.appendChild(node);
    } catch (error) {
      if (currentToken !== token) return;
      clear(body);
      const box = el('div', { class: 'card' });
      box.appendChild(el('h2', { text: 'Tidak bisa memuat bagian ini' }));
      box.appendChild(el('p', { class: 'text-muted', text: error.message }));
      const retry = el('button', { type: 'button', class: 'btn btn-secondary', text: 'Coba lagi' });
      retry.addEventListener('click', () => show(section.id));
      box.appendChild(retry);
      body.appendChild(box);
    }
  }

  for (const section of sections) {
    const button = el('button', { type: 'button', dataset: { section: section.id } });
    button.innerHTML = icon(section.iconName, 20);
    button.appendChild(document.createTextNode(section.label));
    button.addEventListener('click', () => show(section.id));
    nav.appendChild(button);
  }

  show('profil');
}

/* ===== Profil toko ===== */
async function buildProfile() {
  const settings = store.state.settings || (await service.getSettings());
  const form = el('form', { class: 'card' });
  form.appendChild(cardHead('Profil toko', 'Nama dan alamat ini tercetak di kepala nota.'));

  const grid = el('div', { class: 'form-grid' });
  const storeInput = el('input', { class: 'input', value: settings.storeName, maxlength: '60', required: true });
  const phoneInput = el('input', { class: 'input', value: settings.phone || '', maxlength: '30', inputmode: 'tel' });
  const addressInput = el('textarea', { class: 'textarea', maxlength: '200' });
  addressInput.value = settings.address || '';

  grid.append(
    field('Nama toko', storeInput),
    field('Telepon', phoneInput),
    field('Alamat', addressInput, { span2: true })
  );
  form.appendChild(grid);

  const errors = errorBox();
  form.appendChild(errors.node);

  const actions = el('div', { class: 'form-actions' });
  const save = el('button', { type: 'submit', class: 'btn btn-primary', text: 'Simpan profil' });
  actions.appendChild(save);
  form.appendChild(actions);

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    errors.hide();
    save.disabled = true;
    try {
      await service.saveProfile({
        storeName: storeInput.value,
        address: addressInput.value,
        phone: phoneInput.value
      });
      toast('Profil toko disimpan', 'success');
    } catch (error) {
      errors.show(error.message);
    } finally {
      save.disabled = false;
    }
  });

  return form;
}

/* ===== Pengguna ===== */
async function buildUsers({ refresh }) {
  const users = await service.listUsers();
  const card = el('div', { class: 'card' });
  const addButton = el('button', { type: 'button', class: 'btn btn-primary', text: 'Tambah pengguna' });
  addButton.addEventListener('click', () => openUserDialog({ onSaved: refresh }));
  card.appendChild(cardHead('Pengguna', 'Setiap pengguna punya PIN sendiri. Akun diarsipkan, bukan dihapus.', addButton));

  if (users.length === 0) {
    card.appendChild(emptyState({
      title: 'Belum ada pengguna',
      message: 'Tambahkan pengguna untuk memakai aplikasi.',
      iconName: 'kontak'
    }));
    return card;
  }

  const list = el('div', { class: 'list' });
  for (const user of users) {
    const row = el('div', { class: 'list-row' });
    row.appendChild(el('div', { class: 'avatar', text: user.name.slice(0, 2).toUpperCase() }));

    const main = el('div', { class: 'list-row-main' });
    main.appendChild(el('div', { class: 'list-row-title', text: user.name }));
    const chips = el('div', { class: 'btn-row', style: 'margin-top:4px' });
    chips.appendChild(el('span', {
      class: `chip ${user.role === 'admin' ? 'chip-info' : 'chip-neutral'}`,
      text: ROLES[user.role] || user.role
    }));
    if (user.archived) chips.appendChild(el('span', { class: 'chip chip-warning', text: 'Arsip' }));
    main.appendChild(chips);
    row.appendChild(main);

    const actions = el('div', { class: 'btn-row' });

    if (!user.archived) {
      const edit = el('button', { type: 'button', class: 'btn btn-secondary btn-sm', text: 'Ubah' });
      edit.addEventListener('click', () => openUserDialog({ user, onSaved: refresh }));
      actions.appendChild(edit);

      const pin = el('button', { type: 'button', class: 'btn btn-secondary btn-sm', text: 'Ubah PIN' });
      pin.addEventListener('click', () => openPinDialog({ user, onSaved: refresh }));
      actions.appendChild(pin);

      const archive = el('button', { type: 'button', class: 'btn btn-danger btn-sm', text: 'Arsipkan' });
      archive.addEventListener('click', async () => {
        const ok = await confirmDialog({
          title: 'Arsipkan pengguna',
          message: `Arsipkan ${user.name}? Pengguna tidak bisa masuk lagi, tetapi riwayat transaksinya tetap tersimpan.`,
          confirmText: 'Arsipkan',
          danger: true
        });
        if (!ok) return;
        try {
          await service.archiveUser(user.id);
          toast('Pengguna diarsipkan', 'success');
          refresh();
        } catch (error) {
          toast(error.message, 'danger');
        }
      });
      actions.appendChild(archive);
    } else {
      const activate = el('button', { type: 'button', class: 'btn btn-secondary btn-sm', text: 'Aktifkan' });
      activate.addEventListener('click', async () => {
        try {
          await service.restoreUser(user.id);
          toast('Pengguna diaktifkan kembali', 'success');
          refresh();
        } catch (error) {
          toast(error.message, 'danger');
        }
      });
      actions.appendChild(activate);
    }

    row.appendChild(actions);
    list.appendChild(row);
  }

  card.appendChild(list);
  return card;
}

function openUserDialog({ user = null, onSaved }) {
  const isEdit = Boolean(user);
  const nameInput = el('input', { class: 'input', value: user?.name || '', maxlength: '60', required: true });
  const roleSelect = selectControl([['kasir', ROLES.kasir], ['admin', ROLES.admin]], user?.role || 'kasir');

  const grid = el('div', { class: 'form-grid' });
  grid.append(
    field('Nama pengguna', nameInput, { span2: true }),
    field('Peran', roleSelect, {
      span2: true,
      hint: 'Admin bisa membuka semua menu. Kasir hanya menu operasional.'
    })
  );

  let pinInput = null;
  let pinConfirm = null;
  if (!isEdit) {
    pinInput = el('input', { class: 'input pin-input', type: 'password', inputmode: 'numeric', maxlength: '6', autocomplete: 'new-password', required: true });
    pinConfirm = el('input', { class: 'input pin-input', type: 'password', inputmode: 'numeric', maxlength: '6', autocomplete: 'new-password', required: true });
    grid.append(
      field('PIN (4–6 angka)', pinInput),
      field('Ulangi PIN', pinConfirm)
    );
  }

  const errors = errorBox();
  const content = el('div');
  content.append(grid, errors.node);

  openDialog({
    title: isEdit ? 'Ubah pengguna' : 'Tambah pengguna',
    content,
    actions: [
      { label: 'Batal', kind: 'secondary' },
      {
        label: 'Simpan',
        kind: 'primary',
        onClick: async () => {
          errors.hide();
          try {
            if (isEdit) {
              await service.updateUser({ id: user.id, name: nameInput.value, role: roleSelect.value });
              toast('Pengguna diperbarui', 'success');
            } else {
              if (pinInput.value !== pinConfirm.value) throw new Error('Ulangi PIN belum sama.');
              await service.createUser({ name: nameInput.value, role: roleSelect.value, pin: pinInput.value });
              toast('Pengguna ditambahkan', 'success');
            }
            if (typeof onSaved === 'function') onSaved();
            return true;
          } catch (error) {
            errors.show(error.message);
            return false;
          }
        }
      }
    ]
  });
}

function openPinDialog({ user, onSaved }) {
  const pinInput = el('input', { class: 'input pin-input', type: 'password', inputmode: 'numeric', maxlength: '6', autocomplete: 'new-password', required: true });
  const pinConfirm = el('input', { class: 'input pin-input', type: 'password', inputmode: 'numeric', maxlength: '6', autocomplete: 'new-password', required: true });
  const grid = el('div', { class: 'form-grid' });
  grid.append(
    field('PIN baru (4–6 angka)', pinInput, { span2: true }),
    field('Ulangi PIN baru', pinConfirm, { span2: true })
  );

  const errors = errorBox();
  const content = el('div');
  content.append(
    el('p', { class: 'text-muted', text: `Atur PIN baru untuk ${user.name}.` }),
    grid,
    errors.node
  );

  openDialog({
    title: 'Ubah PIN',
    content,
    actions: [
      { label: 'Batal', kind: 'secondary' },
      {
        label: 'Simpan PIN',
        kind: 'primary',
        onClick: async () => {
          errors.hide();
          try {
            if (pinInput.value !== pinConfirm.value) throw new Error('Ulangi PIN belum sama.');
            await service.resetPin(user.id, pinInput.value);
            toast('PIN diperbarui', 'success');
            if (typeof onSaved === 'function') onSaved();
            return true;
          } catch (error) {
            errors.show(error.message);
            return false;
          }
        }
      }
    ]
  });
}

/* ===== Nota ===== */
async function buildReceipt() {
  const settings = store.state.settings || (await service.getSettings());
  const form = el('form', { class: 'card' });
  form.appendChild(cardHead('Nota', 'Catatan kaki dan alamat pada struk thermal 58 mm.'));

  const footerInput = el('textarea', { class: 'textarea', maxlength: '200' });
  footerInput.value = settings.receipt.footer || '';
  const showAddress = el('input', { type: 'checkbox' });
  showAddress.checked = Boolean(settings.receipt.showAddress);
  const checkWrap = el('label', { class: 'btn-row', style: 'align-items:center;cursor:pointer' });
  checkWrap.append(showAddress, el('span', { text: 'Cetak alamat toko di nota' }));

  const grid = el('div', { class: 'form-grid' });
  grid.append(
    field('Catatan kaki', footerInput, { span2: true, hint: 'Contoh: Terima kasih telah berbelanja.' }),
    el('div', { class: 'field span-2' }, checkWrap)
  );
  form.appendChild(grid);

  const errors = errorBox();
  form.appendChild(errors.node);

  const actions = el('div', { class: 'form-actions' });
  const save = el('button', { type: 'submit', class: 'btn btn-primary', text: 'Simpan pengaturan nota' });
  actions.appendChild(save);
  form.appendChild(actions);

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    errors.hide();
    save.disabled = true;
    try {
      await service.saveReceipt({ footer: footerInput.value, showAddress: showAddress.checked });
      toast('Pengaturan nota disimpan', 'success');
    } catch (error) {
      errors.show(error.message);
    } finally {
      save.disabled = false;
    }
  });

  return form;
}

/* ===== Printer ===== */
async function buildPrinter() {
  const settings = store.state.settings || (await service.getSettings());
  const printer = settings.printer || {};
  const form = el('form', { class: 'card' });
  form.appendChild(cardHead('Printer thermal', 'Kirim nota langsung ke printer Bluetooth lewat AndroidRawBT atau WinRawBT.'));

  const modeSelect = selectControl([
    ['browser', 'Cetak lewat browser'],
    ['bridge', 'Bluetooth via bridge']
  ], printer.mode || 'browser');
  const hostInput = el('input', {
    class: 'input',
    value: printer.host || '127.0.0.1',
    maxlength: '100',
    autocomplete: 'off',
    spellcheck: 'false'
  });
  const portInput = el('input', {
    class: 'input',
    type: 'number',
    min: '1',
    max: '65535',
    value: String(printer.port || 8080),
    inputmode: 'numeric'
  });
  const widthSelect = selectControl([
    ['58', '58 mm (32 kolom)'],
    ['80', '80 mm (48 kolom)']
  ], printer.paperWidth || 58);

  const grid = el('div', { class: 'form-grid' });
  grid.append(
    field('Mode cetak', modeSelect, {
      span2: true,
      hint: 'Mode bridge mengirim ESC/POS langsung tanpa dialog browser.'
    }),
    field('Host bridge', hostInput, {
      hint: 'Gunakan 127.0.0.1 untuk AndroidRawBT di perangkat ini.'
    }),
    field('Port', portInput, { hint: 'Default AndroidRawBT: 8080.' }),
    field('Lebar kertas', widthSelect, {
      span2: true,
      hint: 'Menentukan jumlah kolom teks: 32 kolom untuk 58 mm, 48 kolom untuk 80 mm.'
    })
  );
  form.appendChild(grid);

  const origin = window.location.origin === 'null' ? 'file://' : window.location.origin;
  const hint = el('div', { class: 'inline-note' });
  hint.appendChild(el('strong', { text: 'Setup singkat. ' }));
  hint.appendChild(document.createTextNode(
    'Pair printer di pengaturan Bluetooth Android, buka AndroidRawBT, pilih printer, lalu Start Service. '
  ));
  hint.appendChild(document.createTextNode(
    'Aktifkan AllowAnyOrigin atau tambahkan origin '
  ));
  hint.appendChild(el('code', { text: origin }));
  hint.appendChild(document.createTextNode(
    ' ke AllowedOrigins. Saat Chrome meminta Local Network Access, pilih Allow. '
  ));
  hint.appendChild(document.createTextNode(
    'Kecualikan app bridge dari optimasi baterai agar service tidak dihentikan sistem.'
  ));
  form.appendChild(hint);

  const testStatus = el('div', { class: 'inline-note', hidden: true });
  form.appendChild(testStatus);

  const errors = errorBox();
  form.appendChild(errors.node);

  const actions = el('div', { class: 'form-actions' });
  const test = el('button', { type: 'button', class: 'btn btn-secondary', text: 'Tes koneksi' });
  const save = el('button', { type: 'submit', class: 'btn btn-primary', text: 'Simpan pengaturan printer' });
  actions.append(test, save);
  form.appendChild(actions);

  test.addEventListener('click', async () => {
    errors.hide();
    testStatus.hidden = true;
    const cleanHost = hostInput.value.trim();
    const cleanPort = Number(portInput.value);
    if (!cleanHost) {
      errors.show('Host bridge wajib diisi.');
      return;
    }
    if (!Number.isInteger(cleanPort) || cleanPort < 1 || cleanPort > 65535) {
      errors.show('Port harus antara 1 sampai 65535.');
      return;
    }

    const draft = {
      mode: 'bridge',
      host: cleanHost,
      port: cleanPort,
      paperWidth: Number(widthSelect.value)
    };
    const config = normalizePrinter(draft);
    test.disabled = true;
    test.textContent = 'Menguji…';
    try {
      const bytes = buildTestBytes(draft, settings.storeName);
      const result = await sendToBridge(bytes, draft);
      testStatus.className = 'inline-note';
      testStatus.textContent = `Koneksi berhasil. ${result.bytesSent} byte dikirim ke ${config.host}:${config.port}. Simpan pengaturan agar dipakai saat mencetak.`;
      testStatus.hidden = false;
      toast('Printer terhubung', 'success');
    } catch (error) {
      testStatus.className = 'inline-note danger';
      testStatus.textContent = error.message;
      testStatus.hidden = false;
      toast(error.message, 'danger');
    } finally {
      test.disabled = false;
      test.textContent = 'Tes koneksi';
    }
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    errors.hide();
    save.disabled = true;
    try {
      await service.savePrinter({
        mode: modeSelect.value,
        host: hostInput.value,
        port: portInput.value,
        paperWidth: widthSelect.value
      });
      toast('Pengaturan printer disimpan', 'success');
    } catch (error) {
      errors.show(error.message);
    } finally {
      save.disabled = false;
    }
  });

  return form;
}

/* ===== Kebijakan kasir ===== */
async function buildCashierPolicy() {
  const settings = store.state.settings || (await service.getSettings());
  const form = el('form', { class: 'card' });
  form.appendChild(cardHead('Kasir', 'Aturan penjualan yang berlaku untuk semua pengguna.'));

  const allowNegative = el('input', { type: 'checkbox' });
  allowNegative.checked = Boolean(settings.allowNegativeStock);
  const checkWrap = el('label', { class: 'btn-row', style: 'align-items:center;cursor:pointer' });
  checkWrap.append(allowNegative, el('span', { text: 'Izinkan menjual melebihi stok (stok minus)' }));

  const grid = el('div', { class: 'form-grid' });
  grid.appendChild(el('div', { class: 'field span-2' }, checkWrap));
  grid.appendChild(el('div', {
    class: 'hint span-2',
    text: 'Jika dimatikan, kasir tidak bisa menyimpan penjualan yang melebihi stok tersedia.'
  }));
  form.appendChild(grid);

  const errors = errorBox();
  form.appendChild(errors.node);

  const actions = el('div', { class: 'form-actions' });
  const save = el('button', { type: 'submit', class: 'btn btn-primary', text: 'Simpan aturan kasir' });
  actions.appendChild(save);
  form.appendChild(actions);

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    errors.hide();
    save.disabled = true;
    try {
      await service.saveStockPolicy({ allowNegativeStock: allowNegative.checked });
      toast('Aturan kasir disimpan', 'success');
    } catch (error) {
      errors.show(error.message);
    } finally {
      save.disabled = false;
    }
  });

  return form;
}

/* ===== Kunci otomatis ===== */
async function buildAutoLock() {
  const settings = store.state.settings || (await service.getSettings());
  const form = el('form', { class: 'card' });
  form.appendChild(cardHead('Kunci otomatis', 'Aplikasi kembali ke layar PIN setelah tidak dipakai selama waktu ini.'));

  const options = [[1, '1 menit'], [5, '5 menit'], [10, '10 menit'], [15, '15 menit'], [30, '30 menit'], [60, '60 menit']];
  const select = selectControl(options, settings.autoLockMinutes || 10);

  const grid = el('div', { class: 'form-grid' });
  grid.appendChild(field('Kunci setelah tidak aktif', select, { span2: true }));
  form.appendChild(grid);

  const errors = errorBox();
  form.appendChild(errors.node);

  const actions = el('div', { class: 'form-actions' });
  const save = el('button', { type: 'submit', class: 'btn btn-primary', text: 'Simpan' });
  actions.appendChild(save);
  form.appendChild(actions);

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    errors.hide();
    save.disabled = true;
    try {
      await service.saveAutoLock(select.value);
      toast('Kunci otomatis disimpan', 'success');
    } catch (error) {
      errors.show(error.message);
    } finally {
      save.disabled = false;
    }
  });

  return form;
}

/* ===== Backup & restore ===== */
async function buildBackup({ refresh }) {
  const settings = store.state.settings || (await service.getSettings());
  const reminder = service.backupReminder(settings);

  const card = el('div', { class: 'card' });
  card.appendChild(cardHead('Backup & data', 'Simpan salinan data ke berkas JSON, atau pulihkan dari berkas.'));

  if (reminder.needed) {
    card.appendChild(el('div', { class: 'inline-note warning', text: reminder.message }));
  } else {
    card.appendChild(el('div', { class: 'inline-note', text: reminder.message }));
  }

  const last = el('p', { class: 'text-muted' });
  last.textContent = settings.lastBackupAt
    ? `Backup terakhir: ${formatDateTime(settings.lastBackupAt)}`
    : 'Belum pernah backup.';
  card.appendChild(last);

  const actions = el('div', { class: 'btn-row' });
  const download = el('button', { type: 'button', class: 'btn btn-primary' });
  download.innerHTML = `${icon('download', 18)}<span>Unduh backup</span>`;
  download.addEventListener('click', async () => {
    download.disabled = true;
    try {
      const result = await service.backupNow();
      toast('Backup diunduh', 'success');
      if (result.filename) toast(result.filename, 'info');
      refresh();
    } catch (error) {
      toast(error.message, 'danger');
    } finally {
      download.disabled = false;
    }
  });
  actions.appendChild(download);

  const fileInput = el('input', { type: 'file', accept: 'application/json,.json', hidden: true });
  const restore = el('button', { type: 'button', class: 'btn btn-secondary' });
  restore.innerHTML = `${icon('restore', 18)}<span>Pulihkan dari berkas</span>`;
  restore.addEventListener('click', () => fileInput.click());
  actions.appendChild(restore);
  actions.appendChild(fileInput);
  card.appendChild(actions);

  card.appendChild(el('hr', { class: 'divider' }));
  const warn = el('div', { class: 'inline-note danger' });
  warn.appendChild(el('strong', { text: 'Perhatian. ' }));
  warn.appendChild(document.createTextNode('Restore menimpa seluruh data di perangkat ini. Cadangan data saat ini otomatis diunduh lebih dulu.'));
  card.appendChild(warn);

  fileInput.addEventListener('change', async () => {
    const file = fileInput.files?.[0];
    if (!file) return;
    try {
      const payload = await service.inspectBackupFile(file);
      const counts = {
        pengguna: payload.data.users?.length ?? 0,
        barang: payload.data.products?.length ?? 0,
        transaksi: (payload.data.sales?.length ?? 0) + (payload.data.purchases?.length ?? 0)
      };
      const ok = await confirmDialog({
        title: 'Pulihkan data dari backup',
        message: `Berkas ${file.name} berisi ${counts.pengguna} pengguna, ${counts.barang} barang, dan ${counts.transaksi} transaksi. Seluruh data saat ini akan diganti. Cadangan data saat ini akan diunduh otomatis. Lanjutkan?`,
        confirmText: 'Pulihkan data',
        danger: true
      });
      if (!ok) return;
      await service.restorePayload(payload);
      toast('Data dipulihkan. Memuat ulang…', 'success');
      setTimeout(() => window.location.reload(), 900);
    } catch (error) {
      toast(error.message, 'danger');
    } finally {
      fileInput.value = '';
    }
  });

  return card;
}

/* ===== Reset aplikasi ===== */

async function buildReset() {
  const form = el('form', { class: 'card', novalidate: true });
  form.addEventListener('submit', (event) => event.preventDefault());
  form.appendChild(cardHead(
    'Reset aplikasi',
    'Hapus seluruh data di perangkat ini lalu kembali ke layar setup awal.'
  ));

  const warn = el('div', { class: 'inline-note danger' });
  warn.appendChild(el('strong', { text: 'Tidak bisa dibatalkan. ' }));
  warn.appendChild(document.createTextNode(
    'Semua pengguna, barang, transaksi, dan pengaturan akan hilang. Unduh backup dulu di bagian Backup & data.'
  ));
  form.appendChild(warn);

  const phraseInput = el('input', {
    class: 'input',
    type: 'text',
    autocomplete: 'off',
    spellcheck: 'false',
    placeholder: service.RESET_PHRASE
  });
  form.appendChild(field(
    `Ketik ${service.RESET_PHRASE} untuk menyetujui`,
    phraseInput,
    { hint: 'Huruf besar atau kecil sama saja. Spasi berlebih diabaikan.' }
  ));

  const submit = el('button', { type: 'submit', class: 'btn btn-danger', text: 'Reset aplikasi' });
  submit.disabled = true;

  const isConfirmed = () => phraseInput.value.trim().replace(/\s+/g, ' ').toUpperCase() === service.RESET_PHRASE;
  phraseInput.addEventListener('input', () => {
    submit.disabled = !isConfirmed();
  });

  form.addEventListener('submit', async () => {
    if (!isConfirmed()) return;
    const ok = await confirmDialog({
      title: 'Reset aplikasi',
      message: 'Seluruh data di perangkat ini akan dihapus permanen. Lanjutkan?',
      confirmText: 'Hapus semua data',
      danger: true
    });
    if (!ok) return;

    submit.disabled = true;
    submit.textContent = 'Menghapus…';
    try {
      await service.resetApp(phraseInput.value);
      toast('Data dihapus. Memuat ulang…', 'success');
      setTimeout(() => window.location.reload(), 900);
    } catch (error) {
      toast(error.message, 'danger');
      submit.textContent = 'Reset aplikasi';
      submit.disabled = !isConfirmed();
    }
  });

  const actions = el('div', { class: 'btn-row' });
  actions.appendChild(submit);
  form.appendChild(actions);

  return form;
}

/* ===== Log aktivitas ===== */
async function buildLogs({ refresh }) {
  const logs = await service.listAuditLogs(100);
  const card = el('div', { class: 'card' });
  const refreshButton = el('button', { type: 'button', class: 'btn btn-secondary btn-sm', text: 'Muat ulang' });
  refreshButton.addEventListener('click', refresh);
  card.appendChild(cardHead('Log aktivitas', 'Catatan perubahan penting: pengguna, PIN, dan tindakan admin.', refreshButton));

  if (logs.length === 0) {
    card.appendChild(emptyState({
      title: 'Belum ada aktivitas',
      message: 'Perubahan penting akan muncul di sini.',
      iconName: 'activity'
    }));
    return card;
  }

  const list = el('div', { class: 'list' });
  for (const log of logs) {
    const item = el('div', { class: 'audit-item' });
    item.appendChild(el('span', { class: 'audit-dot' }));
    const main = el('div', { class: 'list-row-main' });
    main.appendChild(el('div', { text: log.action }));
    main.appendChild(el('div', { class: 'audit-meta', text: `${log.userName || 'Sistem'} · ${formatDateTime(log.at)}` }));
    if (log.note) main.appendChild(el('div', { class: 'audit-meta', text: log.note }));
    item.appendChild(main);
    list.appendChild(item);
  }
  card.appendChild(list);
  return card;
}
