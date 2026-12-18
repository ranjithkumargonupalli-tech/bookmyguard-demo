/* ═══════════════════════════════════════════════════════════════
   BOOKMYGUARD — ADMIN DASHBOARD (Advanced, 25+ features)
   ═══════════════════════════════════════════════════════════════ */

let state = null;
let currentRoute = 'dashboard';
let sidebarOpen = false;
let notifOpen = false;
let userMenuOpen = false;
let searchTerm = '';
let searchResults = null;

const PAGES = [
  { id: 'dashboard',  label: 'Dashboard',    icon: '📊' },
  { id: 'agencies',   label: 'Agencies',     icon: '🏢', badge: () => countPendingAgencies() },
  { id: 'guards',     label: 'Guards',       icon: '💼', badge: () => countPendingGuards() },
  { id: 'bookings',   label: 'Bookings',     icon: '📋' },
  { id: 'map',        label: 'Operations',   icon: '🗺️' },
  { id: 'payments',   label: 'Payments',     icon: '💳' },
  { id: 'settlements',label: 'Settlements',  icon: '💰' },
  { id: 'incidents',  label: 'Incidents',    icon: '⚠️' },
  { id: 'audit',      label: 'Audit Log',    icon: '📜' },
  { id: 'settings',   label: 'Settings',     icon: '⚙️' },
];

/* ── Boot ──────────────────────────────────────────────────── */
function boot() {
  const session = Auth.get();
  if (!session || session.role !== 'ADMIN') return renderLogin();

  if (!Store.read().seeded) window.MockData.seed();

  // Ensure audit log exists
  const s = Store.read();
  if (!s.auditLog) Store.update(st => { st.auditLog = []; });

  state = Store.read();
  applyTheme();

  Store.startPolling(x => {
    state = x;
    if (!state.auditLog) state.auditLog = [];
    render();
  });

  window.addEventListener('hashchange', () => {
    currentRoute = getRoute();
    render();
    if (window.innerWidth <= 768) closeSidebar();
  });

  document.addEventListener('click', e => {
    // Close dropdowns when clicking outside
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
    // Ctrl/Cmd+K → focus search
    if ((e.ctrlKey || e.metaKey) && e.key === 'k') {
      e.preventDefault();
      const input = document.getElementById('global-search');
      if (input) input.focus();
    }
    // Escape → close dropdowns / modals
    if (e.key === 'Escape') {
      notifOpen = false;
      userMenuOpen = false;
      searchResults = null;
      render();
    }
    // Number keys 1-9 for quick nav (when not typing)
    if (!['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName)) {
      const idx = parseInt(e.key, 10);
      if (idx >= 1 && idx <= 9) {
        const page = PAGES[idx - 1];
        if (page) location.hash = '#/' + page.id;
      }
    }
  });

  currentRoute = getRoute();
  render();
}

function getRoute() {
  const hash = location.hash.slice(1) || '/dashboard';
  const parts = hash.split('/').filter(Boolean);
  return parts[0] || 'dashboard';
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
        <h1>Admin Login</h1>
        <p class="muted">Demo — click to log in as Prerana P.</p>
        <button class="btn btn-primary btn-block" onclick="doLogin()">Login as Admin</button>
        <a class="login-back" href="../index.html">← Back to home</a>
      </div>
    </div>`;
}

function doLogin() {
  if (!Store.read().seeded) window.MockData.seed();
  const u = Store.read().users.ADM001;
  Auth.set({ userId: u.id, role: u.role, name: u.name });
  boot();
}

function doLogout() { Auth.logout(); }

/* ── Helpers ───────────────────────────────────────────────── */
function countPendingAgencies() {
  return Object.values(state.agencies || {}).filter(a => a.status === 'UNDER_REVIEW').length;
}
function countPendingGuards() {
  return Object.values(state.guards || {}).filter(g => g.verificationStatus === 'PENDING').length;
}

function getNotifications() {
  const notifs = [];
  Object.values(state.agencies || {}).forEach(a => {
    if (a.status === 'UNDER_REVIEW') {
      notifs.push({ type: 'warning', text: `${a.brandName} needs PSARA review`, link: '#/agencies', at: a.submittedAt });
    }
  });
  Object.values(state.guards || {}).forEach(g => {
    if (g.verificationStatus === 'PENDING') {
      notifs.push({ type: 'warning', text: `${g.name} needs document verification`, link: '#/guards' });
    }
  });
  Object.values(state.bookings || {}).forEach(b => {
    if (b.status === 'COMPLETED' && b.paymentStatus === 'UNPAID') {
      notifs.push({ type: 'info', text: `Payment pending for ${b.ref}`, link: '#/bookings' });
    }
  });
  Object.values(state.agencies || {}).forEach(a => {
    if (a.psara?.validTo) {
      const days = Math.floor((new Date(a.psara.validTo) - new Date()) / 86400000);
      if (days < 60 && days > 0) {
        notifs.push({ type: 'warning', text: `${a.brandName} PSARA expires in ${days}d`, link: '#/agencies' });
      }
    }
  });
  return notifs;
}

function logAudit(action, entityType, entityId, note) {
  Store.update(s => {
    s.auditLog = s.auditLog || [];
    s.auditLog.unshift({
      id: Store.genId('AU'),
      action, entityType, entityId, note: note || '',
      at: new Date().toISOString(),
      by: 'ADM001',
      byName: 'Prerana P.',
    });
    if (s.auditLog.length > 500) s.auditLog = s.auditLog.slice(0, 500);
  });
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

function handleSearch(value) {
  searchTerm = value;
  if (!value.trim()) { searchResults = null; render(); return; }
  const q = value.toLowerCase();
  const results = [];
  Object.values(state.bookings || {}).forEach(b => {
    if (b.ref?.toLowerCase().includes(q) || b.customerName?.toLowerCase().includes(q)) {
      results.push({ type: 'Booking', id: b.id, title: b.ref, sub: b.customerName + ' · ' + b.categoryName, link: '#/bookings' });
    }
  });
  Object.values(state.agencies || {}).forEach(a => {
    if (a.brandName?.toLowerCase().includes(q) || a.legalName?.toLowerCase().includes(q)) {
      results.push({ type: 'Agency', id: a.id, title: a.brandName, sub: a.status, link: '#/agencies' });
    }
  });
  Object.values(state.guards || {}).forEach(g => {
    if (g.name?.toLowerCase().includes(q)) {
      results.push({ type: 'Guard', id: g.id, title: g.name, sub: g.skills?.join(', ') || '', link: '#/guards' });
    }
  });
  searchResults = results.slice(0, 8);
  render();
}

/* ── Sidebar ───────────────────────────────────────────────── */
function toggleSidebar() { sidebarOpen = !sidebarOpen; render(); }
function closeSidebar() { sidebarOpen = false; }

/* ── Render ────────────────────────────────────────────────── */
function render() {
  if (!state) return;

  // Skip render if user is typing
  const active = document.activeElement;
  if (active && ['INPUT', 'TEXTAREA'].includes(active.tagName) && active.id !== 'global-search') return;

  const root = document.getElementById('app');
  if (!root) return;

  const notifs = getNotifications();

  root.innerHTML = `
    <div class="sidebar-backdrop ${sidebarOpen ? 'open' : ''}" onclick="toggleSidebar()"></div>
    <div class="admin-shell">
      ${renderSidebar(notifs)}
      <div class="admin-main">
        ${renderTopbar(notifs)}
        <main class="admin-content">
          ${renderPage(currentRoute)}
        </main>
      </div>
    </div>
    ${notifOpen ? renderNotifDropdown(notifs) : ''}
    ${userMenuOpen ? renderUserDropdown() : ''}
  `;

  postRender();
}

/* ── Sidebar ───────────────────────────────────────────────── */
function renderSidebar(notifs) {
  return `
    <aside class="admin-sidebar ${sidebarOpen ? 'open' : ''}">
      <div class="sidebar-brand">
        <div class="sidebar-brand-logo">B</div>
        <span>BookMyGuard</span>
      </div>

      <div class="sidebar-section">Overview</div>
      <nav class="sidebar-nav">
        ${navItem('dashboard', '📊', 'Dashboard')}
        ${navItem('map', '🗺️', 'Operations')}
      </nav>

      <div class="sidebar-section">Management</div>
      <nav class="sidebar-nav">
        ${navItem('agencies', '🏢', 'Agencies', countPendingAgencies())}
        ${navItem('guards', '💼', 'Guards', countPendingGuards())}
        ${navItem('bookings', '📋', 'Bookings')}
      </nav>

      <div class="sidebar-section">Finance</div>
      <nav class="sidebar-nav">
        ${navItem('payments', '💳', 'Payments')}
        ${navItem('settlements', '💰', 'Settlements')}
      </nav>

      <div class="sidebar-section">System</div>
      <nav class="sidebar-nav">
        ${navItem('incidents', '⚠️', 'Incidents')}
        ${navItem('audit', '📜', 'Audit Log')}
        ${navItem('settings', '⚙️', 'Settings')}
      </nav>

      <div style="margin-top: 24px; padding: 12px; border-radius: 10px; background: var(--bg); font-size: 11px; color: var(--muted); line-height: 1.5;">
        <strong style="color: var(--text); display: block; margin-bottom: 4px;">🎯 Demo build</strong>
        All data is stored in your browser's localStorage.
      </div>
    </aside>`;
}

function navItem(id, icon, label, badge = 0) {
  const active = currentRoute === id;
  return `
    <a class="sidebar-item ${active ? 'active' : ''}" href="#/${id}">
      <span class="sidebar-icon">${icon}</span>
      <span>${label}</span>
      ${badge ? `<span class="sidebar-badge">${badge}</span>` : ''}
    </a>`;
}

/* ── Top bar ───────────────────────────────────────────────── */
function renderTopbar(notifs) {
  const theme = localStorage.getItem('bmg_admin_theme') || 'light';
  return `
    <header class="admin-topbar">
      <button class="sidebar-toggle" onclick="toggleSidebar()">☰</button>

      <div class="admin-search">
        <span class="admin-search-icon">🔍</span>
        <input
          class="admin-search-input"
          id="global-search"
          type="text"
          placeholder="Search bookings, agencies, guards…"
          value="${escapeAttr(searchTerm)}"
          oninput="handleSearch(this.value)"
        >
        <span class="admin-search-kbd">Ctrl K</span>
        ${searchResults ? renderSearchResults() : ''}
      </div>

      <div class="admin-topbar-actions">
        <button class="topbar-btn" id="notif-btn" onclick="toggleNotif()" title="Notifications">
          🔔
          ${notifs.length ? `<span class="count">${notifs.length}</span>` : ''}
        </button>
        <button class="topbar-btn" onclick="toggleTheme()" title="Toggle dark mode">
          ${theme === 'dark' ? '☀️' : '🌙'}
        </button>
        <button class="admin-user" onclick="toggleUserMenu()">
          <span class="admin-user-avatar">P</span>
          <span class="admin-user-name">${state.users.ADM001.name}</span>
        </button>
      </div>
    </header>`;
}

function toggleNotif() { notifOpen = !notifOpen; userMenuOpen = false; render(); }
function toggleUserMenu() { userMenuOpen = !userMenuOpen; notifOpen = false; render(); }

function renderNotifDropdown(notifs) {
  return `
    <div class="notif-dropdown">
      <div class="notif-header">
        <span>Notifications</span>
        <span class="muted" style="font-size: 11px;">${notifs.length} pending</span>
      </div>
      <div class="notif-list">
        ${notifs.length ? notifs.map(n => `
          <div class="notif-item" onclick="closeNotifAndGo('${n.link}')">
            <span class="notif-dot ${n.type}"></span>
            <div class="notif-text">${n.text}</div>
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
  return `
    <div class="user-dropdown">
      <button class="user-dropdown-item" onclick="location.hash='#/settings'; closeAllDropdowns();">
        ⚙️ Settings
      </button>
      <button class="user-dropdown-item" onclick="resetDemo(); closeAllDropdowns();">
        🔄 Reset Demo Data
      </button>
      <div class="user-dropdown-divider"></div>
      <button class="user-dropdown-item danger" onclick="doLogout()">
        🚪 Logout
      </button>
    </div>`;
}

function closeAllDropdowns() { userMenuOpen = false; notifOpen = false; render(); }

function resetDemo() {
  if (!confirm('Reset all demo data? This will clear bookings, agencies, guards, history.')) return;
  Store.reset();
  location.reload();
}

function renderSearchResults() {
  if (!searchResults.length) {
    return `<div class="search-results"><div class="table-empty">No results for "${escapeAttr(searchTerm)}"</div></div>`;
  }
  return `
    <div class="search-results">
      ${searchResults.map(r => `
        <button class="search-result-item" onclick="goToSearchResult('${r.link}')">
          <span class="search-result-type">${r.type}</span>
          <div style="flex: 1;">
            <div style="font-size: 13px; font-weight: 600;">${r.title}</div>
            <div style="font-size: 11.5px; color: var(--muted);">${r.sub}</div>
          </div>
        </button>`).join('')}
    </div>`;
}

function goToSearchResult(link) {
  searchResults = null; searchTerm = '';
  location.hash = link;
  render();
}

/* ── Page dispatcher ───────────────────────────────────────── */
function renderPage(route) {
  switch (route) {
    case 'dashboard':   return renderDashboardPage();
    case 'agencies':    return renderAgenciesPage();
    case 'guards':      return renderGuardsPage();
    case 'bookings':    return renderBookingsPage();
    case 'map':         return renderMapPage();
    case 'payments':    return renderPaymentsPage();
    case 'settlements': return renderSettlementsPage();
    case 'incidents':   return renderIncidentsPage();
    case 'audit':       return renderAuditPage();
    case 'settings':    return renderSettingsPage();
    default:            return renderDashboardPage();
  }
}

/* ── DASHBOARD PAGE ────────────────────────────────────────── */
function renderDashboardPage() {
  const bookings = Object.values(state.bookings || {});
  const agencies = Object.values(state.agencies || {});
  const guards = Object.values(state.guards || {});
  const revenue = bookings.filter(b => b.paymentStatus === 'PAID').reduce((s, b) => s + b.price.total, 0);
  const activeBookings = bookings.filter(b => !['COMPLETED', 'CANCELLED'].includes(b.status)).length;

  const pendingAgencies = countPendingAgencies();
  const pendingGuards = countPendingGuards();
  const alerts = [];

  if (pendingAgencies) alerts.push(`${pendingAgencies} agency application${pendingAgencies > 1 ? 's' : ''} awaiting review`);
  if (pendingGuards) alerts.push(`${pendingGuards} guard${pendingGuards > 1 ? 's' : ''} need verification`);

  return `
    <div class="section-header">
      <div>
        <div class="section-title">Dashboard</div>
        <div class="section-subtitle">Real-time overview of the platform</div>
      </div>
      <div style="display: flex; gap: 8px;">
        <button class="btn btn-secondary btn-sm" onclick="refreshNow()">↻ Refresh</button>
        <button class="btn btn-secondary btn-sm" onclick="exportDashboard()">⬇ Export</button>
      </div>
    </div>

    ${alerts.length ? `
      <div class="alert-banner">
        <span class="alert-banner-icon">⚠️</span>
        <span><strong>Action needed:</strong> ${alerts.join(' · ')}</span>
        <div class="alert-banner-actions">
          ${pendingAgencies ? `<button class="btn btn-sm btn-secondary" onclick="location.hash='#/agencies'">Review agencies</button>` : ''}
          ${pendingGuards ? `<button class="btn btn-sm btn-secondary" onclick="location.hash='#/guards'">Review guards</button>` : ''}
        </div>
      </div>` : ''}

    <div class="kpi-grid">
      <div class="kpi-card">
        <div class="kpi-label">Total Bookings</div>
        <div class="kpi-value">${bookings.length}</div>
        <span class="kpi-trend up">↑ ${activeBookings} active</span>
      </div>
      <div class="kpi-card kpi-success">
        <div class="kpi-label">Revenue Collected</div>
        <div class="kpi-value">${UI.fmtINR(revenue)}</div>
        <span class="kpi-trend up">${bookings.filter(b => b.paymentStatus === 'PAID').length} paid</span>
      </div>
      <div class="kpi-card kpi-warning">
        <div class="kpi-label">Active Agencies</div>
        <div class="kpi-value">${agencies.filter(a => a.status === 'APPROVED').length}</div>
        ${pendingAgencies ? `<span class="kpi-trend flat">${pendingAgencies} pending</span>` : ''}
      </div>
      <div class="kpi-card kpi-purple">
        <div class="kpi-label">Total Guards</div>
        <div class="kpi-value">${guards.length}</div>
        ${pendingGuards ? `<span class="kpi-trend flat">${pendingGuards} pending</span>` : ''}
      </div>
    </div>

    <div class="charts-row">
      ${renderRevenueChart()}
      ${renderStatusChart()}
    </div>

    <div class="chart-card">
      <div class="chart-card-title">Recent Activity</div>
      <div class="chart-card-subtitle">Latest events across the platform</div>
      ${renderActivityFeed()}
    </div>
  `;
}

function refreshNow() {
  state = Store.read();
  render();
  UI.toast('Refreshed', 'success');
}

function exportDashboard() {
  const bookings = Object.values(state.bookings || {});
  exportCSV(
    bookings.map(b => ({
      Ref: b.ref, Status: b.status, Customer: b.customerName,
      Category: b.categoryName, Area: b.areaName,
      Agency: b.agencyName || '', Guard: b.assignedGuardName || '',
      Total: b.price.total, Payment: b.paymentStatus,
      Scheduled: b.scheduledStart,
    })),
    'bookings.csv'
  );
}

function renderRevenueChart() {
  // Generate mock revenue data by day (last 7 days) from bookings
  const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const data = [0, 0, 0, 0, 0, 0, 0];
  Object.values(state.bookings || {}).forEach(b => {
    if (b.paymentStatus === 'PAID') {
      const d = new Date(b.createdAt);
      const idx = (d.getDay() + 6) % 7;
      data[idx] += b.price.total;
    }
  });
  // Fall back to sample data if all zeros
  if (data.every(v => v === 0)) {
    [12000, 18000, 14000, 22000, 19000, 28000, 24000].forEach((v, i) => data[i] = v);
  }
  const max = Math.max(...data, 1);

  const W = 500, H = 200, pad = 30, barGap = 8;
  const barW = (W - pad * 2 - barGap * 6) / 7;

  const bars = data.map((v, i) => {
    const h = (v / max) * (H - 60);
    const x = pad + i * (barW + barGap);
    const y = H - 30 - h;
    return `
      <rect x="${x}" y="${y}" width="${barW}" height="${h}" rx="6" 
            fill="url(#barGrad)" opacity="0.9">
        <animate attributeName="height" from="0" to="${h}" dur="0.6s" fill="freeze" begin="${i * 0.05}s"/>
        <animate attributeName="y" from="${H - 30}" to="${y}" dur="0.6s" fill="freeze" begin="${i * 0.05}s"/>
      </rect>
      <text x="${x + barW / 2}" y="${H - 12}" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.6">${days[i]}</text>
      <text x="${x + barW / 2}" y="${y - 6}" text-anchor="middle" font-size="10" font-weight="700" fill="currentColor">₹${(v / 1000).toFixed(1)}k</text>
    `;
  }).join('');

  return `
    <div class="chart-card">
      <div class="chart-card-title">Revenue — Last 7 Days</div>
      <div class="chart-card-subtitle">Total collected payments</div>
      <svg viewBox="0 0 ${W} ${H}" style="width: 100%; height: 220px;">
        <defs>
          <linearGradient id="barGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#6845d9"/>
            <stop offset="100%" stop-color="#3156d9"/>
          </linearGradient>
        </defs>
        <line x1="${pad}" y1="${H - 30}" x2="${W - pad}" y2="${H - 30}" stroke="currentColor" stroke-opacity="0.1"/>
        ${bars}
      </svg>
    </div>`;
}

function renderStatusChart() {
  const bookings = Object.values(state.bookings || {});
  const statuses = {
    'Completed': bookings.filter(b => b.status === 'COMPLETED').length,
    'Active':    bookings.filter(b => ['CONFIRMED', 'EN_ROUTE', 'ARRIVED', 'ON_DUTY'].includes(b.status)).length,
    'Pending':   bookings.filter(b => ['REQUEST_RECEIVED', 'AWAITING_AGENCY', 'GUARD_ASSIGNED'].includes(b.status)).length,
    'Cancelled': bookings.filter(b => b.status === 'CANCELLED').length,
  };
  const total = Object.values(statuses).reduce((a, b) => a + b, 0) || 1;
  const colors = { 'Completed': '#10b981', 'Active': '#3156d9', 'Pending': '#f59e0b', 'Cancelled': '#ef4444' };

  // Donut
  const radius = 60;
  const cx = 90, cy = 90;
  const circumference = 2 * Math.PI * radius;
  let offset = 0;

  const segments = Object.entries(statuses).map(([label, count]) => {
    const fraction = count / total;
    const dash = fraction * circumference;
    const seg = `
      <circle cx="${cx}" cy="${cy}" r="${radius}"
              fill="none" stroke="${colors[label]}" stroke-width="22"
              stroke-dasharray="${dash} ${circumference - dash}"
              stroke-dashoffset="${-offset}"
              transform="rotate(-90 ${cx} ${cy})"/>
    `;
    offset += dash;
    return seg;
  }).join('');

  const legend = Object.entries(statuses).map(([label, count]) => `
    <div style="display: flex; align-items: center; gap: 8px; margin-bottom: 8px; font-size: 12px;">
      <span style="width: 10px; height: 10px; border-radius: 3px; background: ${colors[label]};"></span>
      <span style="flex: 1; color: var(--muted);">${label}</span>
      <strong>${count}</strong>
    </div>`).join('');

  return `
    <div class="chart-card">
      <div class="chart-card-title">Booking Status</div>
      <div class="chart-card-subtitle">Distribution across all bookings</div>
      <div style="display: flex; align-items: center; gap: 20px;">
        <svg viewBox="0 0 180 180" style="width: 160px; height: 160px; flex-shrink: 0;">
          <circle cx="${cx}" cy="${cy}" r="${radius}" fill="none" stroke="currentColor" stroke-opacity="0.05" stroke-width="22"/>
          ${segments}
          <text x="${cx}" y="${cy - 4}" text-anchor="middle" font-size="24" font-weight="800" fill="currentColor">${total}</text>
          <text x="${cx}" y="${cy + 14}" text-anchor="middle" font-size="10" fill="currentColor" opacity="0.6">TOTAL</text>
        </svg>
        <div style="flex: 1;">${legend}</div>
      </div>
    </div>`;
}

function renderActivityFeed() {
  const entries = [];
  Object.values(state.bookings || {}).forEach(b => {
    entries.push({
      icon: '📋', color: 'blue',
      title: `Booking ${b.ref} — ${b.status.replace(/_/g, ' ').toLowerCase()}`,
      at: b.createdAt,
    });
  });
  Object.values(state.agencies || {}).forEach(a => {
    if (a.submittedAt) {
      entries.push({
        icon: '🏢', color: a.status === 'APPROVED' ? 'green' : 'yellow',
        title: `${a.brandName} — ${a.status.toLowerCase()}`,
        at: a.submittedAt,
      });
    }
  });
  Object.values(state.auditLog || []).slice(0, 5).forEach(l => {
    entries.push({
      icon: '⚡', color: 'purple',
      title: `${l.action} — ${l.entityType}${l.entityId ? ' ' + l.entityId.slice(0, 6) : ''}`,
      at: l.at,
    });
  });

  entries.sort((a, b) => new Date(b.at) - new Date(a.at));
  const top = entries.slice(0, 8);

  if (!top.length) {
    return `<div class="table-empty">No activity yet</div>`;
  }

  return `
    <div class="activity-list">
      ${top.map(e => `
        <div class="activity-item">
          <div class="activity-icon ${e.color}">${e.icon}</div>
          <div class="activity-content">
            <div class="activity-title">${e.title}</div>
            <div class="activity-time">${UI.timeAgo(e.at)}</div>
          </div>
        </div>`).join('')}
    </div>`;
}

/* ── AGENCIES PAGE ─────────────────────────────────────────── */
let agencyFilter = 'all';

function renderAgenciesPage() {
  const all = Object.values(state.agencies || {});
  const filtered = agencyFilter === 'all' ? all : all.filter(a => a.status === agencyFilter);

  return `
    <div class="section-header">
      <div>
        <div class="section-title">Agencies</div>
        <div class="section-subtitle">${all.length} total · ${countPendingAgencies()} awaiting review</div>
      </div>
      <button class="btn btn-secondary btn-sm" onclick="exportAgencies()">⬇ Export CSV</button>
    </div>

    <div class="data-table-wrap">
      <div class="data-table-toolbar">
        <div class="table-filters">
          ${['all', 'UNDER_REVIEW', 'APPROVED', 'REJECTED'].map(f => `
            <button class="table-filter ${agencyFilter === f ? 'active' : ''}" onclick="setAgencyFilter('${f}')">
              ${f === 'all' ? 'All' : f.replace(/_/g, ' ')}
            </button>`).join('')}
        </div>
      </div>

      ${filtered.length ? `
        <table class="data-table">
          <thead>
            <tr>
              <th>Agency</th>
              <th>PSARA</th>
              <th>Categories</th>
              <th>Areas</th>
              <th>Status</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            ${filtered.map(a => `
              <tr>
                <td>
                  <strong>${a.brandName}</strong><br>
                  <span style="font-size: 11.5px; color: var(--muted);">${a.legalName}</span>
                </td>
                <td>
                  <code style="font-size: 11.5px;">${a.psara?.number || '—'}</code><br>
                  <span style="font-size: 11px; color: var(--muted);">until ${UI.fmtDate(a.psara?.validTo)}</span>
                </td>
                <td style="font-size: 11.5px;">${(a.categories || []).map(c => (state.categories || []).find(x => x.id === c)?.name).filter(Boolean).join(', ')}</td>
                <td style="font-size: 11.5px;">${(a.areas || []).map(c => (state.areas || []).find(x => x.id === c)?.name).filter(Boolean).join(', ')}</td>
                <td>${UI.statusBadge(a.status)}</td>
                <td>
                  <button class="btn btn-sm btn-secondary" onclick="openAgencyModal('${a.id}')">Review</button>
                </td>
              </tr>`).join('')}
          </tbody>
        </table>` : `
        <div class="table-empty">No agencies match the current filter.</div>`}
    </div>`;
}

function setAgencyFilter(f) { agencyFilter = f; render(); }

function exportAgencies() {
  const all = Object.values(state.agencies || {});
  exportCSV(
    all.map(a => ({
      Brand: a.brandName, LegalName: a.legalName, Status: a.status,
      PSARA: a.psara?.number || '', ValidTo: a.psara?.validTo || '',
      Rep: a.repName || '', Contact: a.contactEmail || '',
    })),
    'agencies.csv'
  );
}

function openAgencyModal(id) {
  const a = state.agencies[id];
  if (!a) return;

  const actions = a.status === 'UNDER_REVIEW' ? `
    <div style="display: flex; gap: 8px; margin-top: 16px;">
      <button class="btn btn-success" onclick="reviewAgency('${a.id}', 'APPROVED')">Approve</button>
      <button class="btn btn-danger" onclick="reviewAgency('${a.id}', 'REJECTED')">Reject</button>
    </div>` : (a.status === 'APPROVED' ? `
    <div style="margin-top: 16px;">
      <button class="btn btn-danger" onclick="reviewAgency('${a.id}', 'SUSPENDED')">Suspend</button>
    </div>` : `
    <div style="margin-top: 16px;">
      <button class="btn btn-success" onclick="reviewAgency('${a.id}', 'APPROVED')">Re-activate</button>
    </div>`);

  UI.modal('Agency Review', `
    <h3 style="font-size: 16px; margin-bottom: 4px;">${a.brandName}</h3>
    <p class="muted" style="margin-bottom: 14px; font-size: 13px;">${a.legalName}</p>

    <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-bottom: 14px;">
      <div><div class="form-label">Representative</div><div>${a.repName || '—'}</div></div>
      <div><div class="form-label">Contact</div><div>${a.contactEmail || '—'}</div></div>
      <div><div class="form-label">PSARA Number</div><div><code>${a.psara?.number || '—'}</code></div></div>
      <div><div class="form-label">Valid Until</div><div>${UI.fmtDate(a.psara?.validTo)}</div></div>
      <div><div class="form-label">Authority</div><div>${a.psara?.authority || '—'}</div></div>
      <div><div class="form-label">Territory</div><div>${a.psara?.territory || '—'}</div></div>
    </div>

    <div class="form-label">Status</div>
    <div style="margin-bottom: 12px;">${UI.statusBadge(a.status)}</div>

    ${actions}
  `, () => {});
}

function reviewAgency(id, decision) {
  const a = state.agencies[id];
  Store.update(s => {
    s.agencies[id].status = decision;
    if (decision === 'APPROVED') {
      s.agencies[id].psara.status = 'APPROVED';
      s.agencies[id].approvedAt = new Date().toISOString();
    }
  });
  logAudit(`agency.${decision.toLowerCase()}`, 'Agency', id, `${a.brandName} → ${decision}`);
  document.querySelectorAll('.modal-backdrop').forEach(m => m.remove());
  UI.toast(`Agency ${decision.toLowerCase()}`, 'success');
  render();
}

/* ── GUARDS PAGE ───────────────────────────────────────────── */
let guardFilter = 'all';

function renderGuardsPage() {
  const all = Object.values(state.guards || {});
  const filtered = guardFilter === 'all' ? all : all.filter(g => g.verificationStatus === guardFilter);

  return `
    <div class="section-header">
      <div>
        <div class="section-title">Guards</div>
        <div class="section-subtitle">${all.length} total · ${countPendingGuards()} awaiting verification</div>
      </div>
      <button class="btn btn-secondary btn-sm" onclick="exportGuards()">⬇ Export CSV</button>
    </div>

    <div class="data-table-wrap">
      <div class="data-table-toolbar">
        <div class="table-filters">
          ${['all', 'PENDING', 'VERIFIED', 'REJECTED'].map(f => `
            <button class="table-filter ${guardFilter === f ? 'active' : ''}" onclick="setGuardFilter('${f}')">
              ${f === 'all' ? 'All' : f}
            </button>`).join('')}
        </div>
      </div>

      ${filtered.length ? `
        <table class="data-table">
          <thead>
            <tr>
              <th>Guard</th>
              <th>Agency</th>
              <th>Experience</th>
              <th>Documents</th>
              <th>Status</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            ${filtered.map(g => {
              const ag = state.agencies[g.agencyId];
              return `
                <tr>
                  <td><strong>${g.name}</strong><br><span style="font-size: 11px; color: var(--muted);">${g.phone}</span></td>
                  <td style="font-size: 12px;">${ag?.brandName || '—'}</td>
                  <td>${g.experienceYears} yrs</td>
                  <td style="font-size: 11px;">
                    Aadhaar: ${UI.statusBadge(g.documents.aadhaar.status)}<br>
                    Police: ${UI.statusBadge(g.documents.police.status)}
                  </td>
                  <td>${UI.statusBadge(g.verificationStatus)}</td>
                  <td>
                    <button class="btn btn-sm btn-secondary" onclick="openGuardModal('${g.id}')">Review</button>
                  </td>
                </tr>`;
            }).join('')}
          </tbody>
        </table>` : `
        <div class="table-empty">No guards match the current filter.</div>`}
    </div>`;
}

function setGuardFilter(f) { guardFilter = f; render(); }

function exportGuards() {
  const all = Object.values(state.guards || {});
  exportCSV(
    all.map(g => ({
      Name: g.name, Phone: g.phone, AgencyId: g.agencyId,
      Experience: g.experienceYears, Status: g.verificationStatus,
      Skills: (g.skills || []).join('; '),
    })),
    'guards.csv'
  );
}

function openGuardModal(id) {
  const g = state.guards[id];
  if (!g) return;
  const ag = state.agencies[g.agencyId];

  const actions = g.verificationStatus === 'PENDING' ? `
    <div style="display: flex; gap: 8px; margin-top: 16px;">
      <button class="btn btn-success" onclick="verifyGuard('${g.id}')">Verify All Documents</button>
      <button class="btn btn-danger" onclick="rejectGuard('${g.id}')">Reject</button>
    </div>` : '';

  UI.modal('Guard Review', `
    <h3 style="font-size: 16px; margin-bottom: 4px;">${g.name}</h3>
    <p class="muted" style="font-size: 13px; margin-bottom: 14px;">${ag?.brandName || '—'} · ${g.phone}</p>

    <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-bottom: 14px;">
      <div><div class="form-label">Experience</div><div>${g.experienceYears} years</div></div>
      <div><div class="form-label">Languages</div><div>${(g.languages || []).join(', ')}</div></div>
      <div style="grid-column: span 2;"><div class="form-label">Skills</div><div>${(g.skills || []).join(', ')}</div></div>
    </div>

    <div class="form-label">Documents</div>
    <div style="margin-bottom: 12px;">
      Aadhaar: ${UI.statusBadge(g.documents.aadhaar.status)} <code style="font-size: 11px;">••••${g.documents.aadhaar.last4}</code><br>
      Police: ${UI.statusBadge(g.documents.police.status)}<br>
      Training: ${UI.statusBadge(g.documents.training.status)}
    </div>

    ${actions}
  `, () => {});
}

function verifyGuard(id) {
  const g = state.guards[id];
  Store.update(s => {
    s.guards[id].verificationStatus = 'VERIFIED';
    s.guards[id].documents.aadhaar.status = 'VERIFIED';
    s.guards[id].documents.police.status = 'VERIFIED';
    s.guards[id].documents.training.status = 'VERIFIED';
  });
  logAudit('guard.verified', 'Guard', id, g.name);
  document.querySelectorAll('.modal-backdrop').forEach(m => m.remove());
  UI.toast('Guard verified', 'success');
  render();
}

function rejectGuard(id) {
  const g = state.guards[id];
  Store.update(s => {
    s.guards[id].verificationStatus = 'REJECTED';
  });
  logAudit('guard.rejected', 'Guard', id, g.name);
  document.querySelectorAll('.modal-backdrop').forEach(m => m.remove());
  UI.toast('Guard rejected', 'warning');
  render();
}

/* ── BOOKINGS PAGE ─────────────────────────────────────────── */
let bookingFilter = 'all';

function renderBookingsPage() {
  const all = Object.values(state.bookings || {}).sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  const filtered = bookingFilter === 'all' ? all : all.filter(b => b.status === bookingFilter);

  const statuses = ['all', 'AWAITING_AGENCY', 'GUARD_ASSIGNED', 'CONFIRMED', 'EN_ROUTE', 'ON_DUTY', 'COMPLETED', 'CANCELLED'];

  return `
    <div class="section-header">
      <div>
        <div class="section-title">Bookings</div>
        <div class="section-subtitle">${all.length} total</div>
      </div>
      <button class="btn btn-secondary btn-sm" onclick="exportBookings()">⬇ Export CSV</button>
    </div>

    <div class="data-table-wrap">
      <div class="data-table-toolbar">
        <div class="table-filters">
          ${statuses.map(f => `
            <button class="table-filter ${bookingFilter === f ? 'active' : ''}" onclick="setBookingFilter('${f}')">
              ${f === 'all' ? 'All' : f.replace(/_/g, ' ')}
            </button>`).join('')}
        </div>
      </div>

      ${filtered.length ? `
        <table class="data-table">
          <thead>
            <tr>
              <th>Ref</th>
              <th>Customer</th>
              <th>Service</th>
              <th>Agency</th>
              <th>Guard</th>
              <th>Total</th>
              <th>Status</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            ${filtered.map(b => `
              <tr>
                <td><strong>${b.ref}</strong><br><span style="font-size: 11px; color: var(--muted);">${UI.timeAgo(b.createdAt)}</span></td>
                <td>${b.customerName}</td>
                <td style="font-size: 12px;">${b.categoryName}<br><span class="muted">${b.areaName}</span></td>
                <td style="font-size: 12px;">${b.agencyName || '—'}</td>
                <td style="font-size: 12px;">${b.assignedGuardName || '—'}</td>
                <td style="font-weight: 600;">${UI.fmtINR(b.price.total)}<br><span style="font-size: 11px; color: var(--muted);">${b.paymentStatus}</span></td>
                <td>${UI.statusBadge(b.status)}</td>
                <td>
                  <button class="btn btn-sm btn-secondary" onclick="openBookingModal('${b.id}')">View</button>
                </td>
              </tr>`).join('')}
          </tbody>
        </table>` : `
        <div class="table-empty">No bookings match the current filter.</div>`}
    </div>`;
}

function setBookingFilter(f) { bookingFilter = f; render(); }

function exportBookings() {
  const all = Object.values(state.bookings || {});
  exportCSV(
    all.map(b => ({
      Ref: b.ref, Customer: b.customerName, Service: b.categoryName,
      Status: b.status, Agency: b.agencyName || '', Guard: b.assignedGuardName || '',
      Total: b.price.total, Payment: b.paymentStatus,
    })),
    'bookings.csv'
  );
}

function openBookingModal(id) {
  const b = state.bookings[id];
  if (!b) return;

  const actions = [];
  if (b.status === 'COMPLETED' && b.paymentStatus === 'UNPAID') {
    actions.push(`<button class="btn btn-primary" onclick="recordPayment('${b.id}')">Record Payment</button>`);
  }
  if (!['COMPLETED', 'CANCELLED'].includes(b.status)) {
    actions.push(`<button class="btn btn-danger" onclick="interveneCancel('${b.id}')">Cancel Booking</button>`);
  }

  UI.modal(`Booking ${b.ref}`, `
    <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-bottom: 14px; font-size: 13px;">
      <div><div class="form-label">Customer</div><div>${b.customerName}</div></div>
      <div><div class="form-label">Status</div><div>${UI.statusBadge(b.status)}</div></div>
      <div><div class="form-label">Service</div><div>${b.categoryName}</div></div>
      <div><div class="form-label">Area</div><div>${b.areaName}</div></div>
      <div><div class="form-label">Agency</div><div>${b.agencyName || '—'}</div></div>
      <div><div class="form-label">Guard</div><div>${b.assignedGuardName || '—'}</div></div>
      <div><div class="form-label">Scheduled</div><div>${UI.fmtDateTime(b.scheduledStart)}</div></div>
      <div><div class="form-label">Duration</div><div>${b.durationHrs}h × ${b.guardsRequired}</div></div>
      <div><div class="form-label">Total</div><div><strong>${UI.fmtINR(b.price.total)}</strong></div></div>
      <div><div class="form-label">Payment</div><div>${b.paymentStatus}</div></div>
      <div style="grid-column: span 2;"><div class="form-label">Address</div><div>${b.address}</div></div>
    </div>

    <div class="form-label">Timeline</div>
    <div style="font-size: 12px; color: var(--muted); line-height: 1.8;">
      ${(b.timeline || []).map(t => `${UI.fmtDateTime(t.at)} — <strong>${t.status.replace(/_/g, ' ')}</strong> (${t.by}${t.note ? ': ' + t.note : ''})`).join('<br>')}
    </div>

    ${actions.length ? `<div style="display: flex; gap: 8px; margin-top: 16px;">${actions.join('')}</div>` : ''}
  `, () => {});
}

function interveneCancel(id) {
  if (!confirm('Cancel this booking? The customer and agency will see it as cancelled.')) return;
  Store.update(s => {
    const b = s.bookings[id];
    b.status = 'CANCELLED';
    b.timeline = b.timeline || [];
    b.timeline.push({ status: 'CANCELLED', at: new Date().toISOString(), by: 'admin', note: 'Admin intervention' });
  });
  logAudit('booking.cancelled', 'Booking', id, 'Admin intervention');
  document.querySelectorAll('.modal-backdrop').forEach(m => m.remove());
  UI.toast('Booking cancelled', 'success');
  render();
}

function recordPayment(id) {
  const b = state.bookings[id];
  UI.modal('Record Payment', `
    <p style="margin-bottom: 12px;">Booking <strong>${b.ref}</strong> — ${UI.fmtINR(b.price.total)}</p>
    <div class="form-group">
      <label class="form-label">Method</label>
      <select class="form-select" id="pay-method">
        <option value="CASH">Cash</option>
        <option value="UPI_OFFLINE">UPI (offline)</option>
        <option value="BANK_TRANSFER">Bank Transfer</option>
        <option value="OTHER">Other</option>
      </select>
    </div>
    <div class="form-group">
      <label class="form-label">Reference</label>
      <input class="form-input" id="pay-ref" placeholder="e.g. NEFT-2026-12-17-001">
    </div>
  `, () => {
    const method = document.getElementById('pay-method').value;
    const reference = document.getElementById('pay-ref').value;
    const now = new Date().toISOString();
    Store.update(s => {
      const bk = s.bookings[id];
      bk.paymentStatus = 'PAID';
      const pid = 'P' + Date.now();
      s.payments = s.payments || {};
      s.payments[pid] = {
        id: pid, bookingId: id, amount: bk.price.total,
        method, reference, status: 'COLLECTED',
        recordedBy: 'ADM001', recordedAt: now,
      };
    });
    logAudit('payment.recorded', 'Booking', id, `${method} · ${UI.fmtINR(b.price.total)}`);
    UI.toast('Payment recorded', 'success');
  });
}

/* ── OPERATIONS MAP ────────────────────────────────────────── */
function renderMapPage() {
  return `
    <div class="section-header">
      <div>
        <div class="section-title">Operations Map</div>
        <div class="section-subtitle">Live guard locations and active bookings</div>
      </div>
      <button class="btn btn-secondary btn-sm" onclick="refreshMap()">↻ Refresh</button>
    </div>

    <div class="chart-card" style="padding: 0; overflow: hidden;">
      <div id="ops-map" style="height: 500px;"></div>
    </div>

    <div class="chart-card" style="margin-top: 16px;">
      <div class="chart-card-title">Active Guards</div>
      <div id="active-guards-list" style="margin-top: 12px;"></div>
    </div>`;
}

function refreshMap() { render(); }

function postRender() {
  // Post-render init for map page
  if (currentRoute === 'map') {
    setTimeout(initOpsMap, 50);
  }
}

function initOpsMap() {
  const bookings = Object.values(state.bookings || {});
  // Center on Bengaluru
  const center = [12.9716, 77.5946];

  const map = MapHelper.init('ops-map', center[0], center[1], 12);
  if (!map) return;

  // Add booking markers
  bookings.forEach(b => {
    if (b.lat && b.lng) {
      const color = b.status === 'COMPLETED' ? '#10b981' :
                    b.status === 'CANCELLED' ? '#ef4444' : '#3156d9';
      const marker = L.circleMarker([b.lat, b.lng], {
        radius: 8, color, fillColor: color, fillOpacity: 0.7, weight: 2,
      }).addTo(map);
      marker.bindPopup(`<strong>${b.ref}</strong><br>${b.customerName}<br>${b.status}`);
    }
  });

  // Add guard markers if any booking has currentLocation
  const activeGuards = [];
  bookings.forEach(b => {
    if (b.currentLocation && b.assignedGuardName) {
      const m = L.circleMarker([b.currentLocation.lat, b.currentLocation.lng], {
        radius: 10, color: '#7c3aed', fillColor: '#7c3aed', fillOpacity: 0.9, weight: 2,
      }).addTo(map);
      const s = MapHelper.staleness(b.currentLocation.recordedAt);
      m.bindPopup(`<strong>${b.assignedGuardName}</strong><br>${b.ref}<br>${s.label}`);
      activeGuards.push({ booking: b, staleness: s });
    }
  });

  const list = document.getElementById('active-guards-list');
  if (list) {
    if (!activeGuards.length) {
      list.innerHTML = '<div class="table-empty">No guards currently tracked. Start a booking journey from the Guard dashboard to see them appear here.</div>';
    } else {
      list.innerHTML = activeGuards.map(g => `
        <div style="display: flex; justify-content: space-between; align-items: center; padding: 8px 0; border-bottom: 1px solid var(--border);">
          <div>
            <strong>${g.booking.assignedGuardName}</strong>
            <div style="font-size: 11.5px; color: var(--muted);">${g.booking.ref} · ${g.booking.status}</div>
          </div>
          <span class="stale-badge ${g.staleness.cls}">${g.staleness.label}</span>
        </div>`).join('');
    }
  }
}

/* ── PAYMENTS PAGE ─────────────────────────────────────────── */
function renderPaymentsPage() {
  const payments = Object.values(state.payments || {}).sort((a, b) => new Date(b.recordedAt) - new Date(a.recordedAt));
  const totalCollected = payments.reduce((s, p) => s + p.amount, 0);

  return `
    <div class="section-header">
      <div>
        <div class="section-title">Payment Records</div>
        <div class="section-subtitle">${payments.length} records · ${UI.fmtINR(totalCollected)} total</div>
      </div>
      <button class="btn btn-secondary btn-sm" onclick="exportPayments()">⬇ Export CSV</button>
    </div>

    <div class="data-table-wrap">
      ${payments.length ? `
        <table class="data-table">
          <thead>
            <tr>
              <th>Payment ID</th>
              <th>Booking</th>
              <th>Amount</th>
              <th>Method</th>
              <th>Reference</th>
              <th>Status</th>
              <th>Recorded</th>
            </tr>
          </thead>
          <tbody>
            ${payments.map(p => {
              const b = state.bookings[p.bookingId];
              return `
                <tr>
                  <td><code style="font-size: 11px;">${p.id}</code></td>
                  <td>${b ? b.ref : '—'}</td>
                  <td><strong>${UI.fmtINR(p.amount)}</strong></td>
                  <td>${p.method.replace(/_/g, ' ')}</td>
                  <td><code style="font-size: 11px;">${p.reference || '—'}</code></td>
                  <td>${UI.statusBadge(p.status)}</td>
                  <td style="font-size: 12px;">${UI.timeAgo(p.recordedAt)}</td>
                </tr>`;
            }).join('')}
          </tbody>
        </table>` : `
        <div class="table-empty">No payment records yet. Complete a booking and record its payment from the Bookings page.</div>`}
    </div>`;
}

function exportPayments() {
  const payments = Object.values(state.payments || {});
  exportCSV(
    payments.map(p => ({
      Id: p.id, BookingId: p.bookingId, Amount: p.amount,
      Method: p.method, Reference: p.reference,
      Status: p.status, RecordedAt: p.recordedAt,
    })),
    'payments.csv'
  );
}

/* ── SETTLEMENTS PAGE ──────────────────────────────────────── */
function renderSettlementsPage() {
  const settlements = Object.values(state.settlements || {}).sort((a, b) => new Date(b.paidAt || 0) - new Date(a.paidAt || 0));
  const agencies = Object.values(state.agencies || {}).filter(a => a.status === 'APPROVED');

  return `
    <div class="section-header">
      <div>
        <div class="section-title">Settlements</div>
        <div class="section-subtitle">Manual agency payouts</div>
      </div>
      <button class="btn btn-primary btn-sm" onclick="openCreateSettlementModal()">+ New Settlement</button>
    </div>

    <div class="data-table-wrap">
      ${settlements.length ? `
        <table class="data-table">
          <thead>
            <tr>
              <th>Agency</th>
              <th>Period</th>
              <th>Gross</th>
              <th>Commission</th>
              <th>Payable</th>
              <th>Status</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody>
            ${settlements.map(s => `
              <tr>
                <td><strong>${s.agencyName}</strong></td>
                <td style="font-size: 12px;">${s.periodStart} → ${s.periodEnd}</td>
                <td>${UI.fmtINR(s.gross)}</td>
                <td>${UI.fmtINR(s.commission)}</td>
                <td><strong>${UI.fmtINR(s.payable)}</strong></td>
                <td>${UI.statusBadge(s.status)}</td>
                <td>
                  ${s.status === 'OPEN' ? `<button class="btn btn-sm btn-success" onclick="markSettlementPaid('${s.id}')">Mark Paid</button>` : `<span class="muted" style="font-size: 12px;">${s.reference || '—'}</span>`}
                </td>
              </tr>`).join('')}
          </tbody>
        </table>` : `
        <div class="table-empty">No settlements yet. Click "+ New Settlement" to create one.</div>`}
    </div>`;
}

function openCreateSettlementModal() {
  const agencies = Object.values(state.agencies || {}).filter(a => a.status === 'APPROVED');
  if (!agencies.length) return UI.toast('No approved agencies', 'warning');

  const today = new Date();
  const start = new Date(today.getFullYear(), today.getMonth(), 1).toISOString().slice(0, 10);
  const end = today.toISOString().slice(0, 10);

  UI.modal('New Settlement', `
    <div class="form-group">
      <label class="form-label">Agency</label>
      <select class="form-select" id="settle-agency">
        ${agencies.map(a => `<option value="${a.id}">${a.brandName}</option>`).join('')}
      </select>
    </div>
    <div class="form-row">
      <div class="form-group">
        <label class="form-label">Period Start</label>
        <input class="form-input" id="settle-start" type="date" value="${start}">
      </div>
      <div class="form-group">
        <label class="form-label">Period End</label>
        <input class="form-input" id="settle-end" type="date" value="${end}">
      </div>
    </div>
  `, () => {
    const agencyId = document.getElementById('settle-agency').value;
    const periodStart = document.getElementById('settle-start').value;
    const periodEnd = document.getElementById('settle-end').value;
    const agency = state.agencies[agencyId];

    const bookings = Object.values(state.bookings || {}).filter(b =>
      b.agencyId === agencyId && b.paymentStatus === 'PAID' && b.status === 'COMPLETED'
    );
    const gross = bookings.reduce((s, b) => s + (b.price.subtotal || 0), 0);
    const commission = Math.round(gross * (state.settings.platformFeePercent / 100));
    const payable = gross - commission;

    const id = Store.genId('S');
    Store.update(s => {
      s.settlements = s.settlements || {};
      s.settlements[id] = {
        id, agencyId, agencyName: agency.brandName,
        periodStart, periodEnd, gross, commission, payable,
        status: 'OPEN',
      };
    });
    logAudit('settlement.created', 'Settlement', id, `${agency.brandName} · ${UI.fmtINR(payable)}`);
    UI.toast('Settlement created', 'success');
  });
}

function markSettlementPaid(id) {
  Store.update(s => {
    s.settlements[id].status = 'PAID';
    s.settlements[id].paidAt = new Date().toISOString();
    s.settlements[id].reference = 'SETTLE-' + Date.now();
  });
  logAudit('settlement.paid', 'Settlement', id, 'Marked as paid');
  UI.toast('Marked as paid', 'success');
  render();
}

/* ── INCIDENTS PAGE ────────────────────────────────────────── */
function renderIncidentsPage() {
  const incidents = Object.values(state.incidents || {});

  return `
    <div class="section-header">
      <div>
        <div class="section-title">Incidents &amp; Support</div>
        <div class="section-subtitle">${incidents.length} reported</div>
      </div>
    </div>

    ${incidents.length ? `
      <div class="grid">
        ${incidents.map(i => `
          <div class="card">
            <div style="display: flex; justify-content: space-between; margin-bottom: 8px;">
              <div style="font-weight: 600;">${i.type || 'Incident'}</div>
              ${UI.statusBadge(i.status || 'OPEN')}
            </div>
            <div style="font-size: 13px; margin-bottom: 8px;">${i.description || '—'}</div>
            <div style="font-size: 11.5px; color: var(--muted);">${UI.timeAgo(i.at)}</div>
          </div>`).join('')}
      </div>` : `
      <div class="data-table-wrap">
        <div class="table-empty">No incidents reported. When guards report issues, they appear here.</div>
      </div>`}`;
}

/* ── AUDIT LOG ─────────────────────────────────────────────── */
function renderAuditPage() {
  const log = state.auditLog || [];

  return `
    <div class="section-header">
      <div>
        <div class="section-title">Audit Log</div>
        <div class="section-subtitle">${log.length} entries</div>
      </div>
      <button class="btn btn-secondary btn-sm" onclick="exportAudit()">⬇ Export CSV</button>
    </div>

    <div class="data-table-wrap">
      ${log.length ? `
        <table class="data-table">
          <thead>
            <tr>
              <th>When</th>
              <th>Action</th>
              <th>Entity</th>
              <th>Note</th>
              <th>By</th>
            </tr>
          </thead>
          <tbody>
            ${log.slice(0, 100).map(l => `
              <tr>
                <td style="font-size: 11.5px; white-space: nowrap;">${UI.timeAgo(l.at)}</td>
                <td><code style="font-size: 11.5px;">${l.action}</code></td>
                <td style="font-size: 12px;">${l.entityType}${l.entityId ? ' · ' + l.entityId.slice(0, 8) : ''}</td>
                <td style="font-size: 12px;">${l.note || '—'}</td>
                <td style="font-size: 12px;">${l.byName || l.by}</td>
              </tr>`).join('')}
          </tbody>
        </table>` : `
        <div class="table-empty">No audit entries yet. Actions taken in the admin dashboard will appear here.</div>`}
    </div>`;
}

function exportAudit() {
  const log = state.auditLog || [];
  exportCSV(log.map(l => ({
    When: l.at, Action: l.action, EntityType: l.entityType,
    EntityId: l.entityId, Note: l.note, By: l.byName || l.by,
  })), 'audit-log.csv');
}

/* ── SETTINGS PAGE ─────────────────────────────────────────── */
function renderSettingsPage() {
  const s = state.settings || {};

  return `
    <div class="section-header">
      <div>
        <div class="section-title">Settings</div>
        <div class="section-subtitle">All values are editable without a code change</div>
      </div>
    </div>

    <div class="grid grid-2">
      <div class="card">
        <div class="card-title">Pricing</div>
        <div class="form-group">
          <label class="form-label">Platform Fee (%)</label>
          <div style="display: flex; gap: 8px;">
            <input class="form-input" type="number" id="set-fee" value="${s.platformFeePercent}" min="0" max="50">
            <button class="btn btn-primary" onclick="saveSetting('platformFeePercent', 'set-fee', true)">Save</button>
          </div>
        </div>
        <div class="form-group">
          <label class="form-label">GST (%)</label>
          <div style="display: flex; gap: 8px;">
            <input class="form-input" type="number" id="set-gst" value="${s.gstPercent}" min="0" max="50">
            <button class="btn btn-primary" onclick="saveSetting('gstPercent', 'set-gst', true)">Save</button>
          </div>
        </div>
        <div class="form-group">
          <label class="form-label">Invoice Issuer</label>
          <div style="display: flex; gap: 8px;">
            <input class="form-input" id="set-issuer" value="${escapeAttr(s.invoiceIssuer || '')}">
            <button class="btn btn-primary" onclick="saveSetting('invoiceIssuer', 'set-issuer')">Save</button>
          </div>
        </div>
      </div>

      <div class="card">
        <div class="card-title">Matching</div>
        <div class="form-group">
          <label class="form-label">Matching Timeout (minutes)</label>
          <div style="display: flex; gap: 8px;">
            <input class="form-input" type="number" id="set-timeout" value="${s.matchingTimeoutMinutes}" min="1" max="60">
            <button class="btn btn-primary" onclick="saveSetting('matchingTimeoutMinutes', 'set-timeout', true)">Save</button>
          </div>
        </div>
      </div>
    </div>

    <div class="card" style="margin-top: 16px;">
      <div class="card-title">Cancellation &amp; Refund Rules</div>
      <div class="form-group">
        <label class="form-label">Cancellation</label>
        <div style="display: flex; gap: 8px;">
          <textarea class="form-textarea" id="set-cancel" rows="3">${escapeHtml(s.cancellationRules || '')}</textarea>
          <button class="btn btn-primary" onclick="saveSetting('cancellationRules', 'set-cancel')">Save</button>
        </div>
      </div>
      <div class="form-group">
        <label class="form-label">Refund</label>
        <div style="display: flex; gap: 8px;">
          <textarea class="form-textarea" id="set-refund" rows="3">${escapeHtml(s.refundRules || '')}</textarea>
          <button class="btn btn-primary" onclick="saveSetting('refundRules', 'set-refund')">Save</button>
        </div>
      </div>
    </div>

    <div class="card" style="margin-top: 16px;">
      <div class="card-title">Danger Zone</div>
      <p class="muted" style="font-size: 13px; margin-bottom: 12px;">Reset all demo data. This clears bookings, agencies, guards, and history.</p>
      <button class="btn btn-danger" onclick="resetDemo()">Reset All Demo Data</button>
    </div>`;
}

function saveSetting(key, inputId, isNumber) {
  const el = document.getElementById(inputId);
  if (!el) return;
  const value = isNumber ? Number(el.value) : el.value;
  Store.update(s => {
    s.settings = s.settings || {};
    s.settings[key] = value;
  });
  logAudit('settings.updated', 'Setting', key, `${key} → ${value}`);
  UI.toast(`${key} saved`, 'success');
}

/* ── Utilities ─────────────────────────────────────────────── */
function escapeHtml(s) {
  return String(s || '').replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
}
function escapeAttr(s) { return escapeHtml(s); }

/* ── Go ────────────────────────────────────────────────────── */
boot();