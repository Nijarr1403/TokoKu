// Katalog awal e-money untuk instalasi baru.

import { newId } from '../../core/id.js';

export const DEFAULT_CATEGORY_NAMES = [
  'Pulsa',
  'Paket Data/Kuota',
  'Bayar WiFi',
  'Tagihan'
];

export const DEFAULT_PARTNER_NAMES = [
  'DANA',
  'OVO',
  'GoPay',
  'ShopeePay'
];

export function buildDefaultEmoneyCatalog(now) {
  const stamp = now || new Date().toISOString();
  const categories = DEFAULT_CATEGORY_NAMES.map((name) => ({
    id: newId(),
    name,
    archived: false,
    createdAt: stamp,
    updatedAt: stamp
  }));
  const partners = DEFAULT_PARTNER_NAMES.map((name) => ({
    id: newId(),
    name,
    balance: 0,
    archived: false,
    createdAt: stamp,
    updatedAt: stamp
  }));
  return { categories, partners };
}
