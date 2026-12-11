// State global aplikasi. Satu-satunya tempat state bersama selain data di IndexedDB.

const listeners = new Set();

export const store = {
  state: {
    user: null,
    settings: null,
    route: null,
    tabs: [],
    lockUntil: 0
  },

  set(patch) {
    Object.assign(this.state, patch);
    this.emit();
  },

  subscribe(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },

  emit() {
    for (const listener of listeners) listener(this.state);
  }
};

export function isAdmin() {
  return store.state.user?.role === 'admin';
}

export function currentUser() {
  return store.state.user;
}
