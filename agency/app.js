/* ═══════════════════════════════════════════════════════════════
   BOOKMYGUARD — AGENCY DASHBOARD (Advanced, 30+ features)
   ═══════════════════════════════════════════════════════════════ */

let state = null;
let currentRoute = 'dashboard';
let sidebarOpen = false;
let notifOpen = false;
let userMenuOpen = false;
let searchTerm = '';
let searchResults = null;
let bookingFilter = 'all';
let guardFilter = 'all';
let mapRenderedFor = null;

/* ── Boot ──────────────────────────────────────────────────── */
function boot() {
  const session = Auth.get();
  if (!session || session.role !== 'AGENCY_OWNER') return renderLogin();

  if (!Store.read().seeded) window.MockData.seed();

  state = Store.read();
  applyTheme();

  Store.startPolling(x => {
    state = x;
    render();
  });

  window.addEventListener('hashchange', () => {
    document.querySelectorAll('.modal-backdrop').forEach(m => m.remove());
    currentRoute = getRoute();
    mapRenderedFor = null;
    render();
    if (window.innerWidth <= 768) closeSidebar();
  });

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
    if (!['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName)) {
      const idx = parseInt(e.key, 10);
      const pages = ['dashboard', 'requests', 'bookings', 'guards', 'pricing', 'availability', 'settlements', 'audit', 'settings'];
      if (idx >= 1 && idx <= 9 && pages[idx - 1]) {
        location.hash = '#/' + pages[idx - 1];
      }
    }
  });

  currentRoute = getRoute();
  render();
}

function getRoute() {
  const hash = location.hash.slice(1) || '/dashboard';
  return hash.split('/').filter(Boolean)[0] || 'dashboard';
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
        <h1>Agency Login</h1>
        <p class="muted">Demo — click to log in as SecureX</p>
        <button class="btn btn-primary btn-block" onclick="doLogin()">Login as SecureX</button>
        <a class="login-back" href="../index.html">← Back to home</a>
      </div>
    </div>`;
}

function doLogin() {
  if (!Store.read().seeded) window.MockData.seed();
  const u = Store.read().users.A001;
  Auth.set({ userId: u.id, role: u.role, name: u.name, agencyId: u.agencyId });
  boot();
}

function doLogout() { Auth.logout(); }

/* ── Data helpers ──────────────────────────────────────────── */
function getMyAgencyId() { return Auth.get().agencyId; }
function getAgency() { return state.agencies[getMyAgencyId()]; }
function getMyGuards() {
  return Object.values(state.guards || {}).filter(g => g.agencyId === getMyAgencyId());
}
function getMyBookings() {
  return Object.values(state.bookings || {}).filter(b => b.agencyId === getMyAgencyId());
}
function getActiveBookings() {
  return getMyBookings().filter(b =>
    ['GUARD_ASSIGNED', 'CONFIRMED', 'EN_ROUTE', 'ARRIVED', 'ON_DUTY'].includes(b.status)
  );
}
function getReplacementNeeded() {
  return getMyBookings().filter(b => b.status === 'REPLACEMENT_IN_PROGRESS');
}

/* Eligibility check: can this agency see this request at all? */
function isEligibleForBooking(agency, booking) {
  if (!agency || agency.status !== 'APPROVED') return false;
  if (agency.psara?.status !== 'APPROVED') return false;
  if (new Date(agency.psara?.validTo) <= new Date()) return false;
  if (!(agency.categories || []).includes(booking.categoryId)) return false;
  if (!(agency.areas || []).includes(booking.areaId)) return false;
  if ((booking.declinedBy || []).includes(agency.id)) return false;
  return true;
}

/* Free guards for a booking's time slot (no overlap) */
function getEligibleGuardsForBooking(agency, booking, excludeGuardId) {
  return Object.values(state.guards || {}).filter(g => {
    if (g.agencyId !== agency.id) return false;
    if (g.status !== 'ACTIVE') return false;
    if (g.verificationStatus !== 'VERIFIED') return false;
    if (excludeGuardId && g.id === excludeGuardId) return false;

    const hasConflict = Object.values(state.bookings || {}).some(b => {
      if (b.id === booking.id) return false;
      if (b.assignedGuardId !== g.id) return false;
      if (!['GUARD_ASSIGNED', 'CONFIRMED', 'EN_ROUTE', 'ARRIVED', 'ON_DUTY'].includes(b.status)) return false;
      const bStart = new Date(b.scheduledStart).getTime();
      const bEnd = bStart + b.durationHrs * 3600000;
      const rStart = new Date(booking.scheduledStart).getTime();
      const rEnd = rStart + booking.durationHrs * 3600000;
      return bStart < rEnd && bEnd > rStart;
    });
    return !hasConflict;
  });
}

function getPendingRequests() {
  const agency = getAgency();
  if (!agency) return [];
  return Object.values(state.bookings || {}).filter(b =>
    b.status === 'AWAITING_AGENCY' && isEligibleForBooking(agency, b)
  );
}

/* ── Notifications ─────────────────────────────────────────── */
function getNotifications() {
  const notifs = [];
  const agency = getAgency();
  if (!agency) return notifs;

  const pending = getPendingRequests();
  if (pending.length) {
    notifs.push({
      type: 'info',
      text: `${pending.length} new request${pending.length > 1 ? 's' : ''} waiting`,
      link: '#/requests',
    });
  }

  const replacements = getReplacementNeeded();
  if (replacements.length) {
    notifs.push({
      type: 'warning',
      text: `${replacements.length} booking${replacements.length > 1 ? 's' : ''} need${replacements.length === 1 ? 's' : ''} guard replacement`,
      link: '#/bookings',
    });
  }

  const pendingGuards = getMyGuards().filter(g => g.verificationStatus === 'PENDING');
  if (pendingGuards.length) {
    notifs.push({
      type: 'warning',
      text: `${pendingGuards.length} guard${pendingGuards.length > 1 ? 's' : ''} awaiting verification`,
      link: '#/guards',
    });
  }

  if (agency.psara?.validTo) {
    const days = Math.floor((new Date(agency.psara.validTo) - new Date()) / 86400000);
    if (days <= 90 && days > 0) {
      notifs.push({
        type: 'warning',
        text: `PSARA licence expires in ${days} days`,
        link: '#/dashboard',
      });
    } else if (days <= 0) {
      notifs.push({
        type: 'danger',
        text: 'PSARA licence EXPIRED — cannot accept new bookings',
        link: '#/dashboard',
      });
    }
  }

  const upcoming = getMyBookings().filter(b => {
    if (!['CONFIRMED', 'EN_ROUTE', 'ARRIVED'].includes(b.status)) return false;
    const diff = (new Date(b.scheduledStart) - new Date()) / 3600000;
    return diff >= 0 && diff <= 24;
  });
  if (upcoming.length) {
    notifs.push({
      type: 'info',
      text: `${upcoming.length} booking${upcoming.length > 1 ? 's' : ''} starting within 24h`,
      link: '#/bookings',
    });
  }

  return notifs;
}

/* ── Audit ─────────────────────────────────────────────────── */
function logAudit(action, entityType, entityId, note) {
  Store.update(s => {
    s.auditLog = s.auditLog || [];
    s.auditLog.unshift({
      id: Store.genId('AU'),
      action, entityType, entityId, note: note || '',
      at: new Date().toISOString(),
      by: Auth.get().userId,
      byName: Auth.get().name,
      agencyId: getMyAgencyId(),
    });
    if (s.auditLog.length > 500) s.auditLog = s.auditLog.slice(0, 500);
  });
}

/* ── Utilities ─────────────────────────────────────────────── */
function escapeHtml(s) {
  return String(s || '').replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
}
function escapeAttr(s) { return escapeHtml(s); }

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

function initials(name) {
  return (name || '?').split(' ').map(p => p[0]).join('').slice(0, 2).toUpperCase();
}

/* ── Search ────────────────────────────────────────────────── */
function handleSearch(value) {
  searchTerm = value;
  if (!value.trim()) { searchResults = null; render(); return; }
  const q = value.toLowerCase();
  const results = [];

  getMyBookings().forEach(b => {
    if (b.ref?.toLowerCase().includes(q) || b.customerName?.toLowerCase().includes(q)) {
      results.push({
        type: 'Booking', title: b.ref,
        sub: `${b.customerName} · ${b.categoryName} · ${b.status.replace(/_/g, ' ')}`,
        link: '#/bookings',
      });
    }
  });

  getMyGuards().forEach(g => {
    if (g.name?.toLowerCase().includes(q) || (g.skills || []).some(s => s.toLowerCase().includes(q))) {
      results.push({
        type: 'Guard', title: g.name,
        sub: `${g.experienceYears}y · ${g.verificationStatus}`,
        link: '#/guards',
      });
    }
  });

  Object.values(state.settlements || {})
    .filter(s => s.agencyId === getMyAgencyId())
    .forEach(s => {
      if ((s.id + s.periodStart + s.periodEnd).toLowerCase().includes(q)) {
        results.push({
          type: 'Settlement', title: `${s.periodStart} → ${s.periodEnd}`,
          sub: `${UI.fmtINR(s.payable)} · ${s.status}`,
          link: '#/settlements',
        });
      }
    });

  searchResults = results.slice(0, 8);
  render();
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
            <div style="font-size: 13px; font-weight: 600;">${escapeHtml(r.title)}</div>
            <div style="font-size: 11.5px; color: var(--muted);">${escapeHtml(r.sub)}</div>
          </div>
        </button>`).join('')}
    </div>`;
}

function goToSearchResult(link) {
  searchResults = null; searchTerm = '';
  location.hash = link;
  render();
}

/* ── Sidebar ───────────────────────────────────────────────── */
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
  const agency = getAgency();
  const pendingCount = getPendingRequests().length;
  const replacementCount = getReplacementNeeded().length;

  return `
    <aside class="admin-sidebar ${sidebarOpen ? 'open' : ''}">
      <div class="sidebar-brand">
        <div class="sidebar-brand-logo">B</div>
        <span>${escapeHtml(agency.brandName || 'Agency')}</span>
      </div>
      <div style="padding: 0 10px 14px; font-size: 11px; color: var(--muted);">
        ${escapeHtml(agency.legalName || '')}
      </div>

      <div class="sidebar-section">Overview</div>
      <nav class="sidebar-nav">
        ${navItem('dashboard', '📊', 'Dashboard')}
        ${navItem('requests', '📥', 'Requests', pendingCount)}
        ${navItem('bookings', '📋', 'Bookings', replacementCount)}
      </nav>

      <div class="sidebar-section">Team</div>
      <nav class="sidebar-nav">
        ${navItem('guards', '💼', 'Guards')}
        ${navItem('availability', '📅', 'Availability')}
      </nav>

      <div class="sidebar-section">Configuration</div>
      <nav class="sidebar-nav">
        ${navItem('pricing', '💵', 'Pricing')}
      </nav>

      <div class="sidebar-section">Finance</div>
      <nav class="sidebar-nav">
        ${navItem('settlements', '💰', 'Settlements')}
      </nav>

      <div class="sidebar-section">System</div>
      <nav class="sidebar-nav">
        ${navItem('audit', '📜', 'Audit Log')}
        ${navItem('settings', '⚙️', 'Settings')}
      </nav>

      <div style="margin-top: 24px; padding: 12px; border-radius: 10px; background: var(--bg); font-size: 11px; color: var(--muted); line-height: 1.5;">
        <strong style="color: var(--text); display: block; margin-bottom: 4px;">🎯 Demo build</strong>
        All data is stored in your browser's localStorage.
      </div>
    </aside>`;
}

/* ── Top bar ───────────────────────────────────────────────── */
function renderTopbar() {
  const agency = getAgency();
  const notifs = getNotifications();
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
          placeholder="Search bookings, guards, settlements…"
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
          <span class="admin-user-avatar">${initials(Auth.get().name)}</span>
          <span class="admin-user-name">${escapeHtml(agency.brandName)}</span>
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
        <span class="muted" style="font-size: 11px;">${notifs.length} pending</span>
      </div>
      <div class="notif-list">
        ${notifs.length ? notifs.map(n => `
          <div class="notif-item" onclick="closeNotifAndGo('${n.link}')">
            <span class="notif-dot ${n.type}"></span>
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

function resetDemo() {
  if (!confirm('Reset all demo data? This will clear bookings, agencies, guards, history.')) return;
  Store.reset();
  location.reload();
}

/* ── Main render ───────────────────────────────────────────── */
function render() {
  if (!state) return;

  const active = document.activeElement;
  if (active && ['INPUT', 'TEXTAREA'].includes(active.tagName) && active.id !== 'global-search') return;

  const root = document.getElementById('app');
  if (!root) return;

  root.innerHTML = `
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
  `;

  postRender();
}

function renderPage(route) {
  switch (route) {
    case 'dashboard':    return renderDashboardPage();
    case 'requests':     return renderRequestsPage();
    case 'bookings':     return renderBookingsPage();
    case 'guards':       return renderGuardsPage();
    case 'availability': return renderAvailabilityPage();
    case 'pricing':      return renderPricingPage();
    case 'settlements':  return renderSettlementsPage();
    case 'audit':        return renderAuditPage();
    case 'settings':     return renderSettingsPage();
    default:             return renderDashboardPage();
  }
}

function postRender() {
  if (currentRoute === 'dashboard' && mapRenderedFor !== 'dashboard') {
    setTimeout(initDashboardMap, 50);
    mapRenderedFor = 'dashboard';
  }
}

/* ── DASHBOARD ─────────────────────────────────────────────── */
function renderDashboardPage() {
  const agency = getAgency();
  const myBookings = getMyBookings();
  const active = getActiveBookings();
  const completed = myBookings.filter(b => b.status === 'COMPLETED');
  const revenue = completed.reduce((s, b) => s + (b.price?.subtotal || 0), 0);
  const pending = getPendingRequests();

  // PSARA status
  let psaraClass = 'psara-card';
  let psaraNote = '';
  if (agency.psara?.validTo) {
    const days = Math.floor((new Date(agency.psara.validTo) - new Date()) / 86400000);
    if (days <= 0) {
      psaraClass += ' expired';
      psaraNote = `EXPIRED ${Math.abs(days)} days ago — new allocations blocked`;
    } else if (days <= 90) {
      psaraClass += ' expiring';
      psaraNote = `Expires in ${days} days — renew soon`;
    } else {
      psaraNote = `Valid for ${days} more days`;
    }
  }

  return `
    <div class="section-header">
      <div>
        <div class="section-title">Dashboard</div>
        <div class="section-subtitle">Welcome back, ${escapeHtml(agency.repName || '')}</div>
      </div>
      <button class="btn btn-secondary btn-sm" onclick="refreshNow()">↻ Refresh</button>
    </div>

    ${pending.length ? `
      <div class="alert-banner" style="background: var(--primary-light); border-color: rgba(49, 86, 217, 0.3); color: var(--primary-dark);">
        <span class="alert-banner-icon">📥</span>
        <span><strong>${pending.length} new request${pending.length > 1 ? 's' : ''}</strong> waiting for your response</span>
        <div class="alert-banner-actions">
          <button class="btn btn-sm btn-primary" onclick="location.hash='#/requests'">View requests</button>
        </div>
      </div>` : ''}

    <div class="${psaraClass}">
      <div style="display: flex; align-items: center; gap: 12px; flex-wrap: wrap;">
        <span style="font-size: 20px;">📋</span>
        <div style="flex: 1; min-width: 200px;">
          <div style="font-weight: 700; font-size: 14px;">PSARA Licence ${UI.statusBadge(agency.psara?.status || 'UNKNOWN')}</div>
          <div style="font-size: 12px; color: var(--muted); margin-top: 2px;">
            ${escapeHtml(agency.psara?.number || '—')} · ${psaraNote}
          </div>
        </div>
      </div>
    </div>

    <div class="kpi-grid">
      <div class="kpi-card">
        <div class="kpi-label">Pending Requests</div>
        <div class="kpi-value">${pending.length}</div>
        <span class="kpi-trend ${pending.length > 0 ? 'up' : 'flat'}">${pending.length > 0 ? 'Needs action' : 'All clear'}</span>
      </div>
      <div class="kpi-card kpi-success">
        <div class="kpi-label">Active Bookings</div>
        <div class="kpi-value">${active.length}</div>
        <span class="kpi-trend flat">${myBookings.filter(b => b.status === 'COMPLETED').length} completed</span>
      </div>
      <div class="kpi-card kpi-purple">
        <div class="kpi-label">My Guards</div>
        <div class="kpi-value">${getMyGuards().length}</div>
        <span class="kpi-trend flat">${getMyGuards().filter(g => g.verificationStatus === 'VERIFIED').length} verified</span>
      </div>
      <div class="kpi-card kpi-warning">
        <div class="kpi-label">Revenue (gross)</div>
        <div class="kpi-value">${UI.fmtINR(revenue)}</div>
        <span class="kpi-trend flat">from ${completed.length} jobs</span>
      </div>
    </div>

    <div class="quick-actions">
      <a class="quick-action" href="#/requests">
        <div class="quick-action-icon">📥</div>
        <div class="quick-action-label">Requests</div>
        <div class="quick-action-count">${pending.length} pending</div>
      </a>
      <a class="quick-action" href="#/bookings">
        <div class="quick-action-icon">📋</div>
        <div class="quick-action-label">Bookings</div>
        <div class="quick-action-count">${active.length} active</div>
      </a>
      <a class="quick-action" href="#/guards">
        <div class="quick-action-icon">💼</div>
        <div class="quick-action-label">Guards</div>
        <div class="quick-action-count">${getMyGuards().length} in roster</div>
      </a>
      <a class="quick-action" href="#/settlements">
        <div class="quick-action-icon">💰</div>
        <div class="quick-action-label">Settlements</div>
        <div class="quick-action-count">view records</div>
      </a>
    </div>

    <div class="charts-row">
      ${renderRevenueChart()}
      ${renderStatusChart()}
    </div>

    <div class="chart-card" style="margin-bottom: 20px;">
      <div class="chart-card-title">Active Guard Locations</div>
      <div class="chart-card-subtitle">Live tracking from guards on duty</div>
      <div id="agency-map" class="agency-map" style="margin-top: 12px;"></div>
    </div>

    <div class="chart-card">
      <div class="chart-card-title">Recent Activity</div>
      <div class="chart-card-subtitle">Latest updates across your agency</div>
      ${renderActivityFeed()}
    </div>
  `;
}

function refreshNow() {
  state = Store.read();
  render();
  UI.toast('Refreshed', 'success');
}

function renderRevenueChart() {
  const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const data = [0, 0, 0, 0, 0, 0, 0];

  getMyBookings().forEach(b => {
    if (b.paymentStatus === 'PAID' && b.price?.subtotal) {
      const idx = (new Date(b.createdAt).getDay() + 6) % 7;
      data[idx] += b.price.subtotal;
    }
  });

  const max = Math.max(...data, 1);
  const W = 500, H = 200, pad = 30, barGap = 8;
  const barW = (W - pad * 2 - barGap * 6) / 7;

  const bars = data.map((v, i) => {
    const h = (v / max) * (H - 60);
    const x = pad + i * (barW + barGap);
    const y = H - 30 - h;
    return `
      <rect x="${x}" y="${y}" width="${barW}" height="${h}" rx="6" fill="url(#barGrad)" opacity="0.9">
        <animate attributeName="height" from="0" to="${h}" dur="0.6s" fill="freeze" begin="${i * 0.05}s"/>
        <animate attributeName="y" from="${H - 30}" to="${y}" dur="0.6s" fill="freeze" begin="${i * 0.05}s"/>
      </rect>
      <text x="${x + barW / 2}" y="${H - 12}" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.6">${days[i]}</text>
      <text x="${x + barW / 2}" y="${y - 6}" text-anchor="middle" font-size="10" font-weight="700" fill="currentColor">${v ? '₹' + (v / 1000).toFixed(1) + 'k' : ''}</text>
    `;
  }).join('');

  return `
    <div class="chart-card">
      <div class="chart-card-title">Revenue — Last 7 Days</div>
      <div class="chart-card-subtitle">Agency gross (excl. platform fee)</div>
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
  const bookings = getMyBookings();
  const statuses = {
    'Completed': bookings.filter(b => b.status === 'COMPLETED').length,
    'Active': bookings.filter(b => ['CONFIRMED', 'EN_ROUTE', 'ARRIVED', 'ON_DUTY'].includes(b.status)).length,
    'Pending': bookings.filter(b => ['GUARD_ASSIGNED'].includes(b.status)).length,
    'Cancelled': bookings.filter(b => b.status === 'CANCELLED').length,
  };
  const total = Object.values(statuses).reduce((a, b) => a + b, 0) || 1;
  const colors = { 'Completed': '#10b981', 'Active': '#3156d9', 'Pending': '#f59e0b', 'Cancelled': '#ef4444' };

  const radius = 60, cx = 90, cy = 90;
  const circumference = 2 * Math.PI * radius;
  let offset = 0;

  const segments = Object.entries(statuses).map(([label, count]) => {
    const dash = (count / total) * circumference;
    const seg = `
      <circle cx="${cx}" cy="${cy}" r="${radius}" fill="none" stroke="${colors[label]}" stroke-width="22"
        stroke-dasharray="${dash} ${circumference - dash}" stroke-dashoffset="${-offset}"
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
      <div class="chart-card-subtitle">Distribution across your bookings</div>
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
  getMyBookings().forEach(b => {
    entries.push({
      icon: '📋',
      color: b.status === 'COMPLETED' ? 'green' : b.status === 'CANCELLED' ? 'red' : 'blue',
      title: `${b.ref} — ${b.status.replace(/_/g, ' ').toLowerCase()}`,
      at: b.createdAt,
    });
  });

  const log = (state.auditLog || []).filter(l => l.agencyId === getMyAgencyId());
  log.slice(0, 5).forEach(l => {
    entries.push({
      icon: '⚡', color: 'purple',
      title: `${l.action} — ${l.entityType}`,
      at: l.at,
    });
  });

  entries.sort((a, b) => new Date(b.at) - new Date(a.at));
  const top = entries.slice(0, 8);

  if (!top.length) return '<div class="table-empty">No activity yet</div>';

  return `
    <div class="activity-list">
      ${top.map(e => `
        <div class="activity-item">
          <div class="activity-icon ${e.color}">${e.icon}</div>
          <div class="activity-content">
            <div class="activity-title">${escapeHtml(e.title)}</div>
            <div class="activity-time">${UI.timeAgo(e.at)}</div>
          </div>
        </div>`).join('')}
    </div>`;
}

function initDashboardMap() {
  const map = MapHelper.init('agency-map', 12.9716, 77.5946, 12);
  if (!map) return;

  getActiveBookings().forEach(b => {
    if (b.lat && b.lng) {
      L.circleMarker([b.lat, b.lng], {
        radius: 8, color: '#3156d9', fillColor: '#3156d9', fillOpacity: 0.7, weight: 2,
      }).addTo(map)
        .bindPopup(`<strong>${b.ref}</strong><br>${b.customerName}<br>${b.status}`);
    }
    if (b.currentLocation && b.assignedGuardName) {
      L.circleMarker([b.currentLocation.lat, b.currentLocation.lng], {
        radius: 10, color: '#7c3aed', fillColor: '#7c3aed', fillOpacity: 0.9, weight: 2,
      }).addTo(map)
        .bindPopup(`<strong>${b.assignedGuardName}</strong><br>${b.ref}<br>On the way`);
    }
  });
}

/* ── REQUESTS ──────────────────────────────────────────────── */
function renderRequestsPage() {
  const pending = getPendingRequests();
  const agency = getAgency();

  if (!pending.length) {
    return `
      <div class="section-header">
        <div>
          <div class="section-title">Incoming Requests</div>
          <div class="section-subtitle">No pending requests right now</div>
        </div>
      </div>
      <div class="data-table-wrap">
        <div class="table-empty">
          No requests waiting. Create a booking from the Customer dashboard to see one arrive here.
        </div>
      </div>`;
  }

  return `
    <div class="section-header">
      <div>
        <div class="section-title">Incoming Requests</div>
        <div class="section-subtitle">${pending.length} request${pending.length > 1 ? 's' : ''} waiting for your response</div>
      </div>
    </div>

    <div class="request-grid">
      ${pending.map(b => renderRequestCard(b)).join('')}
    </div>`;
}

function renderRequestCard(b) {
  const agency = getAgency();
  const eligible = getEligibleGuardsForBooking(agency, b);
  const canAccept = eligible.length > 0;

  return `
    <div class="request-card">
      <div class="request-card-header">
        <div>
          <div style="font-weight: 700; font-size: 14px;">${escapeHtml(b.ref)}</div>
          <div style="font-size: 12px; color: var(--muted);">${escapeHtml(b.categoryName)} · ${escapeHtml(b.areaName)}</div>
        </div>
        ${UI.statusBadge(b.status)}
      </div>

      <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 10px; font-size: 12.5px; margin-bottom: 12px;">
        <div>
          <div class="form-label">Scheduled</div>
          <div>${UI.fmtDateTime(b.scheduledStart)}</div>
        </div>
        <div>
          <div class="form-label">Duration</div>
          <div>${b.durationHrs}h · ${b.guardsRequired} guard${b.guardsRequired > 1 ? 's' : ''}</div>
        </div>
        <div style="grid-column: span 2;">
          <div class="form-label">Address</div>
          <div>${escapeHtml(b.address)}</div>
        </div>
      </div>

      ${b.requirements ? `
        <div style="font-size: 12.5px; padding: 10px 12px; background: var(--bg); border-radius: 8px; margin-bottom: 12px; line-height: 1.5;">
          ${escapeHtml(b.requirements)}
        </div>` : ''}

      <div style="display: flex; align-items: center; gap: 6px; font-size: 12px; margin-bottom: 12px;">
        ${canAccept
          ? `<span style="color: var(--success);">✓</span><span style="color: var(--muted);">${eligible.length} eligible guard${eligible.length > 1 ? 's' : ''} available</span>`
          : `<span style="color: var(--warning);">⚠</span><span style="color: var(--muted);">No eligible guards available for this slot</span>`
        }
      </div>

      <div class="request-card-actions">
        <button class="btn btn-primary" onclick="acceptRequest('${b.id}')" ${!canAccept ? 'disabled' : ''}>
          Accept &amp; Assign
        </button>
        <button class="btn btn-secondary" onclick="declineRequest('${b.id}')">Decline</button>
      </div>
    </div>`;
}

function acceptRequest(bookingId) {
  const agency = getAgency();
  const b = state.bookings[bookingId];
  const guards = getEligibleGuardsForBooking(agency, b);

  if (!guards.length) {
    UI.toast('No eligible guards for this slot', 'error');
    return;
  }

  UI.modal('Accept &amp; Assign Guard', `
    <p style="margin-bottom: 12px;">Select a guard for <strong>${escapeHtml(b.ref)}</strong></p>
    <div style="font-size: 12.5px; color: var(--muted); margin-bottom: 12px;">
      ${escapeHtml(b.categoryName)} · ${UI.fmtDateTime(b.scheduledStart)} · ${b.durationHrs}h
    </div>
    <div class="form-group">
      <label class="form-label">Guard</label>
      <select class="form-select" id="assign-guard">
        ${guards.map(g => `
          <option value="${g.id}">
            ${escapeHtml(g.name)} — ${g.experienceYears}y · ${(g.skills || []).join(', ')}
          </option>`).join('')}
      </select>
    </div>
    <p style="font-size: 11.5px; color: var(--muted); margin-top: 8px;">
      The guard will be notified. Booking moves to <strong>GUARD_ASSIGNED</strong> until the guard acknowledges.
    </p>
  `, () => {
    const guardId = document.getElementById('assign-guard').value;
    const guard = state.guards[guardId];
    const now = new Date().toISOString();

    Store.update(s => {
      const bk = s.bookings[bookingId];
      bk.agencyId = agency.id;
      bk.agencyName = agency.brandName;
      bk.assignedGuardId = guardId;
      bk.assignedGuardName = guard.name;
      bk.status = 'GUARD_ASSIGNED';
      bk.timeline = bk.timeline || [];
      bk.timeline.push({
        status: 'GUARD_ASSIGNED',
        at: now, by: 'agency',
        note: `Assigned ${guard.name}`,
      });

      const baseRate = agency.pricing.baseHourly;
      const subtotal = baseRate * bk.durationHrs * bk.guardsRequired;
      const pf = Math.round(subtotal * (s.settings.platformFeePercent / 100));
      const tax = Math.round((subtotal + pf) * (s.settings.gstPercent / 100));
      bk.price = {
        baseRate, hours: bk.durationHrs, guards: bk.guardsRequired,
        subtotal, platformFee: pf, tax, total: subtotal + pf + tax,
      };
    });

    logAudit('booking.accepted', 'Booking', bookingId, `Assigned ${guard.name}`);
    UI.toast(`Accepted & assigned to ${guard.name}`, 'success');
    location.hash = '#/bookings';
  });
}

function declineRequest(bookingId) {
  const b = state.bookings[bookingId];

  UI.modal('Decline Request', `
    <p style="margin-bottom: 12px;">Decline <strong>${escapeHtml(b.ref)}</strong>?</p>
    <div class="form-group">
      <label class="form-label">Reason (optional)</label>
      <select class="form-select" id="decline-reason">
        <option value="No available guards">No available guards</option>
        <option value="Outside service area">Outside service area</option>
        <option value="Capacity full">Capacity full</option>
        <option value="Price mismatch">Price mismatch</option>
        <option value="Other">Other</option>
      </select>
    </div>
  `, () => {
    const reason = document.getElementById('decline-reason').value;
    const now = new Date().toISOString();

    Store.update(s => {
      const bk = s.bookings[bookingId];
      bk.declinedBy = bk.declinedBy || [];
      bk.declinedBy.push(getMyAgencyId());
      bk.timeline = bk.timeline || [];
      bk.timeline.push({
        status: 'DECLINED_BY_AGENCY',
        at: now, by: 'agency',
        note: `${getAgency().brandName}: ${reason}`,
      });
    });

    logAudit('booking.declined', 'Booking', bookingId, reason);
    UI.toast('Request declined', 'warning');
  });
}

/* ── BOOKINGS ──────────────────────────────────────────────── */
function renderBookingsPage() {
  const myBookings = getMyBookings().sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  const filtered = bookingFilter === 'all' ? myBookings : myBookings.filter(b => b.status === bookingFilter);

  const statuses = ['all', 'REPLACEMENT_IN_PROGRESS', 'GUARD_ASSIGNED', 'CONFIRMED', 'EN_ROUTE', 'ON_DUTY', 'COMPLETED', 'CANCELLED'];

  return `
    <div class="section-header">
      <div>
        <div class="section-title">Bookings</div>
        <div class="section-subtitle">${myBookings.length} total</div>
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
              <th>Guard</th>
              <th>Gross</th>
              <th>Status</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            ${filtered.map(b => `
              <tr>
                <td>
                  <strong>${escapeHtml(b.ref)}</strong><br>
                  <span style="font-size: 11px; color: var(--muted);">${UI.timeAgo(b.createdAt)}</span>
                </td>
                <td>${escapeHtml(b.customerName)}</td>
                <td style="font-size: 12px;">${escapeHtml(b.categoryName)}<br><span class="muted">${escapeHtml(b.areaName)}</span></td>
                <td style="font-size: 12px;">${escapeHtml(b.assignedGuardName || '—')}</td>
                <td style="font-weight: 600;">${UI.fmtINR(b.price?.subtotal || 0)}</td>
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
  exportCSV(
    getMyBookings().map(b => ({
      Ref: b.ref, Status: b.status, Customer: b.customerName,
      Service: b.categoryName, Guard: b.assignedGuardName || '',
      Gross: b.price?.subtotal || 0,
      Total: b.price?.total || 0,
      Payment: b.paymentStatus,
      Scheduled: b.scheduledStart,
    })),
    'bookings.csv'
  );
}

function openBookingModal(id) {
  const b = state.bookings[id];
  if (!b) return;

  const actions = [];
  if (['GUARD_ASSIGNED', 'CONFIRMED', 'EN_ROUTE'].includes(b.status) && b.assignedGuardId) {
    actions.push(`<button class="btn btn-primary" onclick="replaceGuard('${b.id}')">Replace Guard</button>`);
  }
  if (['GUARD_ASSIGNED', 'CONFIRMED'].includes(b.status)) {
    actions.push(`<button class="btn btn-secondary" onclick="simulateGuardDecline('${b.id}')" title="Demo only">Simulate guard decline</button>`);
  }
  if (!['COMPLETED', 'CANCELLED'].includes(b.status)) {
    actions.push(`<button class="btn btn-danger" onclick="cancelBooking('${b.id}')">Cancel Booking</button>`);
  }

  UI.modal(`Booking ${escapeHtml(b.ref)}`, `
    <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-bottom: 14px; font-size: 13px;">
      <div><div class="form-label">Customer</div><div>${escapeHtml(b.customerName)}</div></div>
      <div><div class="form-label">Status</div><div>${UI.statusBadge(b.status)}</div></div>
      <div><div class="form-label">Service</div><div>${escapeHtml(b.categoryName)}</div></div>
      <div><div class="form-label">Area</div><div>${escapeHtml(b.areaName)}</div></div>
      <div><div class="form-label">Guard</div><div>${escapeHtml(b.assignedGuardName || '—')}</div></div>
      <div><div class="form-label">Payment</div><div>${UI.statusBadge(b.paymentStatus)}</div></div>
      <div><div class="form-label">Scheduled</div><div>${UI.fmtDateTime(b.scheduledStart)}</div></div>
      <div><div class="form-label">Duration</div><div>${b.durationHrs}h · ${b.guardsRequired} guard${b.guardsRequired > 1 ? 's' : ''}</div></div>
      <div style="grid-column: span 2;"><div class="form-label">Address</div><div>${escapeHtml(b.address)}</div></div>
      <div style="grid-column: span 2;">
        <div class="form-label">Gross (your revenue)</div>
        <div><strong>${UI.fmtINR(b.price?.subtotal || 0)}</strong></div>
      </div>
    </div>

    ${b.requirements ? `
      <div class="form-label">Requirements</div>
      <div style="font-size: 12.5px; padding: 10px; background: var(--bg); border-radius: 8px; margin-bottom: 14px;">
        ${escapeHtml(b.requirements)}
      </div>` : ''}

    ${(b.replacements || []).length ? `
      <div class="form-label">Replacement History</div>
      <div style="font-size: 12px; margin-bottom: 14px; padding: 10px; background: var(--warning-light); border-radius: 8px;">
        ${b.replacements.map(r => `
          <div style="padding: 4px 0;">
            <strong>${escapeHtml(r.originalGuardName || '—')}</strong> → <strong>${escapeHtml(r.newGuardName || '—')}</strong>
            <div style="color: var(--muted); font-size: 11px;">${UI.fmtDateTime(r.at)} · ${escapeHtml(r.reason || '')}</div>
          </div>`).join('')}
      </div>` : ''}

    <div class="form-label">Timeline</div>
    <div class="timeline-list">
      ${(b.timeline || []).map(t => `
        <div class="timeline-item">
          <div class="timeline-status">${t.status.replace(/_/g, ' ')}</div>
          <div class="timeline-meta">${UI.fmtDateTime(t.at)} · by ${t.by}${t.note ? ' — ' + escapeHtml(t.note) : ''}</div>
        </div>`).join('')}
    </div>

    ${actions.length ? `<div style="display: flex; gap: 8px; margin-top: 16px; flex-wrap: wrap;">${actions.join('')}</div>` : ''}
  `, () => {});
}

function replaceGuard(bookingId) {
  const b = state.bookings[bookingId];
  const agency = getAgency();
  const excludeId = b.assignedGuardId;
  const guards = getEligibleGuardsForBooking(agency, b, excludeId);

  if (!guards.length) {
    UI.toast('No eligible replacement guards available', 'error');
    return;
  }

  UI.modal('Replace Guard', `
    <p style="margin-bottom: 12px;">Replace <strong>${escapeHtml(b.assignedGuardName || 'current guard')}</strong> for <strong>${escapeHtml(b.ref)}</strong></p>
    <div class="form-group">
      <label class="form-label">New Guard</label>
      <select class="form-select" id="new-guard">
        ${guards.map(g => `
          <option value="${g.id}">${escapeHtml(g.name)} — ${g.experienceYears}y</option>`).join('')}
      </select>
    </div>
    <div class="form-group">
      <label class="form-label">Reason</label>
      <select class="form-select" id="replace-reason">
        <option value="Guard unavailable">Guard unavailable</option>
        <option value="Guard declined">Guard declined</option>
        <option value="Guard delayed">Guard delayed</option>
        <option value="Guard no-show">Guard no-show</option>
        <option value="Customer request">Customer request</option>
        <option value="Other">Other</option>
      </select>
    </div>
  `, () => {
    const newGuardId = document.getElementById('new-guard').value;
    const reason = document.getElementById('replace-reason').value;
    const newGuard = state.guards[newGuardId];
    const now = new Date().toISOString();

    Store.update(s => {
      const bk = s.bookings[bookingId];
      bk.replacements = bk.replacements || [];
      bk.replacements.push({
        originalGuardId: bk.assignedGuardId,
        originalGuardName: bk.assignedGuardName,
        newGuardId,
        newGuardName: newGuard.name,
        reason,
        at: now,
        by: 'agency',
      });
      bk.assignedGuardId = newGuardId;
      bk.assignedGuardName = newGuard.name;
      bk.status = 'GUARD_ASSIGNED';
      bk.currentLocation = null;
      bk.timeline = bk.timeline || [];
      bk.timeline.push({
        status: 'GUARD_ASSIGNED',
        at: now, by: 'agency',
        note: `Replaced with ${newGuard.name} (${reason})`,
      });
    });

    logAudit('booking.guard_replaced', 'Booking', bookingId, reason);
    document.querySelectorAll('.modal-backdrop').forEach(m => m.remove());
    UI.toast('Guard replaced', 'success');
    render();
  });
}

function simulateGuardDecline(bookingId) {
  if (!confirm('Demo only — simulate that the assigned guard declined?')) return;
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
      note: 'Guard declined (simulated)',
    });
  });
  document.querySelectorAll('.modal-backdrop').forEach(m => m.remove());
  UI.toast('Guard declined — replacement needed', 'warning');
  render();
}

function cancelBooking(bookingId) {
  const b = state.bookings[bookingId];

  UI.modal('Cancel Booking', `
    <p style="margin-bottom: 12px;">Cancel <strong>${escapeHtml(b.ref)}</strong>?</p>
    <div class="form-group">
      <label class="form-label">Reason</label>
      <select class="form-select" id="cancel-reason">
        <option value="Customer requested">Customer requested</option>
        <option value="Guard unavailable">Guard unavailable</option>
        <option value="Operational issue">Operational issue</option>
        <option value="Other">Other</option>
      </select>
    </div>
  `, () => {
    const reason = document.getElementById('cancel-reason').value;
    const now = new Date().toISOString();
    Store.update(s => {
      const bk = s.bookings[bookingId];
      bk.status = 'CANCELLED';
      bk.timeline = bk.timeline || [];
      bk.timeline.push({ status: 'CANCELLED', at: now, by: 'agency', note: reason });
    });
    logAudit('booking.cancelled', 'Booking', bookingId, reason);
    document.querySelectorAll('.modal-backdrop').forEach(m => m.remove());
    UI.toast('Booking cancelled', 'warning');
    render();
  });
}

/* ── GUARDS ────────────────────────────────────────────────── */
function renderGuardsPage() {
  const guards = getMyGuards();
  const filtered = guardFilter === 'all' ? guards : guards.filter(g => g.verificationStatus === guardFilter);

  return `
    <div class="section-header">
      <div>
        <div class="section-title">Guard Roster</div>
        <div class="section-subtitle">${guards.length} total · ${guards.filter(g => g.verificationStatus === 'VERIFIED').length} verified</div>
      </div>
      <div style="display: flex; gap: 8px;">
        <button class="btn btn-secondary btn-sm" onclick="exportGuards()">⬇ Export CSV</button>
        <button class="btn btn-primary btn-sm" onclick="addGuardModal()">+ Add Guard</button>
      </div>
    </div>

    <div class="data-table-wrap" style="margin-bottom: 16px;">
      <div class="data-table-toolbar">
        <div class="table-filters">
          ${['all', 'VERIFIED', 'PENDING', 'REJECTED'].map(f => `
            <button class="table-filter ${guardFilter === f ? 'active' : ''}" onclick="setGuardFilter('${f}')">
              ${f === 'all' ? 'All' : f}
            </button>`).join('')}
        </div>
      </div>
    </div>

    ${filtered.length ? `
      <div class="guard-roster">
        ${filtered.map(g => renderGuardCard(g)).join('')}
      </div>` : `
      <div class="data-table-wrap">
        <div class="table-empty">No guards in roster. Click "+ Add Guard" to add one.</div>
      </div>`}
  `;
}

function renderGuardCard(g) {
  const busyCount = Object.values(state.bookings || {}).filter(b =>
    b.assignedGuardId === g.id &&
    ['GUARD_ASSIGNED', 'CONFIRMED', 'EN_ROUTE', 'ARRIVED', 'ON_DUTY'].includes(b.status)
  ).length;

  return `
    <div class="guard-card">
      <div class="guard-card-header">
        <div class="guard-avatar">${initials(g.name)}</div>
        <div class="guard-meta">
          <div class="guard-name">${escapeHtml(g.name)}</div>
          <div class="guard-role">${g.experienceYears}y · ${(g.languages || []).join(', ')}</div>
        </div>
        ${UI.statusBadge(g.verificationStatus)}
      </div>

      <div class="guard-skills">
        ${(g.skills || []).map(s => `<span class="guard-skill">${escapeHtml(s)}</span>`).join('')}
      </div>

      <div class="guard-stats">
        <div>
          <div class="guard-stat-label">Status</div>
          <div class="guard-stat-value">${UI.statusBadge(g.status)}</div>
        </div>
        <div>
          <div class="guard-stat-label">Jobs</div>
          <div class="guard-stat-value">${g.jobsCompleted || 0}</div>
        </div>
        <div>
          <div class="guard-stat-label">Busy</div>
          <div class="guard-stat-value">${busyCount}</div>
        </div>
      </div>

      <div style="display: flex; gap: 8px; margin-top: 12px;">
        <button class="btn btn-sm btn-secondary" onclick="openGuardModal('${g.id}')" style="flex: 1;">View</button>
        ${g.status === 'ACTIVE'
          ? `<button class="btn btn-sm btn-danger" onclick="suspendGuard('${g.id}')" style="flex: 1;">Suspend</button>`
          : `<button class="btn btn-sm btn-success" onclick="reinstateGuard('${g.id}')" style="flex: 1;">Reinstate</button>`
        }
      </div>
    </div>`;
}

function setGuardFilter(f) { guardFilter = f; render(); }

function exportGuards() {
  exportCSV(
    getMyGuards().map(g => ({
      Name: g.name, Phone: g.phone, Experience: g.experienceYears,
      Verification: g.verificationStatus, Status: g.status,
      Languages: (g.languages || []).join('; '),
      Skills: (g.skills || []).join('; '),
      JobsCompleted: g.jobsCompleted || 0,
    })),
    'guards.csv'
  );
}

function openGuardModal(id) {
  const g = state.guards[id];
  if (!g) return;

  const busyBookings = Object.values(state.bookings || {}).filter(b =>
    b.assignedGuardId === id &&
    ['GUARD_ASSIGNED', 'CONFIRMED', 'EN_ROUTE', 'ARRIVED', 'ON_DUTY'].includes(b.status)
  );

  UI.modal(`Guard · ${escapeHtml(g.name)}`, `
    <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-bottom: 14px; font-size: 13px;">
      <div><div class="form-label">Phone</div><div>${escapeHtml(g.phone)}</div></div>
      <div><div class="form-label">Experience</div><div>${g.experienceYears} years</div></div>
      <div><div class="form-label">Languages</div><div>${(g.languages || []).join(', ')}</div></div>
      <div><div class="form-label">Status</div><div>${UI.statusBadge(g.status)}</div></div>
      <div><div class="form-label">Verification</div><div>${UI.statusBadge(g.verificationStatus)}</div></div>
      <div><div class="form-label">Jobs Completed</div><div>${g.jobsCompleted || 0}</div></div>
      <div style="grid-column: span 2;"><div class="form-label">Skills</div><div>${(g.skills || []).join(', ')}</div></div>
    </div>

    <div class="form-label">Documents</div>
    <div style="margin-bottom: 14px; font-size: 12.5px; line-height: 1.9;">
      Aadhaar: ${UI.statusBadge(g.documents?.aadhaar?.status || 'PENDING')}
        <code style="font-size: 11px;">••••${g.documents?.aadhaar?.last4 || '----'}</code><br>
      Police verification: ${UI.statusBadge(g.documents?.police?.status || 'PENDING')}<br>
      Training: ${UI.statusBadge(g.documents?.training?.status || 'PENDING')}
    </div>

    ${busyBookings.length ? `
      <div class="form-label">Active Assignments</div>
      <div style="font-size: 12px; margin-bottom: 14px;">
        ${busyBookings.map(b => `<div>${escapeHtml(b.ref)} — ${b.status}</div>`).join('')}
      </div>` : ''}

    ${g.verificationStatus === 'PENDING' ? `
      <div style="margin-top: 14px;">
        <button class="btn btn-success" onclick="verifyGuard('${g.id}')">Verify Documents (demo)</button>
        <p style="font-size: 11px; color: var(--muted); margin-top: 6px;">
          In production, admin verifies all documents. Demo shortcut for testing.
        </p>
      </div>` : ''}
  `, () => {});
}

function addGuardModal() {
  UI.modal('Add Guard', `
    <div class="form-group">
      <label class="form-label">Full Name</label>
      <input class="form-input" id="g-name" placeholder="e.g. Rajesh Kumar" required>
    </div>
    <div class="form-group">
      <label class="form-label">Phone</label>
      <input class="form-input" id="g-phone" placeholder="9876543210" required>
    </div>
    <div class="form-row">
      <div class="form-group">
        <label class="form-label">Experience (years)</label>
        <input class="form-input" id="g-exp" type="number" value="3" min="0" max="40">
      </div>
      <div class="form-group">
        <label class="form-label">Languages</label>
        <input class="form-input" id="g-lang" placeholder="English, Kannada" value="English, Kannada">
      </div>
    </div>
    <div class="form-group">
      <label class="form-label">Skills</label>
      <input class="form-input" id="g-skills" placeholder="Event Security, Crowd Control" value="Event Security">
    </div>
    <p style="font-size: 11.5px; color: var(--muted); margin-top: 8px;">
      <strong>Demo note:</strong> new guards are auto-verified. Production requires admin document review.
    </p>
  `, () => {
    const name = document.getElementById('g-name').value.trim();
    const phone = document.getElementById('g-phone').value.trim();
    const exp = Number(document.getElementById('g-exp').value || 0);
    const languages = document.getElementById('g-lang').value.split(',').map(s => s.trim()).filter(Boolean);
    const skills = document.getElementById('g-skills').value.split(',').map(s => s.trim()).filter(Boolean);

    if (!name || !phone) {
      UI.toast('Name and phone are required', 'error');
      return false;
    }

    const id = Store.genId('G');
    Store.update(s => {
      s.guards[id] = {
        id,
        agencyId: getMyAgencyId(),
        name, phone,
        experienceYears: exp,
        languages, skills,
        status: 'ACTIVE',
        verificationStatus: 'VERIFIED',
        rating: 0, jobsCompleted: 0,
        documents: {
          aadhaar:  { status: 'VERIFIED', last4: '0000' },
          police:   { status: 'VERIFIED' },
          training: { status: 'VERIFIED' },
        },
      };
    });
    logAudit('guard.added', 'Guard', id, name);
    UI.toast(`${name} added to roster`, 'success');
  });
}

function suspendGuard(id) {
  if (!confirm('Suspend this guard? They will not be assignable to new bookings.')) return;
  Store.update(s => { s.guards[id].status = 'SUSPENDED'; });
  logAudit('guard.suspended', 'Guard', id, '');
  document.querySelectorAll('.modal-backdrop').forEach(m => m.remove());
  UI.toast('Guard suspended', 'warning');
  render();
}

function reinstateGuard(id) {
  Store.update(s => { s.guards[id].status = 'ACTIVE'; });
  logAudit('guard.reinstated', 'Guard', id, '');
  document.querySelectorAll('.modal-backdrop').forEach(m => m.remove());
  UI.toast('Guard reinstated', 'success');
  render();
}

function verifyGuard(id) {
  Store.update(s => {
    s.guards[id].verificationStatus = 'VERIFIED';
    s.guards[id].documents.aadhaar.status = 'VERIFIED';
    s.guards[id].documents.police.status = 'VERIFIED';
    s.guards[id].documents.training.status = 'VERIFIED';
  });
  logAudit('guard.verified', 'Guard', id, '');
  document.querySelectorAll('.modal-backdrop').forEach(m => m.remove());
  UI.toast('Guard verified', 'success');
  render();
}

/* ── AVAILABILITY ──────────────────────────────────────────── */
function renderAvailabilityPage() {
  const days = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
  const dayNames = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const guards = getMyGuards();

  return `
    <div class="section-header">
      <div>
        <div class="section-title">Availability</div>
        <div class="section-subtitle">Toggle per-day availability for each guard</div>
      </div>
    </div>

    <div class="card">
      ${guards.length ? `
        <div class="avail-grid">
          <div class="avail-header" style="text-align: left;">Guard</div>
          ${dayNames.map(d => `<div class="avail-header">${d}</div>`).join('')}
          ${guards.map(g => `
            <div class="avail-guard-name">${escapeHtml(g.name)}</div>
            ${days.map(d => {
              const on = g.availability ? g.availability[d] !== false : true;
              return `
                <div class="avail-day ${on ? 'on' : 'off'}" onclick="toggleAvail('${g.id}', '${d}')">
                  ${on ? '✓' : '—'}
                </div>`;
            }).join('')}
          `).join('')}
        </div>
      ` : `
        <div class="table-empty">No guards in roster. Add guards first from the Guards page.</div>
      `}
    </div>

    <p style="font-size: 12px; color: var(--muted); margin-top: 12px;">
      💡 Availability is used for eligibility preview. It doesn't block assignment — you can still assign a guard to a specific booking, but you'll see overlap warnings.
    </p>`;
}

function toggleAvail(guardId, day) {
  Store.update(s => {
    const g = s.guards[guardId];
    g.availability = g.availability || {};
    const current = g.availability[day] !== false;
    g.availability[day] = !current;
  });
  render();
}

/* ── PRICING ───────────────────────────────────────────────── */
function renderPricingPage() {
  const agency = getAgency();
  const p = agency.pricing || { baseHourly: 500, minDurationHrs: 4, overtimeRate: 750 };

  // Preview calc: 8h × 2 guards
  const previewBase = p.baseHourly * 8 * 2;
  const previewFee = Math.round(previewBase * (state.settings.platformFeePercent / 100));
  const previewTax = Math.round((previewBase + previewFee) * (state.settings.gstPercent / 100));
  const previewTotal = previewBase + previewFee + previewTax;

  return `
    <div class="section-header">
      <div>
        <div class="section-title">Pricing</div>
        <div class="section-subtitle">Your rate card — affects new bookings</div>
      </div>
    </div>

    <div class="grid grid-2">
      <div class="card">
        <div class="card-title">Rate Card</div>

        <div class="form-group">
          <label class="form-label">Base Hourly Rate (₹)</label>
          <input class="form-input" id="price-hourly" type="number" min="0" value="${p.baseHourly}">
        </div>

        <div class="form-row">
          <div class="form-group">
            <label class="form-label">Min Duration (hrs)</label>
            <input class="form-input" id="price-min" type="number" min="1" value="${p.minDurationHrs}">
          </div>
          <div class="form-group">
            <label class="form-label">Overtime Rate (₹/hr)</label>
            <input class="form-input" id="price-overtime" type="number" min="0" value="${p.overtimeRate}">
          </div>
        </div>

        <button class="btn btn-primary btn-block" onclick="savePricing()">Save Pricing</button>
      </div>

      <div class="card">
        <div class="card-title">Preview — 8h × 2 guards</div>
        <div class="pricing-preview">
          <div class="pricing-row">
            <span>Base (${p.baseHourly} × 8 × 2)</span>
            <span>${UI.fmtINR(previewBase)}</span>
          </div>
          <div class="pricing-row">
            <span>Platform fee (${state.settings.platformFeePercent}%)</span>
            <span>${UI.fmtINR(previewFee)}</span>
          </div>
          <div class="pricing-row">
            <span>GST (${state.settings.gstPercent}%)</span>
            <span>${UI.fmtINR(previewTax)}</span>
          </div>
          <div class="pricing-row total">
            <span>Customer pays</span>
            <span>${UI.fmtINR(previewTotal)}</span>
          </div>
          <div class="pricing-row" style="font-size: 12px; color: var(--muted); margin-top: 8px;">
            <span>You receive</span>
            <span>${UI.fmtINR(previewBase)}</span>
          </div>
        </div>
      </div>
    </div>

    <div class="card" style="margin-top: 16px;">
      <div class="card-title">PSARA Licence</div>
      <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 12px; font-size: 13px;">
        <div><div class="form-label">Number</div><div><code>${escapeHtml(agency.psara?.number || '—')}</code></div></div>
        <div><div class="form-label">Status</div><div>${UI.statusBadge(agency.psara?.status || 'UNKNOWN')}</div></div>
        <div><div class="form-label">Authority</div><div>${escapeHtml(agency.psara?.authority || '—')}</div></div>
        <div><div class="form-label">Territory</div><div>${escapeHtml(agency.psara?.territory || '—')}</div></div>
        <div><div class="form-label">Valid From</div><div>${UI.fmtDate(agency.psara?.validFrom)}</div></div>
        <div><div class="form-label">Valid Until</div><div>${UI.fmtDate(agency.psara?.validTo)}</div></div>
      </div>
      <p style="font-size: 12px; color: var(--muted); margin-top: 12px;">
        To update your PSARA licence, please contact admin. Changes require document review.
      </p>
    </div>`;
}

function savePricing() {
  const hourly = Number(document.getElementById('price-hourly').value);
  const minDur = Number(document.getElementById('price-min').value);
  const overtime = Number(document.getElementById('price-overtime').value);

  if (hourly < 0 || minDur < 1 || overtime < 0) {
    UI.toast('Invalid pricing values', 'error');
    return;
  }

  Store.update(s => {
    s.agencies[getMyAgencyId()].pricing = {
      baseHourly: hourly, minDurationHrs: minDur, overtimeRate: overtime,
    };
  });
  logAudit('pricing.updated', 'Agency', getMyAgencyId(), `₹${hourly}/hr`);
  UI.toast('Pricing updated', 'success');
}

/* ── SETTLEMENTS ───────────────────────────────────────────── */
function renderSettlementsPage() {
  const settlements = Object.values(state.settlements || {})
    .filter(s => s.agencyId === getMyAgencyId())
    .sort((a, b) => new Date(b.paidAt || 0) - new Date(a.paidAt || 0));

  const totalPaid = settlements.filter(s => s.status === 'PAID').reduce((sum, s) => sum + s.payable, 0);
  const totalPending = settlements.filter(s => s.status === 'OPEN').reduce((sum, s) => sum + s.payable, 0);

  return `
    <div class="section-header">
      <div>
        <div class="section-title">Settlements</div>
        <div class="section-subtitle">Read-only view — admin records and marks settlements paid</div>
      </div>
    </div>

    <div class="kpi-grid" style="margin-bottom: 20px;">
      <div class="kpi-card kpi-success">
        <div class="kpi-label">Total Received</div>
        <div class="kpi-value">${UI.fmtINR(totalPaid)}</div>
        <span class="kpi-trend up">settled</span>
      </div>
      <div class="kpi-card kpi-warning">
        <div class="kpi-label">Pending</div>
        <div class="kpi-value">${UI.fmtINR(totalPending)}</div>
        <span class="kpi-trend flat">awaiting payout</span>
      </div>
    </div>

    <div class="data-table-wrap">
      ${settlements.length ? `
        <table class="data-table">
          <thead>
            <tr>
              <th>Period</th>
              <th>Gross</th>
              <th>Commission</th>
              <th>Payable</th>
              <th>Status</th>
              <th>Reference</th>
            </tr>
          </thead>
          <tbody>
            ${settlements.map(s => `
              <tr>
                <td style="font-size: 12px;">${s.periodStart} → ${s.periodEnd}</td>
                <td>${UI.fmtINR(s.gross)}</td>
                <td>${UI.fmtINR(s.commission)}</td>
                <td><strong>${UI.fmtINR(s.payable)}</strong></td>
                <td>${UI.statusBadge(s.status)}</td>
                <td style="font-size: 11.5px;"><code>${escapeHtml(s.reference || '—')}</code></td>
              </tr>`).join('')}
          </tbody>
        </table>` : `
        <div class="table-empty">No settlements yet. Admin creates them after bookings are completed.</div>`}
    </div>`;
}

/* ── AUDIT LOG ─────────────────────────────────────────────── */
function renderAuditPage() {
  const log = (state.auditLog || []).filter(l => l.agencyId === getMyAgencyId());

  return `
    <div class="section-header">
      <div>
        <div class="section-title">Audit Log</div>
        <div class="section-subtitle">${log.length} entries · actions taken on your agency</div>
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
                <td><code style="font-size: 11.5px;">${escapeHtml(l.action)}</code></td>
                <td style="font-size: 12px;">${escapeHtml(l.entityType)}${l.entityId ? ' · ' + l.entityId.slice(0, 8) : ''}</td>
                <td style="font-size: 12px;">${escapeHtml(l.note || '—')}</td>
                <td style="font-size: 12px;">${escapeHtml(l.byName || l.by)}</td>
              </tr>`).join('')}
          </tbody>
        </table>` : `
        <div class="table-empty">No audit entries yet. Actions like accepting bookings or updating pricing will appear here.</div>`}
    </div>`;
}

function exportAudit() {
  const log = (state.auditLog || []).filter(l => l.agencyId === getMyAgencyId());
  exportCSV(log.map(l => ({
    When: l.at, Action: l.action, EntityType: l.entityType,
    EntityId: l.entityId, Note: l.note, By: l.byName || l.by,
  })), 'agency-audit-log.csv');
}

/* ── SETTINGS ──────────────────────────────────────────────── */
function renderSettingsPage() {
  const agency = getAgency();

  return `
    <div class="section-header">
      <div>
        <div class="section-title">Settings</div>
        <div class="section-subtitle">Agency profile information</div>
      </div>
    </div>

    <div class="grid grid-2">
      <div class="card">
        <div class="card-title">Business Details</div>
        <div style="font-size: 13px; line-height: 1.9;">
          <div><strong>Legal Name:</strong> ${escapeHtml(agency.legalName)}</div>
          <div><strong>Brand Name:</strong> ${escapeHtml(agency.brandName)}</div>
          <div><strong>Representative:</strong> ${escapeHtml(agency.repName || '—')}</div>
          <div><strong>Email:</strong> ${escapeHtml(agency.contactEmail || '—')}</div>
          <div><strong>Phone:</strong> ${escapeHtml(agency.contactPhone || '—')}</div>
        </div>
      </div>

      <div class="card">
        <div class="card-title">Service Coverage</div>
        <div class="form-label">Categories</div>
        <div style="display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 12px;">
          ${(agency.categories || []).map(c => {
            const cat = state.categories.find(x => x.id === c);
            return cat ? `<span class="guard-skill">${cat.icon} ${cat.name}</span>` : '';
          }).join('')}
        </div>
        <div class="form-label">Service Areas</div>
        <div style="display: flex; flex-wrap: wrap; gap: 6px;">
          ${(agency.areas || []).map(a => {
            const area = state.areas.find(x => x.id === a);
            return area ? `<span class="guard-skill">${area.name}</span>` : '';
          }).join('')}
        </div>
      </div>
    </div>

    <div class="card" style="margin-top: 16px;">
      <div class="card-title">Danger Zone</div>
      <p class="muted" style="font-size: 13px; margin-bottom: 12px;">
        Reset all demo data. This clears bookings, agencies, guards, and history — for all dashboards.
      </p>
      <button class="btn btn-danger" onclick="resetDemo()">Reset All Demo Data</button>
    </div>`;
}

/* ── Go ────────────────────────────────────────────────────── */
boot();