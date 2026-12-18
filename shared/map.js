window.MapHelper = {
  instances: {},
  _markers: {},

  init(containerId, lat, lng, zoom = 13) {
    const el = document.getElementById(containerId);
    if (!el || typeof L === 'undefined') return null;

    if (this.instances[containerId]) {
      try { this.instances[containerId].remove(); } catch (e) {}
      delete this.instances[containerId];
    }

    const map = L.map(containerId).setView([lat, lng], zoom);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '© OpenStreetMap contributors',
      maxZoom: 19,
    }).addTo(map);
    this.instances[containerId] = map;
    return map;
  },

  setMarker(containerId, lat, lng, label) {
    const map = this.instances[containerId];
    if (!map) return;
    if (this._markers[containerId]) {
      try { map.removeLayer(this._markers[containerId]); } catch (e) {}
    }
    const marker = L.marker([lat, lng]).addTo(map);
    if (label) marker.bindPopup(label);
    this._markers[containerId] = marker;
    map.setView([lat, lng], map.getZoom());
  },

  staleness(iso) {
    if (!iso) return { label: 'Unavailable', cls: 'stale-none', minutes: null };
    const diff = (Date.now() - new Date(iso).getTime()) / 1000;
    if (diff < 60)  return { label: 'Live',    cls: 'stale-live',    minutes: 0 };
    if (diff < 180) return { label: 'Delayed', cls: 'stale-delayed', minutes: Math.floor(diff / 60) };
    return              { label: 'Stale',   cls: 'stale-stale',   minutes: Math.floor(diff / 60) };
  },
};