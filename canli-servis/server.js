'use strict';
// Savrun Dijital İkiz – canlı servis (Google Cloud Run).
// Uç noktalar:  GET /saglik   ·   GET /api/canli?gun=30
const http = require('http');
const { URL } = require('url');
const { kur, seviye, PAL } = require('./analiz');

const PORT = Number(process.env.PORT || 8080);
const PROJE = process.env.EE_PROJE || process.env.GOOGLE_CLOUD_PROJECT || '';
const IZINLI = (process.env.IZINLI_SITELER || '*').split(',').map((s) => s.trim()).filter(Boolean);
const ONBELLEK_SAAT = Number(process.env.ONBELLEK_SAAT || 3);          // harita karoları ve sayılar bu süre saklanır
const DEMO = process.env.DEMO === '1';
const GUNLER = [15, 30, 60];

let ee = null, eeDurum = DEMO ? 'demo' : 'başlatılıyor', eeHata = null, A = null;
const onbellek = {};                                                      // gun -> { zaman, veri } | { bekleyen: Promise }

function eeBaslat() {
  if (DEMO) return Promise.resolve();
  ee = require('@google/earthengine');
  return require('./kimlik').baslat(ee, PROJE).then(() => require('./toprak-k').varlikDenetle(ee))
    .then((toprakVarlik) => { A = kur(ee, { toprakVarlik }); eeDurum = 'hazır'; })
    .catch((e) => { eeDurum = 'hata'; eeHata = e.message; console.error(e.message); });
}
const hazir = eeBaslat();

const harita = (img, vis) => new Promise((res, rej) => img.getMapId(vis, (m, e) => (e ? rej(new Error(e)) : res(m.urlFormat))));
const hesapla = (obj) => new Promise((res, rej) => obj.evaluate((v, e) => (e ? rej(new Error(e)) : res(v))));

async function uret(gun) {
  if (DEMO) return demoVeri(gun);
  await hazir;
  if (eeDurum !== 'hazır') throw new Error('Earth Engine hazır değil: ' + (eeHata || eeDurum));
  const { katmanlar, sayilar, ekSayilar, yagisKaynak } = A.canli(gun);
  const [k, s, ek] = await Promise.allSettled([
    Promise.all(katmanlar.map((x) => harita(x.img, x.vis).then((url) => ({ id: x.id, ad: x.ad, grup: x.grup, url, lejant: x.lejant, ust: !!x.ust })))),
    hesapla(sayilar),
    hesapla(ekSayilar)                                      // bulut kapsamı ve ortak piksel farkları; hesaplanamazsa yalnızca bunlar eksik kalır
  ]);
  if (k.status === 'rejected') throw k.reason;
  const d = s.status === 'fulfilled' ? Object.assign({}, s.value, ek.status === 'fulfilled' ? ek.value : null) : null;
  return { hesaplandi: new Date().toISOString(), gun, demo: false, yagis_kaynak: yagisKaynak, katmanlar: k.value, sayilar: d, uyari: d ? seviye(d) : null,
           sayi_hatasi: s.status === 'rejected' ? String(s.reason && s.reason.message || s.reason) : null };
}

function al(gun, yenile) {
  const o = onbellek[gun];
  const taze = o && o.veri && (Date.now() - o.zaman) < ONBELLEK_SAAT * 3600e3;
  const zorla = yenile && o && o.veri && (Date.now() - o.zaman) > 10 * 60e3;   // elle yenileme en sık 10 dakikada bir
  if (taze && !zorla) return Promise.resolve(o.veri);
  if (o && o.bekleyen) return o.bekleyen;
  const p = uret(gun).then((veri) => { onbellek[gun] = { zaman: Date.now(), veri }; return veri; })
    .catch((e) => { if (onbellek[gun]) delete onbellek[gun].bekleyen; if (o && o.veri) return o.veri; throw e; });
  onbellek[gun] = Object.assign({}, o || {}, { bekleyen: p });
  return p;
}

function cors(req, res) {
  const origin = req.headers.origin;
  if (IZINLI.includes('*')) res.setHeader('Access-Control-Allow-Origin', '*');
  else if (origin && IZINLI.includes(origin)) { res.setHeader('Access-Control-Allow-Origin', origin); res.setHeader('Vary', 'Origin'); }
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
}
function json(res, code, obj, maxAge) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': maxAge ? 'public, max-age=' + maxAge : 'no-store' });
  res.end(JSON.stringify(obj));
}

const sunucu = http.createServer((req, res) => {
  cors(req, res);
  if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }
  const u = new URL(req.url, 'http://x');
  if (u.pathname === '/' || u.pathname === '/saglik') {
    return json(res, 200, { servis: 'Savrun Dijital İkiz – canlı servis', ee: eeDurum, hata: eeHata, proje: PROJE || null, demo: DEMO,
      onbellek: Object.fromEntries(Object.entries(onbellek).filter(([, v]) => v.veri).map(([g, v]) => [g, new Date(v.zaman).toISOString()])) });
  }
  if (u.pathname === '/api/canli') {
    let gun = Number(u.searchParams.get('gun') || 30); if (!GUNLER.includes(gun)) gun = 30;
    return al(gun, u.searchParams.get('yenile') === '1')
      .then((v) => json(res, 200, v, 300))
      .catch((e) => json(res, 503, { hata: 'Canlı analiz şu anda üretilemedi.', ayrinti: e.message }));
  }
  json(res, 404, { hata: 'Bulunamadı' });
});

if (require.main === module) {
  sunucu.listen(PORT, () => {
    console.log('Savrun canlı servis ' + PORT + ' numaralı bağlantı noktasında' + (DEMO ? ' (DEMO)' : ''));
    if (!DEMO) hazir.then(() => { if (eeDurum === 'hazır') al(30).catch((e) => console.error('Isınma hesaplaması:', e.message)); });
  });
}

const DEMO_GRUP = { uydu: 'Görüntü', ndvi: 'Bitki örtüsü', dndvi: 'Bitki örtüsü', yagis: 'Yağış', anomali: 'Yağış', su: 'Taşkın', fsi: 'Taşkın', baski: 'Erken uyarı', tahmin: 'Erken uyarı' };
const DEMO_LEJANT = { ndvi: { min: 0, max: 0.8, palette: PAL.ndvi, birim: '' }, dndvi: { min: -0.2, max: 0.2, palette: PAL.dndvi, birim: ' NDVI' },
  yagis: { min: 0, max: 150, palette: PAL.rain, birim: ' mm' }, anomali: { min: -100, max: 200, palette: PAL.anom, birim: ' %' },
  su: { renk: PAL.flood[0], etiket: 'su gibi görünen, kalıcı su olmayan alan' }, fsi: { min: 0.2, max: 0.8, palette: PAL.fsi, birim: '' },
  baski: { min: 0, max: 0.5, palette: PAL.press, birim: '' }, tahmin: { min: 0, max: 80, palette: PAL.rain, birim: ' mm' } };
// DEMO: Earth Engine olmadan sitenin canlı bölümünü denemek için örnek yanıt (harita karosu yok).
function demoVeri(gun) {
  const r = (a, b) => Math.round((a + Math.random() * (b - a)) * 1000) / 1000;
  const d = { ndvi: r(0.38, 0.46), ndvi_once: r(0.36, 0.44), fsi: r(0.48, 0.56), yagis: r(10, 90), yagis_once: r(10, 90), anomali: r(-40, 60), su_km2: r(0, 2),
              en_yuksek_gunluk: r(5, 40), p95: 32, f24: r(0, 15), f48: r(0, 30), f72: r(0, 45), nem: r(0.4, 0.8), nem_n: 3, s2n: 6, s1n: 4,
              s2_son: new Date(Date.now() - 3 * 864e5).toISOString().slice(0, 10), yagis_bas: new Date(Date.now() - (gun + 3) * 864e5).toISOString().slice(0, 10),
              yagis_son: new Date(Date.now() - 3 * 864e5).toISOString().slice(0, 10), gfs_calisma: new Date().toISOString().slice(0, 13).replace('T', ' ') + ':00', alan_km2: 600.8 };
  const ad = { uydu: 'Uydu görüntüsü (Sentinel-2, gerçek renk)', ndvi: 'Bitki örtüsü (NDVI)', dndvi: 'Bitki örtüsü değişimi (önceki döneme göre)', yagis: 'Yağış toplamı (son ' + gun + ' gün)',
               anomali: 'Yağış anomalisi (normale göre)', su: 'Olası geçici su alanı (Sentinel-1 radar)', fsi: 'Taşkın duyarlılığı (FSI)', baski: 'Beklenen taşkın baskısı (72 saat)', tahmin: '72 saatlik yağış tahmini (GFS)' };
  return { hesaplandi: new Date().toISOString(), gun, demo: true, katmanlar: Object.keys(ad).map((id) => ({ id, ad: ad[id], grup: DEMO_GRUP[id], url: null, lejant: DEMO_LEJANT[id] || null })),
           sayilar: d, uyari: seviye(d), sayi_hatasi: null };
}

module.exports = { sunucu, al, uret };
