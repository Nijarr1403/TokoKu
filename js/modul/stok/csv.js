// Pengurai CSV buatan sendiri untuk impor barang.
// Murni (tanpa DOM/IndexedDB) agar mudah diuji dengan Node.

export const PRODUCT_HEADERS = [
  'kode',
  'nama',
  'kategori',
  'satuan',
  'stok',
  'stok_minimum',
  'harga_beli',
  'harga_jual',
  'satuan_2_nama',
  'satuan_2_isi',
  'satuan_2_harga_jual',
  'satuan_2_harga_beli',
  'satuan_3_nama',
  'satuan_3_isi',
  'satuan_3_harga_jual',
  'satuan_3_harga_beli'
];

export const CSV_TEMPLATE = [
  PRODUCT_HEADERS.join(','),
  'BRG001,Beras 5kg,Sembako,pcs,10,2,60000,68000,dus,10,650000,600000,,,',
  'BRG002,Minyak goreng 2L,Sembako,botol,24,6,32000,36000,dus,6,186000,180000,,,',
  'BRG003,Air mineral 600ml,Minuman,botol,48,12,3000,4000,dus,24,68000,66000,,,'
].join('\n');

// Tebak pemisah dari baris pertama: koma, titik koma, atau tab.
export function detectDelimiter(text) {
  const firstLine = String(text ?? '')
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .find((line) => line.trim() !== '') ?? '';
  const counts = { ',': 0, ';': 0, '\t': 0 };
  let inQuotes = false;
  for (let index = 0; index < firstLine.length; index += 1) {
    const char = firstLine[index];
    if (char === '"') {
      if (inQuotes && firstLine[index + 1] === '"') {
        index += 1;
      } else {
        inQuotes = !inQuotes;
      }
      continue;
    }
    if (!inQuotes && char in counts) counts[char] += 1;
  }
  let best = ',';
  for (const key of [',', ';', '\t']) {
    if (counts[key] > counts[best]) best = key;
  }
  return best;
}

// Urai teks CSV menjadi { delimiter, records: [{ line, cells }] }.
export function parseCsv(text) {
  const source = String(text ?? '').replace(/^\uFEFF/, '');
  const delimiter = detectDelimiter(source);
  const records = [];
  let cells = [];
  let field = '';
  let inQuotes = false;
  let line = 1;
  let recordLine = 1;

  const pushField = () => {
    cells.push(field);
    field = '';
  };

  const pushRecord = () => {
    pushField();
    const hasContent = cells.some((cell) => String(cell).trim() !== '');
    if (hasContent) records.push({ line: recordLine, cells });
    cells = [];
    recordLine = line;
  };

  for (let index = 0; index < source.length; index += 1) {
    const char = source[index];
    if (inQuotes) {
      if (char === '"') {
        if (source[index + 1] === '"') {
          field += '"';
          index += 1;
        } else {
          inQuotes = false;
        }
      } else {
        if (char === '\n') line += 1;
        field += char;
      }
      continue;
    }

    if (char === '"') {
      inQuotes = true;
    } else if (char === delimiter) {
      pushField();
    } else if (char === '\n') {
      line += 1;
      pushRecord();
    } else if (char === '\r') {
      // Abaikan; \r\n ditangani oleh \n.
    } else {
      field += char;
    }
  }

  if (field !== '' || cells.length > 0) pushRecord();
  return { delimiter, records };
}

function normalizeHeader(value) {
  return String(value ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '_');
}

function toInt(value) {
  const text = String(value ?? '').replace(/[^\d-]/g, '');
  if (!text || text === '-') return NaN;
  return parseInt(text, 10);
}

function clean(value) {
  return String(value ?? '').trim();
}

function codeKey(value) {
  return clean(value).toLowerCase();
}

export function parseProductsCsv(text) {
  const { delimiter, records } = parseCsv(text);
  if (records.length === 0) {
    return { ok: false, message: 'Berkas CSV kosong.' };
  }

  const headerCells = records[0].cells.map(normalizeHeader);
  const missing = ['kode', 'nama', 'kategori', 'satuan', 'stok', 'stok_minimum', 'harga_beli', 'harga_jual']
    .filter((header) => !headerCells.includes(header));
  if (missing.length > 0) {
    return {
      ok: false,
      message: `Kolom wajib tidak ditemukan: ${missing.join(', ')}. Unduh template lalu sesuaikan.`
    };
  }

  const indexOf = (name) => headerCells.indexOf(name);
  const valueOf = (cells, name) => {
    const index = indexOf(name);
    return index === -1 ? '' : cells[index];
  };

  const rows = [];
  const seenCodes = new Map();

  for (const record of records.slice(1)) {
    const get = (name) => valueOf(record.cells, name);
    const errors = [];

    const code = clean(get('kode'));
    const name = clean(get('nama'));
    const categoryName = clean(get('kategori'));
    const baseUnitName = clean(get('satuan'));
    const stock = toInt(get('stok'));
    const minStock = toInt(get('stok_minimum'));
    const buyPrice = toInt(get('harga_beli'));
    const sellPrice = toInt(get('harga_jual'));

    if (!code) errors.push('Kode wajib diisi.');
    if (!name) errors.push('Nama wajib diisi.');
    if (!categoryName) errors.push('Kategori wajib diisi.');
    if (!baseUnitName) errors.push('Satuan wajib diisi.');
    if (Number.isNaN(stock) || stock < 0) errors.push('Stok harus angka bulat 0 atau lebih.');
    if (Number.isNaN(minStock) || minStock < 0) errors.push('Stok minimum harus angka bulat 0 atau lebih.');
    if (Number.isNaN(buyPrice) || buyPrice < 0) errors.push('Harga beli harus angka bulat 0 atau lebih.');
    if (Number.isNaN(sellPrice) || sellPrice < 0) errors.push('Harga jual harus angka bulat 0 atau lebih.');

    const extraTiers = [];
    const usedNames = new Set([clean(baseUnitName).toLowerCase()]);

    for (const level of [2, 3]) {
      const tierName = clean(get(`satuan_${level}_nama`));
      const tierContains = toInt(get(`satuan_${level}_isi`));
      const tierSell = toInt(get(`satuan_${level}_harga_jual`));
      const tierBuy = toInt(get(`satuan_${level}_harga_beli`));
      const anyFilled = Boolean(tierName)
        || !Number.isNaN(tierContains)
        || !Number.isNaN(tierSell)
        || !Number.isNaN(tierBuy);

      if (!anyFilled) continue;
      if (!tierName) {
        errors.push(`Satuan ${level} butuh nama.`);
        continue;
      }
      if (Number.isNaN(tierContains) || tierContains < 2) {
        errors.push(`Isi satuan ${tierName} harus angka bulat 2 atau lebih.`);
      }
      if (Number.isNaN(tierSell) || tierSell < 0) {
        errors.push(`Harga jual satuan ${tierName} harus angka bulat 0 atau lebih.`);
      }
      if (Number.isNaN(tierBuy) || tierBuy < 0) {
        errors.push(`Harga beli satuan ${tierName} harus angka bulat 0 atau lebih.`);
      }
      const nameKey = tierName.toLowerCase();
      if (usedNames.has(nameKey)) {
        errors.push(`Nama satuan "${tierName}" ganda.`);
      }
      usedNames.add(nameKey);
      extraTiers.push({
        name: tierName,
        contains: tierContains,
        sellPrice: tierSell,
        buyPrice: tierBuy
      });
    }

    const key = codeKey(code);
    if (key) {
      if (seenCodes.has(key)) {
        errors.push(`Kode "${code}" ganda di dalam berkas (baris ${seenCodes.get(key)}).`);
      } else {
        seenCodes.set(key, record.line);
      }
    }

    rows.push({
      line: record.line,
      data: {
        code,
        name,
        categoryName,
        baseUnitName,
        stock,
        minStock,
        buyPrice,
        sellPrice
      },
      normalized: {
        code,
        name,
        categoryName,
        baseUnitName,
        stock,
        minStock,
        buyPrice,
        sellPrice,
        extraTiers
      },
      errors
    });
  }

  if (rows.length === 0) {
    return { ok: false, message: 'Tidak ada baris data barang di berkas.' };
  }

  return { ok: true, delimiter, rows };
}
