/* Savrun Dijital İkiz – canlı izleme modülü
   Cloud Run'daki "savrun-canli-servis"ten (Google Earth Engine) güncel harita karoları ve özet sayıları alır.
   Servis adresi data/ayarlar.json → "canli_servis_url". Deneme için adres çubuğuna ?servis=http://localhost:8080 eklenebilir. */
(function () {
  'use strict';
  const $ = (s) => document.querySelector(s);
  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = (v, d) => (v == null || !isFinite(v)) ? '—' : Number(v).toLocaleString('tr-TR', { minimumFractionDigits: d, maximumFractionDigits: d });
  const SIRA = ['baski', 'tahmin', 'ndvi', 'dndvi', 'erozyon', 'yagis', 'anomali', 'su', 'fsi', 'uydu'];
  const KISA = { baski: 'Taşkın baskısı (72 s)', tahmin: 'Yağış tahmini (72 s)', ndvi: 'Bitki örtüsü', dndvi: 'Bitki örtüsü değişimi', erozyon: 'Toprak kaybı (erozyon)',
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
  function statikGetir() {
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
    erozyonCiz(v.sayilar);
    tazelikCiz(v, saat);
    const notlar = [];
    if (v.demo) notlar.push('<b>Deneme modu:</b> servis Earth Engine’e bağlanmadan çalışıyor; sayılar rastgele örnektir ve harita katmanı üretilmez.');
    if (v.statik && !v.demo) {
      const yas = (Date.now() - new Date(v.hesaplandi)) / 36e5;
      if (yas > 48) notlar.push('Katmanlar ' + Math.round(yas / 24) + ' gündür güncellenmedi; otomatik güncelleme çalışmıyor olabilir.');
    }
    if (v.sayi_hatasi) notlar.push('Özet sayılar bu kez hesaplanamadı (' + esc(v.sayi_hatasi) + '); haritalar yine de günceldir.');
    durumNotu(notlar.join('<br>'), !!notlar.length);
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
        <div><span>Toprak nemi (SMAP, üst katman)</span><b>${s.nem_n > 0 ? num(s.nem, 2) : '—'}</b></div>
        <div><span>Taşkın duyarlılığı (FSI ort.)</span><b>${num(s.fsi, 2)}</b></div>
        <div><span>Eşikler (mm)</span><b>${num(e.izleme, 0)} · ${num(e.hazirlik, 0)} · ${num(e.yuksek, 0)}</b></div>
      </div>
      ${u.neden && u.neden.length ? `<p class="note">Düzeyi artıran: ${u.neden.map(esc).join(', ')}.</p>` : ''}
      <p class="note">Araştırma göstergesidir, resmî uyarı değildir. Resmî uyarılar: MGM ve AFAD.</p>`;
  }
  function erozyonCiz(s) {
    const el = $('#erozyonKart');
    if (!el) return;
    if (!s || s.erozyon == null) { el.innerHTML = '<h3>Toprak kaybı</h3><p class="muted">Bu dönem için henüz hesaplanmadı; bir sonraki gece güncellemesinde eklenecek.</p>'; return; }
    const pay = s.alan_km2 ? 100 * (s.erozyon_yuksek_km2 || 0) / s.alan_km2 : null;
    el.innerHTML = `<h3>Toprak kaybı (erozyon)</h3>
      <div class="rows">
        <div><span>Ortalama potansiyel kayıp</span><b>${num(s.erozyon, 1)} t/ha/yıl</b></div>
        <div><span>Önceki döneme göre</span>${degisim(s.erozyon, s.erozyon_once, 1, ' t/ha', true)}</div>
        <div><span>10 t/ha/yıl üzeri alan</span><b>${num(s.erozyon_yuksek_km2, 0)} km²${pay == null ? '' : ' (%' + num(pay, 0) + ')'}</b></div>
      </div>
      <p class="note">RUSLE ile, bugünkü bitki örtüsüne (Sentinel-2) göre hesaplanır; yağış, toprak ve eğim uzun dönemlidir. Koruma uygulaması (P) hesaba katılmaz, ölçülmüş kayıp değil göreli bir tahmindir.</p>`;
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
      satir('Alan', s.alan_km2 ? num(s.alan_km2, 0) + ' km²' : '—')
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
    getir(false);
    C.zamanlayici = setInterval(() => { if (!document.hidden) getir(false); }, YENILE_DK * 60000);
  }
  document.addEventListener('savrun:ayar', (e) => baslat(e.detail));
  // app.js ayarları yükleyemezse (ör. dosya yok) yine de başla
  window.addEventListener('load', () => setTimeout(() => baslat(window.SAVRUN_AYAR || {}), 1500));
})();
