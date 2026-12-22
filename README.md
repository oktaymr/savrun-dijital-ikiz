# Savrun Dijital İkiz – proje sitesi

Sunucu gerektirmeyen (statik) bir sitedir: `index.html` + `assets/` + `img/` + `data/`.
Gerçek veriler `data/` klasörüne konana kadar site `data/ornek/` içindeki **sentetik ÖRNEK veriyi** gösterir
ve “NbS planı” bölümünde sarı bir “Örnek veri gösteriliyor” notu çıkar. Gerçek dosyaları koyduğunuzda bant kendiliğinden kalkar.

## 1. Bilgisayarda önizleme
Tarayıcı `file://` ile açılan sayfada veri dosyalarını okuyamaz; küçük bir yerel sunucu açın:

    cd savrun-site
    python3 -m http.server 8000

Sonra tarayıcıda `http://localhost:8000` adresini açın.

## 2. Gerçek verileri ekleme (GEE uygulamasından)

**Kolay yol:** siteyi açtıktan sonra `veri-hazirlama.html` sayfasına gidin (ör. `http://localhost:8000/veri-hazirlama.html`).
Bu sayfa `data/` klasörünü denetler, GEE “Rapor” metninden formu otomatik doldurur ve `ozet.json` ile `ayarlar.json` dosyalarını hazır indirir.
Sayfa siteden bağlantı verilmez; yalnızca adresi bilen açar.

| Site dosyası | Nereden gelir |
|---|---|
| `data/nbs_birimleri.geojson` | (GEE v18.6) Doğa temelli çözümler → “Bütünleşik NbS öncelik sıralamasını HESAPLA” → “Birim tablosu ve poligonları için indirme bağlantıları üret” → **GeoJSON** (dosyayı bu adla kaydedin). v17’nin `riparyan_kesimleri.geojson` dosyası da okunur (yalnızca riparyan). |
| `data/savrun_sinir.geojson`, `data/akarsu.geojson` | Aşağıdaki kısa kod (Code Editor) |
| `data/ozet.json` | `data/ornek/ozet.json` dosyasını kopyalayın, değerleri tezdeki çizelgelerden yazın, `"ornek": true` satırını silin |
| `data/ayarlar.json` | `gee_app_url` alanına yayımlanan GEE uygulamasının adresini yazın |

Sınır ve akarsu için Code Editor’da çalıştırın; Console’daki bağlantılardan indirin:

    var savrun = ee.FeatureCollection('WWF/HydroSHEDS/v1/Basins/hybas_9')
      .filterBounds(ee.Geometry.Point([36.12, 37.52]));
    print('sınır', savrun.getDownloadURL('geojson', [], 'savrun_sinir'));
    var ak = ee.FeatureCollection('projects/oktayyl/assets/akarsu')
      .filterBounds(savrun.geometry()).map(function(f) { return f.simplify(10); });
    print('akarsu', ak.getDownloadURL('geojson', [], 'akarsu'));

`ozet.json` alanları: `kpi` (alan_km2, akarsu_km, faz1_ha, butunlesik_azalim_yuzde, butunlesik_etiket), `senaryo` (S0–S5 – Çizelge 4.7),
`belirsizlik` (Çizelge 4.8), `kapsam` (Çizelge 4.13), `calistirma.agirliklar` (tür numarası 1–4 → ölçüt sütunu → ağırlık; Çizelge 3.8’deki nihai ağırlıklar).

Haritada her 500 m hücre dört çeyreğe bölünür (sol üst riparyan, sağ üst yamaç, sol alt agroforestry, sağ alt sulak alan).
Sitedeki ağırlık kaydırıcıları sıralamayı tarayıcıda, GEE uygulamasındaki (v18.6) algoritmanın aynısıyla yeniden hesaplar;
“Tezdeki ağırlıklar” düğmesi GEE’den gelen resmî sıralamaya döner.

## 3. Canlı izleme
Canlı katmanlar her gün GitHub Actions tarafından Google Earth Engine'de hesaplanır ve siteye hazır karo olarak konur
(`.github/workflows/site.yml`, `canli-servis/karo-uret.js`). Kurulum `canli-servis/README.md` dosyasının “Hızlı katmanlar” bölümündedir.
Bir katman o gün üretilemezse site önceki üretimi tarihiyle gösterir; eskiyen tahmin katmanları gösterilmez.

İsteğe bağlı: katmanları anlık hesaplayan Cloud Run servisi de kurulabilir. Bu durumda adresini
`data/ayarlar.json` → `"canli_servis_url"` alanına yazın.
Yerel deneme: servisi `DEMO=1 npm start` ile açıp siteyi `http://localhost:8000/?servis=http://localhost:8080` adresiyle açın.

## 4. Açılış görüntüsü ve harita altlığı
- `img/savrun_3b.webp`, `savrun_3b_k.webp`, `savrun_3b_dikey.webp`: açılıştaki üç boyutlu görünüm (geniş, orta, telefon).
  Sentinel-2 görüntüsü (Haziran 2026) Copernicus GLO-30 yükseltisi üzerine giydirilmiştir; düşey ölçek 2 kat abartılıdır.
  Çay ve yer adları `index.html` içindeki SVG çizimlerdir; görüntü değişirse onların da yeniden çizilmesi gerekir.
- `img/kabartma.webp`, `kabartma_ic.webp`: haritaların gölgeli kabartma altlığı (Copernicus GLO-30). Coğrafi sınırları `assets/app.js` içindedir.

## 5. Ücretsiz yayınlama (GitHub Pages)
1. github.com’da yeni bir **public** depo açın (ör. `savrun-dijital-ikiz`).
2. Bu klasörün içeriğini depoya yükleyin (“Add file → Upload files” ile sürükle-bırak yeterli).
3. Settings → Pages → Source: “GitHub Actions”.
4. Birkaç dakika sonra site `https://KULLANICI-ADI.github.io/savrun-dijital-ikiz/` adresinde yayında olur.
5. İsterseniz Settings → Pages → Custom domain ile kendi alan adınızı bağlayın.

Alternatif: Netlify (app.netlify.com → “Deploy manually” → klasörü sürükleyin).

## Notlar
- Altlık: Copernicus GLO-30 kabartması (yerel dosya); seçmeli altlıklar Esri (uydu), OpenStreetMap ve OpenTopoMap’ten gelir; atıflar haritada görünür.
- Kullanılan veri setlerinin lisans/atıf satırları “Veriler ve kaynaklar” bölümündedir.
- `data/ornek/` klasörü gerçek veriler eklendikten sonra silinebilir.
