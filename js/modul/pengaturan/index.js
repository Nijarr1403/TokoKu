// Modul Pengaturan: dipasang saat rute aktif, dibersihkan saat pindah modul.

import { render } from './view.js';

export function mount(container) {
  render(container);
}

export function unmount() {
  // Tampilan tidak menyimpan listener global; pembersihan cukup oleh container.
}
