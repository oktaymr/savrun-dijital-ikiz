'use strict';
// Savrun Dijital İkiz – canlı analiz. Formüller GEE uygulaması v18.0 ile aynıdır (computeWindow, fsiOf, cFactor, erken uyarı).
// Her çağrı "son N gün" penceresini sistem saatine göre kaydırır; sonuçlar sunucuda önbelleğe alınır.

const CLIM_START_YEAR = 2001;
const WATER_DB = -16;
const W = { TWI: 0.206, P95: 0.369, DEF: 0.109, DY: 0.206, CN: 0.109 };
const ESIK = { izleme: 30, hazirlik: 60, yuksek: 100 };              // 72 saatlik tahmin yağış eşikleri (mm), GEE uygulamasındaki varsayılanlar
const SEVIYE = ['Normal', 'İzleme', 'Hazırlık', 'Yüksek dikkat'];

const PAL = {                                                           // yumuşak tonlu, renk körlüğüne duyarlı paletler
  ndvi: ['c9563f', 'e9906a', 'f3d08a', 'd3e6a0', '8cc67f', '3f8f63'],
  dndvi: ['c0504d', 'eba487', 'f6f3ee', '9fd0a0', '3f8f63'],
  rain: ['eef7fa', 'bfe1ec', '86c0dc', '5591c4', '3b5fa3'],
  anom: ['a8763e', 'dcc08e', 'f6f3ee', '86c6bd', '2f8a80'],
  fsi: ['4f8fc0', 'b5daea', 'fbf3c8', 'f4b183', 'd9594c'],
  press: ['4f8fc0', 'fbf3c8', 'f4b183', 'd9594c'],
  flood: ['2f6fb5'],
  eroz: ['e8f1d8', 'f6e7a8', 'f3c27a', 'e48f5a', 'c9563f', '8c2f2b'],
  dw: ['419bdf', '397d49', '88b053', '7a87c6', 'e49635', 'dfc35a', 'c4281b', 'a59b8f', 'b39fe1']   // Dynamic World sınıf renkleri
};
const DW_SINIF = ['Su', 'Ağaç', 'Çayır / mera', 'Sulak alan bitkisi', 'Tarım', 'Çalılık', 'Yerleşim', 'Çıplak alan', 'Kar / buz'];
const EROZ_SINIR = [2, 5, 10, 20, 50];                                // t/ha/yıl sınıf sınırları (harita ve lejant)

// secenek.kapsam = 'ceyhan' → hesap alanı, makro taramadaki tüm Ceyhan alt havzalarının (HydroSHEDS düzey 9) birleşimidir
function kur(ee, secenek = {}) {
  const lev6 = ee.FeatureCollection('WWF/HydroSHEDS/v1/Basins/hybas_6');
  const lev9 = ee.FeatureCollection('WWF/HydroSHEDS/v1/Basins/hybas_9');
  const ceyhanGeom = lev6.filterBounds(ee.Geometry.Point([36.10, 37.37])).geometry();
  const altHavzalar = lev9.filterBounds(ceyhanGeom);                    // GEE makro tarama ile aynı seçim (116 alt havza)
  const geom = secenek.kapsam === 'ceyhan' ? altHavzalar.geometry() : lev9.filterBounds(ee.Geometry.Point([36.12, 37.52])).geometry();
  const dem = ee.Image('USGS/SRTMGL1_003');
  const slopeRad = ee.Terrain.slope(dem).multiply(Math.PI / 180);
  const slopePct = slopeRad.tan().multiply(100);
  const merit = ee.Image('MERIT/Hydro/v1_0_1');
  const hnd = merit.select('hnd');
  const As = merit.select('upa').multiply(1e6).divide(90);
  const wc = ee.ImageCollection('ESA/WorldCover/v200').first().select('Map');
  const chirps = ee.ImageCollection('UCSB-CHG/CHIRPS/DAILY');
  const gsw = ee.Image('JRC/GSW1_4/GlobalSurfaceWater').select('occurrence');
  const TWI = As.divide(slopeRad.tan().max(0.001)).log().rename('TWI');
  const DY = ee.Image(1).subtract(hnd.divide(20).clamp(0, 1)).rename('DY');
  const CN = wc.remap([10, 20, 30, 40, 50, 60, 70, 80, 90, 95, 100], [70, 70, 79, 81, 92, 91, 80, 100, 90, 90, 70]).rename('CN');
  const P95 = chirps.filterDate('2010-01-01', '2024-12-31').map((i) => i.updateMask(i.gt(1))).reduce(ee.Reducer.percentile([95])).rename('P95');
  // RUSLE (GEE v18.1 rusleParts ile aynı): R Renard & Freimund (1994), K EPIC (OpenLandMap), LS Moore & Burch; C canlı NDVI'dan (P = 1)
  const Pann = chirps.filterDate('2000-01-01', '2025-01-01').sum().divide(25)       // 2000–2024 ortalama yıllık yağış (= aylık ortalamaların toplamı)
    .reproject({ crs: 'EPSG:4326', scale: 5566 });                                  // CHIRPS'in kendi çözünürlüğünde hesaplanır (karo başına ucuz)
  const R = Pann.expression('P <= 850 ? 0.0483 * pow(P, 1.61) : 587.8 - 1.219 * P + 0.004105 * P * P', { P: Pann }).rename('R');
  const sand = ee.Image('OpenLandMap/SOL/SOL_SAND-WFRACTION_USDA-3A1A1A_M/v02').select('b0');
  const clay = ee.Image('OpenLandMap/SOL/SOL_CLAY-WFRACTION_USDA-3A1A1A_M/v02').select('b0');
  const oc = ee.Image('OpenLandMap/SOL/SOL_ORGANIC-CARBON_USDA-6A1C_M/v02').select('b0').multiply(0.5);
  const silt = ee.Image(100).subtract(sand).subtract(clay).max(0);
  const K = ee.Image().expression(
    '(0.2 + 0.3 * exp(-0.256 * S * (1 - Si / 100))) * pow(Si / (Cl + Si), 0.3)' +
    ' * (1 - 0.25 * OC / (OC + exp(3.72 - 2.95 * OC)))' +
    ' * (1 - 0.7 * (1 - S / 100) / ((1 - S / 100) + exp(-5.51 + 22.9 * (1 - S / 100)))) * 0.1317', { S: sand, Si: silt, Cl: clay, OC: oc });
  const LS = As.divide(22.13).pow(0.4).multiply(slopeRad.sin().max(0.001).divide(0.0896).pow(1.3)).min(50);
  const RKLS = R.multiply(K).multiply(LS).updateMask(wc.neq(80)).rename('RKLS');     // kalıcı su yüzeyi hariç
  const cFactor = (ndvi) => ndvi.clamp(0, 0.85).expression('exp(-2.0 * (n / (1.0 - n)))', { n: ndvi.clamp(0, 0.85) });
  const toprakKaybi = (ndvi) => RKLS.multiply(cFactor(ndvi)).clip(geom).rename('A');
  const lastC = ee.Date(chirps.limit(1, 'system:time_start', false).first().get('system:time_start'));

  function normParams(img, name, g) {
    const p = ee.Dictionary(img.reduceRegion({ reducer: ee.Reducer.percentile([2, 98]), geometry: g, scale: 1000, maxPixels: 1e10, bestEffort: true, tileScale: 4 }));
    return { lo: ee.Number(ee.Algorithms.If(p.contains(name + '_p2'), p.get(name + '_p2'), 0)), hi: ee.Number(ee.Algorithms.If(p.contains(name + '_p98'), p.get(name + '_p98'), 1)) };
  }
  function applyNorm(img, p) { return img.subtract(p.lo).divide(p.hi.subtract(p.lo).max(1e-6)).clamp(0, 1); }
  const pCN = normParams(CN, 'CN', ceyhanGeom);
  const staticFsi = applyNorm(TWI, normParams(TWI, 'TWI', ceyhanGeom)).multiply(W.TWI)
    .add(applyNorm(P95, normParams(P95, 'P95', ceyhanGeom)).multiply(W.P95))
    .add(applyNorm(DY, normParams(DY, 'DY', ceyhanGeom)).multiply(W.DY))
    .add(applyNorm(CN, pCN).multiply(W.CN)).rename('FSI_STATIC');
  function fsiOf(ndvi) { return staticFsi.add(ee.Image(1).subtract(ndvi).clamp(0, 1).multiply(W.DEF)).rename('FSI'); }
  function maskS2(img) {
    const s = img.select('SCL');
    return img.updateMask(s.neq(0).and(s.neq(1)).and(s.neq(3)).and(s.neq(8)).and(s.neq(9)).and(s.neq(10)).and(s.neq(11)));
  }

  // Bir zaman penceresi (GEE v18 computeWindow ile aynı)
  function pencere(wStart, wEnd, days) {
    const s2all = ee.ImageCollection('COPERNICUS/S2_SR_HARMONIZED').filterBounds(geom).filter(ee.Filter.lt('CLOUDY_PIXEL_PERCENTAGE', 40));
    const s2r = s2all.filterDate(wStart, wEnd);
    const s2use = ee.ImageCollection(ee.Algorithms.If(s2r.size().gt(0), s2r, s2all.filterDate(wEnd.advance(-90, 'day'), wEnd))).map(maskS2);
    const comp = s2use.median().clip(geom);
    const ndvi = comp.normalizedDifference(['B8', 'B4']).rename('NDVI');
    const rgb = comp.select(['B4', 'B3', 'B2']);
    // Arazi örtüsü: Dynamic World (Sentinel-2'den, 10 m); dönemde en sık görülen sınıf. Görüntü yoksa son 90 gün.
    const dwAll = ee.ImageCollection('GOOGLE/DYNAMICWORLD/V1').filterBounds(geom);
    const dwr = dwAll.filterDate(wStart, wEnd);
    const dwUse = ee.ImageCollection(ee.Algorithms.If(dwr.size().gt(0), dwr, dwAll.filterDate(wEnd.advance(-90, 'day'), wEnd)));
    // Bulut nedeniyle dönemde hiç gözlemi olmayan pikseller boş kalmasın: önce son 120 gün, sonra son 1 yılın baskın sınıfıyla doldurulur
    const dwMod = (gunSay) => dwAll.filterDate(wEnd.advance(-gunSay, 'day'), wEnd).select('label').mode();
    const ortu = dwUse.select('label').mode().unmask(dwMod(120)).unmask(dwMod(365)).clip(geom).rename('ORTU');
    const fsi = fsiOf(ndvi).clip(geom);
    // CHIRPS gecikmesi kadar iki pencere birlikte kaydırılır (güncel ve önceki dönem ayrı günleri kapsar; GEE v18.1 ile aynı)
    const rainLag = ee.Number(Date.now()).subtract(lastC.advance(1, 'day').millis()).max(0);
    const rEnd = ee.Date(wEnd.millis().subtract(rainLag));
    const rStart = rEnd.advance(-days, 'day');
    const rWin = chirps.filterDate(rStart, rEnd);
    const rain = rWin.sum().clip(geom).rename('RAIN');
    const sDoy = rStart.getRelative('day', 'year').add(1), eDoy = rEnd.getRelative('day', 'year').add(1);
    const thisYear = new Date().getFullYear();
    const clim = chirps.filterDate(CLIM_START_YEAR + '-01-01', thisYear + '-01-01')
      .filter(ee.Filter.calendarRange(sDoy, eDoy, 'day_of_year')).sum().divide(thisYear - CLIM_START_YEAR);
    const anom = rain.divide(clim.max(1)).subtract(1).multiply(100).clip(geom).rename('ANOM');
    const s1 = ee.ImageCollection('COPERNICUS/S1_GRD').filterBounds(geom).filterDate(wEnd.advance(-Math.max(days, 12), 'day'), wEnd)
      .filter(ee.Filter.eq('instrumentMode', 'IW')).filter(ee.Filter.listContains('transmitterReceiverPolarisation', 'VV')).select('VV');
    const vv = ee.Image(ee.Algorithms.If(s1.size().gt(0), s1.median(), ee.Image.constant(0).rename('VV'))).focalMedian(30, 'circle', 'meters');
    const flood = vv.lt(WATER_DB).and(gsw.unmask(0).lt(50)).and(hnd.lt(15)).and(slopePct.lt(10)).selfMask().clip(geom).rename('FLOOD');
    return { ndvi, rgb, fsi, rain, anom, flood, ortu, dwn: dwUse.size(), maxD: rWin.max().clip(geom), s2n: s2use.size(), s1n: s1.size(), rStart, rEnd,
             s2son: ee.Date(ee.Algorithms.If(s2use.size().gt(0), s2use.aggregate_max('system:time_start'), 0)) };
  }

  // Erken uyarı (GEE v18 runEarlyWarning ile aynı kurallar)
  function erkenUyari(nowE, fsi) {
    const gfs = ee.ImageCollection('NOAA/GFS0P25').select('total_precipitation_surface');
    const recent = gfs.filterDate(nowE.advance(-4, 'day'), nowE.advance(5, 'day'));
    const latest = ee.Number(recent.aggregate_max('creation_time'));
    const cycle = recent.filter(ee.Filter.eq('creation_time', latest));
    const tot = (h) => cycle.filter(ee.Filter.inList('forecast_hours', ee.List.sequence(6, h, 6))).sum().clip(geom).rename('F' + h);
    const f24 = tot(24), f48 = tot(48), f72 = tot(72);
    const smap = ee.ImageCollection('NASA/SMAP/SPL4SMGP/008');
    const wet15 = smap.filterBounds(geom).filterDate(nowE.advance(-15, 'day'), nowE).select('sm_rootzone_wetness');
    const wet30 = smap.filterBounds(geom).filterDate(nowE.advance(-30, 'day'), nowE).select('sm_rootzone_wetness');
    const wetUse = ee.ImageCollection(ee.Algorithms.If(wet15.size().gt(0), wet15, wet30));
    const wet = ee.Image(ee.Algorithms.If(wetUse.size().gt(0), wetUse.mean(), ee.Image.constant(0).updateMask(ee.Image.constant(0)))).clip(geom).rename('WET');
    const press = fsi.multiply(f72.divide(ESIK.yuksek).clamp(0, 1)).multiply(wet.unmask(0.5).clip(geom).multiply(0.5).add(0.5)).rename('PRESS');
    return { f24, f48, f72, wet, wetN: wetUse.size(), press, latest };
  }

  function mean(img, scale) {
    const d = img.reduceRegion({ reducer: ee.Reducer.mean(), geometry: geom, scale, maxPixels: 1e10, bestEffort: true, tileScale: 4 });
    return ee.Number(ee.Algorithms.If(d.size().gt(0), d.values().get(0), null));
  }
  // Sınıf → piksel sayısı (alan payı istemcide hesaplanır)
  function sinifSayim(img, scale) {
    const d = img.reduceRegion({ reducer: ee.Reducer.frequencyHistogram(), geometry: geom, scale, maxPixels: 1e10, bestEffort: true, tileScale: 4 });
    return ee.Dictionary(ee.Algorithms.If(d.size().gt(0), d.values().get(0), ee.Dictionary({})));
  }
  function areaKm2(mask, scale) {
    const d = mask.selfMask().multiply(ee.Image.pixelArea()).reduceRegion({ reducer: ee.Reducer.sum(), geometry: geom, scale, maxPixels: 1e10, bestEffort: true, tileScale: 4 });
    return ee.Number(ee.Algorithms.If(d.size().gt(0), d.values().get(0), 0)).divide(1e6);
  }

  // Tüm canlı ürünleri üretir: { katmanlar: [ {id, ad, img, vis, ...} ], sayilar: ee.Dictionary }
  function canli(gun) {
    const nowJs = new Date(), now = ee.Date(nowJs.getTime());
    const start = now.advance(-gun, 'day'), prevStart = start.advance(-gun, 'day');
    const cur = pencere(start, now, gun), prev = pencere(prevStart, start, gun);
    const ew = erkenUyari(now, cur.fsi);
    const dndvi = cur.ndvi.subtract(prev.ndvi).rename('DNDVI');
    const A = toprakKaybi(cur.ndvi), Aonce = toprakKaybi(prev.ndvi);
    const Asinif = EROZ_SINIR.reduce((img, e) => img.add(A.gte(e)), ee.Image(0)).updateMask(A.mask()).rename('A_SINIF');
    const outline = ee.Image().byte().paint({ featureCollection: ee.FeatureCollection([ee.Feature(geom)]), color: 1, width: 2 });
    const katmanlar = [
      { id: 'uydu', ad: 'Uydu görüntüsü (Sentinel-2, gerçek renk)', grup: 'Görüntü', img: cur.rgb, vis: { min: 0, max: 3000, gamma: 1.2 }, lejant: null },
      { id: 'ndvi', ad: 'Bitki örtüsü (NDVI)', grup: 'Bitki örtüsü', img: cur.ndvi, vis: { min: 0, max: 0.8, palette: PAL.ndvi }, lejant: { min: 0, max: 0.8, palette: PAL.ndvi, birim: '' } },
      { id: 'dndvi', ad: 'Bitki örtüsü değişimi (önceki döneme göre)', grup: 'Bitki örtüsü', img: dndvi, vis: { min: -0.2, max: 0.2, palette: PAL.dndvi }, lejant: { min: -0.2, max: 0.2, palette: PAL.dndvi, birim: ' NDVI' } },
      { id: 'ortu', ad: 'Arazi örtüsü (Dynamic World, dönemin baskın sınıfı)', grup: 'Arazi örtüsü', img: cur.ortu, vis: { min: 0, max: 8, palette: PAL.dw },
        lejant: { siniflar: DW_SINIF.map((etiket, i) => ({ renk: PAL.dw[i], etiket })), birim: '' } },
      { id: 'erozyon', ad: 'Potansiyel toprak kaybı (RUSLE, güncel bitki örtüsüyle)', grup: 'Erozyon', img: Asinif, vis: { min: 0, max: 5, palette: PAL.eroz },
        lejant: { birim: ' t/ha/yıl', siniflar: PAL.eroz.map((renk, i) => ({ renk, etiket: i === 0 ? '< ' + EROZ_SINIR[0] : (i === EROZ_SINIR.length ? '> ' + EROZ_SINIR[i - 1] : EROZ_SINIR[i - 1] + '–' + EROZ_SINIR[i]) })) } },
      { id: 'yagis', ad: 'Yağış toplamı (son ' + gun + ' gün)', grup: 'Yağış', img: cur.rain, vis: { min: 0, max: 150, palette: PAL.rain }, lejant: { min: 0, max: 150, palette: PAL.rain, birim: ' mm' } },
      { id: 'anomali', ad: 'Yağış anomalisi (normale göre)', grup: 'Yağış', img: cur.anom, vis: { min: -100, max: 200, palette: PAL.anom }, lejant: { min: -100, max: 200, palette: PAL.anom, birim: ' %' } },
      { id: 'su', ad: 'Olası geçici su alanı (Sentinel-1 radar)', grup: 'Taşkın', img: cur.flood, vis: { palette: PAL.flood }, lejant: { renk: PAL.flood[0], etiket: 'su gibi görünen, kalıcı su olmayan alan' } },
      { id: 'fsi', ad: 'Taşkın duyarlılığı (FSI)', grup: 'Taşkın', img: cur.fsi, vis: { min: 0.2, max: 0.8, palette: PAL.fsi }, lejant: { min: 0.2, max: 0.8, palette: PAL.fsi, birim: '' } },
      { id: 'baski', ad: 'Beklenen taşkın baskısı (72 saat)', grup: 'Erken uyarı', img: ew.press, vis: { min: 0, max: 0.5, palette: PAL.press }, lejant: { min: 0, max: 0.5, palette: PAL.press, birim: '' } },
      { id: 'tahmin', ad: '72 saatlik yağış tahmini (GFS)', grup: 'Erken uyarı', img: ew.f72, vis: { min: 0, max: 80, palette: PAL.rain }, lejant: { min: 0, max: 80, palette: PAL.rain, birim: ' mm' } },
      { id: 'sinir', ad: 'Alt havza sınırı', grup: 'Referans', img: outline, vis: { palette: ['2f7566'] }, lejant: null, ust: true }
    ];
    const sayilar = ee.Dictionary({
      ndvi: mean(cur.ndvi, 300), ndvi_once: mean(prev.ndvi, 300), fsi: mean(cur.fsi, 300),
      erozyon: mean(A, 300), erozyon_once: mean(Aonce, 300), erozyon_yuksek_km2: areaKm2(A.gte(10), 300),
      yagis: mean(cur.rain, 5566), yagis_once: mean(prev.rain, 5566), anomali: mean(cur.anom, 5566),
      su_km2: areaKm2(cur.flood, 30), en_yuksek_gunluk: mean(cur.maxD, 5566), p95: mean(P95.clip(geom), 5566),
      f24: mean(ew.f24, 5000), f48: mean(ew.f48, 5000), f72: mean(ew.f72, 5000), nem: mean(ew.wet, 5000), nem_n: ew.wetN,
      s2n: cur.s2n, s1n: cur.s1n, s2_son: cur.s2son.format('YYYY-MM-dd'),
      yagis_bas: cur.rStart.format('YYYY-MM-dd'), yagis_son: cur.rEnd.advance(-1, 'day').format('YYYY-MM-dd'),
      gfs_calisma: ee.Date(ew.latest).format('YYYY-MM-dd HH:mm'), alan_km2: geom.area(1000).divide(1e6),
      // seçili katman kartı için ek özetler
      ndvi_seyrek_km2: areaKm2(cur.ndvi.lt(0.3), 300), dndvi_azalan_km2: areaKm2(dndvi.lte(-0.05), 300), dndvi_artan_km2: areaKm2(dndvi.gte(0.05), 300),
      fsi_yuksek_km2: areaKm2(cur.fsi.gte(0.6), 300), baski: mean(ew.press, 1000),
      ortu: sinifSayim(cur.ortu, 100), ortu_once: sinifSayim(prev.ortu, 100), dwn: cur.dwn
    });
    return { katmanlar, sayilar, goruntu: { cur, prev, ew, dndvi, A, Aonce } };
  }

  // Alt havza başına özet sayılar (Ceyhan kapsamı): canli() ile aynı görüntülerden, reduceRegions ile.
  // Ölçekler canli() ile aynıdır; alan payları (0/1 maskelerin ortalaması) alt havza alanıyla çarpılarak km²'ye çevrilir.
  function havzaSayilari(gor, fc) {
    const { cur, prev, ew, dndvi, A, Aonce } = gor;
    const b01 = (m, ad) => m.unmask(0).gt(0).rename(ad);
    const ince = ee.Image.cat([
      cur.ndvi.rename('ndvi'), prev.ndvi.rename('ndvi_once'), cur.fsi.rename('fsi'), A.rename('erozyon'), Aonce.rename('erozyon_once'), ew.press.rename('baski'),
      b01(cur.ndvi.lt(0.3).selfMask(), 'p_seyrek'), b01(dndvi.lte(-0.05).selfMask(), 'p_azalan'), b01(dndvi.gte(0.05).selfMask(), 'p_artan'),
      b01(cur.fsi.gte(0.6).selfMask(), 'p_fsi'), b01(A.gte(10).selfMask(), 'p_eroz'), b01(cur.flood, 'p_su')]);
    const kaba = ee.Image.cat([cur.rain.rename('yagis'), prev.rain.rename('yagis_once'), cur.anom.rename('anomali'), cur.maxD.rename('en_yuksek_gunluk'), P95.rename('p95'),
      ew.f24.rename('f24'), ew.f48.rename('f48'), ew.f72.rename('f72'), ew.wet.rename('nem')]);
    const fcA = fc.map((f) => ee.Feature(f.geometry(), { id: f.get('HYBAS_ID'), alan_km2: f.geometry().area(1000).divide(1e6) }));
    const r1 = ince.reduceRegions({ collection: fcA, reducer: ee.Reducer.mean(), scale: 300, tileScale: 4 });
    const r2 = kaba.reduceRegions({ collection: fcA, reducer: ee.Reducer.mean(), scale: 5000, tileScale: 2 });
    // tek bantlı görüntüde özellik adı indirgeyicinin çıktı adıdır: setOutputs ile 'ortu' / 'ortu_once' yapılır
    const r3 = cur.ortu.reduceRegions({ collection: fcA, reducer: ee.Reducer.frequencyHistogram().setOutputs(['ortu']), scale: 300, tileScale: 4 });
    const r4 = prev.ortu.reduceRegions({ collection: fcA, reducer: ee.Reducer.frequencyHistogram().setOutputs(['ortu_once']), scale: 300, tileScale: 4 });
    const al = (r) => r.map((f) => ee.Feature(null, f.toDictionary()));          // geometrisiz: yalnızca sayılar indirilir
    return ee.Dictionary({
      a: al(r1), b: al(r2), c: al(r3), d: al(r4),
      ortak: { nem_n: ew.wetN, s2n: cur.s2n, s1n: cur.s1n, dwn: cur.dwn, s2_son: cur.s2son.format('YYYY-MM-dd'), yagis_bas: cur.rStart.format('YYYY-MM-dd'),
               yagis_son: cur.rEnd.advance(-1, 'day').format('YYYY-MM-dd'), gfs_calisma: ee.Date(ew.latest).format('YYYY-MM-dd HH:mm') }
    });
  }

  return { canli, geom, altHavzalar, havzaSayilari };
}

// GEE v18 erken uyarı seviye kuralı: 72 s yağış eşikleri + nem ≥ 0,70 ve FSI ≥ 0,60 için birer seviye artış (en çok 3)
function seviye(d) {
  const f72 = d.f72 || 0;
  let lvl = f72 >= ESIK.yuksek ? 3 : (f72 >= ESIK.hazirlik ? 2 : (f72 >= ESIK.izleme ? 1 : 0));
  const neden = [];
  if (f72 >= ESIK.izleme && d.nem_n > 0 && d.nem >= 0.7 && lvl < 3) { lvl++; neden.push('toprak nemi yüksek'); }
  if (f72 >= ESIK.izleme && d.fsi >= 0.6 && lvl < 3) { lvl++; neden.push('taşkın duyarlılığı yüksek'); }
  return { seviye: lvl, ad: SEVIYE[lvl], neden, esikler: ESIK };
}

module.exports = { kur, seviye, ESIK, SEVIYE, PAL, EROZ_SINIR };
