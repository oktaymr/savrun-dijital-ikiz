# Ceyhan bölgesel peyzaj karakter tipolojisi: 116 alt havzanın tamamında 240 m hücreler, Savrun analiziyle aynı öznitelik ve ağırlıklar.
# Kullanım: python3 ceyhan_lca.py <iş_klasörü> [k]
import sys, os, numpy as np
from sklearn.cluster import KMeans, MiniBatchKMeans
from sklearn.metrics import silhouette_score
from scipy import ndimage as ndi

IS = sys.argv[1]
z = np.load(os.path.join(IS, 'katman.npz'))
F = 8
H, W = int(z['H']) // F * F, int(z['W']) // F * F
def blok(a): return a[:H, :W].reshape(H // F, F, W // F, F).mean(axis=(1, 3))
hid = z['hid'][:H, :W]
ic = blok((hid > 0).astype('float32')) >= 0.5
hid_b = hid[F // 2::F, F // 2::F][:H // F, :W // F]                     # hücre merkezindeki alt havza
wc, lf = z['wc'][:H, :W], z['lf'][:H, :W]
oz = {
    'yukselti': blok(z['dem']), 'egim': blok(z['egim']), 'relyef': blok(z['relyef']), 'akarsu_log': np.log1p(blok(z['akarsu_uz'])),
}
for ad, siniflar in (('vadi', (1, 4)), ('duzluk', (2,)), ('yamac', (3,)), ('sirt', (5, 6))):
    oz['lf_' + ad] = blok(np.isin(lf, siniflar).astype('float32'))
for ad, s in (('agac', 10), ('cali', 20), ('cayir', 30), ('tarim', 40), ('yapi', 50), ('ciplak', 60), ('su', 80)):
    oz['wc_' + ad] = blok((wc == s).astype('float32'))
adlar = list(oz)
X = np.stack([oz[a][ic] for a in adlar], 1)
agirlik = {'yukselti': 1.5, 'egim': 1.2, 'relyef': 1.0, 'akarsu_log': 0.6, 'lf_vadi': 0.5, 'lf_duzluk': 0.7, 'lf_yamac': 0.5, 'lf_sirt': 0.5,
           'wc_agac': 1.2, 'wc_cali': 0.4, 'wc_cayir': 0.9, 'wc_tarim': 1.2, 'wc_yapi': 0.8, 'wc_ciplak': 0.3, 'wc_su': 0.2}
mu, sd = X.mean(0), X.std(0)
Xs = (X - mu) / sd * np.array([agirlik[a] for a in adlar])
rng = np.random.default_rng(1); orn = rng.choice(len(Xs), min(60000, len(Xs)), replace=False)
if len(sys.argv) < 3:
    for k in range(6, 14):
        km = MiniBatchKMeans(k, n_init=10, random_state=1, batch_size=8192).fit(Xs[orn])
        print(k, round(silhouette_score(Xs[orn], km.labels_, sample_size=8000, random_state=1), 3), flush=True)
    sys.exit()
k = int(sys.argv[2])
km = KMeans(k, n_init=10, random_state=1).fit(Xs[orn])
lab = km.predict(Xs)
etiket = np.zeros(ic.shape, 'int16'); etiket[ic] = lab + 1
# 3×3 çoğunluk süzgeci (iki kez), Savrun analiziyle aynı
def cogunluk(e):
    pad = np.pad(e, 1)
    yig = np.stack([pad[i:i + e.shape[0], j:j + e.shape[1]] for i in range(3) for j in range(3)], 0)
    say = np.stack([(yig == t).sum(0) for t in range(1, k + 1)], 0)
    en = say.argmax(0) + 1; mx = say.max(0)
    return np.where((e > 0) & (mx >= 5), en, e).astype('int16')
for _ in range(2): etiket = cogunluk(etiket)
etiket[~ic] = 0
np.savez_compressed(os.path.join(IS, 'lca.npz'), etiket=etiket, ic=ic, hid_b=hid_b, F=F, **oz)
print('k =', k, 'hücre', int(ic.sum()))
print('tip  km²    ' + ' '.join('%9s' % a[:9] for a in adlar))
for t in range(1, k + 1):
    s = etiket == t
    print('%2d %7.0f  ' % (t, s.sum() * 0.0576) + ' '.join('%9.2f' % oz[a][s].mean() for a in adlar))
