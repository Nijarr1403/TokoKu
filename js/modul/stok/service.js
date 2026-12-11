// Logika modul Stok & barang: kategori, satuan master, barang, opname,
// pergerakan stok, dan impor CSV. Semua akses data lewat core/db.js.

import * as db from '../../core/db.js';
import * as audit from '../../core/audit.js';
import { newId } from '../../core/id.js';
import { store } from '../../core/store.js';
import { parseProductsCsv } from './csv.js';

function requireUser() {
  const user = store.state.user;
  if (!user) throw new Error('Silakan masuk terlebih dahulu.');
  return user;
}

function requireAdmin() {
  const user = requireUser();
  if (user.role !== 'admin') throw new Error('Hanya Admin yang boleh melakukan aksi ini.');
  return user;
}

function clean(value) {
  return String(value ?? '').trim();
}

function cleanName(value, label, max = 60) {
  const name = clean(value);
  if (!name) throw new Error(`${label} wajib diisi.`);
  if (name.length > max) throw new Error(`${label} maksimal ${max} karakter.`);
  return name;
}

function codeKey(value) {
  return clean(value).toLowerCase();
}

function nameKey(value) {
  return clean(value).toLowerCase();
}

function parseWhole(value) {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? Math.round(value) : NaN;
  }
  const digits = String(value ?? '').replace(/[^\d-]/g, '');
  if (!digits) return 0;
  if (digits === '-') return NaN;
  return parseInt(digits, 10);
}

function requireInt(value, label, min = 0) {
  const number = parseWhole(value);
  if (!Number.isFinite(number) || number < min) {
    throw new Error(`${label} harus angka bulat ${min} atau lebih.`);
  }
  return number;
}

function nowIso() {
  return new Date().toISOString();
}

/* ===== Kategori ===== */

export async function listCategories() {
  requireUser();
  const rows = await db.getAll('categories');
  return rows.sort((a, b) => {
    if (a.archived !== b.archived) return a.archived ? 1 : -1;
    return a.name.localeCompare(b.name, 'id');
  });
}

async function activeProductsUsing(field, id) {
  const products = await db.getAll('products');
  return products.filter((product) => !product.archived && product[field] === id).length;
}

export async function createCategory({ name }) {
  requireAdmin();
  const cleanCategory = cleanName(name, 'Nama kategori');
  const rows = await db.getAll('categories');
  if (rows.some((row) => nameKey(row.name) === nameKey(cleanCategory))) {
    throw new Error('Nama kategori sudah dipakai.');
  }
  const now = nowIso();
  const record = {
    id: newId(),
    name: cleanCategory,
    archived: false,
    createdAt: now,
    updatedAt: now
  };
  const log = audit.buildLog({
    action: 'Tambah kategori',
    target: record.id,
    after: { name: record.name }
  });
  await db.runTransaction(['categories', 'auditLog'], 'readwrite', (tx) => {
    tx.objectStore('categories').put(record);
    tx.objectStore('auditLog').put(log);
  });
  return record;
}

export async function updateCategory(id, { name }) {
  requireAdmin();
  const current = await db.get('categories', id);
  if (!current) throw new Error('Kategori tidak ditemukan.');
  const cleanCategory = cleanName(name, 'Nama kategori');
  const rows = await db.getAll('categories');
  if (rows.some((row) => row.id !== id && nameKey(row.name) === nameKey(cleanCategory))) {
    throw new Error('Nama kategori sudah dipakai.');
  }
  const updated = { ...current, name: cleanCategory, updatedAt: nowIso() };
  const log = audit.buildLog({
    action: 'Ubah kategori',
    target: id,
    before: { name: current.name },
    after: { name: updated.name }
  });
  await db.runTransaction(['categories', 'auditLog'], 'readwrite', (tx) => {
    tx.objectStore('categories').put(updated);
    tx.objectStore('auditLog').put(log);
  });
  return updated;
}

export async function archiveCategory(id) {
  requireAdmin();
  const current = await db.get('categories', id);
  if (!current) throw new Error('Kategori tidak ditemukan.');
  const used = await activeProductsUsing('categoryId', id);
  if (used > 0) throw new Error(`Kategori masih dipakai ${used} barang aktif. Pindahkan barang dulu.`);
  const updated = { ...current, archived: true, updatedAt: nowIso() };
  const log = audit.buildLog({
    action: 'Arsipkan kategori',
    target: id,
    before: { archived: Boolean(current.archived) },
    after: { archived: true }
  });
  await db.runTransaction(['categories', 'auditLog'], 'readwrite', (tx) => {
    tx.objectStore('categories').put(updated);
    tx.objectStore('auditLog').put(log);
  });
  return updated;
}

export async function restoreCategory(id) {
  requireAdmin();
  const current = await db.get('categories', id);
  if (!current) throw new Error('Kategori tidak ditemukan.');
  const updated = { ...current, archived: false, updatedAt: nowIso() };
  const log = audit.buildLog({
    action: 'Aktifkan kategori',
    target: id,
    before: { archived: true },
    after: { archived: false }
  });
  await db.runTransaction(['categories', 'auditLog'], 'readwrite', (tx) => {
    tx.objectStore('categories').put(updated);
    tx.objectStore('auditLog').put(log);
  });
  return updated;
}

/* ===== Satuan master ===== */

export async function listUnits() {
  requireUser();
  const rows = await db.getAll('units');
  return rows.sort((a, b) => {
    if (a.archived !== b.archived) return a.archived ? 1 : -1;
    return a.name.localeCompare(b.name, 'id');
  });
}

export async function createUnit({ name }) {
  requireAdmin();
  const cleanUnit = cleanName(name, 'Nama satuan', 30);
  const rows = await db.getAll('units');
  if (rows.some((row) => nameKey(row.name) === nameKey(cleanUnit))) {
    throw new Error('Nama satuan sudah dipakai.');
  }
  const now = nowIso();
  const record = {
    id: newId(),
    name: cleanUnit,
    archived: false,
    createdAt: now,
    updatedAt: now
  };
  const log = audit.buildLog({
    action: 'Tambah satuan',
    target: record.id,
    after: { name: record.name }
  });
  await db.runTransaction(['units', 'auditLog'], 'readwrite', (tx) => {
    tx.objectStore('units').put(record);
    tx.objectStore('auditLog').put(log);
  });
  return record;
}

export async function updateUnit(id, { name }) {
  requireAdmin();
  const current = await db.get('units', id);
  if (!current) throw new Error('Satuan tidak ditemukan.');
  const cleanUnit = cleanName(name, 'Nama satuan', 30);
  const rows = await db.getAll('units');
  if (rows.some((row) => row.id !== id && nameKey(row.name) === nameKey(cleanUnit))) {
    throw new Error('Nama satuan sudah dipakai.');
  }
  const updated = { ...current, name: cleanUnit, updatedAt: nowIso() };
  const log = audit.buildLog({
    action: 'Ubah satuan',
    target: id,
    before: { name: current.name },
    after: { name: updated.name }
  });
  await db.runTransaction(['units', 'auditLog'], 'readwrite', (tx) => {
    tx.objectStore('units').put(updated);
    tx.objectStore('auditLog').put(log);
  });
  return updated;
}

export async function archiveUnit(id) {
  requireAdmin();
  const current = await db.get('units', id);
  if (!current) throw new Error('Satuan tidak ditemukan.');
  const used = await activeProductsUsing('baseUnitId', id);
  if (used > 0) throw new Error(`Satuan masih dipakai ${used} barang aktif. Pindahkan barang dulu.`);
  const updated = { ...current, archived: true, updatedAt: nowIso() };
  const log = audit.buildLog({
    action: 'Arsipkan satuan',
    target: id,
    before: { archived: Boolean(current.archived) },
    after: { archived: true }
  });
  await db.runTransaction(['units', 'auditLog'], 'readwrite', (tx) => {
    tx.objectStore('units').put(updated);
    tx.objectStore('auditLog').put(log);
  });
  return updated;
}

export async function restoreUnit(id) {
  requireAdmin();
  const current = await db.get('units', id);
  if (!current) throw new Error('Satuan tidak ditemukan.');
  const updated = { ...current, archived: false, updatedAt: nowIso() };
  const log = audit.buildLog({
    action: 'Aktifkan satuan',
    target: id,
    before: { archived: true },
    after: { archived: false }
  });
  await db.runTransaction(['units', 'auditLog'], 'readwrite', (tx) => {
    tx.objectStore('units').put(updated);
    tx.objectStore('auditLog').put(log);
  });
  return updated;
}

/* ===== Barang ===== */

function normalizeExtraTiers(extraTiers, baseUnitName) {
  const list = Array.isArray(extraTiers) ? extraTiers : [];
  const usedNames = new Set([nameKey(baseUnitName)]);
  const result = [];
  for (const item of list) {
    const name = cleanName(item?.name, 'Nama satuan tambahan', 30);
    const contains = requireInt(item?.contains, `Isi satuan ${name}`, 2);
    const sellPrice = requireInt(item?.sellPrice, `Harga jual satuan ${name}`);
    const buyPrice = requireInt(item?.buyPrice, `Harga beli satuan ${name}`);
    const key = nameKey(name);
    if (usedNames.has(key)) throw new Error(`Nama satuan "${name}" ganda.`);
    usedNames.add(key);
    result.push({ name, contains, sellPrice, buyPrice });
  }
  return result;
}

async function assertCodeAvailable(code, exceptId = null) {
  const products = await db.getAll('products');
  if (products.some((product) => product.id !== exceptId && codeKey(product.code) === codeKey(code))) {
    throw new Error(`Kode barang "${code}" sudah dipakai.`);
  }
}

async function prepareProductInput(input, existing = null) {
  const name = cleanName(input?.name, 'Nama barang');
  const code = cleanName(input?.code, 'Kode barang', 40);
  if (!input?.categoryId) throw new Error('Kategori wajib dipilih.');
  if (!input?.baseUnitId) throw new Error('Satuan dasar wajib dipilih.');

  const category = await db.get('categories', input.categoryId);
  if (!category) throw new Error('Kategori tidak ditemukan.');
  if (category.archived && category.id !== existing?.categoryId) {
    throw new Error('Kategori yang dipilih sudah diarsipkan.');
  }

  const unit = await db.get('units', input.baseUnitId);
  if (!unit) throw new Error('Satuan tidak ditemukan.');
  if (unit.archived && unit.id !== existing?.baseUnitId) {
    throw new Error('Satuan yang dipilih sudah diarsipkan.');
  }

  if (existing && existing.baseUnitId !== unit.id && existing.stock !== 0) {
    throw new Error('Satuan dasar tidak bisa diganti karena stok masih ada. Sesuaikan stok ke 0 dulu.');
  }

  const stock = existing ? existing.stock : requireInt(input.stock ?? 0, 'Stok awal');
  const minStock = requireInt(input.minStock ?? 0, 'Stok minimum');
  const baseSellPrice = requireInt(input.baseSellPrice ?? 0, 'Harga jual');
  const baseBuyPrice = requireInt(input.baseBuyPrice ?? 0, 'Harga beli');
  const extraTiers = normalizeExtraTiers(input.extraTiers, unit.name);

  return {
    name,
    code,
    categoryId: category.id,
    baseUnitId: unit.id,
    baseUnitName: unit.name,
    stock,
    minStock,
    baseSellPrice,
    baseBuyPrice,
    extraTiers,
    unit
  };
}

function buildUnitTiers(prepared, existing = null) {
  const baseTierId = existing?.unitTiers?.find((tier) => tier.contains === 1)?.id || newId();
  return [
    {
      id: baseTierId,
      name: prepared.unit.name,
      contains: 1,
      sellPrice: prepared.baseSellPrice,
      buyPrice: prepared.baseBuyPrice
    },
    ...prepared.extraTiers.map((tier) => ({
      id: newId(),
      name: tier.name,
      contains: tier.contains,
      sellPrice: tier.sellPrice,
      buyPrice: tier.buyPrice
    }))
  ];
}

function buildMovement({ product, type, qty, before, after, reason, refId }) {
  const user = store.state.user;
  return {
    id: newId(),
    productId: product.id,
    productName: product.name,
    type,
    qty,
    before,
    after,
    reason,
    refId: refId || null,
    userId: user?.id ?? null,
    userName: user?.name ?? 'Sistem',
    at: nowIso(),
    createdAt: nowIso()
  };
}

export async function listProducts({ search = '', categoryId = '', status = 'active' } = {}) {
  requireUser();
  const keyword = clean(search).toLowerCase();
  let rows = await db.getAll('products');
  if (status === 'active') rows = rows.filter((product) => !product.archived);
  else if (status === 'archived') rows = rows.filter((product) => product.archived);
  if (categoryId) rows = rows.filter((product) => product.categoryId === categoryId);
  if (keyword) {
    rows = rows.filter((product) => (
      clean(product.name).toLowerCase().includes(keyword)
      || clean(product.code).toLowerCase().includes(keyword)
    ));
  }
  return rows.sort((a, b) => a.name.localeCompare(b.name, 'id'));
}

export async function getProduct(id) {
  requireUser();
  const product = await db.get('products', id);
  if (!product) throw new Error('Barang tidak ditemukan.');
  return product;
}

export async function createProduct(input) {
  requireAdmin();
  const prepared = await prepareProductInput(input);
  await assertCodeAvailable(prepared.code);

  const now = nowIso();
  const product = {
    id: newId(),
    name: prepared.name,
    code: prepared.code,
    categoryId: prepared.categoryId,
    baseUnitId: prepared.baseUnitId,
    baseUnitName: prepared.baseUnitName,
    unitTiers: buildUnitTiers(prepared),
    stock: prepared.stock,
    minStock: prepared.minStock,
    archived: false,
    createdAt: now,
    updatedAt: now
  };

  const movement = prepared.stock > 0
    ? buildMovement({
      product,
      type: 'initial',
      qty: prepared.stock,
      before: 0,
      after: prepared.stock,
      reason: 'Stok awal saat barang dibuat'
    })
    : null;

  const log = audit.buildLog({
    action: 'Tambah barang',
    target: product.id,
    after: {
      name: product.name,
      code: product.code,
      stock: product.stock,
      unitTiers: product.unitTiers
    }
  });

  await db.runTransaction(['products', 'stockMovements', 'auditLog'], 'readwrite', (tx) => {
    tx.objectStore('products').put(product);
    if (movement) tx.objectStore('stockMovements').put(movement);
    tx.objectStore('auditLog').put(log);
  });

  return product;
}

function priceSignature(product) {
  return JSON.stringify((product.unitTiers || []).map((tier) => [tier.name, tier.sellPrice, tier.buyPrice]));
}

export async function updateProduct(id, input) {
  requireAdmin();
  const current = await db.get('products', id);
  if (!current) throw new Error('Barang tidak ditemukan.');
  const prepared = await prepareProductInput(input, current);
  await assertCodeAvailable(prepared.code, id);

  const unitTiers = buildUnitTiers(prepared, current);
  const updated = {
    ...current,
    name: prepared.name,
    code: prepared.code,
    categoryId: prepared.categoryId,
    baseUnitId: prepared.baseUnitId,
    baseUnitName: prepared.baseUnitName,
    unitTiers,
    minStock: prepared.minStock,
    updatedAt: nowIso()
  };

  const priceChanged = priceSignature(current) !== priceSignature(updated);
  const log = audit.buildLog({
    action: priceChanged ? 'Ubah harga barang' : 'Ubah barang',
    target: id,
    before: {
      name: current.name,
      code: current.code,
      categoryId: current.categoryId,
      baseUnitId: current.baseUnitId,
      minStock: current.minStock,
      unitTiers: current.unitTiers
    },
    after: {
      name: updated.name,
      code: updated.code,
      categoryId: updated.categoryId,
      baseUnitId: updated.baseUnitId,
      minStock: updated.minStock,
      unitTiers: updated.unitTiers
    }
  });

  await db.runTransaction(['products', 'auditLog'], 'readwrite', (tx) => {
    tx.objectStore('products').put(updated);
    tx.objectStore('auditLog').put(log);
  });
  return updated;
}

export async function archiveProduct(id) {
  requireAdmin();
  const current = await db.get('products', id);
  if (!current) throw new Error('Barang tidak ditemukan.');
  const updated = { ...current, archived: true, updatedAt: nowIso() };
  const log = audit.buildLog({
    action: 'Arsipkan barang',
    target: id,
    before: { archived: Boolean(current.archived) },
    after: { archived: true }
  });
  await db.runTransaction(['products', 'auditLog'], 'readwrite', (tx) => {
    tx.objectStore('products').put(updated);
    tx.objectStore('auditLog').put(log);
  });
  return updated;
}

export async function restoreProduct(id) {
  requireAdmin();
  const current = await db.get('products', id);
  if (!current) throw new Error('Barang tidak ditemukan.');
  const updated = { ...current, archived: false, updatedAt: nowIso() };
  const log = audit.buildLog({
    action: 'Aktifkan barang',
    target: id,
    before: { archived: true },
    after: { archived: false }
  });
  await db.runTransaction(['products', 'auditLog'], 'readwrite', (tx) => {
    tx.objectStore('products').put(updated);
    tx.objectStore('auditLog').put(log);
  });
  return updated;
}

/* ===== Stok opname ===== */

export async function adjustStock({ productId, physicalCount, reason }) {
  requireAdmin();
  const product = await db.get('products', productId);
  if (!product) throw new Error('Barang tidak ditemukan.');
  const count = requireInt(physicalCount, 'Hitungan fisik');
  const note = clean(reason);
  if (!note) throw new Error('Alasan penyesuaian wajib diisi.');

  const before = product.stock;
  const after = count;
  const diff = after - before;
  if (diff === 0) {
    return { product, changed: false, message: 'Hitungan fisik sama dengan stok sistem.' };
  }

  const updated = { ...product, stock: after, updatedAt: nowIso() };
  const movement = buildMovement({
    product,
    type: 'adjustment',
    qty: diff,
    before,
    after,
    reason: note
  });
  const log = audit.buildLog({
    action: 'Stok opname',
    target: product.id,
    before: { stock: before },
    after: { stock: after },
    note
  });

  await db.runTransaction(['products', 'stockMovements', 'auditLog'], 'readwrite', (tx) => {
    tx.objectStore('products').put(updated);
    tx.objectStore('stockMovements').put(movement);
    tx.objectStore('auditLog').put(log);
  });

  return { product: updated, changed: true, movement };
}

export async function listMovements(productId, limit = 100) {
  requireUser();
  const rows = await db.getAll('stockMovements');
  return rows
    .filter((movement) => movement.productId === productId)
    .sort((a, b) => String(b.at).localeCompare(String(a.at)))
    .slice(0, limit);
}

/* ===== Impor CSV ===== */

function nameMap(rows) {
  const map = new Map();
  for (const row of rows) map.set(nameKey(row.name), row);
  return map;
}

export async function previewImport(text) {
  requireAdmin();
  const parsed = parseProductsCsv(text);
  if (!parsed.ok) return { ok: false, message: parsed.message };

  const [products, categories, units] = await Promise.all([
    db.getAll('products'),
    db.getAll('categories'),
    db.getAll('units')
  ]);
  const existingCodes = new Set(products.map((product) => codeKey(product.code)));
  const categoryByName = nameMap(categories);
  const unitByName = nameMap(units);

  const rows = parsed.rows.map((row) => {
    const errors = [...row.errors];
    const code = row.normalized.code;
    if (existingCodes.has(codeKey(code))) {
      errors.push(`Kode "${code}" sudah dipakai barang lain.`);
    }
    const category = categoryByName.get(nameKey(row.normalized.categoryName));
    if (category?.archived) {
      errors.push(`Kategori "${row.normalized.categoryName}" sedang diarsipkan.`);
    }
    const unit = unitByName.get(nameKey(row.normalized.baseUnitName));
    if (unit?.archived) {
      errors.push(`Satuan "${row.normalized.baseUnitName}" sedang diarsipkan.`);
    }
    return { ...row, errors, valid: errors.length === 0 };
  });

  const validCount = rows.filter((row) => row.valid).length;
  return {
    ok: true,
    delimiter: parsed.delimiter,
    rows,
    validCount,
    failedCount: rows.length - validCount,
    total: rows.length
  };
}

export async function commitImport(text) {
  requireAdmin();
  const preview = await previewImport(text);
  if (!preview.ok) throw new Error(preview.message);

  const validRows = preview.rows.filter((row) => row.valid);
  const failed = preview.rows
    .filter((row) => !row.valid)
    .map((row) => ({
      line: row.line,
      code: row.normalized.code,
      name: row.normalized.name,
      errors: row.errors
    }));

  if (validRows.length === 0) {
    return {
      imported: 0,
      total: preview.total,
      failed,
      createdCategories: 0,
      createdUnits: 0
    };
  }

  const [categories, units] = await Promise.all([
    db.getAll('categories'),
    db.getAll('units')
  ]);
  const categoryByName = nameMap(categories);
  const unitByName = nameMap(units);
  const newCategories = [];
  const newUnits = [];
  const products = [];
  const movements = [];
  const logs = [];
  const importRef = newId();
  const now = nowIso();

  const ensureCategory = (name) => {
    const key = nameKey(name);
    let category = categoryByName.get(key);
    if (!category) {
      category = { id: newId(), name: clean(name), archived: false, createdAt: now, updatedAt: now };
      categoryByName.set(key, category);
      newCategories.push(category);
    }
    return category;
  };

  const ensureUnit = (name) => {
    const key = nameKey(name);
    let unit = unitByName.get(key);
    if (!unit) {
      unit = { id: newId(), name: clean(name), archived: false, createdAt: now, updatedAt: now };
      unitByName.set(key, unit);
      newUnits.push(unit);
    }
    return unit;
  };

  for (const row of validRows) {
    const data = row.normalized;
    const category = ensureCategory(data.categoryName);
    const unit = ensureUnit(data.baseUnitName);
    const product = {
      id: newId(),
      name: data.name,
      code: data.code,
      categoryId: category.id,
      baseUnitId: unit.id,
      baseUnitName: unit.name,
      unitTiers: [
        {
          id: newId(),
          name: unit.name,
          contains: 1,
          sellPrice: data.sellPrice,
          buyPrice: data.buyPrice
        },
        ...data.extraTiers.map((tier) => ({
          id: newId(),
          name: tier.name,
          contains: tier.contains,
          sellPrice: tier.sellPrice,
          buyPrice: tier.buyPrice
        }))
      ],
      stock: data.stock,
      minStock: data.minStock,
      archived: false,
      createdAt: now,
      updatedAt: now
    };
    products.push(product);

    if (data.stock > 0) {
      movements.push(buildMovement({
        product,
        type: 'import',
        qty: data.stock,
        before: 0,
        after: data.stock,
        reason: 'Stok awal dari impor CSV',
        refId: importRef
      }));
    }

    logs.push(audit.buildLog({
      action: 'Impor barang',
      target: product.id,
      after: {
        name: product.name,
        code: product.code,
        stock: product.stock,
        unitTiers: product.unitTiers
      },
      note: `Impor CSV ${importRef}`
    }));
  }

  await db.runTransaction(
    ['categories', 'units', 'products', 'stockMovements', 'auditLog'],
    'readwrite',
    (tx) => {
      for (const category of newCategories) tx.objectStore('categories').put(category);
      for (const unit of newUnits) tx.objectStore('units').put(unit);
      for (const product of products) tx.objectStore('products').put(product);
      for (const movement of movements) tx.objectStore('stockMovements').put(movement);
      for (const log of logs) tx.objectStore('auditLog').put(log);
    }
  );

  return {
    imported: products.length,
    total: preview.total,
    failed,
    createdCategories: newCategories.length,
    createdUnits: newUnits.length,
    importRef
  };
}
