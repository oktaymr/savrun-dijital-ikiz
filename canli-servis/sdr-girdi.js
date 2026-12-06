'use strict';
// InVEST SDR girdileri: GEE v18.1 ile AYNI tanımlar (R, K, NDVI, S5 aday alanları) Savrun için 30 m UTM ızgarasında GeoTIFF olarak indirilir.
// Ayarlar v18.1 varsayılanlarıdır: 30 günlük NDVI penceresi (bitiş 2026-12-05), vadi tabanını izleyen riparyan tampon, koridor 30 m,
// kıyı şeridi 20 m, tarım şeridi 20 m, HAND ≤ 3 m, yerleşim tamponu 0 m, kalıcı su hariç, Dynamic World kapalı.
// Çalıştırma: EE_ANAHTAR_DOSYASI=... CIKTI=dizin node sdr-girdi.js
const fs = require('fs');
const path = require('path');
const ee = require('@google/earthengine');
const { baslat } = require('./kimlik');

const CIKTI = path.resolve(process.env.CIKTI || 'sdr_girdi');
const PENCERE_SON = process.env.PENCERE_SON || '2026-12-05';
const GUN = 30;
// Peyzaj analizindeki ızgara (EPSG:32636, 30 m; havza + 3 km tampon)
const CRS = 'EPSG:32636', TR = [30, 0, 755100, 0, -30, 4195950], BOYUT = '1408x2259';
const STREAM_ASSET = 'projects/oktayyl/assets/akarsu';
const AYAR = { bufW: 30, coreW: 20, agriW: 20, hMax: 3, settleBuf: 0, FLOODPLAIN_M: 500 };

const hesapla = (o) => new Promise((res, rej) => o.evaluate((v, e) => (e ? rej(new Error(e)) : res(v))));
const urlAl = (img, ad) => new Promise((res, rej) => img.getDownloadURL({ name: ad, crs: CRS, crs_transform: TR, dimensions: BOYUT, format: 'GEO_TIFF' },
  (u, e) => (e ? rej(new Error(e)) : res(u))));

async function indir(img, ad) {
  const url = await urlAl(img, ad);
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
  // --- K (EPIC, OpenLandMap; SI birimi t·ha·h·ha⁻¹·MJ⁻¹·mm⁻¹)
  const sand = ee.Image('OpenLandMap/SOL/SOL_SAND-WFRACTION_USDA-3A1A1A_M/v02').select('b0');
  const clay = ee.Image('OpenLandMap/SOL/SOL_CLAY-WFRACTION_USDA-3A1A1A_M/v02').select('b0');
  const oc = ee.Image('OpenLandMap/SOL/SOL_ORGANIC-CARBON_USDA-6A1C_M/v02').select('b0').multiply(0.5);
  const silt = ee.Image(100).subtract(sand).subtract(clay).max(0);
  const K = ee.Image().expression(
    '(0.2 + 0.3 * exp(-0.256 * S * (1 - Si / 100))) * pow(Si / (Cl + Si), 0.3)' +
    ' * (1 - 0.25 * OC / (OC + exp(3.72 - 2.95 * OC)))' +
    ' * (1 - 0.7 * (1 - S / 100) / ((1 - S / 100) + exp(-5.51 + 22.9 * (1 - S / 100)))) * 0.1317', { S: sand, Si: silt, Cl: clay, OC: oc }).rename('K');

  // --- NDVI (v18.1 computeWindow; kırpılmadan, tüm ızgarada)
  const maskS2 = (img) => { const s = img.select('SCL'); return img.updateMask(s.neq(0).and(s.neq(1)).and(s.neq(3)).and(s.neq(8)).and(s.neq(9)).and(s.neq(10)).and(s.neq(11))); };
  const bolge = geom.buffer(3500);
  const s2all = ee.ImageCollection('COPERNICUS/S2_SR_HARMONIZED').filterBounds(bolge).filter(ee.Filter.lt('CLOUDY_PIXEL_PERCENTAGE', 40));
  const wEnd = ee.Date(PENCERE_SON), wStart = wEnd.advance(-GUN, 'day');
  const s2r = s2all.filterDate(wStart, wEnd);
  const s2use = ee.ImageCollection(ee.Algorithms.If(s2r.size().gt(0), s2r, s2all.filterDate(wEnd.advance(-90, 'day'), wEnd)));
  const ndvi = s2use.map(maskS2).median().normalizedDifference(['B8', 'B4']).rename('NDVI');
  const ndviYil = s2all.filterDate('2025-01-01', '2026-01-01').map((i) => maskS2(i).normalizedDifference(['B8', 'B4'])).median().rename('NDVI');   // tek bantlı medyan (bellek dostu)

  // --- Akarsu: kullanıcı varlığı, okunamazsa HydroSHEDS (v18.1 yedek seçeneği)
  let akarsuKaynak = STREAM_ASSET, streams;
  try { const n = await hesapla(ee.FeatureCollection(STREAM_ASSET).filterBounds(geom).size()); if (!n) throw new Error('boş'); streams = ee.FeatureCollection(STREAM_ASSET).filterBounds(geom); }
  catch (e) { akarsuKaynak = 'WWF/HydroSHEDS/v1/FreeFlowingRivers (' + String(e.message).slice(0, 80) + ')'; streams = ee.FeatureCollection('WWF/HydroSHEDS/v1/FreeFlowingRivers').filterBounds(geom); }
  console.log('akarsu:', akarsuKaynak);

  // --- Aday alanlar (v18.1 ctxBase, varsayılan ayarlar)
  const inAOI = ee.Image.constant(1).setDefaultProjection(wc.projection()).clip(geom);
  const sGeom = streams.geometry().intersection(geom, 100);
  const inBuf = (m) => ee.Image.constant(1).setDefaultProjection(wc.projection()).clip(sGeom.buffer(m, 10)).unmask(0);
  const valley = inAOI.and(hnd.lte(AYAR.hMax).unmask(0)).and(slopePct.lte(10)).and(inBuf(AYAR.bufW)).unmask(0);
  const cw = Math.min(AYAR.coreW, AYAR.bufW), aw = Math.min(AYAR.agriW, AYAR.bufW);
  const riparianRaw = inAOI.and(inBuf(cw).or(valley.and(wc.eq(40).not().or(inBuf(aw))))).unmask(0);
  const riparianPressure = wc.eq(40).or(wc.eq(60)).unmask(0);
  const built = wc.eq(50).unmask(0).clip(geom);
  const water = gsw.unmask(0).gte(50).or(wc.eq(80));
  const ok = built.or(water).clip(geom).unmask(0).not();
  const eligible = ok.and(wc.neq(80)).and(wc.neq(90)).and(wc.neq(95)).and(inAOI).unmask(0);
  const dist = streams.distance(AYAR.FLOODPLAIN_M + 200, 10);
  const ripRaw = riparianRaw.and(eligible).and(riparianPressure).unmask(0);
  const natural = wc.eq(20).or(wc.eq(30)).or(wc.eq(60));
  const uplRaw = eligible.and(natural).and(slopePct.gte(8)).and(ndvi.lt(0.35)).unmask(0);
  const agroRaw = eligible.and(wc.eq(40)).and(slopePct.gt(3)).and(slopePct.lte(20)).unmask(0);
  const wetRaw = eligible.and(hnd.lte(2.5).unmask(0)).and(slopePct.lte(3)).and(dist.lte(AYAR.FLOODPLAIN_M).unmask(0))
    .and(wc.eq(30).or(wc.eq(40)).or(wc.eq(60))).unmask(0);
  const notRip = ripRaw.not();
  // 1 riparyan, 2 yamaç, 3 agroforestry, 4 sulak alan (v18.1 applyRules sırası; atanmış maskeler ayrıktır)
  const tur = ee.Image(0).where(wetRaw.and(notRip), 4).where(agroRaw.and(notRip), 3).where(uplRaw.and(notRip), 2).where(ripRaw, 1).toByte().rename('TUR');

  // NDVI üst sınırı: orman piksellerinde NDVI p95 (v18.1 ensureCap)
  let cap = await hesapla(ee.Number(ndvi.clip(geom).updateMask(wc.eq(10)).reduceRegion({ reducer: ee.Reducer.percentile([95]), geometry: geom, scale: 30, maxPixels: 1e9, bestEffort: true, tileScale: 4 }).get('NDVI'))).catch(() => null);
  if (cap === null || cap === undefined) cap = 0.75;
  const s2n = await hesapla(s2r.size()).catch(() => null);
  console.log('cap', cap, 's2 görüntü', s2n);

  // Aday alan özetleri (ha, 10 m'de) – makaledeki değerlerle karşılaştırma için
  const ha = await hesapla(ee.Image.pixelArea().divide(1e4).addBands(tur).reduceRegion({ reducer: ee.Reducer.sum().group(1), geometry: geom, scale: 30, maxPixels: 1e10, tileScale: 16 })).catch((e) => ({ hata: String(e.message) }));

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
  await indir(ndviYil.toFloat(), 'ndvi_2025').catch((e) => console.log('UYARI: ndvi_2025 alınamadı (duyarlılık analizi atlanır):', e.message));
  fs.writeFileSync(path.join(CIKTI, 'bilgi.json'), JSON.stringify({ pencere: [PENCERE_SON, GUN], cap, s2_goruntu: s2n, akarsu: akarsuKaynak, aday_ha: ha, ayar: AYAR,
    izgara: { crs: CRS, transform: TR, boyut: BOYUT }, uretim: new Date().toISOString() }, null, 1));
  console.log('tamam');
}
main().catch((e) => { console.error(e.stack || e); process.exit(1); });
