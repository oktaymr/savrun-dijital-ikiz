#!/usr/bin/env bash
# Savrun canlı servis – Cloud Shell'de tek komutla kurulum.
# Kullanım:  bash kur.sh            (varsayılan proje: ee-oktaymeric3)
#            bash kur.sh BASKA-PROJE
set -euo pipefail
PROJE="${1:-ee-oktaymeric3}"
SITE="https://oktaymr.github.io"
BOLGE="europe-west1"
SA="savrun-ee@${PROJE}.iam.gserviceaccount.com"

echo "== 1/6 Proje seçiliyor: $PROJE"
gcloud config set project "$PROJE" >/dev/null

echo "== 2/6 Faturalandırma kontrolü"
if [ "$(gcloud billing projects describe "$PROJE" --format='value(billingEnabled)' 2>/dev/null)" != "True" ]; then
  echo "!! Bu projede faturalandırma açık değil."
  echo "   https://console.cloud.google.com/billing/linkedaccount?project=$PROJE adresinden bir faturalandırma hesabı bağlayın,"
  echo "   sonra bu komutu yeniden çalıştırın:  bash kur.sh"
  exit 1
fi

echo "== 3/6 Gerekli servisler açılıyor (1-2 dakika)"
gcloud services enable earthengine.googleapis.com run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com

echo "== 4/6 Servis hesabı ve yetkiler"
gcloud iam service-accounts describe "$SA" >/dev/null 2>&1 || \
  gcloud iam service-accounts create savrun-ee --display-name="Savrun canlı servis"
for ROL in roles/earthengine.writer roles/serviceusage.serviceUsageConsumer; do
  gcloud projects add-iam-policy-binding "$PROJE" --member="serviceAccount:$SA" --role="$ROL" --condition=None >/dev/null
done
# Kaynaktan derleme için varsayılan derleme hesabına izin (yeni projelerde gerekir)
NO="$(gcloud projects describe "$PROJE" --format='value(projectNumber)')"
gcloud projects add-iam-policy-binding "$PROJE" --member="serviceAccount:${NO}-compute@developer.gserviceaccount.com" --role="roles/run.builder" --condition=None >/dev/null || true

echo "== 5/6 Servis derlenip yayımlanıyor (3-6 dakika)"
cd "$(dirname "$0")"
gcloud run deploy savrun-canli --source . --region "$BOLGE" --service-account "$SA" \
  --allow-unauthenticated --memory 512Mi --max-instances 2 --quiet \
  --set-env-vars "EE_PROJE=${PROJE},IZINLI_SITELER=${SITE}"

URL="$(gcloud run services describe savrun-canli --region "$BOLGE" --format='value(status.url)')"
echo "== 6/6 Sınanıyor: $URL/saglik"
sleep 5
curl -s "$URL/saglik" || true
echo
echo "============================================================"
echo " SERVİS ADRESİ:  $URL"
echo " Bu adresi kopyalayıp Claude'a gönderin."
echo " Yukarıda \"ee\":\"hazır\" görmüyorsanız 1 dakika sonra şunu açın: $URL/saglik"
echo "============================================================"
