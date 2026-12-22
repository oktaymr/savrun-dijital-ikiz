/* Savrun Dijital İkiz – site betiği (v18: bütünleşik NbS öncelik ve faz planı).
   Veri: data/ klasöründeki gerçek GEE çıktıları; yoksa data/ornek/ (sentetik, ÖRNEK etiketiyle).
   Sıralama algoritması GEE uygulamasındaki (v18.6; v18.0’dan beri değişmedi) pctRank / ripOrder / rankType ile birebir aynıdır. */
'use strict';

const TYPES = [
  { id: 1, k: 'rip',  name: 'Riparyan restorasyon',        short: 'Riparyan',     color: '#4f9d84', q: [0, 1] },
  { id: 2, k: 'upl',  name: 'Yamaçta doğal gençleştirme',  short: 'Yamaç',        color: '#e9a15b', q: [1, 1] },
  { id: 3, k: 'agro', name: 'Agroforestry / kontur tarımı', short: 'Agroforestry', color: '#cdb44e', q: [0, 0] },
  { id: 4, k: 'wet',  name: 'Taşkın ovası / sulak alan',    short: 'Sulak alan',   color: '#5ba3cf', q: [1, 0] }
];
const PCRIT = {
  rip: [{ k: 'gap', w: .20, short: 'Örtü açığı', name: 'Örtü açığı (tarım + çıplak payı)', col: 'ortu_acigi' },
        { k: 'ndef', w: .10, short: 'Zayıf örtü', name: 'Bitki örtüsü zayıflığı (1 − NDVI)', col: 'ndvi_eksigi' },
        { k: 'ero', w: .20, short: 'Erozyon', name: 'Yakın yamaçlarda erozyon', col: 'erozyon' },
        { k: 'spi', w: .15, short: 'Akış gücü', name: 'Akış gücü (SPI)', col: 'spi' },
        { k: 'hyd', w: .15, short: 'Hidroloji', name: 'Hidrolojik duyarlılık', col: 'hidroloji' },
        { k: 'pop', w: .10, short: 'Maruziyet', name: 'Nüfus maruziyeti', col: 'nufus', log: true },
        { k: 'size', w: .10, short: 'Ölçek', name: 'Uygulanabilir ölçek (ha)', col: 'aday_ha' }],
  upl: [{ k: 'ero', w: .30, short: 'Erozyon', name: 'Erozyon baskısı', col: 'erozyon' },
        { k: 'slp', w: .15, short: 'Eğim', name: 'Ortalama eğim', col: 'egim' },
        { k: 'ndef', w: .15, short: 'Zayıf örtü', name: 'Bitki örtüsü açığı', col: 'ndvi_eksigi' },
        { k: 'con', w: .20, short: 'Bağlantı', name: 'Akarsuya bağlantı', col: 'baglanti' },
        { k: 'pop', w: .10, short: 'Maruziyet', name: 'Nüfus maruziyeti', col: 'nufus', log: true },
        { k: 'size', w: .10, short: 'Ölçek', name: 'Uygulanabilir ölçek (ha)', col: 'aday_ha' }],
  agro: [{ k: 'ero', w: .35, short: 'Erozyon', name: 'Erozyon baskısı', col: 'erozyon' },
         { k: 'slp', w: .15, short: 'Eğim', name: 'Ortalama eğim', col: 'egim' },
         { k: 'con', w: .20, short: 'Bağlantı', name: 'Akarsuya bağlantı', col: 'baglanti' },
         { k: 'ndef', w: .10, short: 'Zayıf örtü', name: 'Bitki örtüsü açığı', col: 'ndvi_eksigi' },
         { k: 'pop', w: .10, short: 'Maruziyet', name: 'Nüfus maruziyeti', col: 'nufus', log: true },
         { k: 'size', w: .10, short: 'Ölçek', name: 'Uygulanabilir ölçek (ha)', col: 'aday_ha' }],
  wet: [{ k: 'hyd', w: .30, short: 'Hidroloji', name: 'Hidrolojik duyarlılık', col: 'hidroloji' },
        { k: 'hand', w: .15, short: 'Alçaklık', name: 'Alçaklık (düşük HAND)', col: 'hand', inv: true },
        { k: 'con', w: .15, short: 'Bağlantı', name: 'Akarsuya bağlantı', col: 'baglanti' },
        { k: 'pop', w: .20, short: 'Maruziyet', name: 'Nüfus maruziyeti', col: 'nufus', log: true },
        { k: 'size', w: .20, short: 'Ölçek', name: 'Depolama ölçeği (ha)', col: 'aday_ha' }]
};
const FAZ_COL = ['#cfe8ee', '#c8553d', '#e5835c', '#f0ad7d', '#f6d2a4', '#fbecd6'];
const FAZ_AD = ['Eşik altı / koruma', 'Çok yüksek', 'Yüksek', 'Orta', 'Düşük', 'Çok düşük'];
// Senaryo numaraları (GEE v18.1 ve sonrası): S0 mevcut, S1 riparyan, S2 yamaç, S3 agroforestry, S4 sulak alan, S5 bütünleşik (dördü birlikte)
const SCN = ['S0', 'S1', 'S2', 'S3', 'S4', 'S5'];
const SCN_AD = { S0: 'S0 mevcut durum', S1: 'S1 riparyan', S2: 'S2 yamaç', S3: 'S3 agroforestry', S4: 'S4 sulak alan', S5: 'S5 bütünleşik' };
const SCN_COL = { S0: '#b8c4c0', S1: '#4f9d84', S2: '#e9a15b', S3: '#cdb44e', S4: '#5ba3cf', S5: '#9b6fb0' };
// v18.0 numaralamasıyla (S3 bütünleşik, S4 agroforestry, S5 sulak alan) hazırlanmış ozet.json dosyalarını yeni numaralara çevirir
function ozetNormalize(o) {
  if (!o || /^v18\.[1-9]/.test(o.numaralama || '')) return o || {};   // v18.1 ve sonrası yeni numaralamayı kullanır
  const m = { S3: 'S5', S4: 'S3', S5: 'S4' }, km = { s3: 's5', s4: 's3', s5: 's4' };
  if (o.senaryo) { const y = {}; Object.keys(o.senaryo).forEach((k) => { y[m[k] || k] = o.senaryo[k]; }); o.senaryo = y; }
  (o.kapsam || []).forEach((r, i) => { const y = {}; Object.keys(r).forEach((k) => { y[km[k] || k] = r[k]; }); o.kapsam[i] = y; });
  if (o.kpi && o.kpi.butunlesik_azalim_yuzde === undefined) o.kpi.butunlesik_azalim_yuzde = o.kpi.s3_azalim_yuzde;
  o.numaralama = 'v18.1';
  return o;
}
const nf = (x, d = 1) => (x === null || x === undefined || Number.isNaN(Number(x))) ? '—' :
  Number(x).toLocaleString('tr-TR', { minimumFractionDigits: d, maximumFractionDigits: d });
const $ = (s) => document.querySelector(s);

/* Bütün haritaların ortak altlığı: Copernicus GLO-30'dan üretilen gölgeli kabartma (img/kabartma*.webp) */
window.savrunKabartma = function (map) {
  const dis = L.latLngBounds([37.02, 35.35], [38.12, 36.90]), ic = L.latLngBounds([37.24, 35.84], [37.89, 36.42]);
  const o = { pane: 'tilePane', attribution: 'Kabartma: Copernicus GLO-30' };
  const g = L.layerGroup([L.imageOverlay('img/kabartma.webp', dis, Object.assign({ zIndex: 1 }, o)), L.imageOverlay('img/kabartma_ic.webp', ic, Object.assign({ zIndex: 2 }, o))]);
  const sinirla = () => { map.setMaxBounds(dis); map.setMinZoom(Math.min(10, map.getBoundsZoom(dis, true))); };
  g.on('add', () => { sinirla(); map.on('resize', sinirla); });
  g.on('remove', () => { map.off('resize', sinirla); map.setMaxBounds(null); map.setMinZoom(0); });
  return g;
};
const typeById = Object.fromEntries(TYPES.map((t) => [t.id, t]));
const typeByK = Object.fromEntries(TYPES.map((t) => [t.k, t]));

async function getJSON(paths) {
  for (const p of paths) {
    try { const r = await fetch(p, { cache: 'no-cache' }); if (r.ok) return { data: await r.json(), path: p }; } catch (e) { /* sıradaki */ }
  }
  return { data: null, path: null };
}

const S = { units: [], ornek: false, map: null, layer: null, byId: {}, official: true, colorBy: 'faz', show: { 1: true, 2: true, 3: true, 4: true }, W: {}, defaults: {} };

async function init() {
  setupNav();
  const [ayar, birim, ozet, sinir, akarsu, sdr, hk] = await Promise.all([
    getJSON(['data/ayarlar.json']),
    getJSON(['data/nbs_birimleri.geojson', 'data/riparyan_kesimleri.geojson', 'data/ornek/nbs_birimleri.geojson']),
    getJSON(['data/ozet.json', 'data/ornek/ozet.json']),
    getJSON(['data/savrun_sinir.geojson', 'data/ornek/savrun_sinir.geojson']),
    getJSON(['data/akarsu.geojson', 'data/ornek/akarsu.geojson']),
    getJSON(['data/sdr.json']),
    getJSON(['data/havza_karakteri.json'])
  ]);
  S.sdr = sdr.data;
  S.hk = hk.data;
  S.ornek = [birim, ozet].some((x) => x.path && x.path.includes('/ornek/'));
  $('#ornekBant').hidden = !S.ornek;
  if (S.ornek) $('#ornekBant').querySelector('.wrap').insertAdjacentHTML('beforeend', ' <button class="bant-kapat" aria-label="Kapat">×</button>');
  const kapat = $('.bant-kapat'); if (kapat) kapat.addEventListener('click', () => { $('#ornekBant').hidden = true; });
  S.ayar = ayar.data || {};
  S.ozet = ozetNormalize(ozet.data || {});
  if (S.ayar.atif) $('#citation').textContent = 'Atıf: ' + S.ayar.atif;
  if (S.ayar.kapak_fotograf_kredisi) $('#fotoKredi').textContent = 'Kapak fotoğrafı: ' + S.ayar.kapak_fotograf_kredisi;
  window.SAVRUN_AYAR = S.ayar;
  document.dispatchEvent(new CustomEvent('savrun:ayar', { detail: S.ayar }));
  renderKPIs();
  renderScenarios();
  renderSdr();
  renderHavza();
  renderR();
  renderPzSdr();
  renderApp();
  renderDownloads(birim.path, ozet.path);
  initMap(birim.data, sinir.data, akarsu.data);
}

/* ---------- Menü ve sekmeler */
function setupNav() {
  const bar = $('#topbar');
  const onScroll = () => bar.classList.toggle('solid', window.scrollY > 40);
  window.addEventListener('scroll', onScroll, { passive: true }); onScroll();
  const btn = $('.menu-btn'), nav = $('.nav');
  btn.addEventListener('click', () => { nav.classList.toggle('open'); btn.setAttribute('aria-expanded', nav.classList.contains('open')); });
  nav.querySelectorAll('a').forEach((a) => a.addEventListener('click', () => nav.classList.remove('open')));
  document.querySelectorAll('.tab').forEach((t) => t.addEventListener('click', () => {
    document.querySelectorAll('.tab').forEach((x) => x.classList.toggle('is-on', x === t));
    document.querySelectorAll('.tabpane').forEach((p) => p.classList.toggle('is-on', p.id === t.dataset.tab));
  }));
}

/* ---------- KPI */
function renderKPIs() {
  const k = S.ozet.kpi || {};
  const items = [
    [nf(k.alan_km2, 0) + ' km²', 'Savrun alt havza alanı'],
    [nf(k.akarsu_km, 0) + ' km', 'Değerlendirilen akarsu ağı'],
    [nf(k.faz1_ha, 0) + ' ha', 'Portföy Faz 1 alanı (dört tür)'],
    [k.butunlesik_azalim_yuzde == null ? '—' : '%' + nf(k.butunlesik_azalim_yuzde, 1), (k.butunlesik_etiket || 'Bütünleşik senaryo (S5) ile toprak kaybı azalımı (havza ort.)')]
  ];
  $('#kpis').innerHTML = items.map(([v, l]) => `<div class="kpi"><div class="kpi-v">${v}</div><div class="kpi-l">${l}</div></div>`).join('');
}

/* ---------- Sıralama (GEE v18.6 ile aynı) */
function pctRank(vals) {
  const n = vals.length, out = new Array(n);
  const idx = vals.map((v, j) => [v, j]).sort((a, b) => a[0] - b[0]);
  let i = 0;
  while (i < n) {
    let j = i;
    while (j + 1 < n && idx[j + 1][0] === idx[i][0]) j++;
    const r = n > 1 ? ((i + j) / 2) / (n - 1) : 1;
    for (let k = i; k <= j; k++) out[idx[k][1]] = r;
    i = j + 1;
  }
  return out;
}
function critVal(u, c) { const v = Number(u[c.col]); const x = Number.isFinite(v) ? v : 0; return c.log ? Math.log(1 + x) / Math.LN10 : (c.inv ? -x : x); }   // GEE v18 ile aynı ifade (bit düzeyinde eşitlik)
function ripOrder(el, pr, Wt, mode, crit) {
  let sw = 0; const Wu = {};
  crit.forEach((c) => { sw += Wt[c.k]; });
  crit.forEach((c) => { Wu[c.k] = sw > 0 ? Wt[c.k] / sw : 1 / crit.length; });
  const sc = el.map((r, i) => crit.reduce((s, c) => s + Wu[c.k] * pr[c.k][i], 0));
  const idx = el.map((r, i) => i).sort((a, b) => (sc[b] - sc[a]) || (el[b].aday_ha - el[a].aday_ha));
  let tot = 0, cum = 0; el.forEach((r) => { tot += r.aday_ha; });
  const faz = new Array(el.length);
  idx.forEach((i, p) => {
    faz[i] = mode === 0 ? (tot > 0 ? Math.min(5, Math.floor(5 * cum / tot) + 1) : 5) : Math.min(5, Math.floor(5 * p / el.length) + 1);
    cum += el[i].aday_ha;
  });
  return { sc, idx, faz, Wu, tot };
}
function rankAll() {
  const minHa = Number($('#minHa').value), mode = Number($('#fazMode').value);
  S.units.forEach((u) => { Object.assign(u, { r_sira: 0, r_faz: 0, r_puan: null, r_stab: null, r_driver: null, prs: null }); });
  TYPES.forEach((T) => {
    const crit = PCRIT[T.k], Wt = S.W[T.k];
    const el = S.units.filter((u) => u.tur === T.id && u.aday_ha >= minHa);
    if (!el.length) return;
    const pr = {}; crit.forEach((c) => { pr[c.k] = pctRank(el.map((u) => critVal(u, c))); });
    const b = ripOrder(el, pr, Wt, mode, crit);
    const alts = [Object.fromEntries(crit.map((c) => [c.k, 1]))];
    crit.forEach((c) => { if (Wt[c.k] > 0) alts.push(Object.fromEntries(crit.map((c2) => [c2.k, c2.k === c.k ? 0 : Wt[c2.k]]))); });
    const altF = alts.map((a) => ripOrder(el, pr, a, mode, crit).faz);
    b.idx.forEach((i, p) => {
      const u = el[i];
      let stay = 0; altF.forEach((f) => { if (f[i] <= b.faz[i]) stay++; });
      let best = crit[0], bv = -1; crit.forEach((c) => { const v = b.Wu[c.k] * pr[c.k][i]; if (v > bv) { bv = v; best = c; } });
      Object.assign(u, { r_sira: p + 1, r_faz: b.faz[i], r_puan: b.sc[i], r_stab: 100 * stay / altF.length, r_driver: best.short, prs: crit.map((c) => pr[c.k][i]) });
    });
  });
}

/* ---------- Harita */
function quadrant(geom, q) {
  const ring = geom.coordinates[0];
  const xs = ring.map((c) => c[0]), ys = ring.map((c) => c[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const mx = (x0 + x1) / 2, my = (y0 + y1) / 2, g = (x1 - x0) * 0.04;
  const ax = q[0] === 0 ? [x0 + g, mx - g / 2] : [mx + g / 2, x1 - g];
  const ay = q[1] === 0 ? [y0 + g, my - g / 2] : [my + g / 2, y1 - g];
  return { type: 'Polygon', coordinates: [[[ax[0], ay[0]], [ax[1], ay[0]], [ax[1], ay[1]], [ax[0], ay[1]], [ax[0], ay[0]]]] };
}
function initMap(fc, sinir, akarsu) {
  const map = L.map('map', { scrollWheelZoom: false, preferCanvas: true, zoomSnap: 0.25, zoomDelta: 0.5 });
  S.map = map;
  const osm = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 18, attribution: '© OpenStreetMap katkıcıları' });
  const sat = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', { maxZoom: 18, attribution: '© Esri, Maxar, Earthstar Geographics' });
  const topo = L.tileLayer('https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png', { maxZoom: 17, attribution: '© OpenTopoMap (CC-BY-SA), © OpenStreetMap' });
  const acik = savrunKabartma(map);
  acik.addTo(map);
  const overlays = {};
  if (sinir) overlays['Alt havza sınırı'] = L.geoJSON(sinir, { style: { color: '#0b2a32', weight: 2, fillColor: '#ffffff', fillOpacity: .62, interactive: false } }).addTo(map);
  if (akarsu) overlays['Akarsu ağı'] = L.geoJSON(akarsu, { style: { color: '#1684a3', weight: 1.6, opacity: .95 } }).addTo(map);
  if (!fc || !fc.features) { $('#rankStatus').textContent = 'Birim verisi bulunamadı (data/nbs_birimleri.geojson).'; map.setView([37.55, 36.15], 10); return; }
  S.units = fc.features.map((f, i) => {
    const p = Object.assign({}, f.properties);
    p.tur = Number(p.tur) || 1;                                 // v17 riparyan dosyası: tür alanı yok → riparyan
    p.id = String(p.birim_id ?? ((p.kesim_id ?? i) + '|' + p.tur));
    p.aday_ha = Number(p.aday_ha) || 0;
    ['ortu_acigi', 'ndvi_eksigi', 'erozyon', 'spi', 'hidroloji', 'egim', 'baglanti', 'hand', 'nufus'].forEach((c) => { if (Number(p[c]) === -1) p[c] = null; });
    p.o_sira = Number(p.sira) || 0; p.o_faz = Number(p.faz) || 0; p.o_puan = p.puan; p.o_stab = p.kararlilik;
    p.geometry = quadrant(f.geometry, typeById[p.tur].q);
    return p;
  });
  S.units.forEach((u) => { S.byId[u.id] = u; });
  S.layer = L.geoJSON({ type: 'FeatureCollection', features: S.units.map((u) => ({ type: 'Feature', geometry: u.geometry, properties: { id: u.id } })) }, {
    style: (f) => styleFor(S.byId[f.properties.id]),
    onEachFeature: (f, lyr) => { lyr.on('click', () => lyr.bindPopup(popupFor(S.byId[f.properties.id])).openPopup()); }
  }).addTo(map);
  overlays['NbS uygulama birimleri'] = S.layer;
  L.control.layers({ 'Kabartma': acik, 'Uydu': sat, 'Sokak': osm, 'Topoğrafya': topo }, overlays, { collapsed: true }).addTo(map);
  L.control.scale({ imperial: false }).addTo(map);
  map.fitBounds((sinir ? L.geoJSON(sinir) : S.layer).getBounds(), { padding: [10, 10] });
  map.on('focus', () => map.scrollWheelZoom.enable());
  map.on('blur', () => map.scrollWheelZoom.disable());
  buildControls();
  refresh();
}
function cur(u) {
  return S.official
    ? { sira: u.o_sira, faz: u.o_faz, puan: u.o_puan, stab: u.o_stab ?? u.r_stab, driver: u.r_driver }
    : { sira: u.r_sira, faz: u.r_faz, puan: u.r_puan, stab: u.r_stab, driver: u.r_driver };
}
function styleFor(u) {
  if (!u || !S.show[u.tur]) return { opacity: 0, fillOpacity: 0, weight: 0 };
  const c = cur(u), T = typeById[u.tur];
  if (S.colorBy === 'tur') return { color: T.color, weight: 0.4, fillColor: T.color, fillOpacity: c.faz ? 0.35 + 0.5 * (6 - c.faz) / 5 : 0.15 };
  return { color: c.faz === 1 ? T.color : 'rgba(11,42,50,.3)', weight: c.faz === 1 ? 1.4 : 0.4, fillColor: FAZ_COL[c.faz || 0], fillOpacity: c.faz ? 0.85 : 0.4 };
}
function popupFor(u) {
  const c = cur(u), T = typeById[u.tur], crit = PCRIT[T.k];
  const bars = u.prs ? crit.map((cr, j) => `<div class="row"><span>${cr.short}</span><span class="bar"><i style="width:${Math.round(100 * u.prs[j])}%"></i></span><span>${Math.round(100 * u.prs[j])}</span></div>`).join('') : '<p>Bu birim sıralamaya girmedi (aday alan eşiğin altında).</p>';
  return `<div class="pop"><h4 style="color:${T.color}">${T.name}</h4>
    <div><b>${c.faz ? 'Tür içi sıra ' + c.sira + ' · Faz ' + c.faz : 'Eşik altı / koruma'}</b></div>
    <div>Puan: <b>${c.puan == null || c.puan < 0 ? '—' : nf(c.puan, 3)}</b> · Kararlılık: <b>${c.stab == null ? '—' : '%' + nf(c.stab, 0)}</b></div>
    <div>Aday alan: <b>${nf(u.aday_ha, 2)} ha</b>${u.tur === 1 && u.koridor_ha != null ? ' / koridor ' + nf(u.koridor_ha, 2) + ' ha' : ''}</div>
    <div>Ana etken: <b>${c.driver || '—'}</b></div>
    <div style="margin:6px 0 2px;color:#55707a">Ölçütlerin yüzdelik sırası (0–100, tür içinde)</div>${bars}
    <div style="color:#55707a;margin-top:4px">${nf(u.lat, 4)}, ${nf(u.lon, 4)}</div></div>`;
}
function buildControls() {
  const W0 = (S.ozet.calistirma && S.ozet.calistirma.agirliklar) || {};
  TYPES.forEach((T) => {
    const w0 = W0[String(T.id)] || W0[T.k] || {};
    S.defaults[T.k] = Object.fromEntries(PCRIT[T.k].map((c) => [c.k, w0[c.col] ?? w0[c.k] ?? c.w]));
    S.W[T.k] = Object.assign({}, S.defaults[T.k]);
  });
  $('#typeChips').innerHTML = TYPES.map((T) => `<button class="chip" data-t="${T.id}"><i class="dot" style="background:${T.color}"></i>${T.short}</button>`).join('');
  document.querySelectorAll('#typeChips .chip').forEach((b) => b.addEventListener('click', () => {
    const t = Number(b.dataset.t); S.show[t] = !S.show[t]; b.classList.toggle('off', !S.show[t]); restyle();
  }));
  document.querySelectorAll('.seg-btn').forEach((b) => b.addEventListener('click', () => {
    document.querySelectorAll('.seg-btn').forEach((x) => x.classList.toggle('is-on', x === b)); S.colorBy = b.dataset.color; restyle(); renderLegend();
  }));
  const opts = TYPES.map((T) => `<option value="${T.k}">${T.name}</option>`).join('');
  $('#wType').innerHTML = opts; $('#topType').innerHTML = opts;
  $('#wType').addEventListener('change', renderSliders);
  $('#topType').addEventListener('change', renderTop);
  const calc = S.ozet.calistirma || {};
  if (calc.asgari_aday_ha) $('#minHa').value = calc.asgari_aday_ha;
  if (calc.faz_yontemi === 'birim_sayisi' || calc.faz_yontemi === 'kesim_sayisi') $('#fazMode').value = '1';
  const onChange = () => { S.official = false; refresh(); };
  $('#fazMode').addEventListener('change', onChange);
  $('#minHa').addEventListener('input', onChange);
  $('#resetW').addEventListener('click', () => {
    TYPES.forEach((T) => { S.W[T.k] = Object.assign({}, S.defaults[T.k]); });
    $('#minHa').value = calc.asgari_aday_ha || 0.5; $('#fazMode').value = (calc.faz_yontemi === 'birim_sayisi' || calc.faz_yontemi === 'kesim_sayisi') ? '1' : '0';
    S.official = true; renderSliders(); refresh();
  });
  renderSliders(); renderLegend();
}
function renderSliders() {
  const k = $('#wType').value;
  $('#sliders').innerHTML = PCRIT[k].map((c) => `<div class="slider"><div class="slider-top"><span>${c.name}</span><b id="wv_${c.k}">${nf(S.W[k][c.k], 2)}</b></div>
    <input type="range" data-k="${c.k}" min="0" max="1" step="0.05" value="${S.W[k][c.k]}" aria-label="${c.name} ağırlığı"></div>`).join('');
  document.querySelectorAll('#sliders input').forEach((inp) => inp.addEventListener('input', () => {
    S.W[k][inp.dataset.k] = Number(inp.value); $('#wv_' + inp.dataset.k).textContent = nf(Number(inp.value), 2);
    S.official = false; refresh();
  }));
}
function renderLegend() {
  $('#legend').innerHTML = S.colorBy === 'faz'
    ? [1, 2, 3, 4, 5].map((f) => `<span><i class="sw" style="background:${FAZ_COL[f]}"></i>Faz ${f} · ${FAZ_AD[f]}</span>`).join('') + `<span><i class="sw" style="background:${FAZ_COL[0]}"></i>${FAZ_AD[0]}</span>`
    : TYPES.map((T) => `<span><i class="sw" style="background:${T.color}"></i>${T.name}</span>`).join('') + '<span class="small">koyu = daha öncelikli faz</span>';
}
function restyle() { S.layer.setStyle((f) => styleFor(S.byId[f.properties.id])); }
function refresh() {
  $('#minHaOut').textContent = nf(Number($('#minHa').value), 1);
  rankAll();
  if (!S.units.some((u) => u.o_sira > 0)) S.official = false;
  restyle();
  const st = $('#rankStatus');
  st.classList.toggle('custom', !S.official);
  st.textContent = S.official ? 'Gösterilen: tezdeki (GEE) resmî sıralama.' : 'Gösterilen: sizin ağırlıklarınızla tarayıcıda yeniden hesaplanan sıralama (tezdeki sonuç değildir).';
  renderFazTable(); renderTop();
}
function renderFazTable() {
  const tot = {}; let grand = 0, cum = 0;
  const cell = (f, T) => S.units.filter((u) => u.tur === T.id && cur(u).faz === f).reduce((s, u) => s + u.aday_ha, 0);
  TYPES.forEach((T) => { tot[T.id] = [1, 2, 3, 4, 5].reduce((s, f) => s + cell(f, T), 0); grand += tot[T.id]; });
  const rows = [1, 2, 3, 4, 5].map((f) => {
    const v = TYPES.map((T) => cell(f, T)), s = v.reduce((a, b) => a + b, 0); cum += s;
    return `<tr><td title="${FAZ_AD[f]}"><span class="faz-pill" style="background:${FAZ_COL[f]};color:${f && f <= 2 ? '#fff' : '#5a3d1c'}">${f}</span></td>${v.map((x) => `<td>${nf(x, 0)}</td>`).join('')}<td><b>${nf(s, 0)}</b></td><td>${grand ? nf(100 * cum / grand, 0) : '—'}</td></tr>`;
  }).join('');
  $('#fazTable').innerHTML = `<thead><tr><th>Faz</th>${TYPES.map((T) => `<th><i class="sw" style="background:${T.color}"></i> ${T.k === 'agro' ? 'Agrof.' : T.short}</th>`).join('')}<th>Toplam</th><th>Küm.%</th></tr></thead><tbody>${rows}` +
    `<tr><td>Top.</td>${TYPES.map((T) => `<td>${nf(tot[T.id], 0)}</td>`).join('')}<td><b>${nf(grand, 0)}</b></td><td>100</td></tr></tbody>`;
  $('#fazBars').innerHTML = '<p class="note" style="margin:0 0 4px">Faz 1’in türlere dağılımı (ha)</p>' + barSVG(TYPES.map((T) => ({ label: T.short, v: cell(1, T), color: T.color })), { unit: ' ha', dec: 0 });
}
function renderTop() {
  const T = typeByK[$('#topType').value];
  const top = S.units.filter((u) => u.tur === T.id && cur(u).sira > 0).sort((a, b) => cur(a).sira - cur(b).sira).slice(0, 10);
  $('#topTable').innerHTML = '<thead><tr><th>Sıra</th><th>Faz</th><th>Puan</th><th>Aday ha</th><th>Ana etken</th><th>Kararlı %</th></tr></thead><tbody>' +
    (top.map((u) => { const c = cur(u); return `<tr data-id="${u.id}"><td>${c.sira}</td><td><span class="faz-pill" style="background:${FAZ_COL[c.faz]};color:${c.faz && c.faz <= 2 ? '#fff' : '#5a3d1c'}">${c.faz}</span></td><td>${nf(c.puan, 3)}</td><td>${nf(u.aday_ha, 1)}</td><td>${c.driver || '—'}</td><td>${nf(c.stab, 0)}</td></tr>`; }).join('') || '<tr><td colspan="6">Bu tür için birim yok.</td></tr>') + '</tbody>';
  document.querySelectorAll('#topTable tbody tr[data-id]').forEach((tr) => tr.addEventListener('click', () => {
    const u = S.byId[tr.dataset.id]; let target = null;
    if (!S.show[u.tur]) { S.show[u.tur] = true; document.querySelector(`#typeChips .chip[data-t="${u.tur}"]`).classList.remove('off'); restyle(); }
    S.layer.eachLayer((l) => { if (l.feature.properties.id === u.id) target = l; });
    if (target) { S.map.fitBounds(target.getBounds(), { maxZoom: 15 }); target.bindPopup(popupFor(u)).openPopup(); document.getElementById('map').scrollIntoView({ behavior: 'smooth', block: 'center' }); }
  }));
}

/* ---------- Basit SVG grafikler */
function barSVG(items, o = {}) {
  const max = o.max ?? Math.max(1e-9, ...items.map((i) => i.v || 0));
  const min = o.min ?? 0;
  return '<div class="cubuklar">' + items.map((it) => {
    const w = Math.max(0, 100 * (((it.v ?? min) - min) / (max - min)));
    return `<div class="cubuk"><span>${it.label}</span><div><i style="width:${w.toFixed(2)}%;background:${it.color || '#4f9d84'}"></i><b>${it.v == null ? '—' : nf(it.v, o.dec ?? 1) + (o.unit || '')}</b></div></div>`;
  }).join('') + '</div>';
}
function renderScenarios() {
  if (!S.ozet.senaryo) {                                        // gerçek veride senaryo sonuçları henüz eklenmemiş olabilir
    const bekle = '<p class="note">Senaryo sonuçları henüz eklenmedi. GEE uygulamasındaki Rapor metni <code>veri-hazirlama.html</code> ile <code>data/ozet.json</code> dosyasına aktarılınca burada görünecek.</p>';
    ['#chartLoss', '#chartFsi', '#chartArea', '#chartScope'].forEach((id) => { $(id).innerHTML = bekle; });
    $('#scenTable').innerHTML = '';
    $('#belirsizNote').textContent = '';
    return;
  }
  const s = S.ozet.senaryo || {};
  $('#chartLoss').innerHTML = barSVG(SCN.map((c) => ({ label: SCN_AD[c], v: s[c] ? s[c].goreli_kayip : null, color: SCN_COL[c] })), { max: 100, dec: 1 });
  const fs = SCN.map((c) => (s[c] ? s[c].fsi : null)).filter((x) => x != null);
  const fmin = fs.length ? Math.max(0, Math.min(...fs) - 0.02) : 0;
  $('#chartFsi').innerHTML = barSVG(SCN.map((c) => ({ label: SCN_AD[c], v: s[c] ? s[c].fsi : null, color: SCN_COL[c] })), { min: fmin, max: fs.length ? Math.max(...fs) : 1, dec: 3 }) +
    (fs.length ? `<p class="note">Eksen ${nf(fmin, 2)} değerinden başlar; farklar küçük olduğu için yakınlaştırılmıştır.</p>` : '');
  $('#chartArea').innerHTML = barSVG(SCN.filter((c) => c !== 'S0').map((c) => ({ label: SCN_AD[c], v: s[c] ? s[c].alan_ha : null, color: SCN_COL[c] })), { unit: ' ha', dec: 0 });
  const kap = S.ozet.kapsam || [];
  $('#chartScope').innerHTML = kap.length ? barSVG(kap.map((k) => ({ label: String(k.kapsam).replace('Yalnızca ', '').replace(' (üst sınır)', ''), v: k.s5, color: '#9b6fb0' })), { max: 100, dec: 1 }) : '<p class="note">Veri bekleniyor (ozet.json → kapsam).</p>';
  const b = S.ozet.belirsizlik;
  $('#belirsizNote').textContent = b ? `${S.ozet.calistirma && S.ozet.calistirma.kapsam ? S.ozet.calistirma.kapsam + '. ' : ''}Bütünleşik senaryo (S5) belirsizlik bandı (S0 = 100): temkinli ${nf(b.temkinli, 1)} · beklenen ${nf(b.baz, 1)} · iyimser ${nf(b.iyimser, 1)}.` : '';
  $('#scenTable').innerHTML = '<thead><tr><th>Senaryo</th><th>NDVI</th><th>C</th><th>Göreli kayıp</th>' + (S.sdr ? '<th>Akarsuya ulaşan sediment (SDR)</th>' : '') + '<th>FSI</th><th>Uygulanan alan (ha)</th></tr></thead><tbody>' +
    SCN.map((c) => { const r = s[c] || {}; const d = S.sdr && S.sdr.senaryo[c]; return `<tr><td><i class="sw" style="background:${SCN_COL[c]};margin-right:6px"></i>${SCN_AD[c]}</td><td>${nf(r.ndvi, 2)}</td><td>${nf(r.c, 2)}</td><td>${nf(r.goreli_kayip, 1)}</td>${S.sdr ? `<td>${d ? nf(d.goreli_ihracat, 1) : '—'}</td>` : ''}<td>${nf(r.fsi, 3)}</td><td>${nf(r.alan_ha, 0)}</td></tr>`; }).join('') + '</tbody>' +
    (S.sdr ? '<caption class="note" style="caption-side:bottom;text-align:left">Göreli kayıp ve akarsuya ulaşan sediment: S0 = 100.</caption>' : '');
}

/* ---------- InVEST SDR: akarsuya ulaşan sediment */
function renderSdr() {
  const d = S.sdr, box = $('#chartSdr');
  if (!box) return;
  if (!d || !d.senaryo) { box.innerHTML = '<p class="note">SDR sonuçları bulunamadı (data/sdr.json).</p>'; return; }
  const sc = d.senaryo, KAY = '#b9773b', IHR = '#1f6b2f';
  const sat = SCN.filter((c) => c !== 'S0' && sc[c]);
  const dar = box.clientWidth > 0 && box.clientWidth < 480;
  const W = dar ? Math.max(320, box.clientWidth) : 560, grupH = 50, padL = dar ? 104 : 128, padR = dar ? 44 : 70, H = sat.length * grupH + 36, bw = W - padL - padR;
  let svg = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Senaryolara göre göreli toprak kaybı ve akarsuya ulaşan sediment">`;
  const x100 = padL + bw;
  svg += `<line x1="${x100}" x2="${x100}" y1="4" y2="${H - 26}" stroke="#9aa5a1" stroke-dasharray="3 3"></line>`;
  sat.forEach((c, k) => {
    const y = 6 + k * grupH;
    svg += `<text x="${padL - 8}" y="${y + 25}" text-anchor="end">${SCN_AD[c]}</text>`;
    [[sc[c].goreli_kayip_sdr, KAY], [sc[c].goreli_ihracat, IHR]].forEach(([v, col], j) => {
      const yy = y + 4 + j * 20, w = bw * v / 100;
      svg += `<rect x="${padL}" y="${yy}" width="${w}" height="16" rx="4" fill="${col}"></rect><text x="${padL + w + 6}" y="${yy + 13}">${nf(v, 1)}</text>`;
    });
  });
  const yl = H - 14, lx = dar ? 8 : padL;
  svg +=
    `<rect x="${lx}" y="${yl - 9}" width="12" height="12" rx="3" fill="${KAY}"></rect><text x="${lx + 18}" y="${yl + 1}">Toprak kaybı</text>` +
    `<rect x="${lx + 112}" y="${yl - 9}" width="12" height="12" rx="3" fill="${IHR}"></rect><text x="${lx + 130}" y="${yl + 1}">Akarsuya ulaşan sediment</text></svg>`;
  box.innerHTML = svg;
  const s0 = sc.S0, s5 = sc.S5, es = d.akarsu_esigi_duyarliligi_S5_goreli_ihracat || {};
  const azS5 = s0.sediment_ihracati_t - s5.sediment_ihracati_t;
  const ka = (d.karakter_alanlari || []).slice().sort((a, b) => b.S5_ihracat_azalim_t - a.S5_ihracat_azalim_t);
  const ilk2 = ka.slice(0, 2), ilk2Pay = ilk2.reduce((t, a) => t + a.S5_ihracat_azalim_t, 0) / Math.max(1, ka.reduce((t, a) => t + a.S5_ihracat_azalim_t, 0)) * 100;
  const kn = d.kaya_notu || {};
  $('#sdrOzet').innerHTML = [
    `<b>Mevcut durum:</b> yılda yaklaşık ${nf(s0.toprak_kaybi_t / 1000, 0)} bin t toprak aşınıyor; bunun ${nf(s0.sediment_ihracati_t / 1000, 0)} bin t’u (%${nf(100 * d.sdr_orani_S0, 0)}) akarsuya ulaşıyor.`,
    `<b>Bütünleşik NbS (S5):</b> akarsuya ulaşan sediment %${nf(100 - s5.goreli_ihracat, 0)} azalıyor (yılda ≈ ${nf(azS5 / 1000, 0)} bin t). Bu, toprak kaybındaki azalmadan (%${nf(100 - s5.goreli_kayip_sdr, 0)}) fazladır: müdahaleler aşınan toprağın akarsuya ulaşmasını da kesiyor.`,
    `<b>Nerede:</b> iki karakter alanı (${ilk2.map((a) => a.kod + ' ' + a.ad).join(', ')}) azalmanın %${nf(ilk2Pay, 0)} kadarını sağlıyor: seyrek örtülü dik yamaçlarda doğal gençleştirme.`,
    `<b>Sağlamlık:</b> akarsu eşiği 300–3.000 hücre arasında değiştiğinde S5’in göreli sediment ihracatı (S0 = 100) ${nf(Math.min(es['300'], es['3000'], es['1000']), 0)}–${nf(Math.max(es['300'], es['3000'], es['1000']), 0)} arasında kalıyor.`,
    kn.azalimdaki_pay_yuzde ? `<b>Temkin:</b> TUCBS’de toprak sınıfı verilmemiş (büyük olasılıkla kaya/çıplak) alanların payı havza alanında yalnızca %${nf(kn.alan_yuzde, 0)}, S5 azalımında ise %${nf(kn.azalimdaki_pay_yuzde, 0)}; bunlar hariç tutulursa azalma ≈ %${nf(100 - kn.haric_S5_goreli_ihracat, 0)} olur.` : '',
    `<b>Riparyan ve sulak alan:</b> S1 ve S4’ün etkisi küçük görünüyor; aday alanları dar ve SDR, kıyı şeridinin sediment tutmasını ve dere yatağı aşınmasını tam temsil etmiyor.`
  ].filter(Boolean).map((t) => `<li>${t}</li>`).join('');
  $('#sdrNote').textContent = 'Mutlak değerler kalibre edilmemiştir; senaryolar karşılaştırmalı okunmalıdır. ' + (d.mutlak_not || '');
}

/* ---------- Havzanın biçimi (morfometri) ve iklimi (Bagnouls–Gaussen) */
function renderHavza() {
  const d = S.hk, tb = $('#morfTablo');
  if (!tb) return;
  if (!d) { tb.innerHTML = '<tr><td class="note">Veri bulunamadı (data/havza_karakteri.json).</td></tr>'; return; }
  const m = d.morfometri, e = m.esik || {}, e1 = e['1000'] || {}, e3 = e['300'] || {}, e30 = e['3000'] || {};
  const sat = [
    ['Alan, A', nf(m.A_km2, 1) + ' km²', m.A_vektor_utm36_km2 ? `GEE alanı; vektör sınır UTM 36N’de ${nf(m.A_vektor_utm36_km2, 1)} km²` : ''],
    ['Çevre, P', nf(m.P_km, 1) + ' km', ''],
    ['Havza uzunluğu, L<sub>b</sub>', nf(m.Lb_km, 1) + ' km', 'çıkıştan en uzak sınır noktasına'],
    ['Uzama oranı, R<sub>e</sub>', nf(m.Re, 2), m.Re < 0.5 ? 'çok uzun ve dar' : m.Re < 0.7 ? 'uzun' : 'yuvarlağa yakın'],
    ['Dairesellik oranı, R<sub>c</sub>', nf(m.Rc, 2), 'uzun biçim'],
    ['Biçim faktörü, F<sub>f</sub>', nf(m.Ff, 2), 'basık ama uzun süren taşkın'],
    ['Gravelius katsayısı, K<sub>c</sub>', nf(m.Kc, 2), 'daireden belirgin sapma'],
    ['Yükselti aralığı, H', `${nf(m.z_min, 0)}–${nf(m.z_max, 0)} m`, `fark ${nf(m.H_m, 0)} m`],
    ['Rölyef oranı, R<sub>h</sub>', nf(m.Rh, 3), ''],
    ['Hipsometrik integral, HI', nf(m.HI, 2), m.HI < 0.35 ? 'olgun–yaşlı evre; geniş ova' : 'olgun evre'],
    ['Ortalama eğim', nf(m.egim_ort_der, 1) + '°', ''],
    ['Drenaj yoğunluğu, D<sub>d</sub>', nf(e1.Dd, 2) + ' km/km²', `eşiğe bağlı: ${nf(e30.Dd, 2)}–${nf(e3.Dd, 2)}`],
    ['Strahler derecesi (en yüksek)', nf(e1.max_derece, 0), `${nf(e30.max_derece, 0)}–${nf(e3.max_derece, 0)}, eşiğe göre`],
    ['Çatallanma oranı, R<sub>b</sub>', nf(e1.Rb_horton, 1), e1.Rb_horton > 5 ? '> 5: yapısal denetim olası' : '3–5: olağan'],
    ['Pürüzlülük sayısı, R<sub>n</sub>', nf(m.Rn, 2), 'yüksek: dik ve parçalı'],
    ['En uzun akış yolu', nf(m.Lfp_km, 1) + ' km', `ortalama eğim %${nf(100 * m.S_fp, 1)}`],
    ['Toplanma süresi, T<sub>c</sub> (Kirpich)', '≈ ' + nf(m.Tc_kirpich_saat, 1) + ' sa', `10–85 eğimiyle ${nf(m.Tc_kirpich_1085_saat, 1)} sa`]
  ];
  tb.innerHTML = '<thead><tr><th>Parametre</th><th>Değer</th><th>Okuma</th></tr></thead><tbody>' +
    sat.map(([a, b, c]) => `<tr><td>${a}</td><td>${b}</td><td class="okuma">${c}</td></tr>`).join('') + '</tbody>';
  $('#morfNot').innerHTML = `SRTM 1″ (30 m), D8 akış yönü. D<sub>d</sub>, derece ve R<sub>b</sub> ${nf(e1.esik_km2, 1)} km² akarsu eşiğinde (aralık ${nf(e3.esik_km2, 2)}–${nf(e30.esik_km2, 1)} km²). ` +
    `Ova kesiminde SRTM akış yönleri sınırla tam örtüşmüyor: ana çıkışa akan SRTM havzası ${nf(m.A_srtm_km2, 0)} km² (sınırın %${nf(100 * m.sinirin_srtm_kapsami, 0)} kadarı). Kirpich küçük havzalar için türetildi; T<sub>c</sub> yalnızca büyüklük sırası verir.`;
  const k = d.iklim.kusak, sel = $('#ombroKusak');
  sel.innerHTML = Object.entries(k).map(([id, v]) => `<option value="${id}">${v.ad}</option>`).join('');
  sel.addEventListener('change', () => ciz(sel.value));
  const ciz = (id) => {
    const v = k[id], P = v.P_ay, T = v.T_ay, AY = ['O', 'Ş', 'M', 'N', 'M', 'H', 'T', 'A', 'E', 'E', 'K', 'A'], AYT = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
    const dar = $('#chartOmbro').clientWidth > 0 && $('#chartOmbro').clientWidth < 480, W = dar ? 350 : 760, H = dar ? 300 : 340, pl = 40, pr = 34, pt = 28, pb = dar ? 72 : 50, bw = (W - pl - pr) / 12;
    const ymax = Math.max(140, Math.ceil(Math.max(...P, ...T.map((t) => 2 * t)) / 20) * 20), ymin = Math.min(0, Math.floor(Math.min(...T.map((t) => 2 * t)) / 20) * 20);
    const Y = (mm) => pt + (H - pt - pb) * (ymax - mm) / (ymax - ymin), X = (i) => pl + bw * (i + 0.5);
    let s = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${v.ad} için ombrotermik diyagram">`;
    P.forEach((p, i) => { if (p <= 2 * T[i]) s += `<rect x="${pl + bw * i}" y="${pt}" width="${bw}" height="${H - pt - pb}" fill="#fbe8cf" style="rx:0"></rect>`; });
    for (let g = ymin; g <= ymax; g += 20) {
      s += `<line x1="${pl}" x2="${W - pr}" y1="${Y(g)}" y2="${Y(g)}" stroke="#d3dddd"></line><text x="${pl - 6}" y="${Y(g) + 4}" text-anchor="end">${g}</text>` +
        (g % 40 === 0 ? `<text x="${W - pr + 6}" y="${Y(g) + 4}">${g / 2}</text>` : '');
    }
    P.forEach((p, i) => { s += `<rect x="${X(i) - bw * 0.3}" y="${Y(p)}" width="${bw * 0.6}" height="${Math.max(0, Y(0) - Y(p))}" rx="4" fill="#5ba3cf"><title>${AYT[i]}: yağış ${nf(p, 0)} mm, sıcaklık ${nf(T[i], 1)} °C${p <= 2 * T[i] ? ' (kurak)' : ''}</title></rect>`; });
    s += `<polyline fill="none" stroke="#c4572a" stroke-width="2" points="${T.map((t, i) => X(i) + ',' + Y(2 * t)).join(' ')}"></polyline>`;
    T.forEach((t, i) => { s += `<circle cx="${X(i)}" cy="${Y(2 * t)}" r="4" fill="#c4572a" stroke="#fff" stroke-width="2"><title>${AYT[i]}: ${nf(t, 1)} °C</title></circle><text x="${X(i)}" y="${H - pb + 16}" text-anchor="middle">${AY[i]}</text>`; });
    s += `<text x="${pl - 6}" y="${pt - 14}" text-anchor="end">mm</text><text x="${W - pr + 6}" y="${pt - 14}">°C</text>`;
    const ly = H - (dar ? 34 : 12), kx = dar ? pl : pl + 350, ky = dar ? ly + 22 : ly;
    s += `<rect x="${pl}" y="${ly - 9}" width="12" height="12" rx="3" fill="#5ba3cf"></rect><text x="${pl + 18}" y="${ly + 1}">Yağış (mm)</text>` +
      `<line x1="${pl + 112}" x2="${pl + 132}" y1="${ly - 3}" y2="${ly - 3}" stroke="#c4572a" stroke-width="2"></line><text x="${pl + 138}" y="${ly + 1}">Sıcaklık (°C; 1 °C = 2 mm)</text>` +
      `<rect x="${kx}" y="${ky - 9}" width="12" height="12" rx="3" fill="#fbe8cf"></rect><text x="${kx + 18}" y="${ky + 1}">Kurak ay</text></svg>`;
    $('#chartOmbro').innerHTML = s;
    $('#ombroNot').innerHTML = `${v.ad}: ${nf(v.alan_km2, 0)} km², ortalama ${nf(v.z_ort, 0)} m. Yıllık yağış ${nf(v.P, 0)} mm, ortalama sıcaklık ${nf(v.T_ort, 1)} °C. ` +
      `<b>${v.kurak_aylar.length} kurak ay</b> (${v.kurak_aylar.join(', ')}; Bagnouls–Gaussen, P ≤ 2T). Modifiye Fournier İndeksi ${nf(v.MFI, 0)}.`;
  };
  ciz('havza');
}

/* ---------- Peyzaj karakter tipleri × SDR */
// SDR karakter alanı tablosunun toplam alanı (km²)
const kaToplam = () => ((S.sdr && S.sdr.karakter_alanlari) || []).reduce((t, a) => t + a.alan_ha, 0) / 100;
function renderPzSdr() {
  const box = $('#chartPzSdr'), d = S.hk && S.hk.peyzaj_sdr;
  if (!box) return;
  if (!d) { box.innerHTML = '<p class="note">Veri bulunamadı (data/havza_karakteri.json).</p>'; return; }
  const T = d.tipler, SER = [['alan_payi', 'Alan', '#b8c4c0'], ['S0_ihracat_payi', 'Sediment ihracatı (S0)', '#b9773b'], ['S5_azalim_payi', 'S5 azalımı', '#1f6b2f']];
  const dar = box.clientWidth > 0 && box.clientWidth < 480;
  const W = dar ? Math.max(320, box.clientWidth) : 560, padL = dar ? 104 : 132, padR = 44, gH = 50, H = T.length * gH + 34, bw = W - padL - padR;
  const mx = Math.max(...T.flatMap((t) => SER.map(([k]) => t[k])));
  let s = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Karakter tiplerinin alan, sediment ihracatı ve S5 azalımı payları">`;
  T.forEach((t, i) => {
    const y = 4 + i * gH;
    s += `<rect x="${padL - 22}" y="${y + 17}" width="10" height="10" rx="3" fill="${t.renk}" style="rx:3px"></rect><text x="${padL - 28}" y="${y + 26}" text-anchor="end">${t.kisa}</text>`;
    SER.forEach(([k, ad, c], j) => {
      const v = t[k], w = Math.max(1, bw * v / mx), yy = y + 2 + j * 14;
      s += `<rect x="${padL}" y="${yy}" width="${w}" height="11" fill="${c}" style="rx:3px"><title>${t.ad} — ${ad}: %${nf(v, 1)}</title></rect><text x="${padL + w + 5}" y="${yy + 10}" font-size="11">${nf(v, 1)}</text>`;
    });
  });
  const ly = H - 10; let lx = dar ? 6 : padL;
  SER.forEach(([, ad, c]) => { s += `<rect x="${lx}" y="${ly - 9}" width="11" height="11" fill="${c}" style="rx:3px"></rect><text x="${lx + 15}" y="${ly}">${ad}</text>`; lx += ad.length * 6.3 + 30; });
  box.innerHTML = s + '</svg>';
  const t1 = T.find((t) => t.no === 1), ova = T.filter((t) => t.no === 5 || t.no === 6);
  // yüksek sırtlar tipinin karakter alanları (SDR karakter alanı tablosu; adları tipin kısa adıyla başlar): en büyük iki alanın azalımdaki payı
  const kaT1 = ((S.sdr && S.sdr.karakter_alanlari) || []).filter((a) => String(a.ad).startsWith(t1.kisa)).sort((a, b) => b.S5_ihracat_azalim_t - a.S5_ihracat_azalim_t);
  const k2 = kaT1.slice(0, 2), kT = kaT1.reduce((t, a) => t + a.S5_ihracat_azalim_t, 0), k2Pay = kT > 0 ? 100 * k2.reduce((t, a) => t + a.S5_ihracat_azalim_t, 0) / kT : 0;
  $('#pzSdrOzet').innerHTML = [
    `<b>Küçük alan, büyük pay:</b> yüksek dağ sırtlarının payı alt havza alanında yalnızca %${nf(t1.alan_payi, 1)}, akarsuya ulaşan sedimentte ise %${nf(t1.S0_ihracat_payi, 0)} (${nf(t1.S0_ihracat_t_ha, 1)} t/ha/yıl; ortalamanın yaklaşık ${nf(t1.S0_ihracat_t_ha / d.ortalama_t_ha, 0)} katı).`,
    `<b>Etki de orada:</b> bütünleşik NbS’nin (S5) sediment azalımında bu tipin payı %${nf(t1.S5_azalim_payi, 0)}` + (k2.length === 2 ? `; bu azalımın %${nf(k2Pay, 0)} kadarı kuzeydeki iki karakter alanında (${k2.map((a) => a.kod).join(' ve ')}).` : '.'),
    `<b>Ova ve etek:</b> en geniş aday alan (agroforestry, sulak alan) ova ve etek tarım peyzajlarında, ama azalımdaki payları birlikte yalnızca %${nf(ova.reduce((a, t) => a + t.S5_azalim_payi, 0), 0)}.`,
    `<b>Temkin:</b> yüksek sırtların bir bölümü kayalık yüzey; model bunları aşınabilir toprak gibi ele aldığından buradaki azalım abartılı olabilir (bkz. <a href="#sdr">SDR</a>).`
  ].map((x) => `<li>${x}</li>`).join('');
  // Paylar birleştirilmiş 13 karakter alanından gelir; tip kartları ise bütün hücreleri sayar. En çok ayrışan tip örnek olarak yazılır.
  const ornek = T.find((t) => t.no === 3), toplamKm2 = kaToplam();
  $('#pzSdrNot').textContent = 'InVEST SDR, S0 ve S5. Paylar, 13 karakter alanının tiplere göre toplamıdır. Küçük parçalar çevresindeki karakter alanına katıldığı için buradaki alanlar yukarıdaki tip kartlarından farklıdır' +
    (ornek && toplamKm2 ? ` (${ornek.kisa} burada ${nf(ornek.alan_payi * toplamKm2 / 100, 0)} km²).` : '.');
}

/* ---------- R duyarlılığı: Renard–Freimund ve Arnoldus (MFI) */
// CORINE (1992) MFI sınıfları: < 60 çok düşük, 60–90 düşük, 90–120 orta, 120–160 yüksek, > 160 çok yüksek
const mfiSinif = (m) => (m < 60 ? 'çok düşük' : m < 90 ? 'düşük' : m < 120 ? 'orta' : m < 160 ? 'yüksek' : 'çok yüksek');
function renderR() {
  const d = S.hk;
  if (!d || !d.R_duyarliligi || !$('#rKutu')) return;
  $('#rKutu').hidden = false;
  const i = d.iklim, sc = d.R_duyarliligi.senaryo, s0 = sc.S0, s5 = sc.S5;
  $('#rOzet').innerHTML = [
    `<b>MFI’ya göre aşındırıcılık ${mfiSinif(i.MFI)}:</b> Modifiye Fournier İndeksi ${nf(i.MFI, 0)} (havza içinde ${nf(i.MFI_aralik[0], 0)}–${nf(i.MFI_aralik[1], 0)}); CORINE (1992) sınıflamasında “${mfiSinif(i.MFI)}”. Yağış kışa toplanmış, yaz kurak.`,
    `<b>İki formül, beş kat fark:</b> R, Renard–Freimund ile ${nf(i.R_rf, 0)}, Arnoldus (MFI) ile ${nf(i.R_mfi, 0)} MJ mm ha⁻¹ h⁻¹ yıl⁻¹.`,
    `<b>Mutlak miktar belirsiz:</b> akarsuya ulaşan sediment yılda ${nf(s0.ihracat_t_Rmfi / 1000, 1)}–${nf(s0.ihracat_t_Rrf / 1000, 1)} bin t; ortalama toprak kaybı ${nf(s0.usle_ort_Rmfi, 1)}–${nf(s0.usle_ort_Rrf, 1)} t/ha/yıl.`,
    `<b>Karşılaştırma sağlam:</b> S5’in azaltımı her iki R ile de aynı (%${nf(100 - s5.goreli_Rrf, 1)} ve %${nf(100 - s5.goreli_Rmfi, 1)}); senaryo sıralaması değişmiyor.`,
    `<b>Sonuç:</b> senaryolar karşılaştırmalı okunmalı; mutlak değerler için yerel yağış şiddeti (pluviograf) verisiyle kalibrasyon gerekli.`
  ].map((t) => `<li>${t}</li>`).join('');
  $('#rTablo').innerHTML = '<thead><tr><th>Senaryo</th><th>R<sub>RF</sub>, bin t/yıl</th><th>R<sub>MFI</sub>, bin t/yıl</th><th>S0 = 100 (RF / MFI)</th></tr></thead><tbody>' +
    SCN.filter((c) => sc[c]).map((c) => `<tr><td><i class="sw" style="background:${SCN_COL[c]};margin-right:6px"></i>${SCN_AD[c]}</td><td>${nf(sc[c].ihracat_t_Rrf / 1000, 1)}</td><td>${nf(sc[c].ihracat_t_Rmfi / 1000, 1)}</td><td>${nf(sc[c].goreli_Rrf, 1)} / ${nf(sc[c].goreli_Rmfi, 1)}</td></tr>`).join('') + '</tbody>';
}

/* ---------- GEE uygulaması ve indirmeler */
function renderApp() {
  const url = S.ayar.gee_app_url;
  $('#appFrame').innerHTML = url
    ? `<iframe src="${url}" title="Savrun Dijital İkiz – Google Earth Engine uygulaması" loading="lazy" allow="fullscreen"></iframe>`
    : `<div class="app-empty"><h3>Uygulama bağlantısı henüz eklenmedi</h3>
      <ol><li>Code Editor’da betiği açın → <b>Apps</b> → <b>New App</b> → <b>Publish</b>.</li>
      <li>Verilen <code>https://….projects.earthengine.app/view/…</code> adresini kopyalayın.</li>
      <li><code>data/ayarlar.json</code> dosyasındaki <code>gee_app_url</code> alanına yapıştırın; uygulama bu kutuda açılır.</li></ol></div>`;
}
function renderDownloads(birimPath, ozetPath) {
  const items = [];
  if (birimPath) items.push([birimPath, 'NbS uygulama birimleri (GeoJSON)']);
  if (ozetPath) items.push([ozetPath, 'Özet sonuçlar (JSON)']);
  if (S.sdr) items.push(['data/sdr.json', 'Sediment ihracatı, InVEST SDR (JSON)']);
  if (S.hk) items.push(['data/havza_karakteri.json', 'Morfometri, iklim ve R duyarlılığı (JSON)']);
  (S.ayar.indirmeler || []).forEach((d) => items.push([d.yol, d.ad]));
  $('#dlList').innerHTML = items.map(([p, n]) => `<li><a href="${p}" download>${n}</a><span>${p.split('/').pop()}</span></li>`).join('') || '<li>Henüz dosya yok.</li>';
  const c = S.ozet.calistirma;
  $('#runInfo').textContent = c ? `Çalıştırma: ${c.tarih || '—'} · dönem ${c.donem_gun || '—'} gün · birim ${c.birim_boyutu_m || c.kesim_boyutu_m || '—'} m · kapsam ${c.kapsam || c.riparyan_kapsam || '—'}${S.ornek ? ' · ÖRNEK VERİ' : ''}` : '';
}

document.addEventListener('DOMContentLoaded', init);
