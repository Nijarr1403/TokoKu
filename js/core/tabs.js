// Tab modul terbuka. Maksimal 6 tab; tab terlama ditutup bila melebihi.

import { store } from './store.js';

export const MAX_TABS = 6;

export function openTab(meta) {
  const tabs = store.state.tabs;
  if (tabs.some((tab) => tab.id === meta.id)) return;
  const next = [...tabs];
  if (next.length >= MAX_TABS) next.shift();
  next.push({ id: meta.id, label: meta.label, icon: meta.icon });
  store.set({ tabs: next });
}

export function closeTab(id) {
  const next = store.state.tabs.filter((tab) => tab.id !== id);
  store.set({ tabs: next });
  return next;
}

export function getTabs() {
  return store.state.tabs;
}
