// Titik masuk modul Kasir.

import { render, unmount as viewUnmount } from './view.js';

export function mount(container) {
  render(container);
}

export function unmount() {
  viewUnmount();
}
