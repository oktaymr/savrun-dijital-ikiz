# Savrun Dijital İkiz – Canlı Analiz

## Hızlı katmanlar (önerilen, ücretsiz): her gün önceden üretilir
Katmanlar ziyaretçi açtığında değil, **her gece 03:17'de** GitHub Actions tarafından GEE'de hesaplanır.
Harita karoları PNG olarak siteye konur. Site bunları hazır okuduğu için katmanlar **anında** açılır.
Cloud Run ve faturalandırma gerekmez. İş akışı `.github/workflows/site.yml`, üretici betik `karo-uret.js` dosyasındadır.
Hesaplama `analiz.js` ile birebir aynıdır.

**Bir kez yapılacak kurulum:**
1. **Servis hesabı:** Google Cloud Console → IAM ve Yönetici → Hizmet Hesapları → **Hizmet hesabı oluştur**.
   - Ad: `savrun-ee`.
   - Roller: **Earth Engine Resource Writer** ve **Service Usage Consumer**.
2. **Anahtar:** Oluşan hesaba tıklayın → **Anahtarlar** → **Anahtar ekle** → **JSON**. Bir dosya iner.
3. **GitHub gizli anahtarı:** Depoda **Settings → Secrets and variables → Actions → New repository secret**.
   - Ad: `EE_ANAHTAR`.
   - Değer: indirilen JSON dosyasının **tüm içeriği**.
   - Kaydedin, sonra dosyayı bilgisayardan silin.
4. **Pages kaynağı:** **Settings → Pages → Source: GitHub Actions**.
5. **İlk çalıştırma:** **Actions → Site ve canlı katmanlar → Run workflow**. Yaklaşık 10–20 dakika sürer.

Proje kimliği varsayılan olarak `ee-oktaymeric3`'tür. Değiştirmek için Settings → Secrets and variables → Actions → **Variables** bölümüne `EE_PROJE` ekleyin.
Katmanlar son üretilen hâliyle `karolar` dalında saklanır. Bu dalda yalnızca son sürüm tutulur, böylece depo şişmez.

### Ceyhan alt havzaları (116 alt havza)
Aynı iş akışı **her gün 07:41'de** (TSİ) ikinci bir üretim yapar: `KAPSAM=ceyhan node karo-uret.js`.
- Hesap alanı, GEE makro taramasındaki gibi Ceyhan'ın HydroSHEDS düzey 9 alt havzalarının tamamıdır.
- Önce her alt havzanın özet sayıları ve erken uyarı düzeyi hesaplanır (`reduceRegions`, 20'lik parçalar hâlinde).
- Sonra Ceyhan geneli harita karoları üretilir: yalnızca son 30 gün, yakınlaştırma 8–10 (≈ 120 m).
- Çıktı `canli/ceyhan/veri_30.json` (alt havza başına `havzalar` sözlüğü) ve `canli/ceyhan/30/...` karolarıdır.
- Çıktılar `karolar-ceyhan` dalında saklanır.
- Sitede **Alt havza** seçicisi bu dosyayı okur; Savrun seçiliyken eski ayrıntılı katmanlar (15/30/60 gün, 30 m) gösterilir.

Elle çalıştırmak için **Actions → Site ve canlı katmanlar → Run workflow** yolunu izleyin. `hedef` olarak `ceyhan`, `savrun`, `hepsi` ya da yalnızca siteyi yeniden yayımlamak için `site` seçin.

Peyzaj karakter analizi alt havzalar için durağandır; gece hesaplanmaz. Üretim betikleri `peyzaj-analiz/` klasöründedir, açıklaması `peyzaj-analiz/README.md` dosyasında.

Not: GitHub, 60 gün boyunca hiç etkinlik olmayan depolarda zamanlanmış görevleri durdurabilir. Böyle olursa Actions sayfasından yeniden etkinleştirin.

---

## Canlı servis (isteğe bağlı, Cloud Run)

Bu küçük Node.js servisi Google Earth Engine'de (GEE) Savrun alt havzası için **son N günü** yeniden hesaplar ve sitenin “Canlı izleme” bölümüne şunları verir:

| Katman | Kaynak |
|---|---|
| Uydu görüntüsü (gerçek renk) | Sentinel-2 |
| Bitki örtüsü (NDVI) ve önceki döneme göre değişimi | Sentinel-2 |
| Potansiyel toprak kaybı (RUSLE, t/ha/yıl; güncel bitki örtüsüyle) | CHIRPS (R) + OpenLandMap (K) + SRTM/MERIT (LS) + Sentinel-2 (C) |
| Yağış toplamı ve normale göre anomali | CHIRPS |
| Olası geçici su alanı | Sentinel-1 radar + JRC kalıcı su maskesi |
| Taşkın duyarlılığı (FSI) | tezdeki AHS ağırlıklı FSI |
| 72 saatlik yağış tahmini ve beklenen taşkın baskısı | NOAA GFS + NASA SMAP |

Sayılar (NDVI, ortalama toprak kaybı ve 10 t/ha/yıl üzeri alan, yağış, su alanı, 24/48/72 saatlik tahmin, toprak nemi) ve **erken uyarı düzeyi** (0 Normal … 3 Yüksek dikkat) de hesaplanır. Sonuçlar 3 saat önbellekte tutulur. Bu sürede gelen ziyaretçiler hesaplamayı tekrar başlatmaz.

Hesaplama, GEE betiğindeki (v18) yöntemle aynıdır: aynı ağırlıklar, aynı eşikler (30/60/100 mm) ve aynı seviye artırma kuralı (nem ≥ 0,70, FSI ≥ 0,60).

---

## Kurulum (yaklaşık 30–45 dakika, bir kez yapılır)

Komutların hepsi tarayıcıda açılan **Cloud Shell**'de çalışır. Bilgisayarınıza bir şey kurmanız gerekmez.

### 1. Google Cloud projesi
1. <https://console.cloud.google.com> adresine girin ve üstteki proje menüsünden **Yeni proje** oluşturun (örnek: `savrun-dijital-ikiz`). Proje kimliğini (**Project ID**) not edin.
2. **Faturalandırma** hesabı bağlayın. Cloud Run'ın aylık ücretsiz kotası bu kullanım için genellikle yeter, yine de kart istenir.
3. **Faturalandırma → Bütçeler ve uyarılar** bölümünden örneğin 5 USD'lik bir bütçe uyarısı kurun.

### 2. Projeyi Earth Engine'e kaydedin
1. <https://code.earthengine.google.com/register> adresini açın.
2. **Ticari olmayan kullanım (akademik/araştırma)** seçeneğini seçin ve 1. adımdaki projeyi gösterin.
3. Kayıt onaylanınca proje Earth Engine'i kullanabilir.

### 3. Cloud Shell'de API'leri açın
Konsolun sağ üstündeki `>_` simgesine tıklayın. `PROJE_KIMLIGI` yerine kendi Project ID'nizi yazın:

```bash
gcloud config set project PROJE_KIMLIGI
```

```bash
gcloud services enable earthengine.googleapis.com run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com
```

### 4. Servis hesabı oluşturup yetki verin
```bash
gcloud iam service-accounts create savrun-ee --display-name="Savrun canlı servis"
```

```bash
gcloud projects add-iam-policy-binding PROJE_KIMLIGI --member="serviceAccount:savrun-ee@PROJE_KIMLIGI.iam.gserviceaccount.com" --role="roles/earthengine.writer"
```

```bash
gcloud projects add-iam-policy-binding PROJE_KIMLIGI --member="serviceAccount:savrun-ee@PROJE_KIMLIGI.iam.gserviceaccount.com" --role="roles/serviceusage.serviceUsageConsumer"
```

> `earthengine.writer` rolü yalnızca projenin Earth Engine hesaplamalarına erişim verir. Servis hiçbir şeyi yazmaz veya silmez. Rol adı GEE'nin bu iş için önerdiği roldür.

### 5. Servisi yükleyin ve yayımlayın
1. Cloud Shell penceresinin sağ üstündeki **⋮ → Yükle (Upload)** ile `savrun-canli-servis.zip` dosyasını yükleyin.
2. Dosyayı açıp klasöre girin:

```bash
unzip -o savrun-canli-servis.zip -d savrun-canli-servis && cd savrun-canli-servis
```

3. Yayımlayın. `KULLANICI` yerine GitHub kullanıcı adınızı yazın. Bu adres, servise yalnızca sizin sitenizin erişmesini sağlar.

```bash
gcloud run deploy savrun-canli --source . --region europe-west1 --service-account savrun-ee@PROJE_KIMLIGI.iam.gserviceaccount.com --allow-unauthenticated --memory 512Mi --max-instances 2 --set-env-vars EE_PROJE=PROJE_KIMLIGI,IZINLI_SITELER=https://KULLANICI.github.io
```

- “Artifact Registry deposu oluşturulsun mu?” sorusuna **Y** deyin.
- İşlem 3–5 dakika sürer. Sonunda `Service URL: https://savrun-canli-xxxxxxxx-ew.a.run.app` gibi bir adres yazar. **Bu adresi kopyalayın.**

### 6. Çalıştığını kontrol edin
Tarayıcıda şu adresi açın:

```
https://SERVIS_ADRESI/saglik
```

`"ee":"hazır"` görüyorsanız servis Earth Engine'e bağlanmıştır.

Ardından şu adresi açın:

```
https://SERVIS_ADRESI/api/canli?gun=30
```

İlk hesaplama 30–90 saniye sürebilir. Sonraki istekler önbellekten anında gelir.

### 7. Siteye bağlayın
`data/ayarlar.json` dosyasında `canli_servis_url` alanına adresi **sonunda `/` olmadan** yazın:

```json
"canli_servis_url": "https://savrun-canli-xxxxxxxx-ew.a.run.app",
```

Sitenin `veri-hazirlama.html` sayfasındaki 4. adım bu dosyayı sizin için üretebilir. Aynı yerdeki **Servisi sına** düğmesi bağlantıyı da kontrol eder. Dosyayı GitHub'a yükledikten 1–2 dakika sonra sitenin üstündeki yeşil **“Canlı · …”** rozeti görünür.

---

## Ayarlar (ortam değişkenleri)

| Değişken | Varsayılan | Anlamı |
|---|---|---|
| `EE_PROJE` | `GOOGLE_CLOUD_PROJECT` | Earth Engine'e kayıtlı proje kimliği |
| `IZINLI_SITELER` | `*` (herkes) | Virgülle ayrılmış site adresleri (ör. `https://kullanici.github.io`). Başka sitelerin servisinizi kullanmasını engeller. |
| `ONBELLEK_SAAT` | `3` | Sonuçların kaç saat yeniden kullanılacağı. Büyütmek maliyeti düşürür. |
| `DEMO` | — | `1` olursa Earth Engine'e bağlanmadan örnek sayılarla çalışır (deneme için). |

Bir ayarı sonradan değiştirmek için:

```bash
gcloud run services update savrun-canli --region europe-west1 --update-env-vars ONBELLEK_SAAT=6
```

## Uç noktalar
- `GET /saglik` – servis durumu (`ee`: `hazır` | `başlatılıyor` | `hata` | `demo`).
- `GET /api/canli?gun=15|30|60` – katmanlar (harita karo adresleri), sayılar ve uyarı düzeyi. `&yenile=1` önbelleği atlar (en fazla 10 dakikada bir).

## Maliyet
- **Cloud Run:** istek yokken 0 kopya çalışır, yani boşta ücret yoktur. Aylık ücretsiz kota (2 milyon istek, 180.000 vCPU-saniye) bir tez sitesi için genellikle yeterlidir.
- **Earth Engine:** ticari olmayan kayıtlı projelerde hesaplama kotası ücretsizdir.
- Bütçe uyarısını (adım 1.3) yine de kurun.

## Sorun giderme
| Belirti | Çözüm |
|---|---|
| `/saglik` → `"ee":"hata"`, mesajda *not registered* | Adım 2'yi tamamlayın (projeyi Earth Engine'e kaydedin). |
| Mesajda *permission* / *PERMISSION_DENIED* | Adım 4'teki iki rolün verildiğini kontrol edin. Değişikliğin etkisi 1–2 dakika sürebilir; ardından `gcloud run services update savrun-canli --region europe-west1` ile yeniden başlatın. |
| Sitede “Canlı veriye ulaşılamadı” | Tarayıcı konsolunda *CORS* yazıyorsa `IZINLI_SITELER` değerini sitenizin tam adresiyle düzeltin (`https://kullanici.github.io`, sonunda `/` yok). |
| İlk açılışta uzun bekleme | Normaldir. Servis uykudan uyanıp hesaplıyor. Önbellek dolunca sonraki ziyaretler hızlanır. |
| Harita katmanları birkaç saat sonra gri | Karo bağlantılarının süresi dolmuştur. Sayfadaki **Yenile** düğmesi yeni bağlantı alır. Site bunu saatte bir kendisi de yapar. |
| Günlükleri görmek | `gcloud run services logs read savrun-canli --region europe-west1 --limit 50` |

## Kendi bilgisayarınızda deneme
```bash
npm install
```

Earth Engine olmadan:

```bash
DEMO=1 npm start
```

Servis hesabı anahtarıyla gerçek Earth Engine'e bağlanarak:

```bash
EE_PROJE=PROJE_KIMLIGI EE_ANAHTAR_DOSYASI=./anahtar.json npm start
```

Sonra siteyi `index.html?servis=http://localhost:8080` adresiyle açın. Anahtar dosyasını **asla** GitHub'a yüklemeyin; `.gcloudignore` onu Cloud Run'a da göndermez.

## Önemli not
Bu servis araştırma amaçlıdır; erken uyarı düzeyi resmî bir uyarı değildir. Resmî uyarılar için MGM ve AFAD'ı izleyin.
