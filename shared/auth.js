/* Per-tab session in sessionStorage. Good enough for a demo. */
const SESSION_KEY = 'bmg_session';

window.Auth = {
  get() {
    try { return JSON.parse(sessionStorage.getItem(SESSION_KEY) || 'null'); }
    catch { return null; }
  },
  set(user) { sessionStorage.setItem(SESSION_KEY, JSON.stringify(user)); },
  clear() { sessionStorage.removeItem(SESSION_KEY); },
  logout() { this.clear(); window.location.href = '../index.html'; },
};