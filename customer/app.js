/* ═══════════════════════════════════════════════════════════════════════
   BOOKMYGUARD — CUSTOMER DASHBOARD (Enhanced: dynamic area from GPS +
   always-clickable wizard + exact coordinates)
   ═══════════════════════════════════════════════════════════════════════ */

let state = null;
let currentRoute = 'dashboard';
let sidebarOpen = false;
let notifOpen = false;
let userMenuOpen = false;
let searchTerm = '';
let searchResults = null;
let bookingFilter = 'all';

/* Wizard state */
let wizard = {
  step: 1,
  categoryId: null,
  areaId: null,
  address: '',
  lat: null,
  lng: null,
  locationAccuracy: null,
  locationSource: null, // GPS | MAP_PIN | AREA_CENTER
  locationPickedAt: null,
  scheduledStart: '',
  durationHrs: 8,
  guardsRequired: 2,
  requirements: '',
  selectedAgencyId: null,
};

let trackingBookingId = null;
let trackingMapKey = null;
let lastSig = null;
let forceRenderNext = false;

/* Wizard map */
let wizardMap = null;
let wizardMarker = null;
let geocodeTimer = null;
let geocodeAbort = null;

const CATEGORY_DESCS = {
  cat_event: 'Concerts, conferences, weddings',
  cat_personal: 'Close protection, VIP escorts',
  cat_travel: 'Road escorts, transit security',
  cat_corporate: 'Office, campus, factory',
  cat_residential: 'Gated community, villa',
  cat_commercial: 'Retail, warehouse, showroom',
};

const AREA_CENTERS = {
  area_blr_c: { lat: 12.9756, lng: 77.6045 },
  area_blr_n: { lat: 13.0358, lng: 77.5970 },
  area_blr_s: { lat: 12.9250, lng: 77.5938 },
  area_mys:   { lat: 12.2958, lng: 76.6394 },
};

/* ── Boot ────────────────────────────────────────────────────────────── */
function boot() {
  const session = Auth.get();
  if (!session || session.role !== 'CUSTOMER') return renderLogin();

  if (!Store.read().seeded) window.MockData.seed();

  const cur = Store.read();
  if (!cur.supportRequests || !cur.favorites) {
    Store.update(s => {
      s.supportRequests = s.supportRequests || {};
      s.favorites = s.favorites || {};
    });
  }

  state = Store.read();
  applyTheme();

  Store.startPolling(x => {
    state = x;
    if (!state.supportRequests) state.supportRequests = {};
    if (!state.favorites) state.favorites = {};

    if (document.hidden) return;

    if (currentRoute === 'tracking' && trackingBookingId) {
      updateTrackingLive(trackingBookingId);
      const sig = computeSignature();
      if (forceRenderNext || sig !== lastSig) {
        lastSig = sig;
        forceRenderNext = false;
        render(true);
      }
      return;
    }

    const sig = computeSignature();
    if (forceRenderNext || sig !== lastSig) {
      lastSig = sig;
      forceRenderNext = false;
      render();
    }
  });

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) {
      state = Store.read();
      const sig = computeSignature();
      if (sig !== lastSig) {
        lastSig = sig;
        render();
      }
    }
  });

  window.addEventListener('hashchange', () => {
    const hash = location.hash.slice(1) || '/dashboard';
    const parts = hash.split('/').filter(Boolean);
    currentRoute = parts[0] || 'dashboard';

    if (currentRoute === 'tracking') {
      trackingBookingId = parts[1] || null;
      trackingMapKey = null;
    }

    lastSig = null;
    render(true);
    if (window.innerWidth <= 768) closeSidebar();
  });

  document.addEventListener('click', e => {
    if (notifOpen && !e.target.closest('.notif-dropdown') && !e.target.closest('#notif-btn')) {
      notifOpen = false; render(true);
    }
    if (userMenuOpen && !e.target.closest('.user-dropdown') && !e.target.closest('.admin-user')) {
      userMenuOpen = false; render(true);
    }
    if (searchResults && !e.target.closest('.admin-search')) {
      clearSearchDropdown();
    }
  });

  document.addEventListener('keydown', e => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'k') {
      e.preventDefault();
      const input = document.getElementById('global-search');
      if (input) input.focus();
    }
    if (e.key === 'Escape') {
      notifOpen = false; userMenuOpen = false;
      clearSearchDropdown();
      render(true);
    }
    if (!['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) {
      const idx = parseInt(e.key, 10);
      const pages = ['dashboard', 'new', 'bookings', 'payments', 'support', 'profile'];
      if (idx >= 1 && idx <= 6 && pages[idx - 1]) {
        location.hash = '#/' + pages[idx - 1];
      }
    }
  });

  const hashParts = (location.hash.slice(1) || '/dashboard').split('/').filter(Boolean);
  currentRoute = hashParts[0] || 'dashboard';
  if (currentRoute === 'tracking') trackingBookingId = hashParts[1] || null;

  lastSig = computeSignature();
  render(true);
}

/* ── Signature ───────────────────────────────────────────────────────── */
function computeSignature() {
  const myId = getMyId();
  const parts = (location.hash.slice(1) || '/dashboard').split('/').filter(Boolean);
  const routeName = parts[0] || 'dashboard';
  const paramId = parts[1] || null;

  const myBookings = Object.values(state.bookings || {})
    .filter(b => b.customerId === myId)
    .sort((a, b) => (a.id > b.id ? 1 : -1))
    .map(b => [
      b.id, b.status, b.agencyId || '', b.assignedGuardId || '',
      b.assignedGuardName || '', b.paymentStatus || '',
      b.timeline?.length || 0, b.price?.total || 0,
      b.rating || 0, b.replacements?.length || 0,
    ].join('|'))
    .join(';');

  const agenciesSig = Object.values(state.agencies || {})
    .filter(a => a.status === 'APPROVED')
    .map(a => [
      a.id, a.brandName || '', a.psara?.status || '', a.psara?.validTo || '',
      a.pricing?.baseHourly || 0, (a.categories || []).join(','),
      (a.areas || []).join(','), a.rating || 0, a.jobsCompleted || 0,
    ].join('|'))
    .join(';');

  const guardsSig = Object.values(state.guards || {})
    .filter(g => g.status === 'ACTIVE' && g.verificationStatus === 'VERIFIED')
    .map(g => [g.id, g.agencyId, g.name, g.experienceYears, (g.languages || []).join(',')].join('|'))
    .join(';');

  const s = state.settings || {};
  const settingsSig = [s.platformFeePercent, s.gstPercent, s.cancellationRules, s.refundRules].join('|');
  const favs = (state.favorites?.[myId] || []).join(',');
  const supports = Object.values(state.supportRequests || {})
    .filter(r => r.customerId === myId)
    .map(r => [r.id, r.status].join('|'))
    .join(',');

  const wizardSig = routeName === 'new'
    ? [wizard.step, wizard.categoryId, wizard.areaId, wizard.selectedAgencyId].join('|')
    : '';
  const uiSig = [notifOpen, userMenuOpen, sidebarOpen].join(',');

  return [routeName, paramId, myBookings, agenciesSig, guardsSig, settingsSig, favs, supports, wizardSig, uiSig].join('::');
}

/* ── Theme ───────────────────────────────────────────────────────────── */
function applyTheme() {
  const theme = localStorage.getItem('bmg_admin_theme') || 'light';
  document.documentElement.setAttribute('data-theme', theme);
}

function toggleTheme() {
  const cur = localStorage.getItem('bmg_admin_theme') || 'light';
  const next = cur === 'dark' ? 'light' : 'dark';
  localStorage.setItem('bmg_admin_theme', next);
  document.documentElement.setAttribute('data-theme', next);
  render(true);
}

/* ── Login ───────────────────────────────────────────────────────────── */
function renderLogin() {
  document.getElementById('app').innerHTML = `
    <div class="login-wrap">
      <div class="login-card">
        <div class="login-brand">🛡️ BookMyGuard</div>
        <h1>Customer Login</h1>
        <p class="muted">Demo — click to log in as Rahul Sharma</p>
        <button class="btn btn-primary btn-block" onclick="doLogin()">Login as Rahul Sharma</button>
        <a class="login-back" href="../index.html">← Back to home</a>
      </div>
    </div>`;
}

function doLogin() {
  if (!Store.read().seeded) window.MockData.seed();
  const u = Store.read().users.C001;
  Auth.set({ userId: u.id, role: u.role, name: u.name });
  boot();
}

function doLogout() { Auth.logout(); }

/* ── Data helpers ────────────────────────────────────────────────────── */
function getMyId() { return Auth.get().userId; }

function getMyBookings() {
  return Object.values(state.bookings || {})
    .filter(b => b.customerId === getMyId())
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
}

function getActiveBookings() {
  return getMyBookings().filter(b => !['COMPLETED', 'CANCELLED'].includes(b.status));
}

function getCompletedBookings() {
  return getMyBookings().filter(b => b.status === 'COMPLETED');
}

function getMyPayments() {
  const ids = new Set(getMyBookings().map(b => b.id));
  return Object.values(state.payments || {})
    .filter(p => ids.has(p.bookingId))
    .sort((a, b) => new Date(b.recordedAt) - new Date(a.recordedAt));
}

function getMySupportRequests() {
  return Object.values(state.supportRequests || {})
    .filter(r => r.customerId === getMyId())
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
}

function getEligibleAgencies(categoryId, areaId) {
  return Object.values(state.agencies || {}).filter(a =>
    a.status === 'APPROVED' &&
    a.psara?.status === 'APPROVED' &&
    new Date(a.psara?.validTo) > new Date() &&
    (a.categories || []).includes(categoryId) &&
    (a.areas || []).includes(areaId)
  );
}

function isFavoriteAgency(agencyId) {
  const favs = state.favorites?.[getMyId()] || [];
  return favs.includes(agencyId);
}

function toggleFavoriteAgency(agencyId, e) {
  if (e) e.stopPropagation();
  Store.update(s => {
    s.favorites = s.favorites || {};
    s.favorites[getMyId()] = s.favorites[getMyId()] || [];
    const arr = s.favorites[getMyId()];
    const idx = arr.indexOf(agencyId);
    if (idx >= 0) arr.splice(idx, 1);
    else arr.push(agencyId);
  });
  UI.toast(isFavoriteAgency(agencyId) ? 'Saved to favorites' : 'Removed from favorites', 'success');
  render(true);
}

function calculatePrice(baseHourly, durationHrs, guardsRequired) {
  const subtotal = baseHourly * durationHrs * guardsRequired;
  const platformFee = Math.round(subtotal * ((state.settings?.platformFeePercent ?? 10) / 100));
  const tax = Math.round((subtotal + platformFee) * ((state.settings?.gstPercent ?? 18) / 100));
  return {
    baseRate: baseHourly, hours: durationHrs, guards: guardsRequired,
    subtotal, platformFee, tax, total: subtotal + platformFee + tax,
  };
}

/* ── Notifications ───────────────────────────────────────────────────── */
function getNotifications() {
  const notifs = [];
  getActiveBookings().forEach(b => {
    if (b.status === 'GUARD_ASSIGNED') {
      notifs.push({ type: 'info', text: `${b.ref}: Guard assigned — awaiting acknowledgment`, link: `#/booking/${b.id}` });
    } else if (['CONFIRMED', 'EN_ROUTE', 'ARRIVED', 'ON_DUTY'].includes(b.status)) {
      notifs.push({ type: 'info', text: `${b.ref}: ${b.status.replace(/_/g, ' ').toLowerCase()}`, link: `#/tracking/${b.id}` });
    } else if (b.status === 'REPLACEMENT_IN_PROGRESS') {
      notifs.push({ type: 'warning', text: `${b.ref}: Guard replacement in progress`, link: `#/booking/${b.id}` });
    }
  });
  getCompletedBookings().forEach(b => {
    if (b.paymentStatus === 'PAID') {
      notifs.push({ type: 'success', text: `${b.ref}: Completed & paid`, link: `#/bookings` });
    } else if (b.paymentStatus === 'UNPAID') {
      notifs.push({ type: 'warning', text: `${b.ref}: Payment pending`, link: `#/bookings` });
    }
  });
  return notifs;
}

/* ── Search ──────────────────────────────────────────────────────────── */
function handleSearch(value) {
  searchTerm = value;
  if (!value.trim()) {
    searchResults = null;
    updateSearchDropdown();
    return;
  }
  const q = value.toLowerCase();
  const results = [];

  getMyBookings().forEach(b => {
    if (b.ref?.toLowerCase().includes(q) ||
        b.categoryName?.toLowerCase().includes(q) ||
        b.address?.toLowerCase().includes(q)) {
      results.push({
        type: 'Booking', title: b.ref,
        sub: `${b.categoryName} · ${b.status.replace(/_/g, ' ')}`,
        link: `#/booking/${b.id}`,
      });
    }
  });

  Object.values(state.agencies || {}).filter(a => a.status === 'APPROVED').forEach(a => {
    if (a.brandName?.toLowerCase().includes(q)) {
      results.push({
        type: 'Agency', title: a.brandName,
        sub: `₹${a.pricing?.baseHourly || 500}/hr`,
        link: '#/new',
      });
    }
  });

  getMySupportRequests().forEach(r => {
    if (r.subject?.toLowerCase().includes(q)) {
      results.push({ type: 'Support', title: r.subject, sub: r.status, link: '#/support' });
    }
  });

  searchResults = results.slice(0, 8);
  updateSearchDropdown();
}

function updateSearchDropdown() {
  const slot = document.getElementById('search-results-slot');
  if (!slot) return;
  slot.innerHTML = searchResults ? renderSearchResults() : '';
}

function clearSearchDropdown() {
  searchResults = null;
  searchTerm = '';
  const slot = document.getElementById('search-results-slot');
  if (slot) slot.innerHTML = '';
  const input = document.getElementById('global-search');
  if (input) input.value = '';
}

function renderSearchResults() {
  if (!searchResults || !searchResults.length) {
    return `<div class="search-results"><div class="table-empty">No results for "${escapeHtml(searchTerm)}"</div></div>`;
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
  clearSearchDropdown();
  location.hash = link;
}

/* ── Utilities ───────────────────────────────────────────────────────── */
function escapeHtml(s) {
  return String(s || '').replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}
function escapeAttr(s) { return escapeHtml(s); }

function initials(name) {
  return (name || '?').split(' ').map(p => p[0]).join('').slice(0, 2).toUpperCase();
}

function exportCSV(rows, filename) {
  if (!rows.length) return UI.toast('Nothing to export', 'warning');
  const headers = Object.keys(rows[0]);
  const csv = [
    headers.join(','),
    ...rows.map(r => headers.map(h => {
      const v = r[h] == null ? '' : String(r[h]);
      return /[,"\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
    }).join(',')),
  ].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename; a.click();
  URL.revokeObjectURL(url);
  UI.toast(`Exported ${rows.length} rows`, 'success');
}

/* ── Distance + dynamic area helpers ─────────────────────────────────── */
function haversineKm(lat1, lng1, lat2, lng2) {
  const R = 6371;
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLng = (lng2 - lng1) * Math.PI / 180;
  const a = Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
    Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function getAreaCenter(area) {
  if (!area) return null;
  if (AREA_CENTERS[area.id]) return AREA_CENTERS[area.id];
  if (area.center && area.center.lat != null) return area.center;
  return null;
}

function findNearestExistingArea(lat, lng) {
  const areas = state.areas || [];
  let best = null;
  let bestDist = Infinity;
  for (const area of areas) {
    const center = getAreaCenter(area);
    if (!center) continue;
    const d = haversineKm(lat, lng, center.lat, center.lng);
    if (d < bestDist) {
      bestDist = d;
      best = { areaId: area.id, distanceKm: d };
    }
  }
  return best;
}

/* Creates/selects a dynamic service area from reverse-geocoded city/state
   when the customer is outside the seeded Karnataka pilot areas. */
function ensureDynamicAreaFromGeo(geo, lat, lng) {
  const g = geo || {};
  const city = g.city || g.town || g.village || g.municipality || g.county || g.state_district || g.state || 'Detected Area';
  const stateName = g.state || '';
  const postcode = g.postcode || '';
  const displayName = stateName && stateName.toLowerCase() !== city.toLowerCase()
    ? `${city}, ${stateName}`
    : city;

  // 1. If near an existing seeded area (<45 km), keep it
  const nearest = findNearestExistingArea(lat, lng);
  if (nearest && nearest.distanceKm <= 45) {
    wizard.areaId = nearest.areaId;
    wizard.selectedAgencyId = null;
    return nearest.areaId;
  }

  // 2. Otherwise find/create dynamic area for detected city/state
  const slug = ('dyn_' + city + '_' + (stateName || '')).toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 40);
  const candidateId = 'area_' + slug;

  let existing = (state.areas || []).find(a =>
    a.id === candidateId || (a.name || '').toLowerCase() === displayName.toLowerCase()
  );
  const finalId = existing ? existing.id : candidateId;

  Store.update(s => {
    s.areas = s.areas || [];
    if (!s.areas.some(a => a.id === finalId)) {
      s.areas.push({
        id: finalId,
        name: displayName,
        pincodes: postcode ? [postcode] : [],
        dynamic: true,
        center: { lat, lng },
      });
    }
    // Demo-only: allow approved agencies to cover the dynamically detected area
    // so the user can complete the booking flow from anywhere in India.
    Object.values(s.agencies || {}).forEach(ag => {
      if (ag.status === 'APPROVED' || ag.psara?.status === 'APPROVED') {
        ag.areas = ag.areas || [];
        if (!ag.areas.includes(finalId)) ag.areas.push(finalId);
      }
    });
  });

  AREA_CENTERS[finalId] = { lat, lng };
  state = Store.read();
  wizard.areaId = finalId;
  wizard.selectedAgencyId = null;
  return finalId;
}

/* ── Sidebar ─────────────────────────────────────────────────────────── */
function toggleSidebar() { sidebarOpen = !sidebarOpen; render(true); }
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
  const activeCount = getActiveBookings().length;
  const pendingPay = getCompletedBookings().filter(b => b.paymentStatus !== 'PAID').length;
  const openSupport = getMySupportRequests().filter(r => r.status !== 'CLOSED' && r.status !== 'RESOLVED').length;

  return `
    <aside class="admin-sidebar ${sidebarOpen ? 'open' : ''}">
      <div class="sidebar-brand">
        <div class="sidebar-brand-logo">B</div>
        <span>BookMyGuard</span>
      </div>

      <div class="sidebar-section">Booking</div>
      <nav class="sidebar-nav">
        ${navItem('dashboard', '🏠', 'Home')}
        ${navItem('new', '✨', 'New Booking')}
        ${navItem('bookings', '📋', 'My Bookings', activeCount)}
      </nav>

      <div class="sidebar-section">Account</div>
      <nav class="sidebar-nav">
        ${navItem('payments', '💳', 'Payments', pendingPay)}
        ${navItem('support', '💬', 'Support', openSupport)}
        ${navItem('profile', '👤', 'Profile')}
      </nav>

      <div style="margin-top: 24px; padding: 12px; border-radius: 10px; background: var(--bg); font-size: 11px; color: var(--muted); line-height: 1.5;">
        <strong style="color: var(--text); display: block; margin-bottom: 4px;">🛡️ Customer demo</strong>
        Book security, track live location, view receipts.
      </div>
    </aside>`;
}

/* ── Top bar ─────────────────────────────────────────────────────────── */
function renderTopbar() {
  const notifs = getNotifications();
  const theme = localStorage.getItem('bmg_admin_theme') || 'light';
  const user = state.users[getMyId()] || { name: Auth.get().name };

  return `
    <header class="admin-topbar">
      <button class="sidebar-toggle" onclick="toggleSidebar()">☰</button>

      <div class="admin-search">
        <span class="admin-search-icon">🔍</span>
        <input
          class="admin-search-input"
          id="global-search"
          type="text"
          placeholder="Search bookings, agencies, support…"
          value="${escapeAttr(searchTerm)}"
          oninput="handleSearch(this.value)"
        >
        <span class="admin-search-kbd">Ctrl K</span>
        <div id="search-results-slot">${searchResults ? renderSearchResults() : ''}</div>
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
          <span class="admin-user-avatar">${initials(user.name)}</span>
          <span class="admin-user-name">${escapeHtml(user.name)}</span>
        </button>
      </div>
    </header>`;
}

function toggleNotif() { notifOpen = !notifOpen; userMenuOpen = false; render(true); }
function toggleUserMenu() { userMenuOpen = !userMenuOpen; notifOpen = false; render(true); }
function closeAllDropdowns() { userMenuOpen = false; notifOpen = false; render(true); }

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
            <span class="notif-dot ${n.type === 'warning' ? 'warning' : n.type === 'danger' ? 'danger' : 'info'}"></span>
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
}

function renderUserDropdown() {
  return `
    <div class="user-dropdown">
      <button class="user-dropdown-item" onclick="location.hash='#/profile'; closeAllDropdowns();">
        👤 Profile
      </button>
      <button class="user-dropdown-item" onclick="location.hash='#/support'; closeAllDropdowns();">
        💬 Support
      </button>
      <div class="user-dropdown-divider"></div>
      <button class="user-dropdown-item danger" onclick="doLogout()">
        🚪 Logout
      </button>
    </div>`;
}

/* ── Main render ─────────────────────────────────────────────────────── */
function render(force = false) {
  if (!state) return;

  if (!force) {
    const active = document.activeElement;
    if (active && ['INPUT', 'TEXTAREA', 'SELECT'].includes(active.tagName) && active.id !== 'global-search') {
      return;
    }
  }

  const root = document.getElementById('app');
  if (!root) return;

  wizardMap = null;
  wizardMarker = null;

  const parts = (location.hash.slice(1) || '/dashboard').split('/').filter(Boolean);
  const routeName = parts[0] || 'dashboard';
  const paramId = parts[1] || null;

  root.innerHTML = `
    <div class="sidebar-backdrop ${sidebarOpen ? 'open' : ''}" onclick="toggleSidebar()"></div>
    <div class="admin-shell">
      ${renderSidebar()}
      <div class="admin-main">
        ${renderTopbar()}
        <main class="admin-content">
          ${renderPage(routeName, paramId)}
        </main>
      </div>
    </div>
    ${notifOpen ? renderNotifDropdown() : ''}
    ${userMenuOpen ? renderUserDropdown() : ''}
  `;

  postRender(routeName, paramId);
}

function renderPage(route, paramId) {
  switch (route) {
    case 'dashboard': return renderDashboardPage();
    case 'new':       return renderNewBookingWizard();
    case 'bookings':  return renderBookingsPage();
    case 'booking':   return renderBookingDetailPage(paramId);
    case 'tracking':  return renderTrackingPage(paramId);
    case 'payments':  return renderPaymentsPage();
    case 'support':   return renderSupportPage();
    case 'profile':   return renderProfilePage();
    default:          return renderDashboardPage();
  }
}

function postRender(route, paramId) {
  if (route === 'tracking' && paramId) {
    setTimeout(() => initTrackingMap(paramId), 60);
  }
  if (route === 'new') {
    setTimeout(() => {
      initWizardMap();
      updateWizardButtonState();
    }, 50);
  }
}

/* ── Dashboard ───────────────────────────────────────────────────────── */
function renderDashboardPage() {
  const myBookings = getMyBookings();
  const active = getActiveBookings();
  const completed = getCompletedBookings();
  const totalSpent = myBookings
    .filter(b => b.paymentStatus === 'PAID')
    .reduce((s, b) => s + (b.price?.total || 0), 0);
  const reviewedCount = completed.filter(b => b.rating).length;

  const liveBooking = active.find(b => ['CONFIRMED', 'EN_ROUTE', 'ARRIVED', 'ON_DUTY'].includes(b.status));

  return `
    <div class="section-header">
      <div>
        <div class="section-title">Welcome back, ${escapeHtml(state.users[getMyId()]?.name?.split(' ')[0] || 'there')} 👋</div>
        <div class="section-subtitle">Book trusted security services near you</div>
      </div>
      <button class="btn btn-primary btn-sm" onclick="startNewBooking()">+ New Booking</button>
    </div>

    ${liveBooking ? `
      <div class="active-live-banner" onclick="location.hash='#/tracking/${liveBooking.id}'">
        <span class="active-live-pulse"></span>
        <div style="flex: 1;">
          <div style="font-weight: 700; font-size: 14px;">
            ${escapeHtml(liveBooking.ref)} — ${liveBooking.status.replace(/_/g, ' ')}
          </div>
          <div style="font-size: 12px; color: var(--muted);">
            ${escapeHtml(liveBooking.assignedGuardName || 'Guard being assigned')} · ${escapeHtml(liveBooking.categoryName)} · ${UI.fmtDateTime(liveBooking.scheduledStart)}
          </div>
        </div>
        <span style="font-size: 12px; font-weight: 700; color: var(--primary);">Track live →</span>
      </div>` : ''}

    <div class="kpi-grid">
      <div class="kpi-card">
        <div class="kpi-label">Total Bookings</div>
        <div class="kpi-value">${myBookings.length}</div>
        <span class="kpi-trend flat">${completed.length} completed</span>
      </div>
      <div class="kpi-card kpi-success">
        <div class="kpi-label">Active Now</div>
        <div class="kpi-value">${active.length}</div>
        <span class="kpi-trend ${active.length ? 'up' : 'flat'}">${active.length ? 'In progress' : 'None active'}</span>
      </div>
      <div class="kpi-card kpi-warning">
        <div class="kpi-label">Total Spent</div>
        <div class="kpi-value">${UI.fmtINR(totalSpent)}</div>
        <span class="kpi-trend flat">paid bookings</span>
      </div>
      <div class="kpi-card kpi-purple">
        <div class="kpi-label">Reviews Given</div>
        <div class="kpi-value">${reviewedCount}</div>
        <span class="kpi-trend flat">of ${completed.length} jobs</span>
      </div>
    </div>

    <div class="section-header" style="margin-bottom: 12px;">
      <div>
        <div class="section-title" style="font-size: 17px;">Book a Service</div>
      </div>
    </div>

    <div class="cat-grid">
      ${(state.categories || []).map(c => `
        <div class="cat-card" onclick="startNewBooking('${c.id}')">
          <div class="cat-icon">${c.icon}</div>
          <div class="cat-name">${escapeHtml(c.name)}</div>
          <div class="cat-desc">${CATEGORY_DESCS[c.id] || 'On-demand security'}</div>
        </div>`).join('')}
    </div>

    <div class="charts-row">
      ${renderSpendChart()}
      ${renderStatusChart()}
    </div>

    <div class="chart-card">
      <div class="chart-card-title">Recent Activity</div>
      <div class="chart-card-subtitle">Your latest bookings and updates</div>
      ${renderActivityFeed()}
    </div>`;
}

function renderSpendChart() {
  const bookings = getMyBookings().filter(b => b.paymentStatus === 'PAID');
  const byCategory = {};
  (state.categories || []).forEach(c => { byCategory[c.name] = 0; });
  bookings.forEach(b => {
    byCategory[b.categoryName] = (byCategory[b.categoryName] || 0) + (b.price?.total || 0);
  });

  const entries = Object.entries(byCategory).filter(([, v]) => v > 0);
  const max = Math.max(...entries.map(([, v]) => v), 1);

  if (!entries.length) {
    return `
      <div class="chart-card">
        <div class="chart-card-title">Spend by Category</div>
        <div class="chart-card-subtitle">No paid bookings yet</div>
        <div class="table-empty" style="padding: 30px 10px;">Your spend will appear after you complete a booking and payment is recorded.</div>
      </div>`;
  }

  const W = 480, H = 190, pad = 30;
  const barH = Math.min(26, (H - 60) / entries.length - 10);

  const bars = entries.map(([name, val], i) => {
    const w = (val / max) * (W - pad - 140);
    const y = pad + i * (barH + 14);
    return `
      <text x="${pad}" y="${y + barH / 2 + 4}" font-size="11" fill="currentColor" opacity="0.75">${name}</text>
      <rect x="130" y="${y}" width="${w}" height="${barH}" rx="6" fill="url(#spendGrad)"/>
      <text x="${140 + w}" y="${y + barH / 2 + 4}" font-size="11" font-weight="700" fill="currentColor">₹${(val / 1000).toFixed(1)}k</text>
    `;
  }).join('');

  return `
    <div class="chart-card">
      <div class="chart-card-title">Spend by Category</div>
      <div class="chart-card-subtitle">Total paid across services</div>
      <svg viewBox="0 0 ${W} ${H}" style="width: 100%; height: 210px;">
        <defs>
          <linearGradient id="spendGrad" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stop-color="#3156d9"/>
            <stop offset="100%" stop-color="#6845d9"/>
          </linearGradient>
        </defs>
        ${bars}
      </svg>
    </div>`;
}

function renderStatusChart() {
  const bookings = getMyBookings();
  const statuses = {
    'Completed': bookings.filter(b => b.status === 'COMPLETED').length,
    'Active': bookings.filter(b => ['CONFIRMED', 'EN_ROUTE', 'ARRIVED', 'ON_DUTY'].includes(b.status)).length,
    'Pending': bookings.filter(b => ['REQUEST_RECEIVED', 'AWAITING_AGENCY', 'GUARD_ASSIGNED'].includes(b.status)).length,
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
      <div class="chart-card-title">My Booking Status</div>
      <div class="chart-card-subtitle">Across all your bookings</div>
      <div style="display: flex; align-items: center; gap: 20px;">
        <svg viewBox="0 0 180 180" style="width: 150px; height: 150px; flex-shrink: 0;">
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
  getMySupportRequests().slice(0, 5).forEach(r => {
    entries.push({ icon: '💬', color: 'yellow', title: `Support: ${r.subject}`, at: r.createdAt });
  });

  entries.sort((a, b) => new Date(b.at) - new Date(a.at));
  const top = entries.slice(0, 8);

  if (!top.length) return '<div class="table-empty">No activity yet. Book your first service above!</div>';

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

/* ── New Booking Wizard ──────────────────────────────────────────────── */
function resetWizard() {
  wizard = {
    step: 1,
    categoryId: null,
    areaId: null,
    address: '',
    lat: null,
    lng: null,
    locationAccuracy: null,
    locationSource: null,
    locationPickedAt: null,
    scheduledStart: '',
    durationHrs: 8,
    guardsRequired: 2,
    requirements: '',
    selectedAgencyId: null,
  };
}

function startNewBooking(prefillCatId) {
  resetWizard();
  wizard.categoryId = prefillCatId || null;
  if (location.hash === '#/new') {
    render(true);
  } else {
    location.hash = '#/new';
  }
}

function renderNewBookingWizard() {
  return `
    <div class="section-header">
      <div>
        <div class="section-title">New Booking</div>
        <div class="section-subtitle">3 quick steps to book security</div>
      </div>
      <button class="btn btn-secondary btn-sm" onclick="location.hash='#/dashboard'">← Cancel</button>
    </div>

    <div class="wizard-steps">
      <div class="wizard-step ${wizard.step === 1 ? 'active' : wizard.step > 1 ? 'done' : ''}">
        <span class="wizard-step-num">${wizard.step > 1 ? '✓' : '1'}</span>
        <span>Service &amp; Location</span>
      </div>
      <div class="wizard-divider"></div>
      <div class="wizard-step ${wizard.step === 2 ? 'active' : wizard.step > 2 ? 'done' : ''}">
        <span class="wizard-step-num">${wizard.step > 2 ? '✓' : '2'}</span>
        <span>Schedule &amp; Guards</span>
      </div>
      <div class="wizard-divider"></div>
      <div class="wizard-step ${wizard.step === 3 ? 'active' : ''}">
        <span class="wizard-step-num">3</span>
        <span>Choose Agency</span>
      </div>
    </div>

    ${wizard.step === 1 ? renderWizardStep1() : ''}
    ${wizard.step === 2 ? renderWizardStep2() : ''}
    ${wizard.step === 3 ? renderWizardStep3() : ''}
  `;
}

function coordBadgeHtml() {
  if (wizard.lat == null || wizard.lng == null) {
    return `<span class="wz-coord-badge" id="wz-coord-badge">📍 Location not set — use GPS or click map</span>`;
  }
  const cls = wizard.locationSource === 'GPS' ? 'gps' : wizard.locationSource === 'MAP_PIN' ? 'pin' : '';
  const acc = wizard.locationAccuracy ? ` · ±${wizard.locationAccuracy} m` : '';
  const src = wizard.locationSource ? ` · ${wizard.locationSource.replace('_', ' ')}` : '';
  return `<span class="wz-coord-badge ${cls}" id="wz-coord-badge">📍 ${Number(wizard.lat).toFixed(5)}, ${Number(wizard.lng).toFixed(5)}${acc}${src}</span>`;
}

function renderWizardStep1() {
  const missing = getStep1Missing();
  return `
    <div class="wizard-panel">
      <div class="form-label" id="wz-cat-label">1. Service Category ${wizard.categoryId ? '✓' : '<span style="color: var(--danger); font-weight: 800;">* required</span>'}</div>
      <div class="cat-grid" id="wz-cat-grid" style="grid-template-columns: repeat(3, 1fr); gap: 10px; margin-bottom: 18px;">
        ${(state.categories || []).map(c => `
          <div class="cat-card ${wizard.categoryId === c.id ? 'selected' : ''}"
               data-cat-id="${c.id}"
               style="${wizard.categoryId === c.id ? 'border-color: var(--primary); background: var(--primary-light);' : ''}"
               onclick="setWizardField('categoryId', '${c.id}')">
            <div class="cat-icon" style="font-size: 24px;">${c.icon}</div>
            <div class="cat-name">${escapeHtml(c.name)}</div>
          </div>`).join('')}
      </div>

      <div class="form-label">2. Exact Location — Current Place</div>
      <div class="wz-loc-bar">
        <button type="button" id="wz-gps-btn" class="btn btn-primary btn-sm" onclick="useMyCurrentLocation()">
          📍 Use My Current Location
        </button>
        ${coordBadgeHtml()}
      </div>

      <div class="wz-map-wrap">
        <div id="wz-map"></div>
        <div class="wz-map-hint">Click on map or drag the pin to set exact coordinates</div>
      </div>

      <div class="form-label">3. Service Area (auto-detected from location)</div>
      <div class="area-chips" id="wz-area-chips">
        ${(state.areas || []).map(a => `
          <button type="button" class="area-chip ${wizard.areaId === a.id ? 'selected' : ''}"
                  data-area-id="${a.id}"
                  onclick="selectWizardArea('${a.id}')">
            ${escapeHtml(a.name)}
          </button>`).join('')}
      </div>

      <div class="form-group">
        <label class="form-label">4. Full Address / Landmark</label>
        <input class="form-input" id="wz-address" placeholder="House / street / landmark"
               value="${escapeAttr(wizard.address)}"
               oninput="wizard.address = this.value; updateWizardButtonState()">
      </div>

      <div style="display: flex; justify-content: space-between; align-items: center; gap: 12px; margin-top: 16px; flex-wrap: wrap;">
        <span id="wz-missing-hint" style="font-size: 12px; color: var(--danger); font-weight: 600;">
          ${missing.length ? 'Missing: ' + missing.join(', ') : ''}
        </span>
        <button type="button" id="wz-next-1" class="btn btn-primary" onclick="wizardNext()">
          Next: Schedule →
        </button>
      </div>
    </div>`;
}

function renderWizardStep2() {
  const minDate = new Date().toISOString().slice(0, 16);
  return `
    <div class="wizard-panel">
      <div class="form-row">
        <div class="form-group">
          <label class="form-label">Start Date &amp; Time</label>
          <input class="form-input" id="wz-start" type="datetime-local"
                 min="${minDate}" value="${escapeAttr(wizard.scheduledStart)}"
                 oninput="wizard.scheduledStart = this.value; updateWizardButtonState()"
                 onchange="wizard.scheduledStart = this.value; updateWizardButtonState()">
        </div>
        <div class="form-group">
          <label class="form-label">Duration (hours)</label>
          <input class="form-input" id="wz-duration" type="number" min="1" max="24"
                 value="${wizard.durationHrs}"
                 oninput="wizard.durationHrs = Number(this.value); updateWizardButtonState()">
        </div>
      </div>

      <div class="form-group">
        <label class="form-label">Number of Guards</label>
        <input class="form-input" id="wz-guards" type="number" min="1" max="10"
               value="${wizard.guardsRequired}"
               oninput="wizard.guardsRequired = Number(this.value); updateWizardButtonState()">
      </div>

      <div class="form-group">
        <label class="form-label">Requirements (optional)</label>
        <textarea class="form-textarea" placeholder="e.g. Female guard preferred, uniformed, event entry check"
                  oninput="wizard.requirements = this.value">${escapeHtml(wizard.requirements)}</textarea>
      </div>

      <div style="display: flex; justify-content: space-between; margin-top: 16px;">
        <button type="button" class="btn btn-secondary" onclick="wizardPrev()">← Back</button>
        <button type="button" id="wz-next-2" class="btn btn-primary" onclick="wizardNext()">
          Next: Choose Agency →
        </button>
      </div>
    </div>`;
}

function getStep1Missing() {
  const missing = [];
  if (!wizard.categoryId) missing.push('Service Category');
  if (!wizard.areaId) missing.push('Service Area');
  if (wizard.lat == null || wizard.lng == null) missing.push('Exact Location');
  if (!wizard.address.trim()) missing.push('Address');
  return missing;
}

function canProceedStep1() {
  return getStep1Missing().length === 0;
}

function updateWizardButtonState() {
  const hint = document.getElementById('wz-missing-hint');
  if (hint) {
    const missing = getStep1Missing();
    hint.textContent = missing.length ? 'Missing: ' + missing.join(', ') : '';
  }
  const btn1 = document.getElementById('wz-next-1');
  if (btn1) {
    // Always clickable; wizardNext validates and guides the user
    btn1.disabled = false;
  }
  const btn2 = document.getElementById('wz-next-2');
  if (btn2) {
    btn2.disabled = false;
  }
}

function renderWizardStep3() {
  const eligible = getEligibleAgencies(wizard.categoryId, wizard.areaId);
  const selectedCat = state.categories.find(c => c.id === wizard.categoryId);
  const selectedArea = state.areas.find(a => a.id === wizard.areaId);

  if (eligible.length && (!wizard.selectedAgencyId || !eligible.some(a => a.id === wizard.selectedAgencyId))) {
    wizard.selectedAgencyId = eligible[0].id;
  }

  const selectedAgency = eligible.find(a => a.id === wizard.selectedAgencyId);
  const baseRate = selectedAgency?.pricing?.baseHourly || 500;
  const price = calculatePrice(baseRate, wizard.durationHrs || 8, wizard.guardsRequired || 2);

  return `
    <div class="wizard-panel">
      ${eligible.length ? `
        <div class="form-label">Eligible Agencies (${eligible.length})</div>
        <div class="agency-select-grid" style="margin-bottom: 18px;">
          ${eligible.map(a => {
            const sampleGuards = Object.values(state.guards || {})
              .filter(g => g.agencyId === a.id && g.status === 'ACTIVE' && g.verificationStatus === 'VERIFIED')
              .slice(0, 2);

            return `
              <div class="agency-select-card ${wizard.selectedAgencyId === a.id ? 'selected' : ''}"
                   onclick="setWizardField('selectedAgencyId', '${a.id}')">
                <button type="button" class="agency-fav-btn" onclick="toggleFavoriteAgency('${a.id}', event)" title="Save">
                  ${isFavoriteAgency(a.id) ? '❤️' : '🤍'}
                </button>
                <div style="font-weight: 700; font-size: 14px; margin-bottom: 4px; padding-right: 30px;">
                  ${escapeHtml(a.brandName)}
                </div>
                <div style="font-size: 12px; color: var(--muted); margin-bottom: 8px;">
                  ${UI.statusBadge(a.psara?.status || 'PENDING')}
                  <span style="margin-left: 6px;">₹${a.pricing?.baseHourly || 500}/hr</span>
                </div>
                <div style="font-size: 11.5px; color: var(--muted);">
                  ⭐ ${a.rating || '—'} · ${a.jobsCompleted || 0} jobs
                </div>
                <div class="agency-sample-guards">
                  ${sampleGuards.length ? sampleGuards.map(g => `
                    <div>👮 <strong>${escapeHtml(g.name)}</strong> — ${g.experienceYears}y · ${(g.languages || []).slice(0, 2).join(', ')} <span class="badge badge-green" style="font-size: 9px;">Verified</span></div>
                  `).join('') : '<div>No verified guards listed yet</div>'}
                </div>
              </div>`;
          }).join('')}
        </div>
      ` : `
        <div class="alert-banner" style="background: var(--danger-light); border-color: rgba(239, 68, 68, 0.35); color: #991b1b; margin-bottom: 16px;">
          <span class="alert-banner-icon">⚠️</span>
          <span>No eligible agencies found for <strong>${escapeHtml(selectedCat?.name)}</strong> in <strong>${escapeHtml(selectedArea?.name)}</strong>. Try a different category or area.</span>
        </div>`}

      <div class="form-label">Booking Summary</div>
      <div style="font-size: 13px; line-height: 1.9; margin-bottom: 8px;">
        <div><strong>Service:</strong> ${escapeHtml(selectedCat?.name || '—')}</div>
        <div><strong>Area:</strong> ${escapeHtml(selectedArea?.name || '—')}</div>
        <div><strong>Address:</strong> ${escapeHtml(wizard.address || '—')}</div>
        <div><strong>Exact coordinates:</strong> ${wizard.lat != null ? `${Number(wizard.lat).toFixed(5)}, ${Number(wizard.lng).toFixed(5)} (${escapeHtml((wizard.locationSource || 'PICKED').replace('_', ' '))})` : '—'}</div>
        <div><strong>When:</strong> ${wizard.scheduledStart ? UI.fmtDateTime(wizard.scheduledStart) : '—'}</div>
        <div><strong>Duration:</strong> ${wizard.durationHrs || 8}h × ${wizard.guardsRequired || 2} guard(s)</div>
      </div>

      <div class="price-box">
        <div class="price-line"><span>Agency rate (₹${baseRate} × ${wizard.durationHrs || 8}h × ${wizard.guardsRequired || 2})</span><span>${UI.fmtINR(price.subtotal)}</span></div>
        <div class="price-line"><span>Platform fee (${state.settings?.platformFeePercent ?? 10}%)</span><span>${UI.fmtINR(price.platformFee)}</span></div>
        <div class="price-line"><span>GST (${state.settings?.gstPercent ?? 18}%)</span><span>${UI.fmtINR(price.tax)}</span></div>
        <div class="price-line total"><span>Total payable</span><span>${UI.fmtINR(price.total)}</span></div>
      </div>

      <div class="terms-box">
        <strong>Cancellation &amp; Refund terms:</strong><br>
        ${escapeHtml(state.settings?.cancellationRules || 'Free cancellation up to 24h before start. 50% charge within 24h.')}<br>
        ${escapeHtml(state.settings?.refundRules || 'Full refund if agency cancels. Pro-rated refund for partial service.')}
      </div>

      <div style="display: flex; justify-content: space-between; margin-top: 18px;">
        <button type="button" class="btn btn-secondary" onclick="wizardPrev()">← Back</button>
        <button type="button" class="btn btn-primary" onclick="confirmBooking()" ${!eligible.length ? 'disabled' : ''}>
          Confirm Booking · ${UI.fmtINR(price.total)}
        </button>
      </div>
    </div>`;
}

/* ── Wizard Step 1 surgical UI updates + map ─────────────────────────── */
function updateCategorySelectionUI() {
  document.querySelectorAll('#wz-cat-grid .cat-card').forEach(el => {
    const isSel = el.dataset.catId === wizard.categoryId;
    el.classList.toggle('selected', isSel);
    if (isSel) {
      el.style.borderColor = 'var(--primary)';
      el.style.background = 'var(--primary-light)';
    } else {
      el.style.borderColor = '';
      el.style.background = '';
    }
  });
  const label = document.getElementById('wz-cat-label');
  if (label) {
    label.innerHTML = `1. Service Category ${wizard.categoryId ? '✓' : '<span style="color: var(--danger); font-weight: 800;">* required</span>'}`;
  }
}

function renderAreaChipsIntoDom() {
  const container = document.getElementById('wz-area-chips');
  if (!container) return;
  container.innerHTML = (state.areas || []).map(a => `
    <button type="button" class="area-chip ${wizard.areaId === a.id ? 'selected' : ''}"
            data-area-id="${a.id}"
            onclick="selectWizardArea('${a.id}')">
      ${escapeHtml(a.name)}${a.dynamic ? ' 📍' : ''}
    </button>`).join('');
}

function updateAreaChipsUI() {
  renderAreaChipsIntoDom();
}

function updateCoordBadgeUI() {
  const old = document.getElementById('wz-coord-badge');
  if (!old) return;
  const tmp = document.createElement('div');
  tmp.innerHTML = coordBadgeHtml();
  if (tmp.firstElementChild) old.replaceWith(tmp.firstElementChild);
}

function selectWizardArea(areaId) {
  wizard.areaId = areaId;
  wizard.selectedAgencyId = null;

  if (wizard.lat == null || wizard.lng == null || wizard.locationSource === 'AREA_CENTER') {
    const area = (state.areas || []).find(a => a.id === areaId);
    const center = getAreaCenter(area);
    if (center) {
      wizard.lat = center.lat;
      wizard.lng = center.lng;
      wizard.locationAccuracy = null;
      wizard.locationSource = 'AREA_CENTER';
      wizard.locationPickedAt = new Date().toISOString();
      syncWizardMapToCoords(true);
    }
  }

  updateAreaChipsUI();
  updateCoordBadgeUI();
  updateWizardButtonState();
}

function setWizardField(field, value) {
  wizard[field] = value;
  if (field === 'categoryId') {
    wizard.selectedAgencyId = null;
    updateCategorySelectionUI();
    updateWizardButtonState();
  } else if (field === 'areaId') {
    selectWizardArea(value);
  } else if (field === 'selectedAgencyId') {
    render(true);
  }
}

function initWizardMap() {
  const el = document.getElementById('wz-map');
  if (!el || typeof L === 'undefined') return;

  if (wizardMap && el._leaflet_id && document.body.contains(el)) {
    syncWizardMapToCoords(false);
    return;
  }

  let lat = wizard.lat;
  let lng = wizard.lng;
  if (lat == null || lng == null) {
    const area = (state.areas || []).find(a => a.id === wizard.areaId);
    const fallback = getAreaCenter(area) || AREA_CENTERS.area_blr_c;
    lat = fallback.lat;
    lng = fallback.lng;
  }

  wizardMap = L.map('wz-map', { zoomControl: true }).setView([lat, lng], 13);
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    attribution: '© OpenStreetMap contributors',
    maxZoom: 19,
  }).addTo(wizardMap);

  wizardMarker = L.marker([lat, lng], { draggable: true }).addTo(wizardMap);

  wizardMap.on('click', e => {
    setWizardCoords(e.latlng.lat, e.latlng.lng, 'MAP_PIN', true);
  });

  wizardMarker.on('dragend', e => {
    const p = e.target.getLatLng();
    setWizardCoords(p.lat, p.lng, 'MAP_PIN', true);
  });
}

function syncWizardMapToCoords(pan = false) {
  if (!wizardMap || !wizardMarker || wizard.lat == null || wizard.lng == null) return;
  const latlng = [wizard.lat, wizard.lng];
  wizardMarker.setLatLng(latlng);
  if (pan) wizardMap.panTo(latlng);
}

function setWizardCoords(lat, lng, source, triggerReverseGeocode = true) {
  lat = Number(lat);
  lng = Number(lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;

  wizard.lat = lat;
  wizard.lng = lng;
  wizard.locationSource = source;
  wizard.locationPickedAt = new Date().toISOString();

  if (source !== 'GPS') {
    wizard.locationAccuracy = null;
  }

  // Immediately pick nearest existing seeded area (will be refined by reverse geocode)
  const nearest = findNearestExistingArea(lat, lng);
  if (nearest && nearest.distanceKm <= 45) {
    wizard.areaId = nearest.areaId;
    wizard.selectedAgencyId = null;
  } else if (nearest) {
    // Temporarily select nearest; reverse geocode will replace with dynamic area if outside Karnataka
    wizard.areaId = nearest.areaId;
  }

  syncWizardMapToCoords(true);
  updateAreaChipsUI();
  updateCoordBadgeUI();

  if (triggerReverseGeocode) {
    reverseGeocode(lat, lng, { force: source === 'GPS' });
  }

  updateWizardButtonState();
}

function useMyCurrentLocation() {
  const btn = document.getElementById('wz-gps-btn');
  if (!navigator.geolocation) {
    UI.toast('Geolocation is not supported by this browser', 'error');
    return;
  }

  if (btn) {
    btn.disabled = true;
    btn.textContent = '⏳ Detecting your location…';
  }

  navigator.geolocation.getCurrentPosition(
    (pos) => {
      if (btn) {
        btn.disabled = false;
        btn.textContent = '📍 Use My Current Location';
      }
      const lat = pos.coords.latitude;
      const lng = pos.coords.longitude;
      wizard.locationAccuracy = pos.coords.accuracy ? Math.round(pos.coords.accuracy) : null;
      setWizardCoords(lat, lng, 'GPS', true);
      UI.toast('Exact location captured', 'success');
    },
    (err) => {
      if (btn) {
        btn.disabled = false;
        btn.textContent = '📍 Use My Current Location';
      }
      let msg = 'Could not get current location.';
      if (err.code === 1) msg = 'Location permission denied. Allow location or pick on map.';
      else if (err.code === 2) msg = 'Location unavailable. Pick on map instead.';
      else if (err.code === 3) msg = 'Location request timed out. Pick on map instead.';
      UI.toast(msg, 'error');
    },
    { enableHighAccuracy: true, timeout: 12000, maximumAge: 30000 }
  );
}

function reverseGeocode(lat, lng, opts = {}) {
  clearTimeout(geocodeTimer);
  geocodeTimer = setTimeout(async () => {
    try {
      if (geocodeAbort) geocodeAbort.abort();
      geocodeAbort = new AbortController();

      const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lng)}&zoom=18&addressdetails=1`;
      const res = await fetch(url, {
        signal: geocodeAbort.signal,
        headers: { 'Accept': 'application/json' },
      });
      if (!res.ok) throw new Error('geocode failed');
      const data = await res.json();

      // Always update area based on detected city/state
      if (data && data.address) {
        const prevArea = wizard.areaId;
        const newArea = ensureDynamicAreaFromGeo(data.address, lat, lng);
        if (newArea !== prevArea) {
          const areaObj = (state.areas || []).find(a => a.id === newArea);
          if (areaObj) {
            UI.toast(`Service area set to ${areaObj.name}`, 'success');
          }
        }
        updateAreaChipsUI();
        syncWizardMapToCoords(false);
      }

      if (data && data.display_name) {
        const addrInput = document.getElementById('wz-address');
        const shouldFill = opts.force || !wizard.address || wizard.address.startsWith('Lat ');
        if (shouldFill) {
          wizard.address = data.display_name;
          if (addrInput) addrInput.value = wizard.address;
        }
      } else if (!wizard.address) {
        const fallbackAddr = `Lat ${lat.toFixed(5)}, Lng ${lng.toFixed(5)}`;
        wizard.address = fallbackAddr;
        const addrInput = document.getElementById('wz-address');
        if (addrInput) addrInput.value = fallbackAddr;
      }
      updateWizardButtonState();
    } catch (e) {
      if (!wizard.address && opts.force) {
        const fallbackAddr = `Lat ${lat.toFixed(5)}, Lng ${lng.toFixed(5)}`;
        wizard.address = fallbackAddr;
        const addrInput = document.getElementById('wz-address');
        if (addrInput) addrInput.value = fallbackAddr;
        updateWizardButtonState();
      }
    }
  }, opts.debounce || 350);
}

function wizardNext() {
  if (wizard.step === 1) {
    const missing = getStep1Missing();
    if (missing.length) {
      UI.toast(`Please complete: ${missing.join(', ')}`, 'error');
      // Scroll/highlight the first missing field
      if (!wizard.categoryId) {
        const el = document.getElementById('wz-cat-grid');
        if (el) {
          el.scrollIntoView({ behavior: 'smooth', block: 'center' });
          el.animate([
            { boxShadow: '0 0 0 0 rgba(49,86,217,0.45)' },
            { boxShadow: '0 0 0 6px rgba(49,86,217,0.15)' },
            { boxShadow: '0 0 0 0 rgba(49,86,217,0)' }
          ], { duration: 900 });
        }
      } else if (!wizard.areaId) {
        const el = document.getElementById('wz-area-chips');
        if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      } else if (wizard.lat == null) {
        const el = document.getElementById('wz-gps-btn');
        if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      } else if (!wizard.address.trim()) {
        const el = document.getElementById('wz-address');
        if (el) { el.scrollIntoView({ behavior: 'smooth', block: 'center' }); el.focus(); }
      }
      return;
    }
    wizard.step = 2;
  } else if (wizard.step === 2) {
    if (!wizard.scheduledStart) return UI.toast('Choose start date & time', 'error');
    if (!Number(wizard.durationHrs) || Number(wizard.durationHrs) < 1) {
      return UI.toast('Duration must be at least 1 hour', 'error');
    }
    if (!Number(wizard.guardsRequired) || Number(wizard.guardsRequired) < 1) {
      return UI.toast('At least 1 guard required', 'error');
    }
    wizard.step = 3;
  }
  render(true);
}

function wizardPrev() {
  if (wizard.step > 1) wizard.step--;
  render(true);
}

function confirmBooking() {
  const eligible = getEligibleAgencies(wizard.categoryId, wizard.areaId);
  const selectedCat = state.categories.find(c => c.id === wizard.categoryId);
  const selectedArea = state.areas.find(a => a.id === wizard.areaId);
  const agency = eligible.find(a => a.id === wizard.selectedAgencyId) || eligible[0];

  if (!agency) return UI.toast('No eligible agency', 'error');
  if (!wizard.scheduledStart) return UI.toast('Missing schedule', 'error');

  const bookingId = Store.genId('B');
  const now = new Date().toISOString();
  const seq = String(Object.keys(state.bookings || {}).length + 1).padStart(4, '0');
  const ref = `BMG-${String(new Date().getFullYear()).slice(2)}${String(new Date().getMonth() + 1).padStart(2, '0')}-${seq}`;

  const price = calculatePrice(
    agency.pricing?.baseHourly || 500,
    Number(wizard.durationHrs) || 8,
    Number(wizard.guardsRequired) || 2
  );

  const areaObj = state.areas.find(a => a.id === wizard.areaId);
  const center = getAreaCenter(areaObj) || AREA_CENTERS.area_blr_c;
  const lat = wizard.lat != null ? wizard.lat : center.lat;
  const lng = wizard.lng != null ? wizard.lng : center.lng;

  const updated = Store.update(s => {
    s.bookings = s.bookings || {};
    s.bookings[bookingId] = {
      id: bookingId, ref,
      customerId: getMyId(),
      customerName: state.users[getMyId()]?.name || 'Customer',
      categoryId: wizard.categoryId,
      categoryName: selectedCat.name,
      areaId: wizard.areaId,
      areaName: selectedArea?.name || 'Detected Area',
      address: wizard.address,
      lat, lng,
      locationAccuracy: wizard.locationAccuracy || null,
      locationSource: wizard.locationSource || 'AREA_CENTER',
      locationPickedAt: wizard.locationPickedAt || now,
      scheduledStart: wizard.scheduledStart,
      durationHrs: Number(wizard.durationHrs) || 8,
      guardsRequired: Number(wizard.guardsRequired) || 2,
      requirements: wizard.requirements || '',
      status: 'AWAITING_AGENCY',
      agencyId: null,
      agencyName: null,
      assignedGuardId: null,
      assignedGuardName: null,
      price,
      paymentStatus: 'UNPAID',
      createdAt: now,
      timeline: [
        { status: 'REQUEST_RECEIVED', at: now, by: 'customer', note: `Location: ${wizard.lat?.toFixed(4)}, ${wizard.lng?.toFixed(4)}` },
        { status: 'AWAITING_AGENCY', at: now, by: 'system' },
      ],
    };
  });

  // Force local state to reflect the just-saved booking before navigation
  state = updated || Store.read();

  UI.toast(`Booking ${ref} created — waiting for agency`, 'success');
  resetWizard();

  const targetHash = `#/booking/${bookingId}`;
  if (location.hash === targetHash) {
    lastSig = null;
    render(true);
  } else {
    location.hash = targetHash;
  }
}
/* ── Bookings List ───────────────────────────────────────────────────── */
function renderBookingsPage() {
  const all = getMyBookings();
  const filtered = bookingFilter === 'all'
    ? all
    : bookingFilter === 'active'
      ? all.filter(b => !['COMPLETED', 'CANCELLED'].includes(b.status))
      : all.filter(b => b.status === bookingFilter);

  return `
    <div class="section-header">
      <div>
        <div class="section-title">My Bookings</div>
        <div class="section-subtitle">${all.length} total</div>
      </div>
      <div style="display: flex; gap: 8px;">
        <button class="btn btn-secondary btn-sm" onclick="exportMyBookings()">⬇ Export CSV</button>
        <button class="btn btn-primary btn-sm" onclick="startNewBooking()">+ New</button>
      </div>
    </div>

    <div class="data-table-wrap">
      <div class="data-table-toolbar">
        <div class="table-filters">
          ${[
            ['all', 'All'],
            ['active', 'Active'],
            ['COMPLETED', 'Completed'],
            ['CANCELLED', 'Cancelled'],
            ['AWAITING_AGENCY', 'Awaiting Agency'],
          ].map(([f, label]) => `
            <button class="table-filter ${bookingFilter === f ? 'active' : ''}" onclick="setBookingFilter('${f}')">
              ${label}
            </button>`).join('')}
        </div>
      </div>

      ${filtered.length ? `
        <table class="data-table">
          <thead>
            <tr>
              <th>Ref</th>
              <th>Service</th>
              <th>When</th>
              <th>Agency / Guard</th>
              <th>Total</th>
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
                <td style="font-size: 12px;">
                  ${escapeHtml(b.categoryName)}<br>
                  <span class="muted">${escapeHtml(b.areaName)}</span>
                </td>
                <td style="font-size: 12px;">${UI.fmtDateTime(b.scheduledStart)}<br><span class="muted">${b.durationHrs}h</span></td>
                <td style="font-size: 12px;">
                  ${escapeHtml(b.agencyName || '—')}<br>
                  <span class="muted">${escapeHtml(b.assignedGuardName || '')}</span>
                </td>
                <td style="font-weight: 600;">${UI.fmtINR(b.price?.total || 0)}<br>
                  <span style="font-size: 11px; color: var(--muted);">${b.paymentStatus}</span>
                </td>
                <td>${UI.statusBadge(b.status)}</td>
                <td>
                  <div style="display: flex; gap: 6px; flex-wrap: wrap;">
                    <button class="btn btn-sm btn-secondary" onclick="location.hash='#/booking/${b.id}'">View</button>
                    ${['CONFIRMED', 'EN_ROUTE', 'ARRIVED', 'ON_DUTY'].includes(b.status)
                      ? `<button class="btn btn-sm btn-primary" onclick="location.hash='#/tracking/${b.id}'">Track</button>` : ''}
                  </div>
                </td>
              </tr>`).join('')}
          </tbody>
        </table>` : `
        <div class="table-empty">No bookings match this filter. Click "+ New" to book a service.</div>`}
    </div>`;
}

function setBookingFilter(f) { bookingFilter = f; render(true); }

function exportMyBookings() {
  exportCSV(
    getMyBookings().map(b => ({
      Ref: b.ref, Service: b.categoryName, Area: b.areaName,
      Scheduled: b.scheduledStart, Hours: b.durationHrs,
      Guards: b.guardsRequired, Agency: b.agencyName || '',
      Guard: b.assignedGuardName || '', Status: b.status,
      Total: b.price?.total || 0, Payment: b.paymentStatus,
      Lat: b.lat || '', Lng: b.lng || '',
    })),
    'my-bookings.csv'
  );
}

/* ── Booking Detail ──────────────────────────────────────────────────── */
function renderBookingDetailPage(id) {
  const b = state.bookings[id];
  if (!b || b.customerId !== getMyId()) {
    return `<div class="card"><p class="muted">Booking not found.</p><a class="btn btn-secondary" href="#/bookings">← Back to bookings</a></div>`;
  }

  const canTrack = ['CONFIRMED', 'EN_ROUTE', 'ARRIVED', 'ON_DUTY'].includes(b.status);
  const canCancel = ['AWAITING_AGENCY', 'GUARD_ASSIGNED', 'CONFIRMED'].includes(b.status);
  const canReview = b.status === 'COMPLETED' && !b.rating;

  return `
    <a href="#/bookings" class="btn btn-secondary btn-sm" style="margin-bottom: 12px;">← Back</a>

    <div class="section-header">
      <div>
        <div class="section-title">${escapeHtml(b.ref)}</div>
        <div class="section-subtitle">${escapeHtml(b.categoryName)} · ${escapeHtml(b.areaName)}</div>
      </div>
      <div style="display: flex; gap: 8px; flex-wrap: wrap;">
        ${canTrack ? `<button class="btn btn-primary btn-sm" onclick="location.hash='#/tracking/${b.id}'">🗺️ Track Live</button>` : ''}
        <button class="btn btn-secondary btn-sm" onclick="openReceiptModal('${b.id}')">🧾 Receipt</button>
        ${canCancel ? `<button class="btn btn-danger btn-sm" onclick="cancelMyBooking('${b.id}')">Cancel</button>` : ''}
      </div>
    </div>

    <div class="grid grid-2" style="margin-bottom: 16px;">
      <div class="card">
        <div class="card-title">Booking Info</div>
        <div style="font-size: 13px; line-height: 2;">
          <div><strong>Status:</strong> ${UI.statusBadge(b.status)}</div>
          <div><strong>Scheduled:</strong> ${UI.fmtDateTime(b.scheduledStart)}</div>
          <div><strong>Duration:</strong> ${b.durationHrs}h · ${b.guardsRequired} guard(s)</div>
          <div><strong>Address:</strong> ${escapeHtml(b.address)}</div>
          <div><strong>Exact Coordinates:</strong> ${b.lat != null ? `${Number(b.lat).toFixed(5)}, ${Number(b.lng).toFixed(5)}` : '—'} ${b.locationSource ? `(${escapeHtml(b.locationSource.replace('_', ' '))}${b.locationAccuracy ? ' ±' + b.locationAccuracy + 'm' : ''})` : ''}</div>
          ${b.requirements ? `<div><strong>Requirements:</strong> ${escapeHtml(b.requirements)}</div>` : ''}
          <div><strong>Agency:</strong> ${escapeHtml(b.agencyName || 'Not assigned yet')}</div>
          <div><strong>Guard:</strong> ${escapeHtml(b.assignedGuardName || 'Not assigned yet')}</div>
          <div><strong>Payment:</strong> ${UI.statusBadge(b.paymentStatus)}</div>
        </div>
      </div>

      <div class="card">
        <div class="card-title">Price Breakdown</div>
        <div class="price-box" style="margin-top: 0;">
          <div class="price-line"><span>Base (₹${b.price?.baseRate || 0} × ${b.price?.hours || 0}h × ${b.price?.guards || 0})</span><span>${UI.fmtINR(b.price?.subtotal || 0)}</span></div>
          <div class="price-line"><span>Platform fee</span><span>${UI.fmtINR(b.price?.platformFee || 0)}</span></div>
          <div class="price-line"><span>GST</span><span>${UI.fmtINR(b.price?.tax || 0)}</span></div>
          <div class="price-line total"><span>Total</span><span>${UI.fmtINR(b.price?.total || 0)}</span></div>
        </div>

        ${canReview ? `
          <div style="margin-top: 14px;">
            <button class="btn btn-success btn-sm btn-block" onclick="openReviewModal('${b.id}')">⭐ Rate this service</button>
          </div>` : ''}
        ${b.rating ? `
          <div style="margin-top: 12px; font-size: 12px; color: var(--muted);">
            Your rating: ${'⭐'.repeat(b.rating)} ${b.review ? '— "' + escapeHtml(b.review) + '"' : ''}
          </div>` : ''}
      </div>
    </div>

    ${(b.replacements || []).length ? `
      <div class="card" style="margin-bottom: 16px; border-left: 3px solid var(--warning);">
        <div class="card-title">Guard Replacement History</div>
        ${b.replacements.map(r => `
          <div style="font-size: 12.5px; padding: 8px 0; border-bottom: 1px solid var(--border);">
            <strong>${escapeHtml(r.originalGuardName || 'Previous guard')}</strong> → <strong>${escapeHtml(r.newGuardName || 'New guard')}</strong>
            <div style="color: var(--muted); font-size: 11.5px;">${UI.fmtDateTime(r.at)} — ${escapeHtml(r.reason || 'Replacement')}</div>
          </div>`).join('')}
      </div>` : ''}

    <div class="card">
      <div class="card-title">Timeline</div>
      <div class="timeline-list">
        ${(b.timeline || []).map(t => `
          <div class="timeline-item">
            <div class="timeline-status">${t.status.replace(/_/g, ' ')}</div>
            <div class="timeline-meta">${UI.fmtDateTime(t.at)} · by ${t.by}${t.note ? ' — ' + escapeHtml(t.note) : ''}</div>
          </div>`).join('')}
      </div>
    </div>`;
}

function cancelMyBooking(id) {
  const b = state.bookings[id];
  const rules = state.settings?.cancellationRules || 'Free cancellation up to 24h before start.';

  UI.modal('Cancel Booking', `
    <p style="margin-bottom: 10px;">Cancel <strong>${escapeHtml(b.ref)}</strong>?</p>
    <div class="terms-box" style="margin-bottom: 12px;">
      <strong>Cancellation terms:</strong><br>${escapeHtml(rules)}
    </div>
    <div class="form-group">
      <label class="form-label">Reason</label>
      <select class="form-select" id="cancel-reason">
        <option value="Change of plans">Change of plans</option>
        <option value="Found another option">Found another option</option>
        <option value="Schedule changed">Schedule changed</option>
        <option value="Other">Other</option>
      </select>
    </div>
  `, () => {
    const reason = document.getElementById('cancel-reason').value;
    const now = new Date().toISOString();
    Store.update(s => {
      const bk = s.bookings[id];
      bk.status = 'CANCELLED';
      bk.timeline = bk.timeline || [];
      bk.timeline.push({ status: 'CANCELLED', at: now, by: 'customer', note: reason });
    });
    UI.toast('Booking cancelled', 'warning');
    render(true);
  });
}

/* ── Live Tracking Page ──────────────────────────────────────────────── */
function renderTrackingPage(id) {
  const b = state.bookings[id];
  if (!b || b.customerId !== getMyId()) {
    return `<div class="card"><p class="muted">Booking not found.</p><a class="btn btn-secondary" href="#/bookings">← Back</a></div>`;
  }

  const loc = b.currentLocation;
  const stale = loc ? MapHelper.staleness(loc.recordedAt) : { label: 'Unavailable', cls: 'stale-none' };

  return `
    <a href="#/booking/${b.id}" class="btn btn-secondary btn-sm" style="margin-bottom: 12px;">← Back to booking</a>

    <div class="section-header">
      <div>
        <div class="section-title">Live Tracking · ${escapeHtml(b.ref)}</div>
        <div class="section-subtitle">${escapeHtml(b.categoryName)} · ${escapeHtml(b.areaName)}</div>
      </div>
      <span id="tracking-status-badge">${UI.statusBadge(b.status)}</span>
    </div>

    <div class="tracking-layout">
      <div class="tracking-map-wrap">
        <div class="tracking-overlay-badge" id="tracking-stale-badge">
          <span class="stale-badge ${stale.cls}">${stale.label}</span>
        </div>
        <div id="tracking-map"></div>
      </div>

      <div class="tracking-side">
        <div class="tracking-info-card">
          <div class="form-label">Assigned Guard</div>
          <div style="font-weight: 700; font-size: 15px;">${escapeHtml(b.assignedGuardName || 'Awaiting assignment')}</div>
          <div style="font-size: 12px; color: var(--muted); margin-top: 2px;">
            ${escapeHtml(b.agencyName || '')}
          </div>
          <div style="margin-top: 10px; font-size: 12px;" id="tracking-last-update">
            ${loc ? `Last update: ${UI.timeAgo(loc.recordedAt)}` : 'Location will appear once the guard starts travel'}
          </div>
        </div>

        <div class="tracking-info-card">
          <div class="form-label">Site Details</div>
          <div style="font-size: 13px; line-height: 1.7;">
            <div>${escapeHtml(b.address)}</div>
            <div style="color: var(--muted); font-size: 12px; margin-top: 4px;">
              ${b.lat != null ? `${Number(b.lat).toFixed(5)}, ${Number(b.lng).toFixed(5)}<br>` : ''}
              ${UI.fmtDateTime(b.scheduledStart)} · ${b.durationHrs}h
            </div>
          </div>
        </div>

        <div class="tracking-info-card" id="tracking-timeline-card">
          <div class="form-label">Progress</div>
          <div class="timeline-list" style="margin-top: 8px;">
            ${(b.timeline || []).slice(-4).map(t => `
              <div class="timeline-item">
                <div class="timeline-status">${t.status.replace(/_/g, ' ')}</div>
                <div class="timeline-meta">${UI.timeAgo(t.at)}</div>
              </div>`).join('')}
          </div>
        </div>
      </div>
    </div>`;
}

function initTrackingMap(bookingId) {
  const b = state.bookings[bookingId];
  if (!b) return;

  const map = MapHelper.init('tracking-map', b.lat, b.lng, 13);
  if (!map) return;

  L.circleMarker([b.lat, b.lng], {
    radius: 9, color: '#3156d9', fillColor: '#3156d9', fillOpacity: 0.8, weight: 2,
  }).addTo(map).bindPopup(`Site: ${escapeHtml(b.address)}`);

  if (b.currentLocation) {
    L.circleMarker([b.currentLocation.lat, b.currentLocation.lng], {
      radius: 11, color: '#7c3aed', fillColor: '#7c3aed', fillOpacity: 0.9, weight: 2,
    }).addTo(map).bindPopup(`Guard: ${escapeHtml(b.assignedGuardName || '')}`);
  }

  trackingMapKey = `${bookingId}|${b.currentLocation?.recordedAt || 'none'}`;
}

function updateTrackingLive(bookingId) {
  const b = state.bookings[bookingId];
  if (!b) return;

  const loc = b.currentLocation;
  const stale = loc ? MapHelper.staleness(loc.recordedAt) : { label: 'Unavailable', cls: 'stale-none' };

  const badgeEl = document.getElementById('tracking-stale-badge');
  if (badgeEl) {
    badgeEl.innerHTML = `<span class="stale-badge ${stale.cls}">${stale.label}</span>`;
  }

  const updEl = document.getElementById('tracking-last-update');
  if (updEl) {
    updEl.textContent = loc
      ? `Last update: ${UI.timeAgo(loc.recordedAt)}`
      : 'Location will appear once the guard starts travel';
  }

  const statusEl = document.getElementById('tracking-status-badge');
  if (statusEl) statusEl.innerHTML = UI.statusBadge(b.status);

  const timelineCard = document.getElementById('tracking-timeline-card');
  if (timelineCard) {
    timelineCard.innerHTML = `
      <div class="form-label">Progress</div>
      <div class="timeline-list" style="margin-top: 8px;">
        ${(b.timeline || []).slice(-4).map(t => `
          <div class="timeline-item">
            <div class="timeline-status">${t.status.replace(/_/g, ' ')}</div>
            <div class="timeline-meta">${UI.timeAgo(t.at)}</div>
          </div>`).join('')}
      </div>`;
  }

  const newKey = `${bookingId}|${loc?.recordedAt || 'none'}`;
  if (trackingMapKey !== newKey && loc && MapHelper.instances['tracking-map']) {
    L.circleMarker([loc.lat, loc.lng], {
      radius: 11, color: '#7c3aed', fillColor: '#7c3aed', fillOpacity: 0.9, weight: 2,
    }).addTo(MapHelper.instances['tracking-map'])
      .bindPopup(`Guard: ${escapeHtml(b.assignedGuardName || '')}`);
    trackingMapKey = newKey;
  }
}

/* ── Payments & Receipts ─────────────────────────────────────────────── */
function renderPaymentsPage() {
  const payments = getMyPayments();
  const myCompleted = getCompletedBookings();
  const totalPaid = payments.reduce((s, p) => s + p.amount, 0);

  return `
    <div class="section-header">
      <div>
        <div class="section-title">Payments &amp; Receipts</div>
        <div class="section-subtitle">${payments.length} payment(s) · ${UI.fmtINR(totalPaid)} total</div>
      </div>
      <button class="btn btn-secondary btn-sm" onclick="exportMyReceipts()">⬇ Export CSV</button>
    </div>

    <div class="data-table-wrap" style="margin-bottom: 20px;">
      ${payments.length ? `
        <table class="data-table">
          <thead>
            <tr>
              <th>Payment ID</th>
              <th>Booking</th>
              <th>Amount</th>
              <th>Method</th>
              <th>Status</th>
              <th>Date</th>
              <th>Receipt</th>
            </tr>
          </thead>
          <tbody>
            ${payments.map(p => {
              const b = state.bookings[p.bookingId];
              return `
                <tr>
                  <td><code style="font-size: 11px;">${escapeHtml(p.id)}</code></td>
                  <td>${b ? escapeHtml(b.ref) : '—'}</td>
                  <td><strong>${UI.fmtINR(p.amount)}</strong></td>
                  <td>${escapeHtml((p.method || '').replace(/_/g, ' '))}</td>
                  <td>${UI.statusBadge(p.status)}</td>
                  <td style="font-size: 12px;">${UI.fmtDate(p.recordedAt)}</td>
                  <td><button class="btn btn-sm btn-secondary" onclick="openReceiptModal('${p.bookingId}')">View</button></td>
                </tr>`;
            }).join('')}
          </tbody>
        </table>` : `
        <div class="table-empty">No payments recorded yet. Once your booking completes and payment is recorded, receipts appear here.</div>`}
    </div>

    <div class="card">
      <div class="card-title">Pending Payments</div>
      ${myCompleted.filter(b => b.paymentStatus !== 'PAID').length ? `
        <div style="font-size: 13px;">
          ${myCompleted.filter(b => b.paymentStatus !== 'PAID').map(b => `
            <div style="display: flex; justify-content: space-between; padding: 8px 0; border-bottom: 1px solid var(--border);">
              <span><strong>${escapeHtml(b.ref)}</strong> — ${escapeHtml(b.categoryName)}</span>
              <span>${UI.fmtINR(b.price?.total || 0)} · ${UI.statusBadge(b.paymentStatus)}</span>
            </div>`).join('')}
        </div>` : `
        <p class="muted" style="font-size: 13px;">All completed bookings are paid. ✓</p>`}
    </div>`;
}

function exportMyReceipts() {
  const payments = getMyPayments();
  exportCSV(
    payments.map(p => {
      const b = state.bookings[p.bookingId];
      return {
        PaymentId: p.id, BookingRef: b?.ref || '',
        Amount: p.amount, Method: p.method,
        Status: p.status, Date: p.recordedAt,
      };
    }),
    'my-receipts.csv'
  );
}

function openReceiptModal(bookingId) {
  const b = state.bookings[bookingId];
  if (!b || b.customerId !== getMyId()) return;

  const payment = Object.values(state.payments || {}).find(p => p.bookingId === bookingId);

  UI.modal('Receipt', `
    <div class="receipt-box">
      <div class="receipt-header">
        <div style="font-weight: 800; font-size: 16px; color: var(--primary);">🛡️ BookMyGuard</div>
        <div style="font-size: 11.5px; color: var(--muted); margin-top: 2px;">Booking Receipt</div>
      </div>
      <div class="receipt-row"><span>Ref</span><strong>${escapeHtml(b.ref)}</strong></div>
      <div class="receipt-row"><span>Date</span><span>${UI.fmtDateTime(b.createdAt)}</span></div>
      <div class="receipt-row"><span>Service</span><span>${escapeHtml(b.categoryName)}</span></div>
      <div class="receipt-row"><span>Agency</span><span>${escapeHtml(b.agencyName || '—')}</span></div>
      <div class="receipt-row"><span>Guard</span><span>${escapeHtml(b.assignedGuardName || '—')}</span></div>
      <div class="receipt-row"><span>Duration</span><span>${b.durationHrs}h × ${b.guardsRequired} guard(s)</span></div>
      <hr style="border: none; border-top: 1px dashed var(--border); margin: 10px 0;">
      <div class="receipt-row"><span>Base</span><span>${UI.fmtINR(b.price?.subtotal || 0)}</span></div>
      <div class="receipt-row"><span>Platform fee</span><span>${UI.fmtINR(b.price?.platformFee || 0)}</span></div>
      <div class="receipt-row"><span>GST</span><span>${UI.fmtINR(b.price?.tax || 0)}</span></div>
      <div class="receipt-row receipt-total"><span>Total</span><span>${UI.fmtINR(b.price?.total || 0)}</span></div>
      <div class="receipt-row" style="margin-top: 8px;">
        <span>Payment status</span>
        <span>${UI.statusBadge(b.paymentStatus)}</span>
      </div>
      ${payment ? `
        <div class="receipt-row"><span>Method</span><span>${escapeHtml((payment.method || '').replace(/_/g, ' '))}</span></div>
        <div class="receipt-row"><span>Reference</span><span><code style="font-size: 11px;">${escapeHtml(payment.reference || '—')}</code></span></div>
        <div class="receipt-row"><span>Recorded</span><span>${UI.fmtDate(payment.recordedAt)}</span></div>
      ` : ''}
    </div>
    <div style="margin-top: 14px; display: flex; gap: 8px; justify-content: flex-end;">
      <button class="btn btn-secondary btn-sm" onclick="window.print()">🖨️ Print</button>
    </div>
  `, () => {});
}

/* ── Support ─────────────────────────────────────────────────────────── */
function renderSupportPage() {
  const tickets = getMySupportRequests();

  return `
    <div class="section-header">
      <div>
        <div class="section-title">Support</div>
        <div class="section-subtitle">Raise an issue or track existing tickets</div>
      </div>
      <button class="btn btn-primary btn-sm" onclick="openNewSupportModal()">+ New Ticket</button>
    </div>

    ${tickets.length ? `
      <div class="grid">
        ${tickets.map(t => `
          <div class="card">
            <div style="display: flex; justify-content: space-between; margin-bottom: 6px;">
              <strong>${escapeHtml(t.subject)}</strong>
              ${UI.statusBadge(t.status || 'OPEN')}
            </div>
            <div style="font-size: 13px; margin-bottom: 6px;">
              ${escapeHtml(t.message)}
            </div>
            <div style="font-size: 11.5px; color: var(--muted);">
              ${UI.timeAgo(t.createdAt)}${t.bookingRef ? ' · Booking ' + escapeHtml(t.bookingRef) : ''}
            </div>
          </div>`).join('')}
      </div>` : `
      <div class="data-table-wrap">
        <div class="table-empty">No support tickets yet. Click "+ New Ticket" if you need help.</div>
      </div>`}`;
}

function openNewSupportModal() {
  const myBookings = getMyBookings();

  UI.modal('New Support Ticket', `
    <div class="form-group">
      <label class="form-label">Subject</label>
      <input class="form-input" id="sup-subject" placeholder="e.g. Guard was late">
    </div>
    <div class="form-group">
      <label class="form-label">Related Booking (optional)</label>
      <select class="form-select" id="sup-booking">
        <option value="">— None —</option>
        ${myBookings.map(b => `<option value="${b.id}">${escapeHtml(b.ref)} — ${escapeHtml(b.categoryName)}</option>`).join('')}
      </select>
    </div>
    <div class="form-group">
      <label class="form-label">Message</label>
      <textarea class="form-textarea" id="sup-message" placeholder="Describe the issue…"></textarea>
    </div>
  `, () => {
    const subject = document.getElementById('sup-subject').value.trim();
    const message = document.getElementById('sup-message').value.trim();
    const bookingId = document.getElementById('sup-booking').value;
    if (!subject || !message) {
      UI.toast('Subject and message required', 'error');
      return false;
    }

    const booking = bookingId ? state.bookings[bookingId] : null;
    const id = Store.genId('SR');
    const now = new Date().toISOString();

    Store.update(s => {
      s.supportRequests = s.supportRequests || {};
      s.supportRequests[id] = {
        id,
        customerId: getMyId(),
        customerName: state.users[getMyId()]?.name || 'Customer',
        subject, message,
        bookingId: bookingId || null,
        bookingRef: booking?.ref || null,
        status: 'OPEN',
        createdAt: now,
      };
    });
    UI.toast('Ticket submitted', 'success');
    render(true);
  });
}

/* ── Profile ─────────────────────────────────────────────────────────── */
function renderProfilePage() {
  const user = state.users[getMyId()] || Auth.get();

  return `
    <div class="section-header">
      <div>
        <div class="section-title">Profile</div>
        <div class="section-subtitle">Your account details</div>
      </div>
    </div>

    <div class="card" style="max-width: 520px;">
      <div style="display: flex; align-items: center; gap: 14px; margin-bottom: 18px;">
        <div class="guard-avatar" style="width: 56px; height: 56px; font-size: 20px;">${initials(user.name)}</div>
        <div>
          <div style="font-weight: 800; font-size: 17px;">${escapeHtml(user.name)}</div>
          <div style="font-size: 12.5px; color: var(--muted);">${escapeHtml(user.email || '')}</div>
        </div>
      </div>
      <div style="font-size: 13px; line-height: 2;">
        <div><strong>Phone:</strong> ${escapeHtml(user.phone || '—')}</div>
        <div><strong>Role:</strong> <span class="badge badge-blue">CUSTOMER</span></div>
        <div><strong>User ID:</strong> <code>${escapeHtml(user.id)}</code></div>
      </div>
      <div style="margin-top: 18px; display: flex; gap: 8px;">
        <button class="btn btn-secondary btn-sm" onclick="resetAllDemo()">🔄 Reset Demo Data</button>
        <button class="btn btn-danger btn-sm" onclick="doLogout()">🚪 Logout</button>
      </div>
    </div>`;
}

function resetAllDemo() {
  if (!confirm('Reset all demo data across dashboards?')) return;
  Store.reset();
  location.reload();
}

/* ── Review Modal ────────────────────────────────────────────────────── */
function openReviewModal(bookingId) {
  const b = state.bookings[bookingId];
  let selectedRating = 5;

  window.setReviewRating = (n) => {
    selectedRating = n;
    document.querySelectorAll('#star-picker .star').forEach(el => {
      const v = Number(el.dataset.star);
      el.classList.toggle('filled', v <= n);
    });
  };

  UI.modal('Rate Your Experience', `
    <p style="font-size: 13px; margin-bottom: 8px;">How was <strong>${escapeHtml(b.ref)}</strong>?</p>
    <div class="star-picker" id="star-picker">
      ${[1, 2, 3, 4, 5].map(n => `<span class="star ${n <= selectedRating ? 'filled' : ''}" data-star="${n}" onclick="setReviewRating(${n})">★</span>`).join('')}
    </div>
    <div class="form-group">
      <label class="form-label">Comment (optional)</label>
      <textarea class="form-textarea" id="review-comment" placeholder="What went well or what could improve?"></textarea>
    </div>
  `, () => {
    const comment = document.getElementById('review-comment').value.trim();
    Store.update(s => {
      s.bookings[bookingId].rating = selectedRating;
      s.bookings[bookingId].review = comment;
    });
    UI.toast('Thanks for your feedback!', 'success');
    render(true);
  });
}

/* ── Go ──────────────────────────────────────────────────────────────── */
boot();