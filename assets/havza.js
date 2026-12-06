/* Alt havza seçici – Canlı izleme ve Peyzaj bölümleri ortak kullanır.
   Makro taramadaki 116 Ceyhan alt havzası data/ceyhan/alt_havzalar.geojson'dan okunur (MRİ sırasına göre).
   Seçim adres çubuğunda ?havza=<HYBAS_ID> olarak tutulur; değişince "havza:degis" olayı yayımlanır. */
(function () {
  'use strict';
  const SAVRUN = '2090701910';
  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = (v, d) => (v == null || !isFinite(v)) ? '—' : Number(v).toLocaleString('tr-TR', { minimumFractionDigits: d, maximumFractionDigits: d });

  const H = {
    SAVRUN, secili: SAVRUN, liste: [], byId: {}, geojson: null, hazir: null,
    ad(id) {
      const f = H.byId[id]; if (!f) return 'Alt havza ' + id;
      return f.properties.savrun ? 'Savrun Çayı' : 'Alt havza #' + f.properties.sira_mri;
    },
    uzunAd(id) {
      const f = H.byId[id]; if (!f) return 'Alt havza ' + id;
      const p = f.properties;
      return (p.savrun ? 'Savrun Çayı alt havzası' : 'Ceyhan alt havzası #' + p.sira_mri) + ' (' + id + ')';
    },
    savrunMu: (id) => String(id || H.secili) === SAVRUN,
    sec(id, kaynak) {
      id = String(id);
      if (!H.byId[id] || id === H.secili) return;
      H.secili = id;
      try {
        const u = new URL(location.href);
        if (id === SAVRUN) u.searchParams.delete('havza'); else u.searchParams.set('havza', id);
        history.replaceState(null, '', u.pathname + u.search + u.hash);
      } catch (e) { /* eski tarayıcı */ }
      seciciGuncelle();
      document.dispatchEvent(new CustomEvent('havza:degis', { detail: { id, ozellik: H.byId[id], kaynak } }));
    },
  };
  window.HAVZA = H;

  try { const q = new URLSearchParams(location.search).get('havza'); if (q) H.secili = q.trim(); } catch (e) { /* yok */ }

  H.hazir = fetch('data/ceyhan/alt_havzalar.geojson').then((r) => { if (!r.ok) throw new Error('alt havzalar'); return r.json(); }).then((g) => {
    H.geojson = g;
    H.liste = g.features.slice().sort((a, b) => a.properties.sira_mri - b.properties.sira_mri);
    H.liste.forEach((f) => { H.byId[f.properties.id] = f; });
    if (!H.byId[H.secili]) H.secili = SAVRUN;
    seciciKur();
    return H;
  }).catch(() => { H.secili = SAVRUN; return H; });

  function secenekler() {
    const sav = H.byId[SAVRUN];
    const op = (f) => {
      const p = f.properties;
      return `<option value="${p.id}">#${p.sira_mri} · ${p.id} · ${num(p.km2, 0)} km²${p.savrun ? ' (Savrun)' : ''}</option>`;
    };
    return (sav ? `<optgroup label="Pilot alan (ayrıntılı analiz)"><option value="${SAVRUN}">Savrun Çayı · ${num(sav.properties.km2, 0)} km² · MRİ #${sav.properties.sira_mri}</option></optgroup>` : '') +
      `<optgroup label="Ceyhan alt havzaları — maruziyetli risk (MRİ) sırasıyla">${H.liste.filter((f) => !f.properties.savrun).map(op).join('')}</optgroup>`;
  }
  function bilgi(id) {
    const f = H.byId[id]; if (!f) return '';
    const p = f.properties;
    return `${p.savrun ? '<b>Pilot alan</b> · ' : ''}Makro tarama sırası: maruziyetli risk <b>${p.sira_mri}</b>/116 · bileşik risk ${p.sira_cri} · vadi tabanı taşkın duyarlılığı ${p.sira_fsiv} · ${num(p.km2, 0)} km²`;
  }
  function seciciKur() {
    document.querySelectorAll('.havza-secici').forEach((kutu) => {
      kutu.innerHTML = `<label class="pill-select havza-pill">Alt havza <select aria-label="Alt havza seçin">${secenekler()}</select></label><p class="havza-bilgi note"></p>`;
      kutu.querySelector('select').addEventListener('change', (e) => H.sec(e.target.value, 'secici'));
    });
    seciciGuncelle();
  }
  function seciciGuncelle() {
    document.querySelectorAll('.havza-secici').forEach((kutu) => {
      const s = kutu.querySelector('select'); if (s) s.value = H.secili;
      const b = kutu.querySelector('.havza-bilgi'); if (b) b.innerHTML = bilgi(H.secili);
    });
  }

  // Haritalara tüm alt havzaların ince sınırları: tıklayınca o alt havza seçilir
  H.sinirKatmani = function (map, secenek) {
    const o = Object.assign({ renk: '#5b6f6a', seciliRenk: '#c0392b' }, secenek || {});
    const stil = (f) => f.properties.id === H.secili ? { color: o.seciliRenk, weight: 2.4, fill: false, dashArray: null }
      : { color: o.renk, weight: 0.7, opacity: 0.7, fillColor: '#fff', fillOpacity: 0.01, dashArray: '3 3' };
    const k = L.geoJSON(H.geojson, {
      style: stil,
      onEachFeature: (f, l) => {
        l.bindTooltip(H.ad(f.properties.id) + ' · ' + f.properties.id, { sticky: true, className: 'havza-ipucu' });
        l.on('click', () => H.sec(f.properties.id, 'harita'));
      },
    });
    k.yenile = () => { k.setStyle(stil); k.eachLayer((l) => { if (l.feature.properties.id === H.secili) l.bringToFront(); }); };
    document.addEventListener('havza:degis', () => k.yenile());
    return k;
  };
  H.sinirlar = (id) => L.geoJSON(H.byId[id || H.secili]).getBounds();
  H.bilgi = bilgi;
})();
