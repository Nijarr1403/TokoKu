// Catatan transaksi: isian teks dengan chip isi cepat.
// Semua catatan opsional kecuali alasan void/opname yang tetap wajib diisi.

import { el } from './ui.js';

// Template per konteks. Ubah di sini kalau istilah toko berbeda.
export const NOTE_TEMPLATES = {
  shift: ['Tutup normal', 'Selisih kecil', 'Uang kurang', 'Uang lebih'],
  purchase: ['Restock', 'Stok awal', 'Tambah stok', 'Retur supplier'],
  emoney: ['Pulsa pelanggan', 'Token listrik', 'Paket data', 'Transfer saldo'],
  topup: ['Setor mitra', 'Tambah saldo', 'Koreksi setoran'],
  reconcile: ['Sesuai hitung fisik', 'Selisih sistem', 'Koreksi saldo'],
  opname: ['Hasil hitung fisik', 'Barang rusak', 'Barang hilang', 'Salah input'],
  debtPayment: ['Cicilan', 'Pelunasan', 'DP', 'Titip bayar'],
  contact: ['Langganan', 'Reseller', 'Toko sebelah', 'Ojek online'],
  voidSale: ['Salah input', 'Pelanggan batal', 'Dobel input', 'Uji coba'],
  voidPurchase: ['Salah input', 'Barang tidak jadi datang', 'Dobel input'],
  voidEmoney: ['Salah input', 'Transaksi gagal', 'Dobel input'],
  emoneyFailed: ['Pulsa gagal dari mitra', 'Saldo mitra habis', 'Nomor salah', 'Gangguan mitra']
};

let counter = 0;

export function noteField({
  context = '',
  label = 'Catatan',
  span2 = false,
  multiline = false,
  maxlength = 200,
  placeholder = 'Catatan (opsional)',
  value = '',
  hint = '',
  required = false
} = {}) {
  const id = `note-${++counter}`;
  const wrapper = el('div', { class: `field note-field${span2 ? ' span-2' : ''}` });
  wrapper.appendChild(el('label', { for: id, text: label }));

  const shared = {
    id,
    class: multiline ? 'textarea' : 'input',
    maxlength: String(maxlength),
    placeholder
  };
  if (required) {
    shared.required = true;
    shared['aria-required'] = 'true';
  }

  let control;
  if (multiline) {
    control = el('textarea', { ...shared, rows: '2' });
    control.value = value;
  } else {
    control = el('input', { ...shared, autocomplete: 'off', value });
  }
  wrapper.appendChild(control);

  const chips = [];
  const templates = NOTE_TEMPLATES[context] || [];
  if (templates.length > 0) {
    const presets = el('div', {
      class: 'note-presets',
      role: 'group',
      'aria-label': `Isi cepat ${label.toLowerCase()}`
    });
    for (const text of templates) {
      const chip = el('button', { type: 'button', class: 'chip chip-button note-chip', text });
      chip.addEventListener('click', () => {
        control.value = text;
        control.dispatchEvent(new Event('input', { bubbles: true }));
        control.focus();
        sync();
      });
      chips.push({ chip, text });
      presets.appendChild(chip);
    }
    wrapper.appendChild(presets);
  }

  function sync() {
    const current = control.value.trim();
    for (const item of chips) {
      item.chip.classList.toggle('selected', item.text === current);
    }
  }
  control.addEventListener('input', sync);
  if (hint) wrapper.appendChild(el('div', { class: 'hint', text: hint }));
  sync();

  return {
    node: wrapper,
    input: control,
    get value() {
      return control.value.trim();
    },
    clear() {
      control.value = '';
      sync();
    }
  };
}
