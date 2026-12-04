'use strict';
// Savrun Dijital İkiz – canlı katmanları ÖNCEDEN üretir (GitHub Actions'ta her gün çalışır).
// Canlı servisteki hesaplamanın (analiz.js) aynısını kullanır; GEE'nin çizdiği harita karolarını indirip
// statik PNG olarak kaydeder. Site bu hazır karoları okuduğu için katmanlar anında açılır.
//
// Çıktı (CIKTI klasörü altında):
//   canli/veri_15.json, veri_30.json, veri_60.json   → sitenin okuduğu özet (sayılar, uyarı, katman listesi)
//   canli/<gun>/<katman>/<z>/<x>/<y>.png             → harita karoları
//   canli/sinir/<z>/<x>/<y>.png                       → alt havza sınırı (dönemden bağımsız)
//
// Ortam değişkenleri: EE_PROJE, EE_ANAHTAR_DOSYASI (servis hesabı JSON), CIKTI (varsayılan ./cikti),
//                     GUNLER (varsayılan 30,15,60 – önce 30 gün), Z_MIN (8), Z_MAX (12), ESZAMANLI (24),
//                     SURE_DK (50: bu süre aşılırsa yeni katmana başlanmaz, bitenler kaydedilir)
const fs = require('fs');
const path = require('path');
const ee = require('@google/earthengine');
const { kur, seviye } = require('./analiz');

const PROJE = process.env.EE_PROJE || '';
const CIKTI = path.resolve(process.env.CIKTI || 'cikti');
const GUNLER = (process.env.GUNLER || '30,15,60').split(',').map(Number).filter((g) => [15, 30, 60].includes(g));
const Z_MIN = Number(process.env.Z_MIN || 8);
const Z_MAX = Number(process.env.Z_MAX || 12);              // z12 ≈ 30 m/piksel; daha yakında Leaflet karoyu büyütür
const ESZAMANLI = Number(process.env.ESZAMANLI || 24);
const SURE_MS = Number(process.env.SURE_DK || 50) * 60000;
const ORTAK = { tahmin: true };                             // döneme bağlı olmayan katmanlar: bir kez üretilir (GFS 72 s tahmini)
const T0 = Date.now();
const sureDoldu = () => Date.now() - T0 > SURE_MS;

const harita = (img, vis) => new Promise((res, rej) => img.getMapId(vis, (m, e) => (e ? rej(new Error(e)) : res(m.urlFormat))));
const hesapla = (obj) => new Promise((res, rej) => obj.evaluate((v, e) => (e ? rej(new Error(e)) : res(v))));
const bekle = (ms) => new Promise((r) => setTimeout(r, ms));

// Kutu (bbox) içindeki XYZ karo listesi
function karolar(bbox) {
  const [w, s, e, n] = bbox, out = [];
  const tx = (lon, z) => Math.floor((lon + 180) / 360 * 2 ** z);
  const ty = (lat, z) => { const r = lat * Math.PI / 180; return Math.floor((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * 2 ** z); };
  for (let z = Z_MIN; z <= Z_MAX; z++) {
    for (let x = tx(w, z); x <= tx(e, z); x++) for (let y = ty(n, z); y <= ty(s, z); y++) out.push([z, x, y]);
  }
  return out;
}

async function karoIndir(sablon, z, x, y, hedef) {
  const url = sablon.replace('{z}', z).replace('{x}', x).replace('{y}', y);
  for (let deneme = 1; deneme <= 4; deneme++) {
    try {
      const headers = {};
      const tok = ee.data.getAuthToken && ee.data.getAuthToken();
      if (tok) headers.Authorization = tok;
      const r = await fetch(url, { headers });
      if (r.ok) {
        const buf = Buffer.from(await r.arrayBuffer());
        fs.mkdirSync(path.dirname(hedef), { recursive: true });
        fs.writeFileSync(hedef, buf);
        return true;
      }
      if (r.status === 400 || r.status === 404) return false;               // kalıcı hata: tekrar deneme
    } catch (e) { /* ağ hatası: tekrar dene */ }
    await bekle(1500 * deneme);
  }
  return false;
}

async function havuz(isler, n) {
  let i = 0, basari = 0, hata = 0;
  await Promise.all(Array.from({ length: n }, async () => {
    while (i < isler.length) { const is = isler[i++]; (await is()) ? basari++ : hata++; }
  }));
  return { basari, hata };
}

async function katmanUret(k, klasor, liste) {
  const sablon = await harita(k.img, k.vis);
  const sonuc = await havuz(liste.map(([z, x, y]) => () => karoIndir(sablon, z, x, y, path.join(CIKTI, 'canli', klasor, String(z), String(x), y + '.png'))), ESZAMANLI);
  console.log(`  ${klasor}: ${sonuc.basari} karo` + (sonuc.hata ? `, ${sonuc.hata} başarısız` : ''));
  return sonuc;
}

async function main() {
  await require('./kimlik').baslat(ee, PROJE);
  const A = kur(ee);
  const b = await hesapla(A.geom.bounds(1000));
  const xs = b.coordinates[0].map((c) => c[0]), ys = b.coordinates[0].map((c) => c[1]);
  const pay = 0.01;
  const bbox = [Math.min(...xs) - pay, Math.min(...ys) - pay, Math.max(...xs) + pay, Math.max(...ys) + pay];
  const liste = karolar(bbox);
  console.log(`Alan kutusu ${bbox.map((v) => v.toFixed(3)).join(', ')} · yakınlaştırma ${Z_MIN}-${Z_MAX} · katman başına ${liste.length} karo`);
  fs.mkdirSync(path.join(CIKTI, 'canli'), { recursive: true });

  const bitti = {}; let uretilen = 0;
  for (const gun of GUNLER) {
    if (sureDoldu()) { console.log(`Süre sınırı (${SURE_MS / 60000} dk) doldu; ${gun} gün atlandı.`); break; }
    console.log(`Son ${gun} gün hesaplanıyor…`);
    const { katmanlar, sayilar } = A.canli(gun);
    const meta = [];
    for (const k of katmanlar) {
      const klasor = k.ust ? 'sinir' : (ORTAK[k.id] ? 'ortak/' + k.id : gun + '/' + k.id);
      try {
        if (!bitti[klasor]) {
          if (sureDoldu()) { console.log(`  ${klasor}: süre sınırı nedeniyle atlandı`); continue; }
          const s = await katmanUret(k, klasor, liste);
          if (!s.basari) throw new Error('hiç karo indirilemedi');
          if (k.ust || ORTAK[k.id]) bitti[klasor] = true;
        }
        meta.push({ id: k.id, ad: k.ad, grup: k.grup, url: 'canli/' + klasor + '/{z}/{x}/{y}.png', lejant: k.lejant, ust: !!k.ust });
      } catch (e) {
        console.error(`  ${klasor} üretilemedi: ${e.message}`);
      }
    }
    let d = null, hata = null;
    try { d = await hesapla(sayilar); } catch (e) { hata = e.message; console.error('  Sayılar hesaplanamadı: ' + hata); }
    if (!meta.length) { console.error(`  ${gun} gün için hiç katman üretilemedi; özet yazılmadı.`); continue; }
    const veri = { hesaplandi: new Date().toISOString(), gun, demo: false, statik: true, bbox, minZoom: Z_MIN, maxNativeZoom: Z_MAX,
                   katmanlar: meta, sayilar: d, uyari: d ? seviye(d) : null, sayi_hatasi: hata };
    fs.writeFileSync(path.join(CIKTI, 'canli', `veri_${gun}.json`), JSON.stringify(veri));
    uretilen++;
  }
  console.log(`Bitti: ${uretilen} dönem, ${Math.round((Date.now() - T0) / 1000)} sn.`);
  if (!uretilen) process.exit(1);
}

main().catch((e) => { console.error(e.message || e); process.exit(1); });
