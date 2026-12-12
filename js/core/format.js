// Format uang, tanggal, dan teks. Semua uang adalah bilangan bulat rupiah.

const rupiahFormatter = new Intl.NumberFormat('id-ID', {
  style: 'currency',
  currency: 'IDR',
  minimumFractionDigits: 0,
  maximumFractionDigits: 0
});

const dateTimeFormatter = new Intl.DateTimeFormat('id-ID', {
  timeZone: 'Asia/Jakarta',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit'
});

const dateFormatter = new Intl.DateTimeFormat('id-ID', {
  timeZone: 'Asia/Jakarta',
  day: '2-digit',
  month: 'long',
  year: 'numeric'
});

const timeFormatter = new Intl.DateTimeFormat('id-ID', {
  timeZone: 'Asia/Jakarta',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit'
});

export function rupiah(value) {
  const number = Math.round(Number(value) || 0);
  // Intl memberi "Rp 12.500" dengan spasi tak terlihat; rapatkan jadi "Rp12.500".
  return rupiahFormatter.format(number).replace(/\s/g, '');
}

// Ubah teks seperti "12.500" atau "Rp 12.500" menjadi 12500.
export function parseRupiah(text) {
  const digits = String(text ?? '').replace(/[^\d-]/g, '');
  if (!digits || digits === '-') return 0;
  return parseInt(digits, 10);
}

// Sisipkan titik tiap tiga digit, contoh 1000 -> "1.000", 1000000000 -> "1.000.000.000".
// Hanya digit yang dipakai; nol di depan dibuang. Teks kosong tetap kosong.
export function formatThousands(value) {
  const digits = String(value ?? '').replace(/\D/g, '').replace(/^0+(?=\d)/, '');
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

// Kunci tanggal lokal Jakarta, contoh 20261201. Dipakai untuk nomor nota dan laporan.
export function dateKey(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(date);
  const get = (type) => parts.find((part) => part.type === type)?.value ?? '';
  return `${get('year')}${get('month')}${get('day')}`;
}

export function formatDateTime(iso) {
  if (!iso) return '-';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '-';
  return dateTimeFormatter.format(date);
}

export function formatDate(iso) {
  if (!iso) return '-';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '-';
  return dateFormatter.format(date);
}

export function formatClock(date = new Date()) {
  return timeFormatter.format(date);
}

export function relativeDays(iso) {
  if (!iso) return null;
  const diff = Date.now() - new Date(iso).getTime();
  return Math.floor(diff / 86400000);
}

export function initials(name) {
  const text = String(name ?? '').trim();
  if (!text) return '?';
  const words = text.split(/\s+/);
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[1][0]).toUpperCase();
}
