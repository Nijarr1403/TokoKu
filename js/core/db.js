// Pembungkus kecil IndexedDB untuk TokoKu.
// Semua akses data lewat berkas ini agar skema dan migrasi terpusat.

export const DB_NAME = 'tokoku';
export const DB_VERSION = 1;

// Daftar seluruh tabel (object store) beserta indeks yang berguna.
const SCHEMA = [
  { name: 'users', keyPath: 'id', indexes: [{ name: 'role', keyPath: 'role' }] },
  { name: 'settings', keyPath: 'id', indexes: [] },
  { name: 'categories', keyPath: 'id', indexes: [] },
  { name: 'units', keyPath: 'id', indexes: [] },
  { name: 'products', keyPath: 'id', indexes: [{ name: 'code', keyPath: 'code' }, { name: 'categoryId', keyPath: 'categoryId' }] },
  { name: 'stockMovements', keyPath: 'id', indexes: [{ name: 'productId', keyPath: 'productId' }, { name: 'at', keyPath: 'at' }] },
  { name: 'suppliers', keyPath: 'id', indexes: [] },
  { name: 'customers', keyPath: 'id', indexes: [] },
  { name: 'purchases', keyPath: 'id', indexes: [{ name: 'dateKey', keyPath: 'dateKey' }, { name: 'supplierId', keyPath: 'supplierId' }] },
  { name: 'purchaseItems', keyPath: 'id', indexes: [{ name: 'purchaseId', keyPath: 'purchaseId' }, { name: 'productId', keyPath: 'productId' }] },
  { name: 'sales', keyPath: 'id', indexes: [{ name: 'dateKey', keyPath: 'dateKey' }, { name: 'customerId', keyPath: 'customerId' }] },
  { name: 'saleItems', keyPath: 'id', indexes: [{ name: 'saleId', keyPath: 'saleId' }, { name: 'productId', keyPath: 'productId' }] },
  { name: 'payments', keyPath: 'id', indexes: [{ name: 'refId', keyPath: 'refId' }] },
  { name: 'debts', keyPath: 'id', indexes: [{ name: 'partyType', keyPath: 'partyType' }, { name: 'partyId', keyPath: 'partyId' }] },
  { name: 'debtPayments', keyPath: 'id', indexes: [{ name: 'debtId', keyPath: 'debtId' }] },
  { name: 'emoneyCategories', keyPath: 'id', indexes: [] },
  { name: 'emoneyServices', keyPath: 'id', indexes: [{ name: 'categoryId', keyPath: 'categoryId' }] },
  { name: 'emoneyPartners', keyPath: 'id', indexes: [] },
  { name: 'emoneyLedger', keyPath: 'id', indexes: [{ name: 'partnerId', keyPath: 'partnerId' }, { name: 'at', keyPath: 'at' }] },
  { name: 'emoneyTransactions', keyPath: 'id', indexes: [{ name: 'partnerId', keyPath: 'partnerId' }, { name: 'dateKey', keyPath: 'dateKey' }] },
  { name: 'shifts', keyPath: 'id', indexes: [{ name: 'dateKey', keyPath: 'dateKey' }] },
  { name: 'auditLog', keyPath: 'id', indexes: [{ name: 'at', keyPath: 'at' }, { name: 'userId', keyPath: 'userId' }] },
  { name: 'meta', keyPath: 'key', indexes: [] }
];

export const STORE_NAMES = SCHEMA.map((s) => s.name);

let dbPromise = null;

function createStores(db) {
  for (const table of SCHEMA) {
    if (!db.objectStoreNames.contains(table.name)) {
      const objectStore = db.createObjectStore(table.name, { keyPath: table.keyPath });
      for (const index of table.indexes) {
        objectStore.createIndex(index.name, index.keyPath, { unique: false });
      }
    }
  }
}

// Migrasi berversi. Versi 1 membuat semua tabel dasar.
// Saat skema berubah, tambahkan langkah migrasi dari versi lama ke baru.
function migrate(db, oldVersion) {
  if (oldVersion < 1) {
    createStores(db);
  }
}

export function openDB() {
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = (event) => {
      migrate(request.result, event.oldVersion);
    };

    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => db.close();
      resolve(db);
    };

    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error('Database sedang dipakai tab lain. Tutup tab TokoKu yang lain lalu muat ulang.'));
  });

  return dbPromise;
}

// Ubah permintaan IndexedDB menjadi Promise.
export function requestToPromise(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function get(table, key) {
  const db = await openDB();
  return requestToPromise(db.transaction(table, 'readonly').objectStore(table).get(key));
}

export async function getAll(table) {
  const db = await openDB();
  return requestToPromise(db.transaction(table, 'readonly').objectStore(table).getAll());
}

export async function count(table) {
  const db = await openDB();
  return requestToPromise(db.transaction(table, 'readonly').objectStore(table).count());
}

export async function put(table, value) {
  const db = await openDB();
  const tx = db.transaction(table, 'readwrite');
  tx.objectStore(table).put(value);
  return waitForTransaction(tx);
}

export async function add(table, value) {
  const db = await openDB();
  const tx = db.transaction(table, 'readwrite');
  tx.objectStore(table).add(value);
  return waitForTransaction(tx);
}

export async function remove(table, key) {
  const db = await openDB();
  const tx = db.transaction(table, 'readwrite');
  tx.objectStore(table).delete(key);
  return waitForTransaction(tx);
}

export async function clear(table) {
  const db = await openDB();
  const tx = db.transaction(table, 'readwrite');
  tx.objectStore(table).clear();
  return waitForTransaction(tx);
}

function waitForTransaction(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('Transaksi database dibatalkan.'));
  });
}

// Jalankan beberapa operasi tulis dalam satu transaksi atomik.
// fn menerima objek tx dan harus memanggil request secara sinkron.
export async function runTransaction(tableNames, mode, fn) {
  const db = await openDB();
  const tx = db.transaction(tableNames, mode);
  let result;
  try {
    result = fn(tx);
  } catch (error) {
    tx.abort();
    throw error;
  }
  await waitForTransaction(tx);
  return result;
}

export async function getMeta(key, fallback = null) {
  const record = await get('meta', key);
  return record ? record.value : fallback;
}

export async function setMeta(key, value) {
  return put('meta', { key, value });
}

// Ambil seluruh isi database untuk backup.
export async function exportAllData() {
  const data = {};
  for (const name of STORE_NAMES) {
    data[name] = await getAll(name);
  }
  return data;
}

// Tutup koneksi lalu hapus seluruh database. Dipakai oleh Reset aplikasi.
export async function deleteDatabase() {
  if (dbPromise) {
    try {
      const db = await dbPromise;
      db.close();
    } catch {
      // Koneksi gagal dibuka: tidak ada yang perlu ditutup.
    }
    dbPromise = null;
  }

  await new Promise((resolve, reject) => {
    const request = indexedDB.deleteDatabase(DB_NAME);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error('Database sedang dipakai tab lain. Tutup tab TokoKu yang lain lalu coba lagi.'));
  });
}

// Tulis seluruh data hasil restore dalam satu transaksi atomik.
// Data dinormalisasi: hanya tabel yang dikenal, dan tiap record harus punya id/key.
export function importAllData(data) {
  return runTransaction(STORE_NAMES, 'readwrite', (tx) => {
    for (const name of STORE_NAMES) {
      const store = tx.objectStore(name);
      store.clear();
      const rows = Array.isArray(data[name]) ? data[name] : [];
      for (const row of rows) {
        if (row && typeof row === 'object') store.put(row);
      }
    }
  });
}
