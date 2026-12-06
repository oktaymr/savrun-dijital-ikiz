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
// KAPSAM=ceyhan: makro taramadaki 116 Ceyhan alt havzasının tamamı. Çıktı canli/ceyhan/ altına yazılır; karolar
//   daha kaba (Z_MAX 10 ≈ 120 m) ve yalnızca 30 günlük dönem için üretilir; veri_30.json'a her alt havzanın sayıları
//   ve erken uyarı düzeyi eklenir ("havzalar"). Önce sayılar hesaplanır (hızlı), sonra karolar.
//
// Ortam değişkenleri: EE_PROJE, EE_ANAHTAR_DOSYASI (servis hesabı JSON), CIKTI (varsayılan ./cikti),
//                     GUNLER (varsayılan 30,15,60 – önce 30 gün), Z_MIN (8), Z_MAX (12), ESZAMANLI (24),
//                     SURE_DK (50: bu süre aşılırsa yeni katmana başlanmaz, bitenler kaydedilir),
//                     ONCEKI (önceki üretimin canli klasörü: en eksik dönem önce üretilir)
const fs = require('fs');
const path = require('path');
const ee = require('@google/earthengine');
const { kur, seviye } = require('./analiz');

const PROJE = process.env.EE_PROJE || '';
const CIKTI = path.resolve(process.env.CIKTI || 'cikti');
const CEYHAN = process.env.KAPSAM === 'ceyhan';
const KOK = CEYHAN ? 'canli/ceyhan' : 'canli';               // çıktı klasörü ve sitedeki adres öneki
const GUNLER0 = (process.env.GUNLER || (CEYHAN ? '30' : '30,15,60')).split(',').map(Number).filter((g) => [15, 30, 60].includes(g));
// Önceki üretimde (ONCEKI klasörü) karosu en eksik olan dönem önce üretilir; GEE kısıtlı modda bir gecede
// tüm dönemler bitmese bile eksikler sırayla kapanır. Eşitlikte varsayılan sıra (30, 15, 60) korunur.
function pngSay(d) {
  let n = 0;
  try { for (const e of fs.readdirSync(d, { withFileTypes: true })) n += e.isDirectory() ? pngSay(path.join(d, e.name)) : e.name.endsWith('.png') ? 1 : 0; } catch (_) {}
  return n;
}
const ONCEKI = process.env.ONCEKI ? path.resolve(process.env.ONCEKI) : '';
const GUNLER = ONCEKI
  ? GUNLER0.map((g, i) => ({ g, i, n: pngSay(path.join(ONCEKI, String(g))) })).sort((a, b) => a.n - b.n || a.i - b.i).map((o) => o.g)
  : GUNLER0;
const Z_MIN = Number(process.env.Z_MIN || 8);
const Z_MAX = Number(process.env.Z_MAX || (CEYHAN ? 10 : 12));              // z12 ≈ 30 m/piksel; daha yakında Leaflet karoyu büyütür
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

// GEE karo hatası geçici mi? (yoğunluk, zaman aşımı, kota/eşzamanlılık sınırı) – öyleyse tekrar denenir
const GECICI = /timed? ?out|too many|concurrent|capacity|memory|rate|quota|unavailable|internal|try again|deadline/i;
async function karoIndir(sablon, z, x, y, hedef, kayit) {
  const url = sablon.replace('{z}', z).replace('{x}', x).replace('{y}', y);
  let son = 'bilinmiyor';
  for (let deneme = 1; deneme <= 6; deneme++) {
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
      const metin = (await r.text().catch(() => '')).replace(/\s+/g, ' ').slice(0, 160);
      son = r.status + (metin ? ' ' + metin : '');
      if (r.status === 404 || (r.status === 400 && !GECICI.test(metin))) break;   // kalıcı hata: tekrar deneme
    } catch (e) { son = 'ağ: ' + (e.message || e); }
    await bekle(Math.min(20000, 2000 * 2 ** (deneme - 1)) * (0.75 + Math.random() / 2));
  }
  if (kayit) { const k = son.slice(0, 3); kayit[k] = (kayit[k] || 0) + 1; if (!kayit.ornek) kayit.ornek = son; }
  return false;
}

async function havuz(isler, n) {
  let i = 0; const kalan = [];
  await Promise.all(Array.from({ length: n }, async () => {
    while (i < isler.length) { const is = isler[i++]; if (!(await is())) kalan.push(is); }
  }));
  return kalan;
}

async function katmanUret(k, klasor, liste) {
  const sablon = await harita(k.img, k.vis);
  const kayit = {};
  const isler = liste.map(([z, x, y]) => () => karoIndir(sablon, z, x, y, path.join(CIKTI, KOK, klasor, String(z), String(x), y + '.png'), kayit));
  let kalan = await havuz(isler, ESZAMANLI);
  if (kalan.length) {                                       // ikinci tur: başarısız karolar düşük eşzamanlılıkla yeniden
    await bekle(5000);
    for (const key of Object.keys(kayit)) delete kayit[key];
    kalan = await havuz(kalan, 4);
  }
  const basari = isler.length - kalan.length;
  const ayrinti = kalan.length ? ` (${Object.entries(kayit).filter(([a]) => a !== 'ornek').map(([a, b]) => a + '×' + b).join(', ')}; örnek: ${kayit.ornek})` : '';
  console.log(`  ${klasor}: ${basari} karo` + (kalan.length ? `, ${kalan.length} başarısız${ayrinti}` : ''));
  return { basari, hata: kalan.length };
}

// Ceyhan kapsamı: alt havza başına sayılar (parçalar hâlinde; bir parça başarısız olursa küçültülerek yeniden denenir)
const yuvarla = (v, b) => (typeof v === 'number' && isFinite(v) ? Number(v.toFixed(b)) : v);
async function havzaSayilari(A, gor, idler) {
  const sonuc = {};
  let ortak = null;
  const parcala = (l, n) => Array.from({ length: Math.ceil(l.length / n) }, (_, i) => l.slice(i * n, i * n + n));
  let kuyruk = parcala(idler, 20);
  while (kuyruk.length) {
    const p = kuyruk.shift();
    try {
      const fc = A.altHavzalar.filter(ee.Filter.inList('HYBAS_ID', p));
      const r = await hesapla(A.havzaSayilari(gor, fc));
      ortak = ortak || r.ortak;
      const ekle = (fcj) => (fcj.features || []).forEach((f) => { const q = f.properties || {}; const id = String(q.id); sonuc[id] = Object.assign(sonuc[id] || {}, q); });
      ekle(r.a); ekle(r.b); ekle(r.c); ekle(r.d);
    } catch (e) {
      if (p.length > 3) { console.error(`  ${p.length} alt havzalık parça hesaplanamadı (${e.message.slice(0, 120)}); bölünerek yeniden deneniyor`); kuyruk = parcala(p, Math.ceil(p.length / 2)).concat(kuyruk); }
      else console.error(`  Alt havza(lar) ${p.join(', ')} hesaplanamadı: ${e.message.slice(0, 200)}`);
    }
  }
  const havzalar = {};
  for (const [id, q] of Object.entries(sonuc)) {
    const km = (pay) => (typeof pay === 'number' && q.alan_km2 ? pay * q.alan_km2 : null);
    const d = Object.assign({}, ortak || {}, {
      alan_km2: q.alan_km2, ndvi: q.ndvi, ndvi_once: q.ndvi_once, fsi: q.fsi, erozyon: q.erozyon, erozyon_once: q.erozyon_once, baski: q.baski,
      yagis: q.yagis, yagis_once: q.yagis_once, anomali: q.anomali, en_yuksek_gunluk: q.en_yuksek_gunluk, p95: q.p95, f24: q.f24, f48: q.f48, f72: q.f72, nem: q.nem,
      ndvi_seyrek_km2: km(q.p_seyrek), dndvi_azalan_km2: km(q.p_azalan), dndvi_artan_km2: km(q.p_artan), fsi_yuksek_km2: km(q.p_fsi),
      erozyon_yuksek_km2: km(q.p_eroz), su_km2: km(q.p_su), ortu: q.ortu || {}, ortu_once: q.ortu_once || {} });
    for (const k of Object.keys(d)) d[k] = yuvarla(d[k], /km2$/.test(k) ? 3 : 4);
    havzalar[id] = { sayilar: d, uyari: seviye(d) };
  }
  return havzalar;
}

async function main() {
  await require('./kimlik').baslat(ee, PROJE);
  const A = kur(ee, { kapsam: CEYHAN ? 'ceyhan' : 'savrun' });
  const idler = CEYHAN ? (await hesapla(A.altHavzalar.aggregate_array('HYBAS_ID'))).map(String) : null;
  if (CEYHAN) console.log(`Ceyhan kapsamı: ${idler.length} alt havza`);
  const b = await hesapla(A.geom.bounds(1000));
  const xs = b.coordinates[0].map((c) => c[0]), ys = b.coordinates[0].map((c) => c[1]);
  const pay = 0.01;
  const bbox = [Math.min(...xs) - pay, Math.min(...ys) - pay, Math.max(...xs) + pay, Math.max(...ys) + pay];
  const liste = karolar(bbox);
  if (ONCEKI) console.log(`Dönem sırası (önceki üretimdeki karo eksikliğine göre): ${GUNLER.join(', ')}`);
  console.log(`Alan kutusu ${bbox.map((v) => v.toFixed(3)).join(', ')} · yakınlaştırma ${Z_MIN}-${Z_MAX} · katman başına ${liste.length} karo`);
  fs.mkdirSync(path.join(CIKTI, KOK), { recursive: true });

  const bitti = {}; let uretilen = 0;
  for (const gun of GUNLER) {
    if (sureDoldu()) { console.log(`Süre sınırı (${SURE_MS / 60000} dk) doldu; ${gun} gün atlandı.`); break; }
    console.log(`Son ${gun} gün hesaplanıyor…`);
    const { katmanlar, sayilar, goruntu } = A.canli(gun);
    const meta = [];
    let havzalar = null;
    if (CEYHAN) {
      const t = Date.now();
      havzalar = await havzaSayilari(A, goruntu, idler);
      console.log(`  Alt havza sayıları: ${Object.keys(havzalar).length}/${idler.length} (${Math.round((Date.now() - t) / 1000)} sn)`);
      // karolar bitmeden iş kesilirse sayılar yine yayımlansın: önceki üretimin katman listesiyle ara özet
      let eskiKat = [];
      try { eskiKat = JSON.parse(fs.readFileSync(path.join(ONCEKI, 'ceyhan', `veri_${gun}.json`), 'utf8')).katmanlar || []; } catch (_) {}
      if (Object.keys(havzalar).length) {
        fs.writeFileSync(path.join(CIKTI, KOK, `veri_${gun}.json`), JSON.stringify({ hesaplandi: new Date().toISOString(), gun, demo: false, statik: true, bbox, minZoom: Z_MIN,
          maxNativeZoom: Z_MAX, katmanlar: eskiKat, sayilar: null, uyari: null, havzalar, ara: true }));
      }
    }
    for (const k of katmanlar) {
      if (CEYHAN && k.ust) continue;                        // alt havza sınırları sitede vektör olarak çizilir
      const klasor = k.ust ? 'sinir' : (ORTAK[k.id] ? 'ortak/' + k.id : gun + '/' + k.id);
      try {
        if (!bitti[klasor]) {
          if (sureDoldu()) { console.log(`  ${klasor}: süre sınırı nedeniyle atlandı`); continue; }
          const s = await katmanUret(k, klasor, liste);
          if (!s.basari) throw new Error('hiç karo indirilemedi');
          if (k.ust || ORTAK[k.id]) bitti[klasor] = true;
        }
        meta.push({ id: k.id, ad: k.ad, grup: k.grup, url: KOK + '/' + klasor + '/{z}/{x}/{y}.png', lejant: k.lejant, ust: !!k.ust });
      } catch (e) {
        console.error(`  ${klasor} üretilemedi: ${e.message}`);
      }
    }
    let d = null, hata = null;
    try { d = await hesapla(sayilar); } catch (e) { hata = e.message; console.error('  Sayılar hesaplanamadı: ' + hata); }
    if (!meta.length) { console.error(`  ${gun} gün için hiç katman üretilemedi; özet yazılmadı.`); continue; }
    const veri = { hesaplandi: new Date().toISOString(), gun, demo: false, statik: true, bbox, minZoom: Z_MIN, maxNativeZoom: Z_MAX,
                   katmanlar: meta, sayilar: d, uyari: d ? seviye(d) : null, sayi_hatasi: hata };
    if (havzalar && Object.keys(havzalar).length) veri.havzalar = havzalar;
    fs.writeFileSync(path.join(CIKTI, KOK, `veri_${gun}.json`), JSON.stringify(veri));
    uretilen++;
  }
  console.log(`Bitti: ${uretilen} dönem, ${Math.round((Date.now() - T0) / 1000)} sn.`);
  if (!uretilen) process.exit(1);
}

main().catch((e) => { console.error(e.message || e); process.exit(1); });
