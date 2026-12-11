// Titik masuk aplikasi: setup awal, layar PIN, cangkang launcher, dan navigasi.

import * as settingsService from './modul/pengaturan/service.js';
import * as auth from './core/auth.js';
import { ROLES } from './core/auth.js';
import { store } from './core/store.js';
import * as router from './core/router.js';
import * as tabs from './core/tabs.js';
import { el, clear, icon, toast, openDialog } from './core/ui.js';
import { formatClock, initials } from './core/format.js';

// Modul yang terlihat di sidebar beserta peran yang boleh membukanya.
// Kasir sengaja tidak mendapat Dashboard, Nota, Laporan, dan Pengaturan.
const ROUTES = [
  { id: 'dashboard', label: 'Dashboard', icon: 'dashboard', roles: ['admin'] },
  { id: 'kasir', label: 'Kasir', icon: 'kasir', roles: ['admin', 'kasir'] },
  { id: 'stok', label: 'Stok & barang', icon: 'stok', roles: ['admin', 'kasir'] },
  { id: 'pembelian', label: 'Barang masuk', icon: 'pembelian', roles: ['admin'] },
  { id: 'nota', label: 'Nota', icon: 'nota', roles: ['admin'] },
  { id: 'emoney', label: 'E-Money', icon: 'emoney', roles: ['admin', 'kasir'] },
  { id: 'kontak', label: 'Pelanggan & supplier', icon: 'kontak', roles: ['admin'] },
  { id: 'utang', label: 'Utang & piutang', icon: 'utang', roles: ['admin', 'kasir'] },
  { id: 'laporan', label: 'Laporan', icon: 'laporan', roles: ['admin'] },
  { id: 'pengaturan', label: 'Pengaturan', icon: 'pengaturan', roles: ['admin'] }
];

const MODULE_LOADERS = {
  dashboard: () => import('./modul/dashboard/index.js'),
  kasir: () => import('./modul/kasir/index.js'),
  stok: () => import('./modul/stok/index.js'),
  pembelian: () => import('./modul/pembelian/index.js'),
  nota: () => import('./modul/nota/index.js'),
  emoney: () => import('./modul/emoney/index.js'),
  kontak: () => import('./modul/kontak/index.js'),
  utang: () => import('./modul/utang/index.js'),
  laporan: () => import('./modul/laporan/index.js'),
  pengaturan: () => import('./modul/pengaturan/index.js')
};

const ACTIVITY_EVENTS = ['pointerdown', 'keydown', 'wheel', 'touchstart'];

const pinState = {
  userId: null,
  digits: '',
  busy: false,
  locked: false,
  lockRemaining: 0
};

let activeModule = null;
let activeRouteId = null;
let routeToken = 0;
let autoLockTimer = null;
let lastActivity = Date.now();
let activityHandler = null;
let clockTimer = null;
let pinKeyHandler = null;
let pinLockTimer = null;
let lastSettingsRef = null;

const byId = (id) => document.getElementById(id);

function routeById(id) {
  return ROUTES.find((route) => route.id === id) || null;
}

function allowedRoutes(user) {
  if (!user) return [];
  return ROUTES.filter((route) => route.roles.includes(user.role));
}

function defaultRouteFor(user) {
  return user?.role === 'kasir' ? 'kasir' : 'dashboard';
}

/* ===== Navigasi dan cangkang ===== */

function navigateTo(id) {
  const user = store.state.user;
  if (!user) return;
  const route = routeById(id);
  if (!route || !route.roles.includes(user.role)) {
    toast('Menu ini tidak tersedia untuk peran Anda.', 'danger');
    return;
  }
  router.navigate(id);
}

function handleRoute(id) {
  const user = store.state.user;
  if (!user) return;
  const route = routeById(id);
  if (!route || !route.roles.includes(user.role)) {
    const fallback = defaultRouteFor(user);
    if (id !== fallback) toast('Menu ini tidak tersedia untuk peran Anda.', 'danger');
    router.navigate(fallback);
    return;
  }
  mountRoute(route);
}

async function mountRoute(route) {
  if (activeRouteId === route.id) return;

  const token = ++routeToken;
  activeRouteId = route.id;
  if (activeModule?.unmount) {
    try { activeModule.unmount(); } catch { /* abaikan */ }
  }
  activeModule = null;

  tabs.openTab(route);
  store.set({ route: route.id });
  renderChrome();

  const content = byId('content');
  clear(content);
  content.appendChild(el('div', { class: 'card text-muted', text: 'Memuat modul…' }));

  try {
    const module = await MODULE_LOADERS[route.id]();
    if (token !== routeToken) return;
    clear(content);
    module.mount(content);
    activeModule = module;
    content.scrollTop = 0;
  } catch (error) {
    if (token !== routeToken) return;
    clear(content);
    const card = el('div', { class: 'card' });
    card.appendChild(el('h2', { text: 'Modul gagal dimuat' }));
    card.appendChild(el('p', { class: 'text-muted', text: error.message }));
    const retry = el('button', { type: 'button', class: 'btn btn-secondary', text: 'Coba lagi' });
    retry.addEventListener('click', () => {
      activeRouteId = null;
      mountRoute(route);
    });
    card.appendChild(retry);
    content.appendChild(card);
  }
}

function renderChrome() {
  if (!store.state.user) return;
  renderSidebar();
  renderTopbar();
  renderTabs();
}

function renderSidebar() {
  const sidebar = byId('sidebar');
  clear(sidebar);
  const settings = store.state.settings;

  const brand = el('div', { class: 'sidebar-brand' });
  brand.appendChild(el('img', { src: 'assets/logo.svg', alt: '' }));
  const brandText = el('div', { class: 'brand-text' });
  brandText.appendChild(el('strong', { text: settings?.storeName || 'TokoKu' }));
  brandText.appendChild(el('span', { text: 'Kasir & e-money' }));
  brand.appendChild(brandText);
  sidebar.appendChild(brand);

  const nav = el('nav', { class: 'nav-list' });
  for (const route of allowedRoutes(store.state.user)) {
    const active = store.state.route === route.id;
    const button = el('button', {
      type: 'button',
      class: `nav-item${active ? ' active' : ''}`,
      'aria-label': route.label,
      title: route.label
    });
    if (active) button.setAttribute('aria-current', 'page');
    button.innerHTML = `${icon(route.icon, 22)}<span class="nav-label"></span>`;
    button.querySelector('.nav-label').textContent = route.label;
    button.addEventListener('click', () => navigateTo(route.id));
    nav.appendChild(button);
  }
  sidebar.appendChild(nav);

  const foot = el('div', { class: 'sidebar-foot' });
  const logoutButton = el('button', { type: 'button', class: 'nav-item', 'aria-label': 'Keluar', title: 'Keluar' });
  logoutButton.innerHTML = `${icon('logout', 22)}<span class="nav-label">Keluar</span>`;
  logoutButton.addEventListener('click', openLogoutDialog);
  foot.appendChild(logoutButton);
  sidebar.appendChild(foot);
}

function renderTopbar() {
  const topbar = byId('topbar');
  clear(topbar);
  const route = routeById(store.state.route);
  topbar.appendChild(el('div', {
    class: 'topbar-title',
    text: route?.label || store.state.settings?.storeName || 'TokoKu'
  }));

  const meta = el('div', { class: 'topbar-meta' });
  const clock = el('div', { class: 'topbar-clock' });
  clock.innerHTML = icon('clock', 18);
  clock.appendChild(el('span', { id: 'live-clock', text: formatClock() }));
  meta.appendChild(clock);

  const user = store.state.user;
  const userBox = el('div', { class: 'topbar-user' });
  userBox.appendChild(el('span', { class: 'avatar', text: initials(user.name) }));
  const userText = el('div');
  const name = el('div', { text: user.name });
  name.style.lineHeight = '1.2';
  userText.appendChild(name);
  userText.appendChild(el('div', { class: 'role-tag', text: ROLES[user.role] || user.role }));
  userBox.appendChild(userText);
  meta.appendChild(userBox);

  topbar.appendChild(meta);
}

function renderTabs() {
  const tabbar = byId('tabbar');
  clear(tabbar);
  const openTabs = store.state.tabs;
  if (!openTabs.length) {
    tabbar.hidden = true;
    return;
  }
  tabbar.hidden = false;

  for (const tab of openTabs) {
    const active = store.state.route === tab.id;
    const chip = el('div', { class: `tab-chip${active ? ' active' : ''}` });
    const openButton = el('button', { type: 'button', class: 'tab-label', text: tab.label });
    if (active) openButton.setAttribute('aria-current', 'page');
    openButton.addEventListener('click', () => navigateTo(tab.id));

    const closeButton = el('button', {
      type: 'button',
      class: 'tab-close',
      'aria-label': `Tutup tab ${tab.label}`
    });
    closeButton.innerHTML = icon('x', 16);
    closeButton.addEventListener('click', () => handleCloseTab(tab.id));

    chip.append(openButton, closeButton);
    tabbar.appendChild(chip);
  }
}

function handleCloseTab(id) {
  const user = store.state.user;
  const wasActive = store.state.route === id;
  const remaining = store.state.tabs.filter((tab) => tab.id !== id);
  tabs.closeTab(id);

  if (!wasActive) {
    renderChrome();
    return;
  }
  const nextId = remaining.length ? remaining[remaining.length - 1].id : defaultRouteFor(user);
  navigateTo(nextId);
}

/* ===== Keluar dan kunci otomatis ===== */

function openLogoutDialog() {
  openDialog({
    title: 'Keluar',
    content: el('p', {
      text: 'Keluar dari akun dan kembali ke layar PIN, atau keluar dari layar penuh tanpa keluar akun.'
    }),
    actions: [
      { label: 'Batal', kind: 'secondary' },
      {
        label: 'Keluar layar penuh',
        kind: 'secondary',
        onClick: () => {
          if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
        }
      },
      {
        label: 'Keluar akun',
        kind: 'danger-solid',
        onClick: () => lockToPin('Anda sudah keluar.')
      }
    ]
  });
}

function lockToPin(message) {
  stopAutoLock();
  stopClock();
  router.stopRouter();

  if (activeModule?.unmount) {
    try { activeModule.unmount(); } catch { /* abaikan */ }
  }
  activeModule = null;
  activeRouteId = null;
  routeToken += 1;
  clear(byId('content'));

  store.set({ user: null, route: null, tabs: [] });
  byId('shell').hidden = true;
  byId('tabbar').hidden = true;
  clear(byId('dialog-root'));

  try {
    history.replaceState(null, '', location.pathname + location.search);
  } catch {
    // Protokol file:// bisa menolak replaceState; abaikan.
  }

  showPin();
  if (message) toast(message, 'info');
}

function startClock() {
  if (clockTimer) return;
  clockTimer = setInterval(() => {
    const node = byId('live-clock');
    if (node) node.textContent = formatClock();
  }, 1000);
}

function stopClock() {
  if (clockTimer) {
    clearInterval(clockTimer);
    clockTimer = null;
  }
}

function autoLockMinutes() {
  return Number(store.state.settings?.autoLockMinutes ?? 10);
}

function startAutoLock() {
  stopAutoLock();
  const minutes = autoLockMinutes();
  if (!minutes || minutes <= 0) return;
  const limit = minutes * 60000;

  const reset = () => {
    lastActivity = Date.now();
    if (autoLockTimer) clearTimeout(autoLockTimer);
    autoLockTimer = setTimeout(() => lockToPin('Aplikasi dikunci karena tidak aktif.'), limit);
  };

  activityHandler = reset;
  for (const eventName of ACTIVITY_EVENTS) {
    document.addEventListener(eventName, reset, { passive: true });
  }
  document.addEventListener('visibilitychange', onVisibilityChange);
  reset();
}

function stopAutoLock() {
  if (autoLockTimer) {
    clearTimeout(autoLockTimer);
    autoLockTimer = null;
  }
  if (activityHandler) {
    for (const eventName of ACTIVITY_EVENTS) {
      document.removeEventListener(eventName, activityHandler);
    }
    activityHandler = null;
  }
  document.removeEventListener('visibilitychange', onVisibilityChange);
}

function onVisibilityChange() {
  if (document.hidden) return;
  const minutes = autoLockMinutes();
  if (!minutes) return;
  if (Date.now() - lastActivity >= minutes * 60000) {
    lockToPin('Aplikasi dikunci karena tidak aktif.');
  }
}

/* ===== Setup pertama ===== */

function showSetup() {
  cleanupPinScreen();
  const screen = byId('setup-screen');
  byId('pin-screen').hidden = true;
  byId('shell').hidden = true;
  screen.hidden = false;
  clear(screen);

  const panel = el('div', { class: 'auth-panel' });
  panel.style.maxWidth = '520px';

  const brand = el('div', { class: 'auth-brand' });
  brand.appendChild(el('img', { src: 'assets/logo.svg', alt: '' }));
  brand.appendChild(el('div', { class: 'store-name', id: 'setup-title', text: 'Selamat datang di TokoKu' }));
  brand.appendChild(el('div', { class: 'store-sub', text: 'Buat akun Admin dan isi profil toko untuk memulai.' }));
  panel.appendChild(brand);

  const form = el('form', { class: 'form-grid', novalidate: true });
  const storeInput = el('input', { class: 'input', maxlength: '60', required: true, autocomplete: 'organization' });
  const adminInput = el('input', { class: 'input', maxlength: '60', required: true, autocomplete: 'name' });
  const pinInput = el('input', {
    class: 'input pin-input',
    type: 'password',
    inputmode: 'numeric',
    maxlength: '6',
    required: true,
    autocomplete: 'new-password'
  });
  const pinConfirm = el('input', {
    class: 'input pin-input',
    type: 'password',
    inputmode: 'numeric',
    maxlength: '6',
    required: true,
    autocomplete: 'new-password'
  });

  const field = (labelText, control, span2 = false) => {
    const wrapper = el('div', { class: `field${span2 ? ' span-2' : ''}` });
    const id = `setup-${labelText.toLowerCase().replace(/[^a-z]+/g, '-')}`;
    control.id = id;
    wrapper.appendChild(el('label', { for: id, text: labelText }));
    wrapper.appendChild(control);
    return wrapper;
  };

  form.append(
    field('Nama toko', storeInput, true),
    field('Nama Admin', adminInput, true),
    field('PIN Admin (4–6 angka)', pinInput),
    field('Ulangi PIN', pinConfirm)
  );

  const errors = el('div', { class: 'field error span-2', hidden: true, role: 'alert' });
  form.appendChild(errors);

  const submit = el('button', { type: 'submit', class: 'btn btn-primary btn-block span-2', text: 'Buat akun Admin' });
  form.appendChild(submit);
  panel.appendChild(form);

  panel.appendChild(el('div', {
    class: 'auth-hint',
    text: 'Data disimpan di perangkat ini. Lakukan backup secara berkala.'
  }));

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    errors.hidden = true;
    submit.disabled = true;
    submit.textContent = 'Menyiapkan…';
    try {
      if (pinInput.value !== pinConfirm.value) throw new Error('Ulangi PIN belum sama.');
      const result = await settingsService.setupFirstRun({
        storeName: storeInput.value,
        adminName: adminInput.value,
        pin: pinInput.value,
        pinConfirm: pinConfirm.value
      });
      const login = await auth.login(result.admin.id, pinInput.value);
      if (!login.ok) throw new Error('Akun dibuat, tetapi gagal masuk. Muat ulang halaman lalu masuk dengan PIN.');
      screen.hidden = true;
      await enterApp();
      toast('Akun Admin dibuat', 'success');
    } catch (error) {
      errors.textContent = error.message;
      errors.hidden = false;
    } finally {
      submit.disabled = false;
      submit.textContent = 'Buat akun Admin';
    }
  });

  screen.appendChild(panel);
  storeInput.focus();
}

/* ===== Layar PIN ===== */

async function showPin() {
  cleanupPinScreen();
  const screen = byId('pin-screen');
  byId('setup-screen').hidden = true;
  byId('shell').hidden = true;
  screen.hidden = false;

  const settings = store.state.settings || (await settingsService.getSettings());
  const users = await auth.listLoginUsers();

  if (users.length === 0) {
    showSetup();
    return;
  }

  if (!users.some((user) => user.id === pinState.userId)) {
    pinState.userId = users[0].id;
  }
  pinState.digits = '';
  pinState.busy = false;
  pinState.locked = false;
  pinState.lockRemaining = 0;

  clear(screen);
  const panel = el('div', { class: 'auth-panel' });

  const brand = el('div', { class: 'auth-brand' });
  brand.appendChild(el('img', { src: 'assets/logo.svg', alt: '' }));
  brand.appendChild(el('div', { class: 'store-name', id: 'pin-title', text: settings.storeName || 'TokoKu' }));
  brand.appendChild(el('div', { class: 'store-sub', text: 'Pilih pengguna lalu masukkan PIN' }));
  panel.appendChild(brand);

  const chips = el('div', { class: 'user-chips', role: 'group', 'aria-label': 'Pilih pengguna' });
  panel.appendChild(chips);

  const dots = el('div', { class: 'pin-dots', 'aria-hidden': 'true' });
  panel.appendChild(dots);

  const errorBox = el('div', { class: 'auth-error', role: 'alert' });
  panel.appendChild(errorBox);

  const keypad = el('div', { class: 'keypad' });
  panel.appendChild(keypad);

  panel.appendChild(el('div', {
    class: 'auth-hint',
    text: 'PIN 4–6 angka. Tekan tombol centang setelah selesai.'
  }));

  screen.appendChild(panel);

  const keyButtons = [];
  let enterButton = null;

  function renderChips() {
    clear(chips);
    for (const user of users) {
      const selected = user.id === pinState.userId;
      const chip = el('button', {
        type: 'button',
        class: `chip-button${selected ? ' selected' : ''}`,
        'aria-pressed': selected ? 'true' : 'false',
        title: ROLES[user.role] || user.role,
        text: user.name
      });
      chip.addEventListener('click', () => {
        if (pinState.busy) return;
        pinState.userId = user.id;
        pinState.digits = '';
        pinState.locked = false;
        if (pinLockTimer) {
          clearInterval(pinLockTimer);
          pinLockTimer = null;
        }
        errorBox.textContent = '';
        renderChips();
        renderDots();
        applyLockState();
        updateKeys();
      });
      chips.appendChild(chip);
    }
  }

  function renderDots() {
    clear(dots);
    for (let index = 0; index < 6; index += 1) {
      dots.appendChild(el('span', { class: `pin-dot${index < pinState.digits.length ? ' filled' : ''}` }));
    }
  }

  function updateKeys() {
    const disabled = pinState.busy || pinState.locked;
    for (const button of keyButtons) button.disabled = disabled;
    if (enterButton) enterButton.disabled = disabled || pinState.digits.length < 4;
  }

  function applyLockState() {
    const status = auth.lockStatus(pinState.userId);
    if (status.locked) {
      startLockCountdown(status.remaining);
    } else {
      pinState.locked = false;
      pinState.lockRemaining = 0;
    }
  }

  function startLockCountdown(seconds) {
    pinState.locked = true;
    pinState.lockRemaining = Math.max(1, seconds);
    pinState.digits = '';
    renderDots();
    showLockMessage();
    updateKeys();
    if (pinLockTimer) clearInterval(pinLockTimer);
    pinLockTimer = setInterval(() => {
      pinState.lockRemaining -= 1;
      if (pinState.lockRemaining <= 0) {
        clearInterval(pinLockTimer);
        pinLockTimer = null;
        pinState.locked = false;
        errorBox.textContent = '';
        updateKeys();
      } else {
        showLockMessage();
      }
    }, 1000);
  }

  function showLockMessage() {
    errorBox.textContent = `Terlalu banyak percobaan. Coba lagi dalam ${pinState.lockRemaining} detik.`;
  }

  function addDigit(digit) {
    if (pinState.busy || pinState.locked) return;
    if (pinState.digits.length >= 6) return;
    pinState.digits += digit;
    errorBox.textContent = '';
    renderDots();
    updateKeys();
  }

  function removeDigit() {
    if (pinState.busy || pinState.locked) return;
    pinState.digits = pinState.digits.slice(0, -1);
    renderDots();
    updateKeys();
  }

  async function submit() {
    if (pinState.busy || pinState.locked) return;
    if (pinState.digits.length < 4) {
      errorBox.textContent = 'PIN minimal 4 angka.';
      return;
    }
    pinState.busy = true;
    updateKeys();
    try {
      const result = await auth.login(pinState.userId, pinState.digits);
      if (result.ok) {
        cleanupPinScreen();
        screen.hidden = true;
        await enterApp();
        return;
      }
      pinState.busy = false;
      pinState.digits = '';
      renderDots();
      updateKeys();
      if (result.locked) {
        startLockCountdown(result.remaining);
      } else {
        const left = typeof result.attemptsLeft === 'number' ? ` Sisa ${result.attemptsLeft} percobaan.` : '';
        errorBox.textContent = `${result.message || 'PIN salah.'}${left}`;
      }
    } catch (error) {
      pinState.busy = false;
      updateKeys();
      errorBox.textContent = error.message;
    }
  }

  for (const digit of ['1', '2', '3', '4', '5', '6', '7', '8', '9']) {
    const button = el('button', { type: 'button', text: digit });
    button.addEventListener('click', () => addDigit(digit));
    keyButtons.push(button);
    keypad.appendChild(button);
  }

  const backButton = el('button', { type: 'button', class: 'key-ghost', 'aria-label': 'Hapus angka' });
  backButton.innerHTML = icon('x', 20);
  backButton.addEventListener('click', removeDigit);
  keyButtons.push(backButton);
  keypad.appendChild(backButton);

  const zeroButton = el('button', { type: 'button', text: '0' });
  zeroButton.addEventListener('click', () => addDigit('0'));
  keyButtons.push(zeroButton);
  keypad.appendChild(zeroButton);

  enterButton = el('button', { type: 'button', class: 'key-action', 'aria-label': 'Masuk' });
  enterButton.innerHTML = icon('check', 22);
  enterButton.addEventListener('click', submit);
  keyButtons.push(enterButton);
  keypad.appendChild(enterButton);

  renderChips();
  renderDots();
  applyLockState();
  updateKeys();

  pinKeyHandler = (event) => {
    if (byId('pin-screen').hidden) return;
    const tag = document.activeElement?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if (/^\d$/.test(event.key)) {
      event.preventDefault();
      addDigit(event.key);
    } else if (event.key === 'Backspace') {
      event.preventDefault();
      removeDigit();
    } else if (event.key === 'Enter') {
      event.preventDefault();
      submit();
    }
  };
  document.addEventListener('keydown', pinKeyHandler);
}

function cleanupPinScreen() {
  if (pinKeyHandler) {
    document.removeEventListener('keydown', pinKeyHandler);
    pinKeyHandler = null;
  }
  if (pinLockTimer) {
    clearInterval(pinLockTimer);
    pinLockTimer = null;
  }
}

/* ===== Masuk ke aplikasi ===== */

async function enterApp() {
  const settings = await settingsService.getSettings();
  store.set({ settings });
  lastSettingsRef = store.state.settings;

  byId('setup-screen').hidden = true;
  byId('pin-screen').hidden = true;
  byId('shell').hidden = false;

  const fallback = defaultRouteFor(store.state.user);
  router.setFallback(fallback);
  renderChrome();
  router.startRouter(handleRoute);
  startAutoLock();
  startClock();
}

/* ===== Fullscreen dan service worker ===== */

function bindFullscreen() {
  const attempt = () => {
    if (document.fullscreenElement) return;
    const standalone = window.matchMedia('(display-mode: fullscreen)').matches
      || window.matchMedia('(display-mode: standalone)').matches;
    if (standalone) return;
    const request = document.documentElement.requestFullscreen;
    if (typeof request === 'function') {
      request.call(document.documentElement).catch(() => {});
    }
  };
  document.addEventListener('pointerdown', attempt, { once: true });
}

function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  if (!location.protocol.startsWith('http')) return;
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {
      // Service worker opsional saat pengembangan; aplikasi tetap jalan.
    });
  });
}

/* ===== Keadaan galat fatal ===== */

function showFatal(error) {
  const screen = byId('setup-screen');
  byId('pin-screen').hidden = true;
  byId('shell').hidden = true;
  screen.hidden = false;
  clear(screen);
  const panel = el('div', { class: 'auth-panel' });
  panel.appendChild(el('h1', { text: 'Aplikasi tidak bisa dibuka' }));
  panel.appendChild(el('p', { class: 'text-muted', text: error?.message || 'Terjadi galat tak terduga.' }));
  const reload = el('button', { type: 'button', class: 'btn btn-primary', text: 'Muat ulang' });
  reload.addEventListener('click', () => window.location.reload());
  panel.appendChild(reload);
  screen.appendChild(panel);
}

/* ===== Mulai ===== */

store.subscribe(() => {
  const shell = byId('shell');
  if (!store.state.user || shell.hidden) return;
  renderChrome();
  if (store.state.settings && store.state.settings !== lastSettingsRef) {
    lastSettingsRef = store.state.settings;
    startAutoLock();
  }
});

async function boot() {
  bindFullscreen();
  registerServiceWorker();
  try {
    await settingsService.initialize();
    const settings = await settingsService.getSettings();
    store.set({ settings });
    lastSettingsRef = store.state.settings;

    const firstRun = await settingsService.isFirstRun();
    if (firstRun) {
      showSetup();
    } else {
      await showPin();
    }
  } catch (error) {
    showFatal(error);
  }
}

boot();
