# Ceyhan alt havzaları – peyzaj karakter paketleri

Sitedeki **Peyzaj** bölümünde Savrun dışındaki bir alt havza seçildiğinde, o alt havzanın `data/peyzaj/havza/<HYBAS_ID>.json` paketi okunur.
Paketler bu klasördeki üç betikle, Ceyhan'ın 116 alt havzası için bir kerede üretilir. Peyzaj karakteri durağandır; gece güncellenmez.
Yeni arazi örtüsü verisi çıkarsa ya da jeoloji gibi bir katman eklenirse betikler yeniden çalıştırılır.

## Veri
- **Copernicus GLO-30 DEM.** AWS açık veri: `https://copernicus-dem-30m.s3.amazonaws.com/<pafta>/<pafta>.tif`. Gerekli paftalar N36–N38, E034–E038.
- **ESA WorldCover v200 (2021).** 3°'lik paftalar N36E033 ve N36E036, `wc_N36E033.tif` ve `wc_N36E036.tif` adıyla.
- **Alt havza sınırları ve makro tarama değerleri.** GEE v18.1 makro tarama dışa aktarımı (116 alt havza, HydroSHEDS düzey 9).

## Çalıştırma
```bash
python3 ceyhan_hazirla.py <ham_klasör> <alt_havzalar.geojson> <iş_klasörü>        # 30 m ızgara, türevler, akarsu ağı (~2 dk)
python3 ceyhan_lca.py <iş_klasörü>                                                # k = 6…13 için siluet skoru
python3 ceyhan_lca.py <iş_klasörü> 9                                              # bölgesel tipoloji (k = 9)
python3 ceyhan_cikti.py <iş_klasörü> <alt_havzalar.geojson> ceyhan_tipler.json ../data/peyzaj/havza
```
Gerekli Python paketleri: `numpy`, `scipy`, `rasterio`, `shapely`, `scikit-learn`, `pysheds`.

## Yöntem (Savrun analiziyle aynı ölçütler)
- **Izgara.** 30 m, bölgeye ortalanmış enine Merkatör izdüşümü (orta meridyen 36,5°D).
- **Landform.** Weiss (2001) TPI sınıfları: yerel pencere 630 m, bölgesel pencere 4 km.
- **Akarsu ağı.** 90 m DEM'den D8 akış birikimi, drenaj alanı ≥ 5 km² olan hücreler. HAND yaklaşığı ve akarsuya uzaklık bu ağa göre hesaplanır.
- **Karakter tipleri.** 240 m hücrelerde 15 öznitelikle (yükselti, eğim, rölyef, akarsuya uzaklık, 4 landform payı, 7 arazi örtüsü payı) k-ortalamalar sınıflaması.
  - Öznitelik ağırlıkları Savrun analiziyle aynıdır.
  - Sınıflama 116 alt havzanın tamamında **birlikte** yapılır, böylece tipler alt havzalar arasında karşılaştırılabilir.
  - k = 9 seçildi (siluet skoru en yüksek).
  - Tip adları ve tanımları küme merkezlerinden yorumlanarak `ceyhan_tipler.json` dosyasına yazılmıştır.
- **Karakter alanları.** Bir tipin coğrafi olarak ayrık parçalarıdır.
  - Alt eşik 4 km²'dir; büyük alt havzalarda alt havza alanının 1/30'una çıkar.
  - Eşiğin altındaki küçük parçalar en yakın alana katılır.
  - Alan adları tipten ve alt havza içindeki konumdan otomatik üretilir; yerel adlar değildir.
- **Kesitler.** Alt havzanın ağırlık merkezinden geçer: A–A′ uzun eksen boyuncadır (temel bileşen), B–B′ ona diktir.
- **Potansiyel görsel kalite.** Savrun S0 formülü: 0,25·(doğallık + çeşitlilik + rölyef + su yakınlığı) − 0,25·yapılaşma, 720 m pencere. Ceyhan genelindeki dağılıma göre 0–1 ölçeklenir.
- **Görünürlük.** WorldCover yapılaşma kümelerinden (≥ ~1 ha, en az 1 km arayla) 10 km yarıçapta görüş hattı hesaplanır: 90 m DEM, 1,7 m göz yüksekliği. Bitki örtüsü ve yapılar engel sayılmaz.
- **Doğa temelli çözüm yönleri.** Alanın arazi örtüsü ve eğimine göre kural tabanlı genel önerilerdir. Senaryo modeli (S1–S5) yalnızca Savrun'da çalıştırılmıştır.

Jeoloji ve toprak katmanları henüz yoktur.
