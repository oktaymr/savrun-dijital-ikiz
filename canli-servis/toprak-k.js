'use strict';
// RUSLE K faktörü (GEE v18.6 rusleParts ile aynı).
// Savrun Çayı Alt Havzası içinde: TUCBS Büyük Toprak Grupları haritası (savrun_toprak varlığı) + Cebel vd. (2013) K değerleri,
//   Tarsus Araştırma Enstitüsü bölgesi (Adana, K.Maraş, Hatay, Mersin, Antalya) aşınabilirlik sınıfı dağılımlarına göre düzeltilmiş.
// Varlık dışında (Ceyhan'ın geri kalanı) ve yerleşim sınıfında: Williams (EPIC) – OpenLandMap kum/kil/organik karbon.
// Birim: t·ha·h·ha⁻¹·MJ⁻¹·mm⁻¹ (SI).
// K_TOPRAK_ASSET ortam değişkeni boş verilirse ('') her yerde EPIC K kullanılır.

const K_TOPRAK_ASSET = process.env.K_TOPRAK_ASSET === undefined ? 'projects/ee-oktaymeric3/assets/savrun_toprak' : (process.env.K_TOPRAK_ASSET || null);
//               M Kahv.Orman  A Alüvyal  T Kır.Akdeniz  N Kireçsiz KO  K Kolüvyal  E KK Akdeniz  F Kır.Kahv.  U Kireçsiz Kahv.  X Bazaltik  11 Kaya/çıplak
const K_SINIF = [1,            2,         3,             4,             5,          6,            7,           8,                9,          11];
const K_DEGER = [0.035,        0.070,     0.026,         0.041,         0.062,      0.035,        0.050,       0.030,            0.027,      0.025];

function kEpic(ee) {
  const sand = ee.Image('OpenLandMap/SOL/SOL_SAND-WFRACTION_USDA-3A1A1A_M/v02').select('b0');
  const clay = ee.Image('OpenLandMap/SOL/SOL_CLAY-WFRACTION_USDA-3A1A1A_M/v02').select('b0');
  const oc = ee.Image('OpenLandMap/SOL/SOL_ORGANIC-CARBON_USDA-6A1C_M/v02').select('b0').multiply(0.5);   // % = b0 × 0,5
  const silt = ee.Image(100).subtract(sand).subtract(clay).max(0);
  return ee.Image().expression(
    '(0.2 + 0.3 * exp(-0.256 * S * (1 - Si / 100))) * pow(Si / CS, 0.3)' +
    ' * (1 - 0.25 * OC / (OC + exp(3.72 - 2.95 * OC)))' +
    ' * (1 - 0.7 * (1 - S / 100) / ((1 - S / 100) + exp(-5.51 + 22.9 * (1 - S / 100)))) * 0.1317', { S: sand, Si: silt, CS: clay.add(silt).max(1e-6), OC: oc });   // GEE v18.4: kil + silt ≥ 1e-6 (0/0 → NaN önlenir)
}

// varlik: varlikDenetle() sonucu (okunabiliyorsa varlık kimliği, değilse null)
function kFaktoru(ee, varlik) {
  const e = kEpic(ee);
  if (!varlik) return e.rename('K');
  // unmask(…, false): varlığın kapsadığı dikdörtgenin dışında da EPIC K sürer (aksi hâlde Ceyhan'ın geri kalanı maskelenir)
  return ee.Image(varlik).select(0).remap(K_SINIF, K_DEGER).unmask(e, false).rename('K');   // 0 (dışarı) ve 10 (yerleşim) → EPIC
}

// Toprak varlığının servis hesabınca okunabildiğini denetler; okunamazsa uyarı yazar ve EPIC K'ye düşer.
function varlikDenetle(ee) {
  return new Promise((res) => {
    if (!K_TOPRAK_ASSET) return res(null);
    try {
      ee.data.getAsset(K_TOPRAK_ASSET, (a, e) => {
        if (e || !a) { console.warn('K: toprak varlığı okunamadı (' + (e || 'boş yanıt') + '); EPIC K kullanılıyor.'); res(null); }
        else { console.log('K: Cebel vd. (2013) bölgesel K (' + K_TOPRAK_ASSET + ')'); res(K_TOPRAK_ASSET); }
      });
    } catch (e) { console.warn('K: toprak varlığı denetlenemedi (' + e.message + '); EPIC K kullanılıyor.'); res(null); }
  });
}

module.exports = { K_TOPRAK_ASSET, K_SINIF, K_DEGER, kEpic, kFaktoru, varlikDenetle };
