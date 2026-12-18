/* localStorage-backed store with 1.5s polling + cross-tab sync + change detection */
const KEY = 'bmg_store';

window.Store = {
  listeners: new Set(),
  _lastSnapshot: null,

  read() {
    try { return JSON.parse(localStorage.getItem(KEY) || '{}'); }
    catch { return {}; }
  },

  write(data) {
    localStorage.setItem(KEY, JSON.stringify(data));
    this._notify(data);
  },

  update(fn) {
    const data = this.read();
    fn(data);
    this.write(data);
    return data; // return updated data so caller can sync state immediately
  },

  _notify(data) {
    // NOTE: do NOT overwrite _lastSnapshot here.
    // Let wrapped()/polling compare and update it so local updates propagate.
    this.listeners.forEach(fn => {
      try { fn(data); } catch (e) { console.error('listener error:', e); }
    });
  },

  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  },

  startPolling(fn) {
    const initial = this.read();
    this._lastSnapshot = JSON.stringify(initial);
    fn(initial);

    // Direct local write notification
    const wrapped = (data) => {
      const snap = JSON.stringify(data);
      this._lastSnapshot = snap;
      fn(data);
    };

    const unsubscribe = this.subscribe(wrapped);

    // Cross-tab / external change polling
    const interval = setInterval(() => {
      if (document.hidden) return;
      const data = this.read();
      const snap = JSON.stringify(data);
      if (snap === this._lastSnapshot) return;
      this._lastSnapshot = snap;
      fn(data);
    }, 1500);

    // Instant cross-tab storage event
    const onStorage = (e) => {
      if (e.key !== KEY) return;
      const data = this.read();
      const snap = JSON.stringify(data);
      if (snap === this._lastSnapshot) return;
      this._lastSnapshot = snap;
      fn(data);
    };
    window.addEventListener('storage', onStorage);

    return () => {
      unsubscribe();
      clearInterval(interval);
      window.removeEventListener('storage', onStorage);
    };
  },

  reset() { localStorage.removeItem(KEY); this._lastSnapshot = null; },

  genId(prefix) { return prefix + Math.random().toString(36).slice(2, 8).toUpperCase(); },
  now() { return new Date().toISOString(); },
};