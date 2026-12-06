/* Savrun Dijital İkiz – canlı izleme modülü
   Cloud Run'daki "savrun-canli-servis"ten (Google Earth Engine) güncel harita karoları ve özet sayıları alır.
   Servis adresi data/ayarlar.json → "canli_servis_url". Deneme için adres çubuğuna ?servis=http://localhost:8080 eklenebilir. */
(function () {
  'use strict';
  const $ = (s) => document.querySelector(s);
  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = (v, d) => (v == null || !isFinite(v)) ? '—' : Number(v).toLocaleString('tr-TR', { minimumFractionDigits: d, maximumFractionDigits: d });
  const SIRA = ['baski', 'tahmin', 'ndvi', 'dndvi', 'ortu', 'erozyon', 'yagis', 'anomali', 'su', 'fsi', 'uydu'];
  const KISA = { baski: 'Taşkın baskısı (72 s)', tahmin: 'Yağış tahmini (72 s)', ndvi: 'Bitki örtüsü', dndvi: 'Bitki örtüsü değişimi', ortu: 'Arazi örtüsü', erozyon: 'Toprak kaybı (erozyon)',
    yagis: 'Yağış toplamı', anomali: 'Yağış anomalisi', su: 'Geçici su (radar)', fsi: 'Taşkın duyarlılığı', uydu: 'Uydu görüntüsü' };
  const YENILE_DK = 60;                                       // sayfa açık kalırsa saatte bir yeniden sorar (servis önbelleği ucuzdur)

  const C = { url: '', map: null, aktif: null, katman: null, ust: [], veri: null, gun: 30, opak: 0.85, hataKaro: 0, zamanlayici: null };

  function servisAdresi(ayar) {
    let u = '';
    try { u = new URLSearchParams(location.search).get('servis') || ''; } catch (e) { /* eski tarayıcı */ }
    u = u || (ayar && ayar.canli_servis_url) || '';
    return u.trim().replace(/\/+$/, '');
  }

  function haritaKur() {
    const map = L.map('canliMap', { scrollWheelZoom: false, zoomControl: true });
    const acik = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}', { maxZoom: 16, attribution: '© Esri, HERE, Garmin, © OpenStreetMap katkıcıları' }).addTo(map);
    const uydu = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', { maxZoom: 18, attribution: '© Esri, Maxar' });
    L.control.layers({ 'Açık altlık': acik, 'Uydu altlık': uydu }, null, { collapsed: true, position: 'topright' }).addTo(map);
    L.control.scale({ imperial: false }).addTo(map);
    map.setView([37.6, 36.3], 10);
    map.on('focus', () => map.scrollWheelZoom.enable());
    map.on('blur', () => map.scrollWheelZoom.disable());
    C.map = map;
    // Alt havza seçici varsa: tüm Ceyhan alt havzalarının sınırları (tıklayınca seçilir), seçili olan vurgulu
    if (window.HAVZA) {
      HAVZA.hazir.then((H) => {
        if (!H.geojson) return eskiSinir();
        C.havzaKat = H.sinirKatmani(map).addTo(map);
        map.fitBounds(H.sinirlar(), { padding: [12, 12] });
      });
      return;
    }
    eskiSinir();
  }
  function eskiSinir() {
    const map = C.map;
    // Sınır yerel dosyadan çizilir; servis yokken de harita boş kalmaz
    ['data/savrun_sinir.geojson', 'data/ornek/savrun_sinir.geojson'].reduce((p, yol) => p.catch(() => fetch(yol).then((r) => { if (!r.ok) throw 0; return r.json(); })), Promise.reject())
      .then((g) => { C.sinir = L.geoJSON(g, { style: { color: '#2f7566', weight: 2, dashArray: '6 4', fill: false }, interactive: false }).addTo(map); map.fitBounds(C.sinir.getBounds(), { padding: [12, 12] }); })
      .catch(() => {});
  }

  /* ---------- Durum göstergeleri */
  function pill(durum, metin) {
    const p = $('#livePill');
    p.className = 'live-pill ' + durum;
    $('#livePillTxt').textContent = metin;
  }
  function durumNotu(html, uyari) {
    const n = $('#canliDurum');
    n.className = 'status-note' + (uyari ? ' warn' : '');
    n.innerHTML = html || '';
  }

  function servisYok() {
    pill('off', 'Canlı katmanlar henüz hazır değil');
    kpiCiz(null);
    $('#uyariKart').innerHTML = '<h3>Erken uyarı</h3><p class="muted">Katmanlar üretilince 72 saatlik yağış tahmini, toprak nemi ve taşkın duyarlılığından hesaplanan uyarı düzeyi burada görünür.</p>';
    $('#tazelik').innerHTML = '<li class="muted">Henüz güncelleme yok.</li>';
    $('#canliKatmanlar').innerHTML = SIRA.map((id) => `<button class="lp" disabled>${KISA[id]}</button>`).join('');
    durumNotu(`<b>Canlı katmanlar henüz üretilmedi.</b> Katmanlar her gün GitHub Actions ile Google Earth Engine’de hesaplanıp
      buraya hazır olarak konur. Kurulum için depodaki <code>canli-servis/README.md</code> dosyasının “Hızlı katmanlar” bölümüne bakın.`, true);
  }

  /* ---------- Veri alma */
  // Servis adresi yoksa GitHub Actions'ın her gün ürettiği hazır (statik) katmanlar okunur: anında açılır.
  const havzaId = () => (window.HAVZA ? HAVZA.secili : '');
  const ceyhanMi = () => !!(window.HAVZA && !HAVZA.savrunMu());
  // Ceyhan alt havzaları: tek dosyada (canli/ceyhan/veri_30.json) tüm alt havzaların sayıları + Ceyhan geneli karolar
  function ceyhanGetir() {
    const btn = $('#canliYenile');
    btn.disabled = true;
    const id = havzaId();
    const al = C.ceyhan && Date.now() - C.ceyhanZaman < 10 * 60000 ? Promise.resolve(C.ceyhan)
      : fetch(`canli/ceyhan/veri_30.json?t=${Date.now()}`, { cache: 'no-store' }).then((r) => { if (!r.ok) throw new Error('yok'); return r.json(); })
        .then((j) => { C.ceyhan = j; C.ceyhanZaman = Date.now(); return j; });
    al.then((cey) => {
      if (id !== havzaId()) return;
      const h = (cey.havzalar || {})[id];
      isle(Object.assign({}, cey, { sayilar: h ? h.sayilar : null, uyari: h ? h.uyari : null, havzaId: id,
        sayi_hatasi: h ? null : 'bu alt havza için bu gece sayı hesaplanamadı' }));
    }).catch(() => ceyhanYok())
      .finally(() => { btn.disabled = false; });
  }
  function ceyhanYok() {
    C.veri = null;
    if (C.katman) { C.map.removeLayer(C.katman); C.katman = null; }
    C.ust.forEach((l) => C.map.removeLayer(l)); C.ust = [];
    pill('off', 'Bu alt havza için canlı katmanlar henüz hazır değil');
    kpiCiz(null);
    $('#uyariKart').innerHTML = '<h3>Erken uyarı</h3><p class="muted">Ceyhan alt havzalarının canlı sayıları ve haritaları her gün 07:41’de (TSİ) Google Earth Engine’de üretilir. İlk üretim tamamlanınca burada görünür.</p>';
    $('#katmanKart').innerHTML = '<h3>Alt havza</h3><p class="muted">' + (window.HAVZA ? HAVZA.bilgi(havzaId()) : '') + '</p>';
    $('#tazelik').innerHTML = '<li class="muted">Henüz güncelleme yok.</li>';
    $('#canliLejant').innerHTML = '';
    $('#canliKatmanlar').innerHTML = SIRA.map((id) => `<button class="lp" disabled>${KISA[id]}</button>`).join('');
    durumNotu('<b>Ceyhan alt havzaları için canlı katmanlar henüz üretilmedi.</b> Savrun Çayı için katmanlar hazır; seçiciden Savrun’u seçebilirsiniz.', true);
  }
  function donemAyarla() {
    const sel = $('#canliGun'); if (!sel) return;
    const cey = ceyhanMi();
    [...sel.options].forEach((o) => { o.disabled = cey && o.value !== '30'; });
    sel.title = cey ? 'Ceyhan alt havzaları için yalnızca son 30 gün üretilir' : '';
    if (cey && C.gun !== 30) { C.gun = 30; sel.value = '30'; }
  }
  function statikGetir() {
    donemAyarla();
    if (ceyhanMi()) return ceyhanGetir();
    const btn = $('#canliYenile');
    btn.disabled = true;
    fetch(`canli/veri_${C.gun}.json?t=${Date.now()}`, { cache: 'no-store' })
      .then((r) => { if (!r.ok) throw new Error('yok'); return r.json(); })
      .then(isle)
      .catch(() => {
        if (!C.veri) return servisYok();
        // bu dönem henüz üretilmemiş (ör. süre sınırı): son gösterilen döneme geri dön
        durumNotu(`Son ${C.gun} gün için hazır katman henüz yok; son ${C.veri.gun} gün gösteriliyor. Katmanlar her gece yenilenir.`, true);
        C.gun = C.veri.gun; $('#canliGun').value = String(C.gun);
      })
      .finally(() => { btn.disabled = false; });
  }
  function karoAyar(ek) {
    const v = C.veri || {}, o = Object.assign({ maxZoom: 18, attribution: 'Google Earth Engine' }, ek);
    if (v.statik) {
      if (v.bbox) o.bounds = L.latLngBounds([[v.bbox[1], v.bbox[0]], [v.bbox[3], v.bbox[2]]]);
      if (v.maxNativeZoom) o.maxNativeZoom = v.maxNativeZoom;
      if (v.minZoom) o.minNativeZoom = v.minZoom;
      o.errorTileUrl = 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==';
    }
    return o;
  }
  function karoUrl(k) {
    return C.veri && C.veri.statik ? k.url + '?v=' + encodeURIComponent(C.veri.hesaplandi || '') : k.url;
  }

  function getir(yenile) {
    if (!C.url) return statikGetir();
    const btn = $('#canliYenile');
    btn.disabled = true;
    pill('', C.veri ? 'Güncelleniyor…' : 'Canlı veri hesaplanıyor…');
    durumNotu(C.veri ? '' : 'Google Earth Engine’de güncel uydu verisi işleniyor; ilk hesaplama 30–90 saniye sürebilir.');
    const ctl = 'AbortController' in window ? new AbortController() : null;
    const sure = setTimeout(() => ctl && ctl.abort(), 150000);
    fetch(`${C.url}/api/canli?gun=${C.gun}${yenile ? '&yenile=1' : ''}`, { signal: ctl ? ctl.signal : undefined, cache: 'no-store' })
      .then((r) => r.json().then((j) => { if (!r.ok) throw new Error(j.ayrinti || j.hata || ('HTTP ' + r.status)); return j; }))
      .then(isle)
      .catch((e) => {
        pill('off', 'Canlı veri alınamadı');
        durumNotu(`<b>Canlı servise ulaşılamadı.</b> ${esc(e.name === 'AbortError' ? 'Yanıt çok uzun sürdü.' : e.message)}
          Birkaç dakika sonra “Yenile”ye basın. Sorun sürerse servis adresinin <code>/saglik</code> sayfasını açıp kontrol edin.`, true);
        if (!C.veri) { kpiCiz(null); $('#uyariKart').innerHTML = '<h3>Erken uyarı</h3><p class="muted">Veri alınamadı.</p>'; }
      })
      .finally(() => { clearTimeout(sure); btn.disabled = false; });
  }

  function isle(v) {
    C.veri = v;
    const zaman = new Date(v.hesaplandi);
    const saat = isNaN(zaman) ? '' : zaman.toLocaleString('tr-TR', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
    if (v.demo) pill('demo', 'Deneme modu · örnek sayılar');
    else if (v.statik) pill('on', 'Güncel · ' + saat + ' itibarıyla');
    else pill('on', 'Canlı · ' + saat + ' itibarıyla');
    katmanlariCiz(v.katmanlar || []);
    kpiCiz(v.sayilar, v.gun);
    uyariCiz(v.uyari, v.sayilar);
    katmanKartCiz();
    tazelikCiz(v, saat);
    const notlar = [];
    if (v.demo) notlar.push('<b>Deneme modu:</b> servis Earth Engine’e bağlanmadan çalışıyor; sayılar rastgele örnektir ve harita katmanı üretilmez.');
    if (v.statik && !v.demo) {
      const yas = (Date.now() - new Date(v.hesaplandi)) / 36e5;
      if (yas > 48) notlar.push('Katmanlar ' + Math.round(yas / 24) + ' gündür güncellenmedi; otomatik güncelleme çalışmıyor olabilir.');
    }
    if (v.ara) notlar.push('Bu gecenin harita karoları henüz tamamlanmadı; sayılar günceldir, harita bir önceki üretimden gösterilir.');
    if (v.havzaId && window.HAVZA) notlar.push('Ceyhan alt havzaları için haritalar Ceyhan geneli daha kaba çözünürlükte (≈120 m) ve yalnızca son 30 gün için üretilir; ayrıntılı (30 m, 15/30/60 gün) katmanlar Savrun pilot alanındadır.');
    if (v.sayi_hatasi) notlar.push('Özet sayılar bu kez hesaplanamadı (' + esc(v.sayi_hatasi) + '); haritalar yine de günceldir.');
    durumNotu(notlar.join('<br>'), notlar.some((n) => !/^Ceyhan alt havzaları için haritalar/.test(n)));
  }

  /* ---------- Katmanlar */
  function katmanlariCiz(liste) {
    const byId = {};
    liste.forEach((k) => { byId[k.id] = k; });
    C.byId = byId;
    C.ust.forEach((l) => C.map.removeLayer(l));
    C.ust = liste.filter((k) => k.ust && k.url).map((k) => L.tileLayer(karoUrl(k), karoAyar({ opacity: 1, zIndex: 650 })).addTo(C.map));
    const ids = SIRA.filter((id) => byId[id]).concat(liste.filter((k) => !k.ust && SIRA.indexOf(k.id) < 0).map((k) => k.id));
    if (!C.aktif || !byId[C.aktif]) {
      const lvl = C.veri.uyari ? C.veri.uyari.seviye : 0;
      C.aktif = lvl >= 1 && byId.baski ? 'baski' : (byId.ndvi ? 'ndvi' : ids[0]);
    }
    $('#canliKatmanlar').innerHTML = ids.map((id) => `<button class="lp${id === C.aktif ? ' is-on' : ''}" data-id="${esc(id)}" title="${esc(byId[id].ad)}"${byId[id].url ? '' : ' disabled'}>${esc(KISA[id] || byId[id].ad)}</button>`).join('');
    $('#canliKatmanlar').querySelectorAll('.lp').forEach((b) => b.addEventListener('click', () => { C.aktif = b.dataset.id; katmanSec(); }));
    katmanSec();
  }
  function katmanSec() {
    document.querySelectorAll('#canliKatmanlar .lp').forEach((b) => b.classList.toggle('is-on', b.dataset.id === C.aktif));
    if (C.katman) { C.map.removeLayer(C.katman); C.katman = null; }
    const k = C.byId && C.byId[C.aktif];
    lejantCiz(k);
    katmanKartCiz();
    if (!k || !k.url) return;
    C.hataKaro = 0;
    C.katman = L.tileLayer(karoUrl(k), karoAyar({ opacity: C.opak, zIndex: 400 }))
      .on('tileerror', () => {
        if (!(C.veri && C.veri.statik) && ++C.hataKaro === 6) durumNotu('Harita karoları yüklenemedi; karo bağlantısının süresi dolmuş olabilir. “Yenile”ye basın.', true);
      })
      .addTo(C.map);
  }
  function lejantCiz(k) {
    const el = $('#canliLejant');
    if (!k) { el.innerHTML = ''; return; }
    const l = k.lejant;
    let h = `<b style="color:var(--ink)">${esc(k.ad)}</b>`;
    if (l && l.palette) {
      const ramp = 'linear-gradient(90deg,' + l.palette.map((c) => '#' + c).join(',') + ')';
      h += ` <span>${num(l.min, l.max <= 1 ? 1 : 0)}${esc(l.birim || '')}</span><span class="ramp" style="background:${ramp}"></span><span>${num(l.max, l.max <= 1 ? 1 : 0)}${esc(l.birim || '')}</span>`;
    } else if (l && l.siniflar) {
      h += l.siniflar.map((c) => `<span style="display:inline-flex;align-items:center;gap:4px"><span class="sw" style="background:#${esc(c.renk)}"></span>${esc(c.etiket)}</span>`).join('') + `<span>${esc(l.birim || '')}</span>`;
    } else if (l && l.renk) {
      h += ` <span class="sw" style="background:#${esc(l.renk)}"></span><span>${esc(l.etiket || '')}</span>`;
    }
    el.innerHTML = h;
  }

  /* ---------- Sayılar */
  function degisim(simdi, once, d, birim, tersYon) {
    if (simdi == null || once == null) return '<span class="flat">önceki dönem verisi yok</span>';
    const fark = simdi - once;
    if (Math.abs(fark) < Math.pow(10, -d) / 2) return '<span class="flat">önceki döneme göre değişmedi</span>';
    const iyi = tersYon ? fark < 0 : fark > 0;
    return `<span class="${iyi ? 'up' : 'down'}">${fark > 0 ? '▲' : '▼'} ${num(Math.abs(fark), d)}${birim} önceki döneme göre</span>`;
  }
  // CHIRPS yağışı GEE'ye gecikmeli gelir; kartta gerçek tarih aralığı yazılır (ör. “1 Eyl – 30 Eyl”)
  function kisaTarih(t) { const d = new Date(String(t) + 'T00:00:00'); return isNaN(d) ? esc(t) : d.toLocaleDateString('tr-TR', { day: 'numeric', month: 'short' }); }
  function kpiCiz(s, gun) {
    const kart = (l, v, d) => `<div class="stat glass"><div class="stat-l">${l}</div><div class="stat-v">${v}</div><div class="stat-d">${d}</div></div>`;
    if (!s) {
      $('#canliKpi').innerHTML = [['Bitki örtüsü (NDVI)'], ['Yağış'], ['Geçici su alanı'], ['72 saatlik tahmin']]
        .map(([l]) => kart(l, '—', '<span class="flat">canlı veri bekleniyor</span>')).join('');
      return;
    }
    $('#canliKpi').innerHTML = [
      kart('Bitki örtüsü (NDVI, ort.)', num(s.ndvi, 2), degisim(s.ndvi, s.ndvi_once, 2, '', false)),
      kart(s.yagis_bas ? `Yağış (${kisaTarih(s.yagis_bas)} – ${kisaTarih(s.yagis_son)})` : `Yağış (son ${gun || C.gun} gün)`, num(s.yagis, 0) + ' <small>mm</small>',
        s.anomali == null ? degisim(s.yagis, s.yagis_once, 0, ' mm', false) : `<span class="${s.anomali >= 0 ? 'up' : 'down'}">normalin ${s.anomali >= 0 ? '%' + num(s.anomali, 0) + ' üstünde' : '%' + num(-s.anomali, 0) + ' altında'}</span>`),
      kart('Olası geçici su alanı', num(s.su_km2, 2) + ' <small>km²</small>', '<span class="flat">Sentinel-1 radar, son ' + (gun || C.gun) + ' gün</span>'),
      kart('72 saatlik yağış tahmini', num(s.f72, 0) + ' <small>mm</small>', `<span class="flat">24 s: ${num(s.f24, 0)} · 48 s: ${num(s.f48, 0)} mm</span>`)
    ].join('');
  }
  function uyariCiz(u, s) {
    const el = $('#uyariKart');
    if (!u || !s) { el.innerHTML = '<h3>Erken uyarı</h3><p class="muted">Uyarı düzeyi bu kez hesaplanamadı.</p>'; return; }
    const aciklama = ['Önümüzdeki 72 saatte belirgin bir taşkın sinyali yok.', 'Yağış izlenmeli; dere yataklarına yakın çalışmalarda dikkat.',
      'Yerel birimler hazırlıklı olmalı; düşük kesimlerde su birikmesi olası.', 'Taşkın olasılığı yüksek; resmî uyarıları yakından izleyin.'][u.seviye];
    const e = u.esikler || {};
    el.className = 'card warn-card';
    el.innerHTML = `<h3>Erken uyarı (72 saat)</h3>
      <div class="lvl"><div class="badge lv${u.seviye}">${u.seviye}</div><div><div class="lvl-name">${esc(u.ad)}</div><div class="small">${aciklama}</div></div></div>
      <div class="rows">
        <div><span>72 s tahmini yağış (GFS)</span><b>${num(s.f72, 0)} mm</b></div>
        <div><span>Toprak nemi (SMAP, kök bölgesi)</span><b>${s.nem_n > 0 ? num(s.nem, 2) : '—'}</b></div>
        <div><span>Taşkın duyarlılığı (FSI ort.)</span><b>${num(s.fsi, 2)}</b></div>
        <div><span>Eşikler (mm)</span><b>${num(e.izleme, 0)} · ${num(e.hazirlik, 0)} · ${num(e.yuksek, 0)}</b></div>
      </div>
      ${u.neden && u.neden.length ? `<p class="note">Düzeyi artıran: ${u.neden.map(esc).join(', ')}.</p>` : ''}
      <p class="note">Araştırma göstergesidir, resmî uyarı değildir. Resmî uyarılar: MGM ve AFAD.</p>`;
  }
  // Sağdaki bilgi kartı seçili katmana ve döneme göre değişir (katman veya dönem değişince yeniden çizilir)
  function notrDegisim(simdi, once, d, birim) {
    if (simdi == null || once == null) return '<span class="flat">önceki dönem verisi yok</span>';
    const fark = simdi - once;
    if (Math.abs(fark) < Math.pow(10, -d) / 2) return '<span class="flat">değişmedi</span>';
    return `<b>${fark > 0 ? '▲ +' : '▼ −'}${num(Math.abs(fark), d)}${birim}</b>`;
  }
  // Arazi örtüsü kartı: sınıfların alanı ve payı, önceki döneme göre pay değişimi (yüzde puan)
  const DW = [['Su', '419bdf'], ['Ağaç', '397d49'], ['Çayır / mera', '88b053'], ['Sulak alan bitkisi', '7a87c6'], ['Tarım', 'e49635'],
    ['Çalılık', 'dfc35a'], ['Yerleşim', 'c4281b'], ['Çıplak alan', 'a59b8f'], ['Kar / buz', 'b39fe1']];
  function ortuKart(s, gun) {
    const n = (h) => { const o = {}; let t = 0; Object.keys(h || {}).forEach((k) => { t += Number(h[k]) || 0; }); Object.keys(h || {}).forEach((k) => { o[k] = 100 * (Number(h[k]) || 0) / (t || 1); }); return t ? o : null; };
    const p = n(s.ortu), q = n(s.ortu_once);
    const r = [];
    if (p) {
      Object.keys(p).filter((k) => DW[k] && p[k] >= 0.5).sort((a, b) => p[b] - p[a]).forEach((k) => {
        const km2 = s.alan_km2 ? ' · ' + num(p[k] * s.alan_km2 / 100, 0) + ' km²' : '';
        const d = q && q[k] != null ? p[k] - q[k] : null;
        const fark = d == null || Math.abs(d) < 0.5 ? '' : ` <span class="fark">${d > 0 ? '▲' : '▼'} ${num(Math.abs(d), 1)}</span>`;
        r.push([`<span class="sw" style="background:#${DW[k][1]}"></span>${DW[k][0]}`, `<b>%${num(p[k], p[k] < 10 ? 1 : 0)}${km2}</b>${fark}`]);
      });
      if (s.dwn != null) r.push(['Kullanılan Dynamic World görüntüsü', num(s.dwn, 0)]);
    } else r.push(['Sınıf alanları', 'bir sonraki gece güncellemesinde eklenecek']);
    return { b: 'Arazi örtüsü', r, n: 'Dynamic World, her Sentinel-2 görüntüsü için yapay zekâ ile üretilen 10 m’lik arazi örtüsü sınıflamasıdır; harita, dönemdeki görüntülerde en sık görülen sınıfı gösterir; dönem boyunca bulut nedeniyle hiç görülemeyen pikseller son 120 günün (gerekirse son 1 yılın) baskın sınıfıyla doldurulur. Oklar, önceki ' + gun + ' güne göre pay değişimidir (yüzde puan); kısa dönemdeki değişimler hasat, bulut ve mevsimden etkilenebilir.' };
  }
  function katmanKartCiz() {
    const el = $('#katmanKart');
    if (!el) return;
    const v = C.veri || {}, s = v.sayilar || {}, gun = v.gun || C.gun, id = C.aktif;
    const k = C.byId && C.byId[id];
    const tarih = (t) => { const d = new Date(String(t) + 'T00:00:00'); return isNaN(d) ? '—' : d.toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric' }); };
    const km = (x) => x == null ? null : num(x, x < 10 ? 1 : 0) + ' km²' + (s.alan_km2 ? ' (%' + num(100 * x / s.alan_km2, x / s.alan_km2 < 0.1 ? 1 : 0) + ')' : '');
    const yagisAralik = s.yagis_bas ? `${kisaTarih(s.yagis_bas)} – ${kisaTarih(s.yagis_son)}` : `son ${gun} gün`;
    const KART = {
      uydu: { b: 'Uydu görüntüsü', r: [['Son Sentinel-2 görüntüsü', tarih(s.s2_son)], ['Kullanılan optik görüntü', num(s.s2n, 0)], ['Dönem', 'son ' + gun + ' gün']],
        n: 'Seçilen dönemdeki Sentinel-2 görüntülerinin bulut ve gölgeden arındırılmış piksellerinin ortancasıyla oluşturulan gerçek renkli bileşimdir.' },
      ndvi: { b: 'Bitki örtüsü (NDVI)', r: [['Ortalama NDVI', num(s.ndvi, 2)], ['Önceki döneme göre', degisim(s.ndvi, s.ndvi_once, 2, '', false)], ['Seyrek örtü (NDVI < 0,3)', km(s.ndvi_seyrek_km2)]],
        n: 'NDVI 0–1 arasındadır: 0,3’ün altı seyrek örtü veya çıplak toprak, 0,6’nın üstü yoğun bitki örtüsüdür. Değer mevsime göre doğal olarak değişir.' },
      dndvi: { b: 'Bitki örtüsü değişimi', r: [['Ortalama değişim', s.ndvi != null && s.ndvi_once != null ? notrDegisim(s.ndvi, s.ndvi_once, 2, ' NDVI') : '—'],
          ['Bu dönem / önceki dönem', `${num(s.ndvi, 2)} / ${num(s.ndvi_once, 2)}`], ['Belirgin azalma (≤ −0,05)', km(s.dndvi_azalan_km2)], ['Belirgin artış (≥ +0,05)', km(s.dndvi_artan_km2)]],
        n: `Son ${gun} gün, önceki ${gun} günle karşılaştırılır. Kırmızı alanlarda bitki örtüsü azalmış (hasat, kuruma, yangın, toprak işleme), yeşil alanlarda artmıştır (yeni ürün, yağış sonrası canlanma).` },
      erozyon: { b: 'Toprak kaybı (erozyon)', r: [['Ortalama potansiyel kayıp', s.erozyon == null ? '—' : num(s.erozyon, 1) + ' t/ha/yıl'], ['Önceki döneme göre', degisim(s.erozyon, s.erozyon_once, 1, ' t/ha', true)],
          ['10 t/ha/yıl üzeri alan', km(s.erozyon_yuksek_km2)]],
        n: 'RUSLE ile, bugünkü bitki örtüsüne (Sentinel-2) göre hesaplanır; yağış, toprak ve eğim uzun dönemlidir. Koruma uygulaması (P) hesaba katılmaz, ölçülmüş kayıp değil göreli bir tahmindir.' },
      yagis: { b: 'Yağış toplamı', r: [['Alan ortalaması', num(s.yagis, 0) + ' mm'], ['Tarih aralığı', yagisAralik], ['Önceki döneme göre', notrDegisim(s.yagis, s.yagis_once, 0, ' mm')], ['En yüksek günlük yağış (ort.)', num(s.en_yuksek_gunluk, 0) + ' mm']],
        n: 'CHIRPS günlük yağışı GEE’ye yaklaşık 1–2 ay gecikmeyle eklenir; bu nedenle pencere, verinin bittiği tarihe göre kaydırılır ve gerçek tarih aralığı gösterilir.' },
      anomali: { b: 'Yağış anomalisi', r: [['Normale göre', s.anomali == null ? '—' : `<b>${s.anomali >= 0 ? '%' + num(s.anomali, 0) + ' fazla' : '%' + num(-s.anomali, 0) + ' az'}</b>`], ['Dönem yağışı', num(s.yagis, 0) + ' mm'], ['Tarih aralığı', yagisAralik]],
        n: 'Normal, aynı takvim aralığının uzun dönem (CHIRPS) ortalamasıdır. Kahverengi alanlar normalden kurak, yeşil-mavi alanlar normalden yağışlıdır.' },
      su: { b: 'Olası geçici su alanı', r: [['Su gibi görünen alan', km(s.su_km2)], ['Kullanılan radar görüntüsü', num(s.s1n, 0)], ['Dönem', 'son ' + gun + ' gün']],
        n: 'Sentinel-1 radarında su gibi görünen, ancak kalıcı su yüzeyi olmayan düz ve alçak alanlardır. Islak toprak, gölge ve düz yüzeyler yanlış alarm verebilir; saha bilgisiyle doğrulanmalıdır.' },
      fsi: { b: 'Taşkın duyarlılığı (FSI)', r: [['Ortalama FSI', num(s.fsi, 2)], ['Yüksek duyarlılık (FSI ≥ 0,6)', km(s.fsi_yuksek_km2)], ['Aşırı yağış (P95, günlük)', s.p95 == null ? '—' : num(s.p95, 0) + ' mm']],
        n: 'Topoğrafik ıslaklık, aşırı yağış, drenaja yükseklik, eğri numarası ve bitki örtüsü eksikliğinin AHS ağırlıklı birleşimidir (0–1). Yalnızca bitki örtüsü bileşeni güncel olduğundan dönemle az değişir.' },
      baski: { b: 'Beklenen taşkın baskısı (72 saat)', r: [['Uyarı düzeyi', v.uyari ? `<b>${num(v.uyari.seviye, 0)} · ${esc(v.uyari.ad)}</b>` : '—'], ['72 s tahmini yağış (GFS)', num(s.f72, 0) + ' mm'],
          ['Ortalama baskı (0–1)', s.baski == null ? null : num(s.baski, 2)], ['Toprak nemi (SMAP, kök bölgesi)', s.nem_n > 0 ? num(s.nem, 2) : '—']],
        n: 'Taşkın duyarlılığı, 72 saatlik tahmini yağışın en yüksek eşiğe oranı ve toprak nemiyle çarpılarak bulunur; yağış beklenmiyorsa baskı sıfıra yakındır.' },
      tahmin: { b: '72 saatlik yağış tahmini', r: [['İlk 24 saat', num(s.f24, 0) + ' mm'], ['İlk 48 saat', num(s.f48, 0) + ' mm'], ['72 saat toplamı', num(s.f72, 0) + ' mm'], ['GFS çalışması', s.gfs_calisma ? esc(s.gfs_calisma) + ' UTC' : '—']],
        n: 'NOAA GFS tahmininin alt havza ortalamasıdır. Yaklaşık 28 km çözünürlüğü yerel sağanakları temsil etmez; resmî tahminler için MGM’yi izleyin.' }
    };
    if (id === 'ortu') KART.ortu = ortuKart(s, gun);
    const kart = KART[id];
    if (!kart) { el.innerHTML = `<h3>${esc(k ? k.ad : 'Katman')}</h3><p class="muted">Bu katman için özet bilgi yok.</p>`; return; }
    if (!v.sayilar) { el.innerHTML = `<h3>${kart.b}</h3><p class="muted">Özet sayılar bu dönem için hesaplanamadı; harita yine de günceldir.</p>`; return; }
    const satirlar = kart.r.filter((r) => r[1] != null).map(([a, b]) => `<div><span>${a}</span>${/^<(b|span)/.test(b) ? '<span class="deger">' + b + '</span>' : '<b>' + b + '</b>'}</div>`).join('');
    const etiket = id === 'tahmin' || id === 'baski' ? 'önümüzdeki 72 saat' : 'son ' + gun + ' gün';
    el.innerHTML = `<h3>${kart.b} <span class="kart-donem">${etiket}</span></h3><div class="rows">${satirlar}</div><p class="note">${kart.n}</p>`;
  }
  function tazelikCiz(v, saat) {
    const s = v.sayilar || {};
    const tr = (t) => { if (!t) return '—'; const d = new Date(t.length > 10 ? t.replace(' ', 'T') + 'Z' : t + 'T00:00:00'); return isNaN(d) ? esc(t) : d.toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric' }); };
    const trk = (t) => { const d = new Date(t + 'T00:00:00'); return isNaN(d) ? esc(t) : d.toLocaleDateString('tr-TR', { day: 'numeric', month: 'short' }); };
    const satir = (a, b) => `<li><span>${a}</span><span>${b}</span></li>`;
    $('#tazelik').innerHTML = [
      satir('Hesaplandı', esc(saat) || '—'),
      satir('Son Sentinel-2', tr(s.s2_son)),
      satir('Kullanılan görüntü', `${num(s.s2n, 0)} optik · ${num(s.s1n, 0)} radar`),
      satir('Yağış (CHIRPS)', s.yagis_bas ? `${trk(s.yagis_bas)} – ${trk(s.yagis_son)}` : '—'),
      satir('Tahmin (GFS)', s.gfs_calisma ? esc(s.gfs_calisma) + ' UTC' : '—'),
      satir('Alan', (window.HAVZA ? esc(HAVZA.ad(havzaId())) + ' · ' : '') + (s.alan_km2 ? num(s.alan_km2, 0) + ' km²' : '—'))
    ].join('');
  }

  /* ---------- Başlat */
  function baslat(ayar) {
    if (C.map) return;
    C.url = servisAdresi(ayar);
    haritaKur();
    $('#canliGun').addEventListener('change', (e) => { C.gun = Number(e.target.value) || 30; getir(false); });
    $('#canliYenile').addEventListener('click', () => getir(true));
    $('#canliOpak').addEventListener('input', (e) => { C.opak = Number(e.target.value); if (C.katman) C.katman.setOpacity(C.opak); });
    document.addEventListener('havza:degis', () => {
      if (C.map && window.HAVZA) C.map.fitBounds(HAVZA.sinirlar(), { padding: [12, 12] });
      getir(false);
    });
    const basla = () => getir(false);
    if (window.HAVZA) HAVZA.hazir.then(basla); else basla();
    C.zamanlayici = setInterval(() => { if (!document.hidden) getir(false); }, YENILE_DK * 60000);
  }
  document.addEventListener('savrun:ayar', (e) => baslat(e.detail));
  // app.js ayarları yükleyemezse (ör. dosya yok) yine de başla
  window.addEventListener('load', () => setTimeout(() => baslat(window.SAVRUN_AYAR || {}), 1500));
})();
