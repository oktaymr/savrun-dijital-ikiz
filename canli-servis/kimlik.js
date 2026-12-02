'use strict';
// Earth Engine kimlik doğrulama.
// Cloud Run'da: hizmete bağlı servis hesabının kimliği otomatik kullanılır (anahtar dosyası gerekmez).
// Kendi bilgisayarınızda deneme: EE_ANAHTAR_DOSYASI=/yol/anahtar.json (servis hesabı JSON anahtarı).
const fs = require('fs');
const { GoogleAuth } = require('google-auth-library');

const SCOPES = ['https://www.googleapis.com/auth/earthengine', 'https://www.googleapis.com/auth/cloud-platform'];

function baslat(ee, proje) {
  return new Promise((resolve, reject) => {
    const init = () => ee.initialize(null, null, () => resolve(), (e) => reject(new Error('Earth Engine başlatılamadı: ' + e)), null, proje);
    const keyFile = process.env.EE_ANAHTAR_DOSYASI;
    if (keyFile) {
      const key = JSON.parse(fs.readFileSync(keyFile, 'utf8'));
      ee.data.authenticateViaPrivateKey(key, init, (e) => reject(new Error('Anahtar ile kimlik doğrulama başarısız: ' + e)));
      return;
    }
    const auth = new GoogleAuth({ scopes: SCOPES });
    const token = async () => { const c = await auth.getClient(); const t = await c.getAccessToken(); return t.token || t; };
    token().then((tok) => {
      ee.data.setAuthToken(null, 'Bearer', tok, 3600, [], () => {
        // Jeton süresi dolunca otomatik yenile
        ee.data.setAuthTokenRefresher((args, cb) => {
          token().then((t2) => cb({ token_type: 'Bearer', access_token: t2, state: args.scope, expires_in: 3600 }))
            .catch((e) => cb({ error: String(e) }));
        });
        init();
      }, false);
    }).catch((e) => reject(new Error('Servis hesabı kimliği alınamadı: ' + e.message)));
  });
}

module.exports = { baslat };
