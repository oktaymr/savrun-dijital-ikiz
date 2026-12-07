'use strict';
// InVEST SDR girdileri: GEE v18.6 ile AYNI tanımlar (R, K, NDVI, S1–S5 aday alanları) Savrun için 30 m UTM ızgarasında GeoTIFF olarak indirilir.
// Ayarlar v18.6 varsayılanlarıdır: 30 günlük NDVI penceresi, vadi tabanını izleyen riparyan tampon, koridor 30 m, kıyı şeridi 20 m,
// tarım şeridi 20 m (v18.3: tarım piksellerinde yalnız bu şerit), HAND ≤ 3 m, yerleşim tamponu 0 m, kalıcı su hariç, Dynamic World kapalı,
// maskeler kesin 0/1 (kesin01), akarsu uzaklığı 1.000 m yarıçapla.
// NDVI penceresi GEE uygulamasının çalıştırıldığı ana bağlıdır ([T − 30 gün, T]). T tam bilinmediği için PENCERELER içindeki aday
// pencerelerin her biri için aday alanlar uygulamadaki gibi hesaplanır (EPSG:32637, 30 m) ve uygulamanın raporladığı değerlerle
// (BEKLENEN) karşılaştırılır; birebir tutan pencere seçilir, hiçbiri tutmazsa betik hata verir ve girdi yazılmaz.
// Çalıştırma: EE_ANAHTAR_DOSYASI=... CIKTI=dizin [PENCERELER='[["bas","son"],...]'] [BEKLENEN='757,154,...'] node sdr-girdi.js
const fs = require('fs');
const path = require('path');
const ee = require('@google/earthengine');
const { baslat } = require('./kimlik');
const { kFaktoru, varlikDenetle } = require('./toprak-k');

const CIKTI = path.resolve(process.env.CIKTI || 'sdr_girdi');
const GUN = 30;
// v18.6 çalıştırması: 7.12.2026. Sentinel-2 bu alan üzerinden ≈ 08:30 UTC'de geçer; sınır günlerindeki görüntünün pencereye girip
// girmemesine göre üç olası görüntü kümesi vardır (T 08:30 UTC'den önce / sonra, 7.12 görüntüsü kataloğa girmiş / girmemiş).
const PENCERELER = process.env.PENCERELER ? JSON.parse(process.env.PENCERELER) : [
  ['2026-11-07T12:00:00Z', '2026-12-07T00:00:00Z'],
  ['2026-11-07T12:00:00Z', '2026-12-07T12:00:00Z'],
  ['2026-11-07T00:00:00Z', '2026-12-07T00:00:00Z']];
// Uygulama raporu (7.12.2026, ha): riparyan koridor, ham adaylar (riparyan, yamaç, agroforestry, sulak alan), birleşik; atanmış (ayrık) adaylar (yamaç, agroforestry, sulak alan)
const BEKLENEN_AD = ['koridor', 'rip', 'upl', 'agro', 'wet', 'birlesik', 'upl_atanmis', 'agro_atanmis', 'wet_atanmis'];
const BEKLENEN = (process.env.BEKLENEN || '757,154,3228,8198,1313,12762,3220,8132,1255').split(',').map(Number);
const TOLERANS = 1.0;   // ha (rapor değerleri tam sayıya yuvarlanmıştır)
// Peyzaj analizindeki ızgara (EPSG:32636, 30 m; havza + 3 km tampon)
const CRS = 'EPSG:32636', TR = [30, 0, 755100, 0, -30, 4195950], BOYUT = '1408x2259';
const STREAM_ASSET = 'projects/oktayyl/assets/akarsu';
const AYAR = { bufW: 30, coreW: 20, agriW: 20, hMax: 3, settleBuf: 0, FLOODPLAIN_M: 500, surum: 'v18.6' };

const hesapla = (o) => new Promise((res, rej) => o.evaluate((v, e) => (e ? rej(new Error(e)) : res(v))));
// GEE uygulamasının “Dışa aktar” sekmesinden EPSG:32637 / 30 m ile indirilen Savrun GeoTIFF'lerinin ızgarası (makale Şekil 8 ile aynı)
const IZGARA_37 = { crs: 'EPSG:32637', crs_transform: [30, 0, 226320, 0, -30, 4191240], dimensions: '1319x1989' };
const urlAl = (img, ad, iz) => new Promise((res, rej) => img.getDownloadURL(Object.assign({ name: ad, format: 'GEO_TIFF' }, iz || { crs: CRS, crs_transform: TR, dimensions: BOYUT }),
  (u, e) => (e ? rej(new Error(e)) : res(u))));

async function indir(img, ad, iz) {
  const url = await urlAl(img, ad, iz);
  for (let d = 1; d <= 5; d++) {
    const h = {}; const tok = ee.data.getAuthToken && ee.data.getAuthToken(); if (tok) h.Authorization = tok;
    let r;
    try { r = await fetch(url, { headers: h, signal: AbortSignal.timeout(900000) }); } catch (e) { console.log(ad, 'deneme', d, 'ağ:', e.message, e.cause && e.cause.code); await new Promise((s) => setTimeout(s, 5000 * d)); continue; }
    if (r.ok) { const b = Buffer.from(await r.arrayBuffer()); fs.writeFileSync(path.join(CIKTI, ad + '.tif'), b); console.log(ad, (b.length / 1e6).toFixed(1), 'MB'); return; }
    const m = (await r.text().catch(() => '')).slice(0, 200); console.log(ad, 'deneme', d, r.status, m);
    await new Promise((s) => setTimeout(s, 5000 * d));
  }
  throw new Error(ad + ' indirilemedi');
}

async function main() {
  await baslat(ee, process.env.EE_PROJE);
  fs.mkdirSync(CIKTI, { recursive: true });
  const lev9 = ee.FeatureCollection('WWF/HydroSHEDS/v1/Basins/hybas_9');
  const geom = lev9.filterBounds(ee.Geometry.Point([36.12, 37.52])).geometry();
  const dem = ee.Image('USGS/SRTMGL1_003');
  const slopeRad = ee.Terrain.slope(dem).multiply(Math.PI / 180);
  const slopePct = slopeRad.tan().multiply(100);
  const hnd = ee.Image('MERIT/Hydro/v1_0_1').select('hnd');
  const wc = ee.ImageCollection('ESA/WorldCover/v200').first().select('Map');
  const chirps = ee.ImageCollection('UCSB-CHG/CHIRPS/DAILY');
  const gsw = ee.Image('JRC/GSW1_4/GlobalSurfaceWater').select('occurrence');

  // --- R (Renard & Freimund 1994; CHIRPS 2000–2024 aylık ortalamalarının toplamı)
  // Σ_ay ortalama(aylık toplam) = 2000–2024 toplam yağışı / 25 (tam yıllar için matematiksel olarak aynı; bellek dostu)
  const Pann = chirps.filterDate('2000-01-01', '2025-01-01').sum().divide(25).reproject(chirps.first().projection());   // CHIRPS'in kendi ızgarasında
  const R = Pann.expression('P <= 850 ? 0.0483 * pow(P, 1.61) : 587.8 - 1.219 * P + 0.004105 * P * P', { P: Pann }).rename('R');
  // --- K (v18.2: Savrun'da Cebel vd. 2013 bölgesel K, dışında EPIC; SI birimi t·ha·h·ha⁻¹·MJ⁻¹·mm⁻¹) – toprak-k.js
  const toprakVarlik = await varlikDenetle(ee);
  if (!toprakVarlik) console.warn('UYARI: SDR girdisindeki K her yerde EPIC olacak.');
  const K = kFaktoru(ee, toprakVarlik);

  // --- NDVI (v18.1 computeWindow; kırpılmadan, tüm ızgarada)
  const maskS2 = (img) => { const s = img.select('SCL'); return img.updateMask(s.neq(0).and(s.neq(1)).and(s.neq(3)).and(s.neq(8)).and(s.neq(9)).and(s.neq(10)).and(s.neq(11))); };
  const bolge = geom.buffer(3500);
  const s2all = ee.ImageCollection('COPERNICUS/S2_SR_HARMONIZED').filterBounds(bolge).filter(ee.Filter.lt('CLOUDY_PIXEL_PERCENTAGE', 40));
  // v18.6 computeWindow: boş pencerede bantsız median() hatasını önleyen tamamen maskeli görüntü (görüntü varsa sonuç değişmez)
  const s2bos = ee.Image.constant([0, 0]).rename(['B8', 'B4']).toUint16().updateMask(0);
  const pencereNdvi = (bas, son) => {
    const wEnd = ee.Date(son), wStart = ee.Date(bas);
    const s2r = s2all.filterDate(wStart, wEnd);
    const s2use = ee.ImageCollection(ee.Algorithms.If(s2r.size().gt(0), s2r, s2all.filterDate(wEnd.advance(-90, 'day'), wEnd)));
    return { s2r, ndvi: s2use.map(maskS2).select(['B8', 'B4']).merge(ee.ImageCollection([s2bos])).median().normalizedDifference(['B8', 'B4']).rename('NDVI') };
  };
  const ndviYil = s2all.filterDate('2025-01-01', '2026-01-01').map((i) => maskS2(i).normalizedDifference(['B8', 'B4'])).median().rename('NDVI');   // tek bantlı medyan (bellek dostu)

  // --- Akarsu: kullanıcı varlığı, okunamazsa HydroSHEDS (v18.1 yedek seçeneği)
  let akarsuKaynak = STREAM_ASSET, streams;
  try { const n = await hesapla(ee.FeatureCollection(STREAM_ASSET).filterBounds(geom).size()); if (!n) throw new Error('boş'); streams = ee.FeatureCollection(STREAM_ASSET).filterBounds(geom); }
  catch (e) { akarsuKaynak = 'WWF/HydroSHEDS/v1/FreeFlowingRivers (' + String(e.message).slice(0, 80) + ')'; streams = ee.FeatureCollection('WWF/HydroSHEDS/v1/FreeFlowingRivers').filterBounds(geom); }
  console.log('akarsu:', akarsuKaynak);

  // --- Aday alanlar (v18.6 ctxBase + feasibleMask, varsayılan ayarlar)
  const kesin01 = (img) => ee.Image(0).where(img.mask().gte(0.5).and(img.unmask(0).neq(0)), 1).toByte().setDefaultProjection(wc.projection());
  const inAOI = kesin01(ee.Image.constant(1).setDefaultProjection(wc.projection()).clip(geom));
  const sGeom = streams.geometry().intersection(geom, 100);
  const inBuf = (m) => kesin01(ee.Image.constant(1).setDefaultProjection(wc.projection()).clip(sGeom.buffer(m, 10)));
  const valley = inAOI.and(hnd.lte(AYAR.hMax).unmask(0)).and(slopePct.lte(10)).and(inBuf(AYAR.bufW)).unmask(0);
  const cw = Math.min(AYAR.coreW, AYAR.bufW), aw = Math.min(AYAR.agriW, AYAR.bufW);
  const riparianRaw = inAOI.and(wc.eq(40).not().and(inBuf(cw).or(valley)).or(wc.eq(40).and(inBuf(aw)))).unmask(0);   // v18.3: tarımda yalnız tarım şeridi
  const riparianPressure = wc.eq(40).or(wc.eq(60)).unmask(0);
  const built = wc.eq(50).unmask(0).clip(geom);                    // yerleşim tamponu 0 m: yalnızca ESA pikselleri
  const water = gsw.unmask(0).gte(50).or(wc.eq(80));
  const ok = kesin01(built.or(water).clip(geom)).not();
  const eligible = ok.and(wc.neq(80)).and(wc.neq(90)).and(wc.neq(95)).and(inAOI).unmask(0);
  const corridor = riparianRaw.and(ok).and(eligible).unmask(0);
  const dist = streams.distance(Math.max(AYAR.FLOODPLAIN_M + 200, 1000), 10);
  const ripRaw = riparianRaw.and(eligible).and(riparianPressure).unmask(0);
  const natural = wc.eq(20).or(wc.eq(30)).or(wc.eq(60));
  const agroRaw = eligible.and(wc.eq(40)).and(slopePct.gt(3)).and(slopePct.lte(20)).unmask(0);
  const wetRaw = eligible.and(hnd.lte(2.5).unmask(0)).and(slopePct.lte(3)).and(dist.lte(AYAR.FLOODPLAIN_M).unmask(0))
    .and(wc.eq(30).or(wc.eq(40)).or(wc.eq(60))).unmask(0);
  const notRip = ripRaw.not();
  const uplOf = (nd) => eligible.and(natural).and(slopePct.gte(8)).and(nd.clip(geom).lt(0.35)).unmask(0);   // uygulamada NDVI alt havzaya kırpılır

  // --- Aday pencereler: alanlar uygulamanın NbS ön elemesindeki gibi (EPSG:32637, 30 m, alt havza sınırında kısmi piksel ağırlığı)
  const pxHa = ee.Image.pixelArea().divide(1e4);
  let secilen = null; const denetim = [];
  for (const [bas, son] of PENCERELER) {
    const p = pencereNdvi(bas, son), upl = uplOf(p.ndvi);
    const yigin = ee.Image.cat([corridor, ripRaw, upl, agroRaw, wetRaw, ripRaw.or(upl).or(agroRaw).or(wetRaw), upl.and(notRip), agroRaw.and(notRip), wetRaw.and(notRip)]
      .map((m, i) => ee.Image(m).unmask(0).multiply(pxHa).rename(BEKLENEN_AD[i]))).clip(geom);
    const [a, tarihler] = await Promise.all([
      hesapla(yigin.reduceRegion({ reducer: ee.Reducer.sum(), geometry: geom, crs: 'EPSG:32637', scale: 30, maxPixels: 1e10, bestEffort: false, tileScale: 8 })),
      hesapla(p.s2r.aggregate_array('system:time_start'))]);
    const v = BEKLENEN_AD.map((k) => a[k]), sapma = Math.max(...v.map((x, i) => Math.abs(x - BEKLENEN[i])));
    const kayit = { bas, son, s2_goruntu: tarihler.length, s2_tarihler: [...new Set(tarihler.map((t) => new Date(t).toISOString().slice(0, 10)))].sort(),
      alan_ha: Object.fromEntries(BEKLENEN_AD.map((k, i) => [k, Math.round(v[i] * 10) / 10])), azami_sapma_ha: Math.round(sapma * 100) / 100 };
    denetim.push(kayit); console.log('pencere', JSON.stringify(kayit));
    if (sapma <= TOLERANS && (!secilen || sapma < secilen.kayit.azami_sapma_ha)) secilen = { p, upl, kayit };
  }
  if (!secilen) {
    console.error('HATA: hiçbir pencere uygulama raporundaki alanları vermedi (beklenen ' + BEKLENEN.join(', ') + ' ha). Girdi yazılmadı.');
    process.exit(1);
  }
  console.log('seçilen pencere:', secilen.kayit.bas, '→', secilen.kayit.son);
  const ndvi = secilen.p.ndvi, uplRaw = secilen.upl;
  // 1 riparyan, 2 yamaç, 3 agroforestry, 4 sulak alan (atanmış maskeler ayrıktır; riparyan baskın)
  const tur = ee.Image(0).where(wetRaw.and(notRip), 4).where(agroRaw.and(notRip), 3).where(uplRaw.and(notRip), 2).where(ripRaw, 1).toByte().rename('TUR');

  // NDVI üst sınırı: orman piksellerinde NDVI p95 (v18.6 ensureCap ile aynı)
  let cap = await hesapla(ee.Number(ndvi.clip(geom).updateMask(wc.eq(10)).reduceRegion({ reducer: ee.Reducer.percentile([95]), geometry: geom, scale: 30, maxPixels: 1e9, bestEffort: true, tileScale: 4 }).get('NDVI'))).catch(() => null);
  if (cap === null || cap === undefined) cap = 0.75;
  const s2n = secilen.kayit.s2_goruntu;
  console.log('cap', cap, 's2 görüntü', s2n);

  await indir(dem.toFloat(), 'dem_srtm');
  await indir(R.toFloat(), 'R');
  await indir(K.toFloat(), 'K');
  await indir(ndvi.toFloat(), 'ndvi_pencere');
  await indir(wc.toByte(), 'worldcover');
  // Atanmış aday maskeleri ayrı ayrı (bellek): yerelde tur = 1 riparyan > 2 yamaç > 3 agroforestry > 4 sulak alan önceliğiyle birleştirilir
  await indir(ripRaw.toByte(), 'aday_rip');
  await indir(uplRaw.and(notRip).toByte(), 'aday_upl');
  await indir(agroRaw.and(notRip).toByte(), 'aday_agro');
  await indir(wetRaw.and(notRip).toByte(), 'aday_wet');
  // Atanmış (ayrık) tür, uygulamanın dışa aktarım ızgarasında: portföy birimleriyle kesişince “NbS portföy · Müdahale türü (1–4)” rasterını verir
  await indir(tur.clip(geom).toByte(), 'tur_32637', IZGARA_37);
  // Aynı ızgarada NDVI: S0/S5 C·P katmanları yerelde uygulamanın applyRules kurallarıyla üretilir (makale Şekil 5)
  await indir(ndvi.clip(geom).toFloat(), 'ndvi_32637', IZGARA_37);
  await indir(ndviYil.toFloat(), 'ndvi_2025').catch((e) => console.log('UYARI: ndvi_2025 alınamadı (duyarlılık analizi atlanır):', e.message));
  fs.writeFileSync(path.join(CIKTI, 'bilgi.json'), JSON.stringify({ pencere: [secilen.kayit.bas, secilen.kayit.son, GUN], cap, s2_goruntu: s2n, akarsu: akarsuKaynak,
    aday_ha: secilen.kayit.alan_ha, pencere_denetimi: denetim, beklenen_ha: Object.fromEntries(BEKLENEN_AD.map((k, i) => [k, BEKLENEN[i]])), ayar: AYAR,
    izgara: { crs: CRS, transform: TR, boyut: BOYUT }, uretim: new Date().toISOString() }, null, 1));
  console.log('tamam');
}
main().catch((e) => { console.error(e.stack || e); process.exit(1); });
