// Titik masuk modul Laporan.

import { render, unmount as unmountView } from './view.js';

export function mount(container) {
  render(container);
}

export function unmount() {
  unmountView();
}
