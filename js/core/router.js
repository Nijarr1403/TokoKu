// Router sederhana berbasis hash (#/nama-modul).

const routes = new Map();
let fallbackId = 'dashboard';
let listener = null;
let started = false;

export function registerRoute(id, config) {
  routes.set(id, { id, ...config });
}

export function setFallback(id) {
  fallbackId = id;
}

export function getRoute(id) {
  return routes.get(id) || null;
}

export function allRoutes() {
  return Array.from(routes.values());
}

export function currentRouteId() {
  const raw = location.hash.replace(/^#\/?/, '').trim();
  return raw || fallbackId;
}

function notify() {
  if (typeof listener === 'function') listener(currentRouteId());
}

export function navigate(id) {
  if (!started) {
    location.hash = `#/${id}`;
    return;
  }
  if (currentRouteId() === id && location.hash === `#/${id}`) {
    notify();
    return;
  }
  location.hash = `#/${id}`;
}

export function startRouter(onNavigate) {
  listener = onNavigate;
  if (started) return;
  started = true;
  window.addEventListener('hashchange', notify);
  notify();
}

export function stopRouter() {
  if (listener) {
    window.removeEventListener('hashchange', notify);
    listener = null;
  }
  started = false;
}
