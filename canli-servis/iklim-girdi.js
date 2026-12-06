'use strict';
// İklim girdileri: Modifiye Fournier İndeksi (MFI), MFI'dan R (Arnoldus 1980) ve Bagnouls–Gaussen için aylık yağış/sıcaklık.
// CHIRPS PENTAD 2000–2024 aylık ortalamaları; ERA5-Land aylık 2 m sıcaklığı 2000–2024, −6,5 °C/km ile SRTM yükseltisine düzeltilir.
// Rasterlar SDR/peyzaj ızgarasında (EPSG:32636, 30 m); kuşak tabloları JSON olarak yazılır.
// Çalıştırma: EE_ANAHTAR_DOSYASI=... CIKTI=dizin node iklim-girdi.js
const fs = require('fs');
const path = require('path');
const ee = require('@google/earthengine');
const { baslat } = require('./kimlik');

const CIKTI = path.resolve(process.env.CIKTI || 'iklim_girdi');
const CRS = 'EPSG:32636', TR = [30, 0, 755100, 0, -30, 4195950], BOYUT = '1408x2259';
const YIL0 = 2000, YIL1 = 2024, NY = YIL1 - YIL0 + 1;
const KUSAK = [['ova', 0, 300], ['orta', 300, 1000], ['yuksek', 1000, 9000]];
const AY = Array.from({ length: 12 }, (_, i) => i + 1);

const hesapla = (o) => new Promise((res, rej) => o.evaluate((v, e) => (e ? rej(new Error(e)) : res(v))));
const urlAl = (img, ad) => new Promise((res, rej) => img.getDownloadURL({ name: ad, crs: CRS, crs_transform: TR, dimensions: BOYUT, format: 'GEO_TIFF' },
  (u, e) => (e ? rej(new Error(e)) : res(u))));

async function indir(img, ad) {
  const url = await urlAl(img, ad);
  for (let d = 1; d <= 5; d++) {
    const h = {}; const tok = ee.data.getAuthToken && ee.data.getAuthToken(); if (tok) h.Authorization = tok;
    let r;
    try { r = await fetch(url, { headers: h, signal: AbortSignal.timeout(900000) }); } catch (e) { console.log(ad, 'deneme', d, 'ağ:', e.message); await new Promise((s) => setTimeout(s, 5000 * d)); continue; }
    if (r.ok) { const b = Buffer.from(await r.arrayBuffer()); fs.writeFileSync(path.join(CIKTI, ad + '.tif'), b); console.log(ad, (b.length / 1e6).toFixed(1), 'MB'); return; }
    console.log(ad, 'deneme', d, r.status, (await r.text().catch(() => '')).slice(0, 200));
    await new Promise((s) => setTimeout(s, 5000 * d));
  }
  throw new Error(ad + ' indirilemedi');
}
async function tekrar(f, ad) {
  for (let d = 1; d <= 4; d++) { try { return await f(); } catch (e) { console.log(ad, 'deneme', d, String(e.message).slice(0, 200)); await new Promise((s) => setTimeout(s, 8000 * d)); } }
  throw new Error(ad + ' hesaplanamadı');
}

async function main() {
  await baslat(ee, process.env.EE_PROJE);
  fs.mkdirSync(CIKTI, { recursive: true });
  const geom = ee.FeatureCollection('WWF/HydroSHEDS/v1/Basins/hybas_9').filterBounds(ee.Geometry.Point([36.12, 37.52])).geometry();
  const bolge = geom.buffer(15000);
  const dem = ee.Image('USGS/SRTMGL1_003');

  // --- CHIRPS: aylık ortalama yağış (mm), CHIRPS ızgarasında
  const ch = ee.ImageCollection('UCSB-CHG/CHIRPS/PENTAD').filterDate(YIL0 + '-01-01', (YIL1 + 1) + '-01-01').filterBounds(bolge);
  const chProj = ee.ImageCollection('UCSB-CHG/CHIRPS/PENTAD').first().projection();
  const P = ee.Image.cat(AY.map((m) => ch.filter(ee.Filter.calendarRange(m, m, 'month')).sum().divide(NY).rename('p' + m))).reproject(chProj);
  const Pa = P.reduce(ee.Reducer.sum()).rename('P');
  const MFI = P.pow(2).reduce(ee.Reducer.sum()).divide(Pa).rename('MFI');
  // Arnoldus (1980): R = Σ 1,735 · 10^(1,5 · log10(p_i² / P) − 0,08188)  [MJ mm ha⁻¹ h⁻¹ yıl⁻¹]
  const us = P.max(0.01).pow(2).divide(Pa).log10().multiply(1.5).subtract(0.08188);
  const Rmfi = ee.Image.constant(10).pow(us).multiply(1.735).reduce(ee.Reducer.sum()).rename('R_mfi');
  // Mevcut R (Renard ve Freimund 1994; v18.1 ile aynı)
  const Rrf = Pa.expression('P <= 850 ? 0.0483 * pow(P, 1.61) : 587.8 - 1.219 * P + 0.004105 * P * P', { P: Pa }).rename('R_rf');

  // --- ERA5-Land: aylık ortalama 2 m sıcaklığı (°C), SRTM'ye göre −6,5 °C/km düzeltmesi
  const era = ee.ImageCollection('ECMWF/ERA5_LAND/MONTHLY_AGGR').filterDate(YIL0 + '-01-01', (YIL1 + 1) + '-01-01').select('temperature_2m');
  const eProj = era.first().projection();
  const Tham = ee.Image.cat(AY.map((m) => era.filter(ee.Filter.calendarRange(m, m, 'month')).mean().subtract(273.15).rename('t' + m))).reproject(eProj);
  const dem90 = dem.reproject({ crs: 'EPSG:4326', scale: 90 });
  const zIzgara = dem90.reduceResolution({ reducer: ee.Reducer.mean(), maxPixels: 30000 }).reproject(eProj);   // ERA5-Land hücresinin ortalama yükseltisi
  const duz = dem.subtract(zIzgara).multiply(-0.0065);
  const T = Tham.add(duz);

  // --- kuşaklara göre ortalamalar
  const kus = {};
  for (const [ad, a, b] of KUSAK) {
    const mask = dem.gte(a).and(dem.lt(b));
    const img = P.addBands(Tham.rename(AY.map((m) => 'th' + m))).addBands(T).addBands(dem.rename('z')).updateMask(mask);
    const v = await tekrar(() => hesapla(img.reduceRegion({ reducer: ee.Reducer.mean(), geometry: geom, scale: 250, maxPixels: 1e10, tileScale: 4 })), 'kuşak ' + ad);
    const alan = await tekrar(() => hesapla(ee.Image.pixelArea().updateMask(mask).reduceRegion({ reducer: ee.Reducer.sum(), geometry: geom, scale: 90, maxPixels: 1e10 })), 'alan ' + ad);
    kus[ad] = { z_alt: a, z_ust: b, z_ort: v.z, alan_km2: alan.area / 1e6,
      P_ay: AY.map((m) => v['p' + m]), T_ay: AY.map((m) => v['t' + m]), T_ay_duzeltmesiz: AY.map((m) => v['th' + m]) };
    console.log(ad, JSON.stringify(kus[ad]).slice(0, 200));
  }
  const tum = await tekrar(() => hesapla(P.addBands(T).addBands(MFI).addBands(Rmfi).addBands(Rrf).addBands(Pa).reduceRegion({ reducer: ee.Reducer.mean(), geometry: geom, scale: 250, maxPixels: 1e10, tileScale: 4 })), 'havza');
  const aralik = await tekrar(() => hesapla(MFI.addBands(Rmfi).addBands(Rrf).addBands(Pa).reduceRegion({ reducer: ee.Reducer.minMax(), geometry: geom, scale: 1000, maxPixels: 1e10 })), 'aralık');
  fs.writeFileSync(path.join(CIKTI, 'iklim.json'), JSON.stringify({
    donem: YIL0 + '–' + YIL1, kaynak: { yagis: 'UCSB-CHG/CHIRPS/PENTAD', sicaklik: 'ECMWF/ERA5_LAND/MONTHLY_AGGR (−6,5 °C/km SRTM düzeltmesi)' },
    havza: { P_ay: AY.map((m) => tum['p' + m]), T_ay: AY.map((m) => tum['t' + m]), MFI: tum.MFI, R_mfi: tum.R_mfi, R_rf: tum.R_rf, P: tum.P }, aralik, kusak: kus }, null, 1));
  console.log('havza', JSON.stringify(tum).slice(0, 300));

  // --- rasterlar (SDR ızgarası)
  await indir(MFI.toFloat(), 'MFI');
  await indir(Rmfi.toFloat(), 'R_mfi');
  await indir(Rrf.toFloat(), 'R_rf');
  console.log('bitti');
}
main().catch((e) => { console.error('HATA', e.message); process.exit(1); });
