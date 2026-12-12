// Helper UI: ikon, toast, dialog, dan pembuat elemen.

import { formatThousands } from './format.js';

const ICONS = {
  dashboard: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  kasir: '<circle cx="9" cy="20" r="1.5"/><circle cx="18" cy="20" r="1.5"/><path d="M3 4h2l2.2 10.2a1.5 1.5 0 0 0 1.5 1.2h8.6a1.5 1.5 0 0 0 1.5-1.2L21 8H6"/>',
  stok: '<path d="M21 8l-9-5-9 5 9 5 9-5z"/><path d="M3 8v8l9 5 9-5V8"/><path d="M12 13v8"/>',
  pembelian: '<path d="M3 6h11v9H3z"/><path d="M14 9h4l3 3v3h-7z"/><circle cx="7" cy="18" r="1.6"/><circle cx="17.5" cy="18" r="1.6"/>',
  nota: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2V3z"/><path d="M9 8h6M9 12h6"/>',
  emoney: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 10h18M7 15h4"/>',
  kontak: '<circle cx="9" cy="8" r="3"/><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6"/><path d="M16 5.5a3 3 0 0 1 0 5.8M17 14c2.4.6 4 2.6 4 6"/>',
  utang: '<path d="M4 5a2 2 0 0 1 2-2h13v18H6a2 2 0 0 0-2 2z"/><path d="M8 7h7M8 11h7"/>',
  laporan: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  pengaturan: '<path d="M4 6h8M16 6h4M4 12h4M12 12h8M4 18h8M16 18h4"/><circle cx="14" cy="6" r="2"/><circle cx="8" cy="12" r="2"/><circle cx="12" cy="18" r="2"/>',
  logout: '<path d="M9 12h12"/><path d="M16 7l5 5-5 5"/><path d="M14 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h8"/>',
  lock: '<rect x="4" y="10" width="16" height="10" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  user: '<circle cx="12" cy="8" r="3.5"/><path d="M5 20c0-3.9 3.1-7 7-7s7 3.1 7 7"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  check: '<path d="M5 12l5 5 9-10"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  download: '<path d="M12 4v11"/><path d="M7 11l5 5 5-5"/><path d="M5 20h14"/>',
  upload: '<path d="M12 20V9"/><path d="M7 13l5-5 5 5"/><path d="M5 4h14"/>',
  alert: '<path d="M12 3l9 17H3z"/><path d="M12 9v5M12 17h.01"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14"/>',
  edit: '<path d="M4 20h4L20 8l-4-4L4 16z"/><path d="M13 6l5 5"/>',
  key: '<circle cx="8" cy="15" r="4"/><path d="M11 13l8-8M17 3l4 4M15 5l3 3"/>',
  store: '<path d="M4 10v10h16V10"/><path d="M3 10l2-6h14l2 6a3 3 0 0 1-6 0 3 3 0 0 1-6 0 3 3 0 0 1-6 0z"/>',
  activity: '<path d="M3 12h4l2 6 4-14 2 8h6"/>',
  search: '<circle cx="11" cy="11" r="6"/><path d="M16 16l4 4"/>',
  refresh: '<path d="M20 11a8 8 0 1 0-2.3 6.3"/><path d="M20 4v7h-7"/>',
  eye: '<path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12z"/><circle cx="12" cy="12" r="2.5"/>',
  backup: '<path d="M7 18a4 4 0 0 1 0-8 6 6 0 0 1 11.5-1.5A4 4 0 0 1 18 18"/><path d="M12 11v7M9 15l3 3 3-3"/>',
  restore: '<path d="M7 18a4 4 0 0 1 0-8 6 6 0 0 1 11.5-1.5A4 4 0 0 1 18 18"/><path d="M12 18v-7M9 14l3-3 3 3"/>',
  printer: '<path d="M7 8V4h10v4"/><rect x="4" y="8" width="16" height="8" rx="2"/><path d="M7 13h10v7H7z"/><path d="M8 11h.01"/>',
  chevron: '<path d="M9 6l6 6-6 6"/>'
};

export function icon(name, size = 22) {
  const paths = ICONS[name] || ICONS.activity;
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${paths}</svg>`;
}

export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// Buat elemen DOM singkat. attrs: class, text, html, on* sebagai fungsi.
export function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value === null || value === undefined || value === false) continue;
    if (key === 'class') node.className = value;
    else if (key === 'text') node.textContent = value;
    else if (key === 'html') node.innerHTML = value;
    else if (key === 'dataset') Object.assign(node.dataset, value);
    else if (key.startsWith('on') && typeof value === 'function') {
      node.addEventListener(key.slice(2).toLowerCase(), value);
    } else if (value === true) node.setAttribute(key, '');
    else node.setAttribute(key, value);
  }
  const list = Array.isArray(children) ? children : [children];
  for (const child of list) {
    if (child === null || child === undefined) continue;
    node.append(child.nodeType ? child : document.createTextNode(String(child)));
  }
  return node;
}

export function clear(node) {
  while (node.firstChild) node.removeChild(node.firstChild);
}

// Letakkan kursor sesudah sejumlah digit dari kiri.
function setCaretByDigits(input, digitCount) {
  const text = input.value;
  if (digitCount <= 0) {
    input.setSelectionRange(0, 0);
    return;
  }
  let seen = 0;
  for (let index = 0; index < text.length; index += 1) {
    if (text[index] >= '0' && text[index] <= '9') {
      seen += 1;
      if (seen === digitCount) {
        input.setSelectionRange(index + 1, index + 1);
        return;
      }
    }
  }
  input.setSelectionRange(text.length, text.length);
}

// Isi nilai angka dari kode tanpa memicu event input.
export function setThousands(input, value) {
  if (!input) return;
  const formatted = formatThousands(value);
  if (input.value !== formatted) input.value = formatted;
}

// Format titik ribuan langsung saat mengetik. Kursor tetap di posisi digit yang sama.
export function bindThousands(input, { onChange = null } = {}) {
  if (!input || input.dataset.thousandsBound === 'true') return input;
  input.dataset.thousandsBound = 'true';

  const emit = () => {
    if (typeof onChange === 'function') onChange();
  };

  input.addEventListener('input', (event) => {
    if (event.isComposing) return;
    const raw = input.value;
    const caret = input.selectionStart ?? raw.length;
    const digitsBefore = raw.slice(0, caret).replace(/\D/g, '').length;
    const formatted = formatThousands(raw);
    if (formatted === raw) {
      emit();
      return;
    }
    input.value = formatted;
    setCaretByDigits(input, Math.min(digitsBefore, formatted.replace(/\D/g, '').length));
    emit();
  });

  input.addEventListener('keydown', (event) => {
    if (event.key !== 'Backspace' && event.key !== 'Delete') return;
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const start = input.selectionStart;
    const end = input.selectionEnd;
    if (start === null || start !== end) return;
    const text = input.value;

    if (event.key === 'Backspace') {
      // Tepat sesudah titik: hapus digit sebelumnya, jangan biarkan titik kembali.
      if (start < 2 || text[start - 1] !== '.') return;
      const digitIndex = start - 2;
      if (text[digitIndex] < '0' || text[digitIndex] > '9') return;
      event.preventDefault();
      const digitsBefore = text.slice(0, digitIndex).replace(/\D/g, '').length;
      input.value = formatThousands(`${text.slice(0, digitIndex)}${text.slice(digitIndex + 1)}`);
      setCaretByDigits(input, digitsBefore);
      emit();
      return;
    }

    // Tombol Delete tepat sebelum titik: hapus digit sesudahnya.
    if (start >= text.length || text[start] !== '.') return;
    const digitIndex = start + 1;
    if (text[digitIndex] < '0' || text[digitIndex] > '9') return;
    event.preventDefault();
    const digitsBefore = text.slice(0, start).replace(/\D/g, '').length;
    input.value = formatThousands(`${text.slice(0, digitIndex)}${text.slice(digitIndex + 1)}`);
    setCaretByDigits(input, digitsBefore);
    emit();
  });

  return input;
}

export function toast(message, kind = 'info') {
  const root = document.getElementById('toast-root');
  if (!root) return;
  const iconName = kind === 'success' ? 'check' : kind === 'danger' ? 'alert' : 'activity';
  const node = el('div', { class: `toast toast-${kind}`, role: 'status', html: `${icon(iconName, 18)}<span></span>` });
  node.querySelector('span').textContent = message;
  root.appendChild(node);
  setTimeout(() => {
    node.style.opacity = '0';
    node.style.transition = 'opacity .2s ease';
    setTimeout(() => node.remove(), 220);
  }, 3000);
}

/*
 * Dialog umum. content bisa Node atau string HTML (string hanya untuk konten
 * internal yang sudah aman; teks pengguna harus di-escape lebih dulu).
 * actions: [{ label, kind, onClick }]. onClick mengembalikan false untuk
 * mencegah dialog tertutup.
 */
export function openDialog({ title = '', content = null, actions = [], wide = false, onClose = null }) {
  const root = document.getElementById('dialog-root');
  if (!root) return null;

  const dialog = el('dialog', { class: `dialog${wide ? ' dialog-wide' : ''}` });
  const body = el('div', { class: 'dialog-body' });
  if (title) body.appendChild(el('h2', { text: title }));
  if (content) {
    if (typeof content === 'string') {
      const wrapper = el('div', { html: content });
      body.appendChild(wrapper);
    } else {
      body.appendChild(content);
    }
  }

  const footer = el('div', { class: 'dialog-actions' });
  let closed = false;

  const close = (result) => {
    if (closed) return;
    closed = true;
    if (dialog.open) dialog.close();
    dialog.remove();
    if (typeof onClose === 'function') onClose(result);
  };

  for (const action of actions) {
    const kind = action.kind || 'secondary';
    const button = el('button', {
      type: 'button',
      class: `btn btn-${kind}`,
      text: action.label
    });
    button.addEventListener('click', async () => {
      if (typeof action.onClick === 'function') {
        const keepOpen = await action.onClick({ close, dialog, body, button });
        if (keepOpen === false) return;
      }
      close(action.value);
    });
    footer.appendChild(button);
  }

  dialog.append(body, footer);
  dialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    close(undefined);
  });
  dialog.addEventListener('close', () => {
    if (!closed) {
      closed = true;
      dialog.remove();
      if (typeof onClose === 'function') onClose(undefined);
    }
  });

  root.appendChild(dialog);
  dialog.showModal();
  return { dialog, body, close };
}

export function confirmDialog({
  title = 'Konfirmasi',
  message = '',
  confirmText = 'Ya, lanjutkan',
  cancelText = 'Batal',
  danger = false
} = {}) {
  return new Promise((resolve) => {
    let answered = false;
    const answer = (value) => {
      if (answered) return;
      answered = true;
      resolve(value);
    };
    const text = el('p', { text: message });
    openDialog({
      title,
      content: text,
      actions: [
        { label: cancelText, kind: 'secondary', onClick: () => answer(false) },
        { label: confirmText, kind: danger ? 'danger-solid' : 'primary', onClick: () => answer(true) }
      ],
      onClose: () => answer(false)
    });
  });
}

// Konten keadaan kosong yang dipakai modul placeholder.
export function emptyState({ title, message, iconName = 'activity', action = null }) {
  const wrap = el('div', { class: 'empty-state' });
  wrap.appendChild(el('div', { class: 'empty-icon', html: icon(iconName, 30) }));
  wrap.appendChild(el('h2', { text: title }));
  wrap.appendChild(el('p', { text: message }));
  if (action) {
    const button = el('button', { type: 'button', class: 'btn btn-secondary', text: action.label });
    button.addEventListener('click', action.onClick);
    wrap.appendChild(button);
  }
  return wrap;
}

// Kumpulkan data formulir menjadi objek biasa.
export function formValues(form) {
  const values = {};
  for (const [key, value] of new FormData(form).entries()) {
    values[key] = typeof value === 'string' ? value : value;
  }
  return values;
}
