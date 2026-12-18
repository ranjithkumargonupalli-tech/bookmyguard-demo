/* ═══════════════════════════════════════════════════════════════
   BOOKMYGUARD — GUARD DASHBOARD (Mobile-first, 32+ features)
   ═══════════════════════════════════════════════════════════════ */

let state = null;
let currentRoute = 'dashboard';
let sidebarOpen = false;
let notifOpen = false;
let userMenuOpen = false;
let searchTerm = '';
let searchResults = null;
let jobsFilter = 'active';

/* GPS simulation */
let simTimer = null;
let simBookingId = null;
let mapRenderedFor = null;
let lastMapLocationKey = null;

const STEP_ORDER = ['GUARD_ASSIGNED', 'CONFIRMED', 'EN_ROUTE', 'ARRIVED', 'ON_DUTY', 'COMPLETED'];

/* ── Boot ──────────────────────────────────────────────────── */
function boot() {
  const session = Auth.get();
  if (!session || session.role !== 'GUARD') return renderLogin();

  if (!Store.read().seeded) window.MockData.seed();

  const cur = Store.read();
  if (!cur.incidents) {
    Store.update(s => { s.incidents = s.incidents || {}; });
  }

  state = Store.read();
  applyTheme();

  Store.startPolling(x => {
    state = x;
    if (!state.incidents) state.incidents = {};
    ensureSimTimer();
    render();
  });

  window.addEventListener('hashchange', () => {
    document.querySelectorAll('.modal-backdrop').forEach(m => m.remove());
    parseRoute();
    mapRenderedFor = null;
    render();
    if (window.innerWidth <= 768) closeSidebar();
  });

  window.addEventListener('online', () => updateOfflineBanner());
  window.addEventListener('offline', () => updateOfflineBanner());

  document.addEventListener('click', e => {
    if (notifOpen && !e.target.closest('.notif-dropdown') && !e.target.closest('#notif-btn')) {
      notifOpen = false; render();
    }
    if (userMenuOpen && !e.target.closest('.user-dropdown') && !e.target.closest('.admin-user')) {
      userMenuOpen = false; render();
    }
    if (searchResults && !e.target.closest('.admin-search')) {
      searchResults = null; render();
    }
  });

  document.addEventListener('keydown', e => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'k') {
      e.preventDefault();
      const input = document.getElementById('global-search');
      if (input) input.focus();
    }
    if (e.key === 'Escape') {
      notifOpen = false; userMenuOpen = false; searchResults = null; render();
    }
    if (!['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) {
      const idx = parseInt(e.key, 10);
      const pages = ['dashboard', 'jobs', 'earnings', 'availability', 'profile'];
      if (idx >= 1 && idx <= 5 && pages[idx - 1]) {
        location.hash = '#/' + pages[idx - 1];
      }
    }
  });

  parseRoute();
  ensureSimTimer();
  render();
}

function parseRoute() {
  const parts = (location.hash.slice(1) || '/dashboard').split('/').filter(Boolean);
  currentRoute = parts[0] || 'dashboard';
}

function getParam() {
  const parts = (location.hash.slice(1) || '').split('/').filter(Boolean);
  return parts[1] || null;
}

/* ── GPS simulation ────────────────────────────────────────── */
function ensureSimTimer() {
  const active = getMyJobs().find(b => b.status === 'EN_ROUTE');
  if (active) {
    if (simTimer && simBookingId === active.id) return;
    if (simTimer) clearInterval(simTimer);
    simBookingId = active.id;
    simTimer = setInterval(() => simulateMovement(active.id), 5000);
  } else if (simTimer) {
    clearInterval(simTimer);
    simTimer = null;
    simBookingId = null;
  }
}

function simulateMovement(bookingId) {
  const s = Store.read();
  const b = s.bookings[bookingId];
  if (!b || b.status !== 'EN_ROUTE') {
    clearInterval(simTimer);
    simTimer = null;
    simBookingId = null;
    return;
  }

  const siteLat = b.lat || 12.9716;
  const siteLng = b.lng || 77.5946;
  const cur = b.currentLocation || { lat: siteLat - 0.03, lng: siteLng - 0.03 };

  // Move 20% closer each tick; snap if very close
  let newLat = cur.lat + (siteLat - cur.lat) * 0.22;
  let newLng = cur.lng + (siteLng - cur.lng) * 0.22;
  const distance = Math.hypot(siteLat - newLat, siteLng - newLng);
  if (distance < 0.0006) {
    newLat = siteLat;
    newLng = siteLng;
  }

  Store.update(st => {
    st.bookings[bookingId].currentLocation = {
      lat: newLat,
      lng: newLng,
      recordedAt: new Date().toISOString(),
    };
  });
}

/* ── Theme ─────────────────────────────────────────────────── */
function applyTheme() {
  const theme = localStorage.getItem('bmg_admin_theme') || 'light';
  document.documentElement.setAttribute('data-theme', theme);
}

function toggleTheme() {
  const cur = localStorage.getItem('bmg_admin_theme') || 'light';
  const next = cur === 'dark' ? 'light' : 'dark';
  localStorage.setItem('bmg_admin_theme', next);
  document.documentElement.setAttribute('data-theme', next);
  render();
}

/* ── Login ─────────────────────────────────────────────────── */
function renderLogin() {
  document.getElementById('app').innerHTML = `
    <div class="login-wrap">
      <div class="login-card">
        <div class="login-brand">🛡️ BookMyGuard</div>
        <h1>Guard Login</h1>
        <p class="muted">Demo — click to log in as Suresh Kumar</p>
        <button class="btn btn-primary btn-block" onclick="doLogin()">Login as Suresh Kumar</button>
        <a class="login-back" href="../index.html">← Back to home</a>
      </div>
    </div>`;
}

function doLogin() {
  if (!Store.read().seeded) window.MockData.seed();
  const u = Store.read().users.G001;
  Auth.set({ userId: u.id, role: u.role, name: u.name, agencyId: u.agencyId });
  boot();
}

function doLogout() {
  if (simTimer) clearInterval(simTimer);
  simTimer = null;
  Auth.logout();
}

/* ── Data helpers ──────────────────────────────────────────── */
function getMyId() { return Auth.get().userId; }
function getMe() { return state.guards[getMyId()] || {}; }
function getAgency() { return state.agencies[getMe().agencyId] || {}; }

function getMyJobs() {
  return Object.values(state.bookings || {})
    .filter(b => b.assignedGuardId === getMyId())
    .sort((a, b) => new Date(a.scheduledStart) - new Date(b.scheduledStart));
}

function getActiveJobs() {
  return getMyJobs().filter(b => ['GUARD_ASSIGNED', 'CONFIRMED', 'EN_ROUTE', 'ARRIVED', 'ON_DUTY'].includes(b.status));
}

function getCompletedJobs() {
  return getMyJobs().filter(b => b.status === 'COMPLETED');
}

function getUpcomingJobs() {
  return getMyJobs().filter(b => ['GUARD_ASSIGNED', 'CONFIRMED'].includes(b.status));
}

function getNextJob() {
  const active = getActiveJobs();
  if (!active.length) return null;
  const priority = { EN_ROUTE: 0, ON_DUTY: 1, ARRIVED: 2, CONFIRMED: 3, GUARD_ASSIGNED: 4 };
  return active.sort((a, b) => {
    const pa = priority[a.status] ?? 9;
    const pb = priority[b.status] ?? 9;
    if (pa !== pb) return pa - pb;
    return new Date(a.scheduledStart) - new Date(b.scheduledStart);
  })[0];
}

function getMyIncidents() {
  return Object.values(state.incidents || {}).filter(i => i.guardId === getMyId());
}

/* ── Notifications ─────────────────────────────────────────── */
function getNotifications() {
  const notifs = [];
  getActiveJobs().forEach(b => {
    if (b.status === 'GUARD_ASSIGNED') {
      notifs.push({
        type: 'warning',
        text: `New job ${b.ref} — accept or decline`,
        link: '#/dashboard',
      });
    } else if (b.status === 'CONFIRMED') {
      const diff = (new Date(b.scheduledStart) - new Date()) / 3600000;
      if (diff >= 0 && diff <= 3) {
        notifs.push({
          type: 'info',
          text: `${b.ref} starts in ${Math.round(diff * 60)} min — start travel soon`,
          link: '#/jobs',
        });
      }
    }
  });

  const me = getMe();
  if (me.documents) {
    Object.entries(me.documents).forEach(([docName, info]) => {
      if (info.status === 'PENDING' || info.status === 'MORE_INFO') {
        notifs.push({
          type: 'warning',
          text: `${docName.toUpperCase()} document needs attention`,
          link: '#/profile',
        });
      }
    });
  }

  return notifs;
}

/* ── Utilities ─────────────────────────────────────────────── */
function escapeHtml(s) {
  return String(s || '').replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
}
function escapeAttr(s) { return escapeHtml(s); }

function initials(name) {
  return (name || '?').split(' ').map(p => p[0]).join('').slice(0, 2).toUpperCase();
}

function fmtDuration(ms) {
  if (ms < 0) return 'Started';
  const mins = Math.floor(ms / 60000);
  if (mins < 60) return `${mins}m`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return `${h}h ${m}m`;
}

function distanceKm(lat1, lng1, lat2, lng2) {
  const R = 6371;
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLng = (lng2 - lng1) * Math.PI / 180;
  const a = Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
    Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function exportCSV(rows, filename) {
  if (!rows.length) return UI.toast('Nothing to export', 'warning');
  const headers = Object.keys(rows[0]);
  const csv = [
    headers.join(','),
    ...rows.map(r => headers.map(h => {
      const v = r[h] == null ? '' : String(r[h]);
      return /[,"\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
    }).join(','))
  ].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename; a.click();
  URL.revokeObjectURL(url);
  UI.toast(`Exported ${rows.length} rows`, 'success');
}

function updateOfflineBanner() {
  const el = document.getElementById('offline-banner');
  if (!el) return;
  el.classList.toggle('show', !navigator.onLine);
}

/* ── Search ────────────────────────────────────────────────── */
function handleSearch(value) {
  searchTerm = value;
  if (!value.trim()) { searchResults = null; render(); return; }
  const q = value.toLowerCase();
  const results = [];

  getMyJobs().forEach(b => {
    if (b.ref?.toLowerCase().includes(q) ||
        b.customerName?.toLowerCase().includes(q) ||
        b.address?.toLowerCase().includes(q) ||
        b.categoryName?.toLowerCase().includes(q)) {
      results.push({
        type: 'Job',
        title: b.ref,
        sub: `${b.categoryName} · ${b.status.replace(/_/g, ' ')}`,
        link: '#/jobs',
      });
    }
  });

  getMyIncidents().forEach(i => {
    if ((i.type + ' ' + i.description).toLowerCase().includes(q)) {
      results.push({
        type: 'Incident',
        title: i.type,
        sub: i.description?.slice(0, 40),
        link: '#/dashboard',
      });
    }
  });

  searchResults = results.slice(0, 8);
  render();
}

function renderSearchResults() {
  if (!searchResults.length) {
    return `<div class="search-results"><div class="table-empty">No results for "${escapeHtml(searchTerm)}"</div></div>`;
  }
  return `
    <div class="search-results">
      ${searchResults.map(r => `
        <button class="search-result-item" onclick="goToSearchResult('${r.link}')">
          <span class="search-result-type">${r.type}</span>
          <div style="flex: 1;">
            <div style="font-size: 13px; font-weight: 600;">${escapeHtml(r.title)}</div>
            <div style="font-size: 11.5px; color: var(--muted);">${escapeHtml(r.sub || '')}</div>
          </div>
        </button>`).join('')}
    </div>`;
}

function goToSearchResult(link) {
  searchResults = null;
  searchTerm = '';
  location.hash = link;
  render();
}

/* ── Sidebar (desktop) ─────────────────────────────────────── */
function toggleSidebar() { sidebarOpen = !sidebarOpen; render(); }
function closeSidebar() { sidebarOpen = false; }

function navItem(id, icon, label, badge = 0) {
  const active = currentRoute === id;
  return `
    <a class="sidebar-item ${active ? 'active' : ''}" href="#/${id}">
      <span class="sidebar-icon">${icon}</span>
      <span>${label}</span>
      ${badge ? `<span class="sidebar-badge">${badge}</span>` : ''}
    </a>`;
}

function renderSidebar() {
  const assignedCount = getMyJobs().filter(b => b.status === 'GUARD_ASSIGNED').length;
  const activeCount = getActiveJobs().length;

  return `
    <aside class="admin-sidebar ${sidebarOpen ? 'open' : ''}">
      <div class="sidebar-brand">
        <div class="sidebar-brand-logo">B</div>
        <span>BookMyGuard</span>
      </div>

      <div class="sidebar-section">Field Work</div>
      <nav class="sidebar-nav">
        ${navItem('dashboard', '🏠', 'Dashboard', assignedCount)}
        ${navItem('jobs', '📋', 'My Jobs', activeCount)}
        ${navItem('earnings', '💰', 'Earnings')}
      </nav>

      <div class="sidebar-section">Account</div>
      <nav class="sidebar-nav">
        ${navItem('availability', '📅', 'Availability')}
        ${navItem('profile', '👤', 'Profile & Docs')}
      </nav>

      <div style="margin-top: 24px; padding: 12px; border-radius: 10px; background: var(--bg); font-size: 11px; color: var(--muted); line-height: 1.5;">
        <strong style="color: var(--text); display: block; margin-bottom: 4px;">📱 Field app</strong>
        Mobile-first. Location is shared only while En Route / On Duty.
      </div>
    </aside>`;
}

/* ── Bottom nav (mobile) ───────────────────────────────────── */
function renderBottomNav() {
  const assignedCount = getMyJobs().filter(b => b.status === 'GUARD_ASSIGNED').length;
  const activeCount = getActiveJobs().length;

  const tabs = [
    { id: 'dashboard',    icon: '🏠', label: 'Home',     badge: assignedCount },
    { id: 'jobs',         icon: '📋', label: 'Jobs',     badge: activeCount },
    { id: 'earnings',     icon: '💰', label: 'Earnings' },
    { id: 'availability', icon: '📅', label: 'Avail' },
    { id: 'profile',      icon: '👤', label: 'Profile' },
  ];

  return `
    <nav class="guard-bottom-nav">
      <div class="guard-bottom-inner">
        ${tabs.map(t => `
          <a class="guard-tab ${currentRoute === t.id ? 'active' : ''}" href="#/${t.id}">
            <span class="icon">${t.icon}</span>
            <span>${t.label}</span>
            ${t.badge ? `<span class="tab-badge">${t.badge}</span>` : ''}
          </a>`).join('')}
      </div>
    </nav>`;
}

/* ── Top bar ───────────────────────────────────────────────── */
function renderTopbar() {
  const notifs = getNotifications();
  const theme = localStorage.getItem('bmg_admin_theme') || 'light';
  const me = getMe();
  const online = me.status === 'ACTIVE';

  return `
    <header class="admin-topbar">
      <button class="sidebar-toggle" onclick="toggleSidebar()">☰</button>

      <div class="admin-search" style="max-width: 340px;">
        <span class="admin-search-icon">🔍</span>
        <input
          class="admin-search-input"
          id="global-search"
          type="text"
          placeholder="Search jobs…"
          value="${escapeAttr(searchTerm)}"
          oninput="handleSearch(this.value)"
        >
        <span class="admin-search-kbd">Ctrl K</span>
        ${searchResults ? renderSearchResults() : ''}
      </div>

      <div class="admin-topbar-actions">
        <button class="duty-pill ${online ? 'duty-online' : 'duty-offline'}"
                onclick="toggleDutyStatus()" title="Toggle availability">
          ${online ? 'Online' : 'Offline'}
        </button>
        <button class="topbar-btn" id="notif-btn" onclick="toggleNotif()" title="Notifications">
          🔔
          ${notifs.length ? `<span class="count">${notifs.length}</span>` : ''}
        </button>
        <button class="topbar-btn" onclick="toggleTheme()" title="Toggle dark mode">
          ${theme === 'dark' ? '☀️' : '🌙'}
        </button>
        <button class="admin-user" onclick="toggleUserMenu()">
          <span class="admin-user-avatar">${initials(Auth.get().name)}</span>
          <span class="admin-user-name">${escapeHtml(Auth.get().name.split(' ')[0])}</span>
        </button>
      </div>
    </header>`;
}

function toggleNotif() { notifOpen = !notifOpen; userMenuOpen = false; render(); }
function toggleUserMenu() { userMenuOpen = !userMenuOpen; notifOpen = false; render(); }
function closeAllDropdowns() { userMenuOpen = false; notifOpen = false; render(); }

function renderNotifDropdown() {
  const notifs = getNotifications();
  return `
    <div class="notif-dropdown">
      <div class="notif-header">
        <span>Notifications</span>
        <span class="muted" style="font-size: 11px;">${notifs.length}</span>
      </div>
      <div class="notif-list">
        ${notifs.length ? notifs.map(n => `
          <div class="notif-item" onclick="closeNotifAndGo('${n.link}')">
            <span class="notif-dot ${n.type === 'warning' ? 'warning' : 'info'}"></span>
            <div class="notif-text">${escapeHtml(n.text)}</div>
          </div>`).join('') : `
          <div class="notif-item" style="justify-content: center; color: var(--muted);">
            <span style="font-size: 12px;">✓ All caught up</span>
          </div>`}
      </div>
    </div>`;
}

function closeNotifAndGo(link) {
  notifOpen = false;
  location.hash = link;
  render();
}

function renderUserDropdown() {
  const me = getMe();
  return `
    <div class="user-dropdown">
      <div style="padding: 10px 14px; border-bottom: 1px solid var(--border);">
        <div style="font-weight: 700; font-size: 13px;">${escapeHtml(me.name || Auth.get().name)}</div>
        <div style="font-size: 11.5px; color: var(--muted);">${escapeHtml(me.phone || '')}</div>
      </div>
      <button class="user-dropdown-item" onclick="location.hash='#/profile'; closeAllDropdowns();">
        👤 Profile &amp; Documents
      </button>
      <button class="user-dropdown-item" onclick="location.hash='#/availability'; closeAllDropdowns();">
        📅 Availability
      </button>
      <div class="user-dropdown-divider"></div>
      <button class="user-dropdown-item danger" onclick="doLogout()">
        🚪 Logout
      </button>
    </div>`;
}

function toggleDutyStatus() {
  const me = getMe();
  const next = me.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE';
  Store.update(s => { s.guards[getMyId()].status = next; });
  UI.toast(next === 'ACTIVE' ? 'You are now online' : 'You are now offline', 'success');
}

/* ── Main render ───────────────────────────────────────────── */
function render() {
  if (!state) return;

  // During live tracking on dashboard, update map surgically
  if (currentRoute === 'dashboard' && document.getElementById('guard-map')) {
    const active = getActiveJobs().find(b => b.status === 'EN_ROUTE');
    if (active && updateDashboardLive()) return;
  }

  const active = document.activeElement;
  if (active && ['INPUT', 'TEXTAREA', 'SELECT'].includes(active.tagName) && active.id !== 'global-search') return;

  const root = document.getElementById('app');
  if (!root) return;

  root.innerHTML = `
    <div id="offline-banner" class="offline-banner">📶 You are offline — changes will sync when connection returns</div>
    <div class="sidebar-backdrop ${sidebarOpen ? 'open' : ''}" onclick="toggleSidebar()"></div>
    <div class="admin-shell">
      ${renderSidebar()}
      <div class="admin-main">
        ${renderTopbar()}
        <main class="admin-content">
          ${renderPage(currentRoute)}
        </main>
      </div>
    </div>
    ${notifOpen ? renderNotifDropdown() : ''}
    ${userMenuOpen ? renderUserDropdown() : ''}
    ${renderBottomNav()}
  `;

  postRender();
  updateOfflineBanner();
}

function renderPage(route) {
  switch (route) {
    case 'dashboard':    return renderDashboardPage();
    case 'jobs':         return renderJobsPage();
    case 'earnings':     return renderEarningsPage();
    case 'availability': return renderAvailabilityPage();
    case 'profile':      return renderProfilePage();
    default:             return renderDashboardPage();
  }
}

function postRender() {
  if (currentRoute === 'dashboard') {
    setTimeout(initDashboardMap, 60);
  }
}

/* ── DASHBOARD ─────────────────────────────────────────────── */
function renderDashboardPage() {
  const me = getMe();
  const all = getMyJobs();
  const active = getActiveJobs();
  const completed = getCompletedJobs();
  const nextJob = getNextJob();

  const todayStart = new Date(); todayStart.setHours(0, 0, 0, 0);
  const todayEnd = new Date(todayStart.getTime() + 86400000);
  const todayJobs = all.filter(b => {
    const d = new Date(b.scheduledStart);
    return d >= todayStart && d < todayEnd;
  });

  const todayEarnings = completed
    .filter(b => {
      const d = new Date(b.scheduledStart);
      return d >= todayStart && d < todayEnd;
    })
    .reduce((s, b) => s + (b.price?.subtotal || 0), 0);

  return `
    <div class="section-header">
      <div>
        <div class="section-title">Hello, ${escapeHtml(Auth.get().name.split(' ')[0])} 👋</div>
        <div class="section-subtitle">${me.status === 'ACTIVE' ? 'You are online and available for jobs' : 'You are offline — toggle to go online'}</div>
      </div>
    </div>

    <div class="kpi-grid">
      <div class="kpi-card">
        <div class="kpi-label">Today's Jobs</div>
        <div class="kpi-value">${todayJobs.length}</div>
        <span class="kpi-trend flat">${active.length} active</span>
      </div>
      <div class="kpi-card kpi-warning">
        <div class="kpi-label">Upcoming</div>
        <div class="kpi-value">${getUpcomingJobs().length}</div>
        <span class="kpi-trend flat">ready to accept</span>
      </div>
      <div class="kpi-card kpi-success">
        <div class="kpi-label">Completed</div>
        <div class="kpi-value">${completed.length}</div>
        <span class="kpi-trend up">all-time</span>
      </div>
      <div class="kpi-card kpi-purple">
        <div class="kpi-label">Today's Earnings</div>
        <div class="kpi-value">${UI.fmtINR(todayEarnings)}</div>
        <span class="kpi-trend flat">estimated</span>
      </div>
    </div>

    ${nextJob ? renderHeroJobCard(nextJob) : `
      <div class="card" style="text-align: center; padding: 40px 20px; margin-bottom: 18px;">
        <div style="font-size: 40px; margin-bottom: 10px;">✅</div>
        <div style="font-weight: 700; font-size: 15px; margin-bottom: 4px;">No active job right now</div>
        <div class="muted" style="font-size: 12.5px;">You'll be notified when your agency assigns a job.</div>
      </div>`}

    ${nextJob && nextJob.status === 'EN_ROUTE' ? `
      <div class="guard-map-wrap">
        <div class="guard-map-badge" id="guard-map-badge">
          <span class="stale-badge stale-none">No ping yet</span>
        </div>
        <div id="guard-map"></div>
      </div>` : ''}

    <div class="card" style="margin-bottom: 18px;">
      <div class="card-title">Quick Actions</div>
      <div class="incident-grid">
        <button class="incident-btn" onclick="openReportIncidentModal()">
          <span class="incident-icon">⚠️</span>
          Report Incident
        </button>
        <button class="incident-btn sos" onclick="openSOSModal()">
          <span class="incident-icon">🆘</span>
          Emergency SOS
        </button>
      </div>
    </div>

    <div class="card">
      <div class="card-title">Agency</div>
      ${getAgency().brandName ? `
        <div style="font-size: 13px; line-height: 1.9;">
          <div><strong>${escapeHtml(getAgency().brandName)}</strong></div>
          <div class="muted">${escapeHtml(getAgency().legalName || '')}</div>
          <div style="margin-top: 8px;">
            <a href="tel:${escapeAttr(getAgency().contactPhone || '')}" class="btn btn-secondary btn-sm">📞 Call dispatcher</a>
          </div>
        </div>` : '<div class="muted">No agency contact available</div>'}
    </div>`;
}

function renderHeroJobCard(b) {
  const now = new Date();
  const start = new Date(b.scheduledStart);
  const diff = start - now;

  let timeLine = '';
  if (b.status === 'EN_ROUTE') timeLine = 'On the way to site';
  else if (b.status === 'ARRIVED') timeLine = 'Arrived — please check in';
  else if (b.status === 'ON_DUTY') timeLine = 'Currently on duty';
  else if (diff > 0) timeLine = `Starts in ${fmtDuration(diff)}`;
  else timeLine = 'Scheduled time passed';

  const stepper = renderStepper(b.status);
  const actions = buildHeroActions(b);

  return `
    <div class="job-hero">
      <div class="job-hero-top">
        <div>
          <div class="job-hero-ref">${escapeHtml(b.ref)}</div>
          <div class="job-hero-service">${escapeHtml(b.categoryName)} · ${escapeHtml(b.areaName)}</div>
        </div>
        <span class="badge" style="background: rgba(255,255,255,0.22); color: #fff;">${b.status.replace(/_/g, ' ')}</span>
      </div>

      <div style="font-size: 12.5px; opacity: 0.9; font-weight: 600;">⏱️ ${timeLine}</div>

      <div class="job-hero-meta">
        <div class="job-hero-meta-item">
          <div class="job-hero-meta-label">Scheduled</div>
          <div class="job-hero-meta-value">${UI.fmtDateTime(b.scheduledStart)}</div>
        </div>
        <div class="job-hero-meta-item">
          <div class="job-hero-meta-label">Duration</div>
          <div class="job-hero-meta-value">${b.durationHrs}h</div>
        </div>
        <div class="job-hero-meta-item" style="grid-column: span 2;">
          <div class="job-hero-meta-label">Site</div>
          <div class="job-hero-meta-value">${escapeHtml(b.address)}</div>
        </div>
      </div>

      ${stepper}

      ${actions}

      ${b.requirements ? `
        <div style="margin-top: 14px; padding: 10px 12px; border-radius: 10px; background: rgba(255,255,255,0.14); font-size: 12px; line-height: 1.5;">
          <strong>Instructions:</strong> ${escapeHtml(b.requirements)}
        </div>` : ''}
    </div>`;
}

function renderStepper(status) {
  const idx = STEP_ORDER.indexOf(status);
  return `
    <div class="stepper">
      ${STEP_ORDER.map((s, i) => {
        const cls = i < idx ? 'done' : i === idx ? 'current' : '';
        const labels = {
          GUARD_ASSIGNED: 'Assign',
          CONFIRMED: 'Confirm',
          EN_ROUTE: 'Travel',
          ARRIVED: 'Arrive',
          ON_DUTY: 'Duty',
          COMPLETED: 'Done',
        };
        return `<div class="stepper-step ${cls}">${labels[s]}</div>`;
      }).join('')}
    </div>`;
}

function buildHeroActions(b) {
  const btns = [];

  if (b.status === 'GUARD_ASSIGNED') {
    btns.push(`<button class="btn action-xl btn-primary" onclick="acceptJob('${b.id}')">✓ Accept Job</button>`);
    btns.push(`<button class="btn btn-secondary" onclick="openDeclineModal('${b.id}')">✗ Decline</button>`);
  } else if (b.status === 'CONFIRMED') {
    btns.push(`<button class="btn action-xl btn-primary" onclick="startTravel('${b.id}')">🚗 Start Travel</button>`);
    btns.push(`<button class="btn btn-secondary" onclick="openMaps('${b.id}')">🗺️ Open in Maps</button>`);
  } else if (b.status === 'EN_ROUTE') {
    btns.push(`<button class="btn action-xl btn-primary" onclick="openCheckInModal('${b.id}')">📍 Mark Arrived</button>`);
    btns.push(`<button class="btn btn-secondary" onclick="openMaps('${b.id}')">🗺️ Open in Maps</button>`);
  } else if (b.status === 'ARRIVED') {
    btns.push(`<button class="btn action-xl btn-primary" onclick="openCheckInModal('${b.id}')">✅ Confirm Check-In / On Duty</button>`);
  } else if (b.status === 'ON_DUTY') {
    btns.push(`<button class="btn action-xl btn-success" onclick="openCheckOutModal('${b.id}')">🏁 Check Out / Complete</button>`);
  }

  return `<div class="job-hero-actions">${btns.join('')}</div>`;
}

function initDashboardMap() {
  const active = getActiveJobs().find(b => b.status === 'EN_ROUTE');
  if (!active) return;

  const siteLat = active.lat || 12.9716;
  const siteLng = active.lng || 77.5946;
  const cur = active.currentLocation || { lat: siteLat - 0.03, lng: siteLng - 0.03 };

  const map = MapHelper.init('guard-map', cur.lat, cur.lng, 13);
  if (!map) return;

  // Site marker
  L.circleMarker([siteLat, siteLng], {
    radius: 9, color: '#3156d9', fillColor: '#3156d9', fillOpacity: 0.8, weight: 2,
  }).addTo(map).bindPopup('Site: ' + escapeHtml(active.address));

  // Guard marker
  if (active.currentLocation) {
    L.circleMarker([cur.lat, cur.lng], {
      radius: 10, color: '#7c3aed', fillColor: '#7c3aed', fillOpacity: 0.9, weight: 2,
    }).addTo(map).bindPopup('You');
  }

  updateDashboardMapBadge(active);
  lastMapLocationKey = active.currentLocation?.recordedAt || 'none';
}

function updateDashboardMapBadge(b) {
  const badge = document.getElementById('guard-map-badge');
  if (!badge) return;
  if (!b.currentLocation) {
    badge.innerHTML = '<span class="stale-badge stale-none">No ping yet</span>';
    return;
  }
  const s = MapHelper.staleness(b.currentLocation.recordedAt);
  badge.innerHTML = `<span class="stale-badge ${s.cls}">${s.label}</span>`;
}

/* Surgical live update for dashboard map during EN_ROUTE */
function updateDashboardLive() {
  const active = getActiveJobs().find(b => b.status === 'EN_ROUTE');
  if (!active) return false;

  const map = MapHelper.instances['guard-map'];
  if (!map) return false;

  // Update badge
  const badge = document.getElementById('guard-map-badge');
  if (badge && active.currentLocation) {
    const s = MapHelper.staleness(active.currentLocation.recordedAt);
    badge.innerHTML = `<span class="stale-badge ${s.cls}">${s.label}</span>`;
  }

  // Update marker if location timestamp changed
  const newKey = active.currentLocation?.recordedAt || 'none';
  if (lastMapLocationKey !== newKey && active.currentLocation) {
    L.circleMarker([active.currentLocation.lat, active.currentLocation.lng], {
      radius: 10, color: '#7c3aed', fillColor: '#7c3aed', fillOpacity: 0.9, weight: 2,
    }).addTo(map).bindPopup('You');
    lastMapLocationKey = newKey;
  }

  // Also update hero card status if it changed
  const hero = document.querySelector('.job-hero');
  if (hero && active.status !== 'EN_ROUTE') {
    return false; // Let full render happen for status change
  }

  return true;
}

/* ── JOB ACTIONS ───────────────────────────────────────────── */
function acceptJob(bookingId) {
  const now = new Date().toISOString();
  Store.update(s => {
    const b = s.bookings[bookingId];
    b.status = 'CONFIRMED';
    b.timeline = b.timeline || [];
    b.timeline.push({ status: 'CONFIRMED', at: now, by: 'guard', note: 'Accepted by guard' });
  });
  UI.toast('Job accepted — ready when scheduled', 'success');
}

function openDeclineModal(bookingId) {
  const b = state.bookings[bookingId];
  UI.modal('Decline Job', `
    <p style="margin-bottom: 12px;">Decline <strong>${escapeHtml(b.ref)}</strong>? Your agency will be notified and can assign another guard.</p>
    <div class="form-group">
      <label class="form-label">Reason</label>
      <select class="form-select" id="decline-reason">
        <option value="Unavailable">Unavailable</option>
        <option value="Too far">Too far from my location</option>
        <option value="Health issue">Health issue</option>
        <option value="Family emergency">Family emergency</option>
        <option value="Other">Other</option>
      </select>
    </div>
  `, () => {
    const reason = document.getElementById('decline-reason').value;
    const now = new Date().toISOString();
    Store.update(s => {
      const bk = s.bookings[bookingId];
      bk.status = 'REPLACEMENT_IN_PROGRESS';
      bk.assignedGuardId = null;
      bk.assignedGuardName = null;
      bk.currentLocation = null;
      bk.timeline = bk.timeline || [];
      bk.timeline.push({
        status: 'REPLACEMENT_IN_PROGRESS',
        at: now, by: 'guard',
        note: `Declined: ${reason}`,
      });
      bk.replacements = bk.replacements || [];
      bk.replacements.push({
        originalGuardId: getMyId(),
        originalGuardName: getMe().name,
        newGuardId: null,
        newGuardName: null,
        reason: `Guard declined: ${reason}`,
        at: now,
        by: 'guard',
      });
    });
    UI.toast('Declined — agency notified', 'warning');
    render();
  });
}

function startTravel(bookingId) {
  const now = new Date().toISOString();
  Store.update(s => {
    const b = s.bookings[bookingId];
    b.status = 'EN_ROUTE';
    b.timeline = b.timeline || [];
    b.timeline.push({ status: 'EN_ROUTE', at: now, by: 'guard' });
    if (!b.currentLocation) {
      const siteLat = b.lat || 12.9716;
      const siteLng = b.lng || 77.5946;
      b.currentLocation = {
        lat: siteLat - 0.03,
        lng: siteLng - 0.03,
        recordedAt: now,
      };
    }
  });
  ensureSimTimer();
  UI.toast('Travel started — location sharing on', 'success');
}

function openMaps(bookingId) {
  const b = state.bookings[bookingId];
  if (!b) return;
  const lat = b.lat || 12.9716;
  const lng = b.lng || 77.5946;
  const query = encodeURIComponent(b.address || '');
  // geo: URI works on mobile to open native maps app
  window.open(`geo:${lat},${lng}?q=${lat},${lng}(${query})`, '_blank');
}

function openCheckInModal(bookingId) {
  const b = state.bookings[bookingId];
  const cur = b.currentLocation || {};
  const siteLat = b.lat || 12.9716;
  const siteLng = b.lng || 77.5946;
  const dist = cur.lat ? distanceKm(cur.lat, cur.lng, siteLat, siteLng) : null;

  UI.modal('Check In', `
    <p style="margin-bottom: 12px;">Confirm you have arrived at the site for <strong>${escapeHtml(b.ref)}</strong>.</p>
    <div style="font-size: 12.5px; padding: 10px 12px; background: var(--bg); border-radius: 8px; margin-bottom: 12px;">
      <div><strong>Site:</strong> ${escapeHtml(b.address)}</div>
      ${dist !== null ? `<div style="margin-top: 4px;">Distance from current location: <strong>${dist.toFixed(2)} km</strong></div>` : ''}
      ${dist !== null && dist > 0.5 ? `<div style="margin-top: 4px; color: var(--warning);">⚠️ You appear to be far from the site</div>` : ''}
    </div>
    <p style="font-size: 11.5px; color: var(--muted);">
      On confirm, the customer will see "On Duty" and check-in time + location are recorded.
    </p>
  `, () => {
    const now = new Date().toISOString();
    Store.update(s => {
      const bk = s.bookings[bookingId];
      bk.status = 'ON_DUTY';
      bk.checkIn = { at: now, lat: cur.lat, lng: cur.lng, accuracy: cur.accuracy };
      bk.timeline = bk.timeline || [];
      bk.timeline.push({ status: 'ARRIVED', at: now, by: 'guard' });
      bk.timeline.push({ status: 'ON_DUTY', at: now, by: 'guard' });
    });
    UI.toast('Checked in — on duty', 'success');
    render();
  });
}

function openCheckOutModal(bookingId) {
  const b = state.bookings[bookingId];
  const checkInAt = b.checkIn?.at || b.timeline?.find(t => t.status === 'ON_DUTY')?.at;
  const hours = checkInAt ? Math.max(0, (Date.now() - new Date(checkInAt).getTime()) / 3600000) : b.durationHrs;
  const estEarnings = Math.round((b.price?.baseRate || 500) * hours);

  UI.modal('Check Out & Complete', `
    <p style="margin-bottom: 12px;">Confirm completion of <strong>${escapeHtml(b.ref)}</strong>.</p>
    <div style="font-size: 13px; padding: 12px; background: var(--bg); border-radius: 10px; margin-bottom: 12px; line-height: 1.8;">
      <div><strong>Hours recorded:</strong> ${hours.toFixed(1)}h</div>
      <div><strong>Estimated earnings:</strong> ${UI.fmtINR(estEarnings)}</div>
      <div style="font-size: 11.5px; color: var(--muted); margin-top: 4px;">
        Final payment will be recorded by the agency/admin after review.
      </div>
    </div>
    <div class="form-group">
      <label class="form-label">Notes (optional)</label>
      <textarea class="form-textarea" id="checkout-notes" placeholder="Any handover notes…"></textarea>
    </div>
  `, () => {
    const notes = document.getElementById('checkout-notes').value.trim();
    const now = new Date().toISOString();
    Store.update(s => {
      const bk = s.bookings[bookingId];
      bk.status = 'COMPLETED';
      bk.checkOut = { at: now };
      bk.currentLocation = null;
      bk.timeline = bk.timeline || [];
      bk.timeline.push({
        status: 'COMPLETED', at: now, by: 'guard',
        note: notes || 'Completed',
      });
      const g = s.guards[getMyId()];
      if (g) g.jobsCompleted = (g.jobsCompleted || 0) + 1;
    });
    UI.toast('Job completed — great work!', 'success');
    render();
  });
}

/* ── REPORT INCIDENT ───────────────────────────────────────── */
function openReportIncidentModal() {
  const activeJob = getActiveJobs()[0] || getMyJobs()[0];

  UI.modal('Report Incident', `
    <div class="form-group">
      <label class="form-label">Incident Type</label>
      <select class="form-select" id="inc-type">
        <option value="Delay">Delay</option>
        <option value="Cannot attend">Cannot attend</option>
        <option value="Site mismatch">Site mismatch</option>
        <option value="Safety concern">Safety concern</option>
        <option value="Emergency">Emergency</option>
        <option value="Replacement request">Replacement request</option>
      </select>
    </div>
    <div class="form-group">
      <label class="form-label">Related Job (optional)</label>
      <select class="form-select" id="inc-booking">
        <option value="">— None —</option>
        ${getMyJobs().map(b => `<option value="${b.id}" ${activeJob && b.id === activeJob.id ? 'selected' : ''}>${escapeHtml(b.ref)} — ${escapeHtml(b.categoryName)}</option>`).join('')}
      </select>
    </div>
    <div class="form-group">
      <label class="form-label">Description</label>
      <textarea class="form-textarea" id="inc-desc" placeholder="Describe what happened…"></textarea>
    </div>
  `, () => {
    const type = document.getElementById('inc-type').value;
    const bookingId = document.getElementById('inc-booking').value;
    const description = document.getElementById('inc-desc').value.trim();
    if (!description) return UI.toast('Please add a description', 'error'), false;

    const id = Store.genId('INC');
    const now = new Date().toISOString();
    Store.update(s => {
      s.incidents = s.incidents || {};
      s.incidents[id] = {
        id, type, description,
        bookingId: bookingId || null,
        bookingRef: bookingId ? s.bookings[bookingId]?.ref : null,
        guardId: getMyId(),
        guardName: getMe().name,
        status: 'OPEN',
        at: now,
      };
      if (bookingId && s.bookings[bookingId]) {
        const bk = s.bookings[bookingId];
        bk.timeline = bk.timeline || [];
        bk.timeline.push({
          status: 'INCIDENT_REPORTED',
          at: now, by: 'guard',
          note: `${type}: ${description.slice(0, 60)}`,
        });
      }
    });
    UI.toast('Incident reported — agency notified', 'success');
    render();
  });
}

function openSOSModal() {
  UI.modal('🆘 Emergency SOS', `
    <div style="padding: 14px; background: var(--danger-light); border-radius: 10px; margin-bottom: 14px; font-size: 13px; line-height: 1.6;">
      <strong>This will alert your agency dispatcher immediately.</strong><br>
      Use only for genuine emergencies — safety threats, medical issues, or serious incidents.
    </div>
    <div class="form-group">
      <label class="form-label">Brief Message</label>
      <textarea class="form-textarea" id="sos-msg" placeholder="What's the emergency?"></textarea>
    </div>
  `, () => {
    const msg = document.getElementById('sos-msg').value.trim() || 'Emergency — needs immediate attention';
    const id = Store.genId('SOS');
    const now = new Date().toISOString();

    Store.update(s => {
      s.incidents = s.incidents || {};
      s.incidents[id] = {
        id, type: 'SOS', description: msg,
        bookingId: null,
        guardId: getMyId(),
        guardName: getMe().name,
        status: 'EMERGENCY',
        at: now,
      };
    });
    UI.toast('🚨 SOS sent to agency', 'error');
    render();
  });
}

/* ── JOBS LIST ─────────────────────────────────────────────── */
function renderJobsPage() {
  const all = getMyJobs();
  let filtered;
  if (jobsFilter === 'active') filtered = getActiveJobs();
  else if (jobsFilter === 'assigned') filtered = all.filter(b => b.status === 'GUARD_ASSIGNED');
  else if (jobsFilter === 'completed') filtered = getCompletedJobs();
  else filtered = all;

  return `
    <div class="section-header">
      <div>
        <div class="section-title">My Jobs</div>
        <div class="section-subtitle">${all.length} total · ${getActiveJobs().length} active</div>
      </div>
      <button class="btn btn-secondary btn-sm" onclick="exportMyJobs()">⬇ Export CSV</button>
    </div>

    <div class="data-table-wrap" style="margin-bottom: 14px;">
      <div class="data-table-toolbar">
        <div class="table-filters">
          ${[
            ['active', 'Active'],
            ['assigned', 'Awaiting Accept'],
            ['completed', 'Completed'],
            ['all', 'All'],
          ].map(([f, label]) => `
            <button class="table-filter ${jobsFilter === f ? 'active' : ''}" onclick="setJobsFilter('${f}')">
              ${label}
            </button>`).join('')}
        </div>
      </div>
    </div>

    ${filtered.length ? filtered.map(b => renderJobCard(b)).join('') : `
      <div class="data-table-wrap">
        <div class="table-empty">No jobs in this view.</div>
      </div>`}`;
}

function renderJobCard(b) {
  return `
    <div class="job-card">
      <div class="job-card-head">
        <div>
          <div class="job-ref">${escapeHtml(b.ref)}</div>
          <div class="job-sub">${escapeHtml(b.categoryName)} · ${escapeHtml(b.areaName)}</div>
        </div>
        ${UI.statusBadge(b.status)}
      </div>
      <div style="font-size: 12.5px; color: var(--muted); line-height: 1.8; margin-bottom: 10px;">
        <div>🕐 ${UI.fmtDateTime(b.scheduledStart)} · ${b.durationHrs}h</div>
        <div>📍 ${escapeHtml(b.address)}</div>
        <div>👤 ${escapeHtml(b.customerName)}</div>
      </div>
      <div style="display: flex; gap: 6px; flex-wrap: wrap;">
        <button class="btn btn-sm btn-secondary" onclick="openJobDetail('${b.id}')">View</button>
        ${b.status === 'GUARD_ASSIGNED' ? `
          <button class="btn btn-sm btn-primary" onclick="acceptJob('${b.id}')">Accept</button>
          <button class="btn btn-sm btn-secondary" onclick="openDeclineModal('${b.id}')">Decline</button>` : ''}
        ${b.status === 'CONFIRMED' ? `
          <button class="btn btn-sm btn-primary" onclick="startTravel('${b.id}')">Start Travel</button>
          <button class="btn btn-sm btn-secondary" onclick="openMaps('${b.id}')">Open Maps</button>` : ''}
        ${b.status === 'EN_ROUTE' ? `
          <button class="btn btn-sm btn-primary" onclick="openCheckInModal('${b.id}')">Mark Arrived</button>
          <button class="btn btn-sm btn-secondary" onclick="openMaps('${b.id}')">Open Maps</button>` : ''}
        ${b.status === 'ARRIVED' ? `
          <button class="btn btn-sm btn-primary" onclick="openCheckInModal('${b.id}')">Check In</button>` : ''}
        ${b.status === 'ON_DUTY' ? `
          <button class="btn btn-sm btn-success" onclick="openCheckOutModal('${b.id}')">Complete</button>` : ''}
      </div>
    </div>`;
}

function setJobsFilter(f) { jobsFilter = f; render(); }

function exportMyJobs() {
  exportCSV(
    getMyJobs().map(b => ({
      Ref: b.ref, Service: b.categoryName, Status: b.status,
      Customer: b.customerName, Site: b.address,
      Scheduled: b.scheduledStart, Hours: b.durationHrs,
      Earnings: b.price?.subtotal || 0,
    })),
    'my-jobs.csv'
  );
}

function openJobDetail(bookingId) {
  const b = state.bookings[bookingId];
  if (!b) return;
  UI.modal(`Job ${escapeHtml(b.ref)}`, `
    <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 10px; font-size: 13px; margin-bottom: 14px;">
      <div><div class="form-label">Customer</div><div>${escapeHtml(b.customerName)}</div></div>
      <div><div class="form-label">Status</div><div>${UI.statusBadge(b.status)}</div></div>
      <div><div class="form-label">Service</div><div>${escapeHtml(b.categoryName)}</div></div>
      <div><div class="form-label">Area</div><div>${escapeHtml(b.areaName)}</div></div>
      <div><div class="form-label">Scheduled</div><div>${UI.fmtDateTime(b.scheduledStart)}</div></div>
      <div><div class="form-label">Duration</div><div>${b.durationHrs}h</div></div>
      <div style="grid-column: span 2;"><div class="form-label">Address</div><div>${escapeHtml(b.address)}</div></div>
      ${b.requirements ? `<div style="grid-column: span 2;"><div class="form-label">Instructions</div><div>${escapeHtml(b.requirements)}</div></div>` : ''}
    </div>
    <div class="form-label">Timeline</div>
    <div class="timeline-list">
      ${(b.timeline || []).map(t => `
        <div class="timeline-item">
          <div class="timeline-status">${t.status.replace(/_/g, ' ')}</div>
          <div class="timeline-meta">${UI.fmtDateTime(t.at)} · ${escapeHtml(t.by || '')}${t.note ? ' — ' + escapeHtml(t.note) : ''}</div>
        </div>`).join('')}
    </div>
  `, () => {});
}

/* ── EARNINGS ──────────────────────────────────────────────── */
function renderEarningsPage() {
  const completed = getCompletedJobs();
  const estimated = completed.reduce((s, b) => s + (b.price?.subtotal || 0), 0);

  // Recorded payments from admin for my completed jobs
  const myIds = new Set(completed.map(b => b.id));
  const paidRecords = Object.values(state.payments || {}).filter(p => myIds.has(p.bookingId) && p.status === 'COLLECTED');
  const actuallyPaid = paidRecords.reduce((s, p) => s + (p.amount || 0), 0);

  // Note: paidRecords may include platform fee; guard's actual share is typically gross minus commission.
  // For demo, we show estimated (gross) vs paid (recorded) and note the difference.

  return `
    <div class="section-header">
      <div>
        <div class="section-title">Earnings</div>
        <div class="section-subtitle">${completed.length} completed jobs</div>
      </div>
      <button class="btn btn-secondary btn-sm" onclick="exportEarnings()">⬇ Export CSV</button>
    </div>

    <div class="earn-summary">
      <div class="earn-card estimated">
        <div class="earn-label">Estimated Earnings</div>
        <div class="earn-value">${UI.fmtINR(estimated)}</div>
        <div class="earn-note">Based on completed jobs (gross)</div>
      </div>
      <div class="earn-card paid">
        <div class="earn-label">Actually Paid</div>
        <div class="earn-value">${UI.fmtINR(actuallyPaid)}</div>
        <div class="earn-note">${paidRecords.length} payment(s) recorded</div>
      </div>
    </div>

    <div class="chart-card" style="margin-bottom: 18px;">
      <div class="chart-card-title">Earnings — Last 7 Days</div>
      <div class="chart-card-subtitle">Completed jobs by day (estimated)</div>
      ${renderEarningsChart(completed)}
    </div>

    <div class="data-table-wrap">
      ${completed.length ? `
        <table class="data-table">
          <thead>
            <tr>
              <th>Ref</th>
              <th>Service</th>
              <th>Date</th>
              <th>Hours</th>
              <th>Estimated</th>
              <th>Payment</th>
            </tr>
          </thead>
          <tbody>
            ${completed.map(b => {
              const p = Object.values(state.payments || {}).find(x => x.bookingId === b.id);
              return `
                <tr>
                  <td><strong>${escapeHtml(b.ref)}</strong></td>
                  <td style="font-size: 12px;">${escapeHtml(b.categoryName)}</td>
                  <td style="font-size: 12px;">${UI.fmtDate(b.scheduledStart)}</td>
                  <td>${b.durationHrs}h</td>
                  <td><strong>${UI.fmtINR(b.price?.subtotal || 0)}</strong></td>
                  <td>${p ? UI.statusBadge(p.status) : UI.statusBadge('PENDING')}</td>
                </tr>`;
            }).join('')}
          </tbody>
        </table>` : `
        <div class="table-empty">No completed jobs yet. Complete a job to see earnings here.</div>`}
    </div>`;
}

function renderEarningsChart(completed) {
  const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const data = [0, 0, 0, 0, 0, 0, 0];

  completed.forEach(b => {
    const idx = (new Date(b.scheduledStart).getDay() + 6) % 7;
    data[idx] += b.price?.subtotal || 0;
  });

  const max = Math.max(...data, 1);
  const W = 500, H = 190, pad = 30, barGap = 8;
  const barW = (W - pad * 2 - barGap * 6) / 7;

  const bars = data.map((v, i) => {
    const h = (v / max) * (H - 60);
    const x = pad + i * (barW + barGap);
    const y = H - 30 - h;
    return `
      <rect x="${x}" y="${y}" width="${barW}" height="${h}" rx="6" fill="url(#earnGrad)"/>
      <text x="${x + barW / 2}" y="${H - 12}" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.6">${days[i]}</text>
      <text x="${x + barW / 2}" y="${y - 6}" text-anchor="middle" font-size="10" font-weight="700" fill="currentColor">${v ? '₹' + (v / 1000).toFixed(1) + 'k' : ''}</text>
    `;
  }).join('');

  return `
    <svg viewBox="0 0 ${W} ${H}" style="width: 100%; height: 200px; margin-top: 10px;">
      <defs>
        <linearGradient id="earnGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#6845d9"/>
          <stop offset="100%" stop-color="#3156d9"/>
        </linearGradient>
      </defs>
      <line x1="${pad}" y1="${H - 30}" x2="${W - pad}" y2="${H - 30}" stroke="currentColor" stroke-opacity="0.1"/>
      ${bars}
    </svg>`;
}

function exportEarnings() {
  exportCSV(
    getCompletedJobs().map(b => ({
      Ref: b.ref, Service: b.categoryName,
      Date: UI.fmtDate(b.scheduledStart),
      Hours: b.durationHrs,
      Estimated: b.price?.subtotal || 0,
    })),
    'earnings.csv'
  );
}

/* ── AVAILABILITY ──────────────────────────────────────────── */
function renderAvailabilityPage() {
  const me = getMe();
  const days = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
  const labels = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

  return `
    <div class="section-header">
      <div>
        <div class="section-title">Availability</div>
        <div class="section-subtitle">Days when you're available for jobs</div>
      </div>
    </div>

    <div class="card">
      <div class="form-label">Weekly Availability</div>
      <div class="weekday-row">
        ${days.map((d, i) => {
          const on = me.availability?.[d] !== false;
          return `<button class="weekday-btn ${on ? 'on' : ''}" onclick="toggleMyDay('${d}')">${labels[i]}</button>`;
        }).join('')}
      </div>
      <p style="font-size: 12px; color: var(--muted); margin-top: 12px;">
        💡 Your agency uses this to suggest you for jobs. You can always accept or decline individually.
      </p>
    </div>`;
}

function toggleMyDay(day) {
  Store.update(s => {
    const g = s.guards[getMyId()];
    g.availability = g.availability || {};
    const current = g.availability[day] !== false;
    g.availability[day] = !current;
  });
  render();
}

/* ── PROFILE ───────────────────────────────────────────────── */
function renderProfilePage() {
  const me = getMe();
  const agency = getAgency();

  return `
    <div class="section-header">
      <div>
        <div class="section-title">Profile &amp; Documents</div>
        <div class="section-subtitle">Your guard account details</div>
      </div>
    </div>

    <div class="card" style="margin-bottom: 16px;">
      <div style="display: flex; align-items: center; gap: 14px; margin-bottom: 14px;">
        <div class="guard-avatar" style="width: 56px; height: 56px; font-size: 20px;">${initials(me.name)}</div>
        <div style="flex: 1;">
          <div style="font-weight: 800; font-size: 17px;">${escapeHtml(me.name)}</div>
          <div style="font-size: 12.5px; color: var(--muted);">${escapeHtml(me.phone || '')}</div>
        </div>
        ${UI.statusBadge(me.verificationStatus || 'PENDING')}
      </div>

      <div class="grid grid-2" style="font-size: 13px;">
        <div><div class="form-label">Experience</div><div>${me.experienceYears || 0} years</div></div>
        <div><div class="form-label">Agency</div><div>${escapeHtml(agency.brandName || '—')}</div></div>
        <div><div class="form-label">Languages</div><div>${(me.languages || []).join(', ') || '—'}</div></div>
        <div><div class="form-label">Skills</div><div>${(me.skills || []).join(', ') || '—'}</div></div>
        <div><div class="form-label">Jobs Completed</div><div>${me.jobsCompleted || 0}</div></div>
        <div><div class="form-label">Rating</div><div>⭐ ${me.rating || '—'}</div></div>
      </div>
    </div>

    <div class="card" style="margin-bottom: 16px;">
      <div class="card-title">Verification Documents</div>
      <div class="doc-grid">
        ${renderDocCard('Aadhaar', me.documents?.aadhaar, `••••${me.documents?.aadhaar?.last4 || '----'}`)}
        ${renderDocCard('Police Verification', me.documents?.police)}
        ${renderDocCard('Training', me.documents?.training)}
      </div>
      <p style="font-size: 11.5px; color: var(--muted); margin-top: 12px;">
        Aadhaar numbers are masked (last 4 digits only). Full document images are never visible here. Admin reviews and updates statuses.
      </p>
    </div>

    <div class="card">
      <div class="card-title">Account</div>
      <div style="display: flex; gap: 8px; flex-wrap: wrap;">
        <button class="btn btn-secondary btn-sm" onclick="resetAllDemo()">🔄 Reset Demo Data</button>
        <button class="btn btn-danger btn-sm" onclick="doLogout()">🚪 Logout</button>
      </div>
    </div>`;
}

function renderDocCard(label, doc, extra) {
  if (!doc) {
    return `
      <div class="doc-card">
        <div style="font-weight: 700; font-size: 13px; margin-bottom: 8px;">${label}</div>
        <div class="muted" style="font-size: 12px;">Not uploaded</div>
      </div>`;
  }
  return `
    <div class="doc-card">
      <div style="display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 8px;">
        <div style="font-weight: 700; font-size: 13px;">${label}</div>
        ${UI.statusBadge(doc.status)}
      </div>
      ${extra ? `<div style="font-size: 12px; color: var(--muted);">${extra}</div>` : ''}
    </div>`;
}

function resetAllDemo() {
  if (!confirm('Reset all demo data across dashboards?')) return;
  Store.reset();
  location.reload();
}

/* ── Go ────────────────────────────────────────────────────── */
boot();