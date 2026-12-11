// Titik masuk modul Stok & barang.

import { render, unmount as viewUnmount } from './view.js';

export function mount(container) {
  render(container);
}

export function unmount() {
  viewUnmount();
}
