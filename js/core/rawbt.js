// Klien cetak ESC/POS untuk AndroidRawBT / WinRawBT di http://127.0.0.1:8080/.
// Nota HTML yang sudah ada diubah menjadi byte ESC/POS, lalu dikirim ke bridge.

const ESC = 0x1b;
const GS = 0x1d;
const LF = 0x0a;

const DEFAULT_PRINTER = {
  mode: 'browser',
  host: '127.0.0.1',
  port: 8080,
  paperWidth: 58
};

const BRIDGE_TIMEOUT_MS = 20000;

function clampPort(value) {
  const port = Number(value);
  if (!Number.isInteger(port) || port < 1 || port > 65535) return DEFAULT_PRINTER.port;
  return port;
}

function cleanHost(value) {
  let host = String(value ?? '').trim();
  if (!host) return DEFAULT_PRINTER.host;
  host = host.replace(/^https?:\/\//i, '').replace(/\/.*$/, '');
  if (host.startsWith('[')) {
    const end = host.indexOf(']');
    if (end > 0) return host.slice(1, end);
  }
  const parts = host.split(':');
  if (parts.length === 2 && /^\d+$/.test(parts[1])) host = parts[0];
  if (host.toLowerCase() === 'localhost') return DEFAULT_PRINTER.host;
  return host || DEFAULT_PRINTER.host;
}

// Terima objek printer mentah dari pengaturan.
export function normalizePrinter(printer = {}) {
  const paperWidth = Number(printer.paperWidth) === 80 ? 80 : 58;
  return {
    mode: printer.mode === 'bridge' ? 'bridge' : 'browser',
    host: cleanHost(printer.host),
    port: clampPort(printer.port),
    paperWidth,
    columns: paperWidth === 80 ? 48 : 32
  };
}

// Terima objek settings lengkap dari store.
export function getPrinterSettings(settings = {}) {
  return normalizePrinter(settings?.printer || {});
}

export function bridgeUrl(printer = {}) {
  const config = normalizePrinter(printer);
  const host = config.host.includes(':') ? `[${config.host}]` : config.host;
  return `http://${host}:${config.port}/`;
}

// Ubah teks menjadi ASCII agar aman untuk codepage printer thermal.
export function toAscii(value) {
  return String(value ?? '')
    .replace(/\t/g, '    ')
    .replace(/\u00a0/g, ' ')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[—–−]/g, '-')
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/…/g, '...')
    .replace(/×/g, 'x')
    .replace(/[^\x20-\x7e\n]/g, '?');
}

export function wrapText(value, width) {
  const limit = Math.max(1, Math.floor(width));
  const source = toAscii(value);
  const lines = [];

  for (const raw of source.split('\n')) {
    const words = raw.split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      lines.push('');
      continue;
    }

    let line = '';
    for (const word of words) {
      if (word.length > limit) {
        if (line) {
          lines.push(line);
          line = '';
        }
        for (let index = 0; index < word.length; index += limit) {
          lines.push(word.slice(index, index + limit));
        }
        continue;
      }
      if (!line) {
        line = word;
      } else if (line.length + 1 + word.length <= limit) {
        line += ` ${word}`;
      } else {
        lines.push(line);
        line = word;
      }
    }
    if (line) lines.push(line);
  }

  return lines.length ? lines : [''];
}

// Susun label kiri dan nilai kanan dalam lebar kolom printer.
export function formatColumns(left, right, width) {
  const columns = Math.max(1, Math.floor(width));
  const label = toAscii(left).trim();
  const value = toAscii(right).trim();

  if (!value) return wrapText(label, columns);
  if (!label) return wrapText(value, columns).map((line) => line.padStart(columns));

  const valueLines = wrapText(value, columns);
  const firstValue = valueLines[0];

  if (valueLines.length === 1 && label.length + 1 + value.length <= columns) {
    return [label + ' '.repeat(columns - label.length - value.length) + value];
  }

  const output = wrapText(label, columns);
  const lastLabel = output.pop() || '';

  if (lastLabel.length + 1 + firstValue.length <= columns) {
    output.push(lastLabel + ' '.repeat(columns - lastLabel.length - firstValue.length) + firstValue);
  } else {
    if (lastLabel) output.push(lastLabel);
    output.push(firstValue.padStart(columns));
  }
  for (const extra of valueLines.slice(1)) output.push(extra.padStart(columns));

  return output;
}

function createWriter(columns) {
  const chunks = [];
  const encoder = new TextEncoder();

  function push(...bytes) {
    chunks.push(Uint8Array.from(bytes));
  }

  function write(value) {
    chunks.push(encoder.encode(toAscii(value)));
  }

  return {
    init() {
      push(ESC, 0x40);
    },
    line(value, { align = 0, bold = false } = {}) {
      push(ESC, 0x61, align);
      push(ESC, 0x45, bold ? 1 : 0);
      write(value);
      push(LF);
    },
    feed(lines = 1) {
      push(ESC, 0x64, Math.max(0, Math.min(255, Math.floor(lines))));
    },
    cut() {
      push(GS, 0x56, 0x42, 0x00);
    },
    bytes() {
      const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
      const output = new Uint8Array(total);
      let offset = 0;
      for (const chunk of chunks) {
        output.set(chunk, offset);
        offset += chunk.length;
      }
      return output;
    }
  };
}

function classList(node) {
  return new Set(String(node?.className || '').split(/\s+/).filter(Boolean));
}

// Ubah node .nota (hasil buildSaleReceipt dan sejenisnya) menjadi byte ESC/POS.
export function receiptToEscPos(node, { columns = 32, cut = true } = {}) {
  const width = Number(columns) === 48 ? 48 : 32;
  const writer = createWriter(width);
  writer.init();

  for (const child of Array.from(node?.children || [])) {
    const classes = classList(child);

    if (child.tagName === 'HR' || classes.has('nota-rule')) {
      writer.line('-'.repeat(width));
      continue;
    }

    if (classes.has('nota-bottom-space')) {
      writer.feed(4);
      continue;
    }

    if (classes.has('nota-line')) {
      const spans = Array.from(child.children || []);
      const left = spans[0]?.textContent ?? '';
      const right = spans[1]?.textContent ?? '';
      const bold = classes.has('nota-total');
      for (const line of formatColumns(left, right, width)) {
        writer.line(line, { bold });
      }
      continue;
    }

    if (classes.has('nota-item-name')) {
      for (const line of wrapText(child.textContent, width)) {
        writer.line(line);
      }
      continue;
    }

    if (classes.has('nota-center')) {
      const bold = classes.has('nota-title') || classes.has('nota-void') || classes.has('nota-copy');
      for (const line of wrapText(child.textContent, width)) {
        writer.line(line, { align: 1, bold });
      }
      continue;
    }

    for (const line of wrapText(child.textContent, width)) {
      writer.line(line);
    }
  }

  writer.feed(3);
  if (cut) writer.cut();
  return writer.bytes();
}

function formatStamp() {
  try {
    return new Intl.DateTimeFormat('id-ID', {
      timeZone: 'Asia/Jakarta',
      dateStyle: 'short',
      timeStyle: 'short'
    }).format(new Date());
  } catch {
    return new Date().toISOString();
  }
}

export function buildTestBytes(printer = {}, storeName = 'TokoKu') {
  const config = normalizePrinter(printer);
  const writer = createWriter(config.columns);
  writer.init();
  writer.line(storeName || 'TokoKu', { align: 1, bold: true });
  writer.line('TES KONEKSI', { align: 1, bold: true });
  writer.line('-'.repeat(config.columns));
  writer.line(`Kertas: ${config.paperWidth} mm / ${config.columns} kolom`);
  writer.line(`Bridge : ${config.host}:${config.port}`);
  writer.line(`Waktu  : ${formatStamp()}`);
  writer.line('-'.repeat(config.columns));
  writer.line('Printer siap dipakai.', { align: 1 });
  writer.feed(3);
  writer.cut();
  return writer.bytes();
}

function bridgeErrorMessage(status, payload, config) {
  const serverMessage = String(payload?.message || '').trim();
  if (status === 403) {
    return 'Origin PWA ditolak bridge (HTTP 403). Aktifkan AllowAnyOrigin atau tambahkan origin ini ke AllowedOrigins di AndroidRawBT.';
  }
  if (status === 400) {
    return serverMessage || 'Bridge menolak data cetak (HTTP 400).';
  }
  if (status === 500) {
    return serverMessage
      ? `Printer gagal: ${serverMessage}`
      : 'Printer tidak merespons. Pastikan printer menyala, dekat, dan Bluetooth aktif.';
  }
  return serverMessage || `Bridge menolak permintaan (HTTP ${status}) di ${config.host}:${config.port}.`;
}

export async function sendToBridge(bytes, printer = {}) {
  const config = normalizePrinter(printer);
  const url = bridgeUrl(config);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), BRIDGE_TIMEOUT_MS);

  try {
    const response = await fetch(url, {
      method: 'POST',
      mode: 'cors',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: bytes,
      signal: controller.signal
    });

    let payload = null;
    try {
      payload = await response.json();
    } catch {
      payload = null;
    }

    if (!response.ok || payload?.status === 'ERROR') {
      throw new Error(bridgeErrorMessage(response.status, payload, config));
    }

    return {
      bytesSent: Number(payload?.bytesSent) || bytes.length,
      status: payload?.status || 'OK'
    };
  } catch (error) {
    if (error.name === 'AbortError') {
      throw new Error(`Bridge ${config.host}:${config.port} tidak merespons. Pastikan service AndroidRawBT berjalan.`);
    }
    if (error instanceof TypeError) {
      throw new Error(`Tidak bisa terhubung ke ${url}. Pastikan service bridge berjalan, Local Network Access diizinkan, dan origin PWA diizinkan.`);
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}
