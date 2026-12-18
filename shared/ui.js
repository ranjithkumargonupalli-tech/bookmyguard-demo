window.UI = {
  toast(message, type = 'info') {
    const div = document.createElement('div');
    div.className = `toast toast-${type}`;
    div.textContent = message;
    document.body.appendChild(div);
    setTimeout(() => div.classList.add('toast-show'), 10);
    setTimeout(() => {
      div.classList.remove('toast-show');
      setTimeout(() => div.remove(), 350);
    }, 3000);
  },

  modal(title, bodyHtml, onConfirm) {
    const wrap = document.createElement('div');
    wrap.className = 'modal-backdrop';
    wrap.innerHTML = `
      <div class="modal">
        <div class="modal-header">
          <h3>${title}</h3>
          <button class="modal-close">&times;</button>
        </div>
        <div class="modal-body">${bodyHtml}</div>
        <div class="modal-footer">
          <button class="btn btn-secondary modal-cancel">Cancel</button>
          <button class="btn btn-primary modal-confirm">Confirm</button>
        </div>
      </div>`;
    document.body.appendChild(wrap);
    const close = () => wrap.remove();
    wrap.querySelector('.modal-close').onclick = close;
    wrap.querySelector('.modal-cancel').onclick = close;
    wrap.querySelector('.modal-confirm').onclick = () => {
      if (onConfirm && onConfirm() === false) return;
      close();
    };
    wrap.onclick = (e) => { if (e.target === wrap) close(); };
  },

  fmtDate(iso) {
    if (!iso) return '—';
    return new Date(iso).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
  },

  fmtDateTime(iso) {
    if (!iso) return '—';
    return new Date(iso).toLocaleString('en-IN', {
      day: '2-digit', month: 'short', year: 'numeric',
      hour: '2-digit', minute: '2-digit',
    });
  },

  fmtINR(n) { return '₹' + Number(n || 0).toLocaleString('en-IN'); },

  timeAgo(iso) {
    if (!iso) return '—';
    const diff = (Date.now() - new Date(iso).getTime()) / 1000;
    if (diff < 60) return Math.floor(diff) + 's ago';
    if (diff < 3600) return Math.floor(diff / 60) + 'm ago';
    if (diff < 86400) return Math.floor(diff / 3600) + 'h ago';
    return Math.floor(diff / 86400) + 'd ago';
  },

  statusBadge(status) {
    const map = {
      REQUEST_RECEIVED: 'badge-gray',
      AWAITING_AGENCY: 'badge-yellow',
      GUARD_ASSIGNED: 'badge-blue',
      CONFIRMED: 'badge-blue',
      EN_ROUTE: 'badge-purple',
      ARRIVED: 'badge-teal',
      ON_DUTY: 'badge-green',
      COMPLETED: 'badge-green',
      CANCELLED: 'badge-red',
      REPLACEMENT_IN_PROGRESS: 'badge-orange',
      APPROVED: 'badge-green',
      PENDING: 'badge-yellow',
      VERIFIED: 'badge-green',
      REJECTED: 'badge-red',
      SUSPENDED: 'badge-red',
      UNDER_REVIEW: 'badge-yellow',
      SUBMITTED: 'badge-yellow',
      MORE_INFO: 'badge-orange',
      PAID: 'badge-green',
      UNPAID: 'badge-yellow',
      COLLECTED: 'badge-green',
      DRAFT: 'badge-gray',
    };
    const cls = map[status] || 'badge-gray';
    const label = (status || 'UNKNOWN').replace(/_/g, ' ');
    return `<span class="badge ${cls}">${label}</span>`;
  },
};