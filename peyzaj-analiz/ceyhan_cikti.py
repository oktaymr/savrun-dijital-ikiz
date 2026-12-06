# Ceyhan alt havzaları – her alt havza için peyzaj paketi (site: data/peyzaj/havza/<HYBAS_ID>.json)
# İçerik: bölgesel karakter tipleri ve karakter alanları (GeoJSON + özet), iki otomatik arazi kesiti, potansiyel görsel kalite,
#         yerleşimlerden görünürlük ve peyzaj göstergeleri (alt havza / Ceyhan ortancası / Savrun).
# Kullanım: python3 ceyhan_cikti.py <iş_klasörü> <alt_havzalar.geojson> <tipler.json> <çıktı_klasörü>
import sys, os, json, math, time, numpy as np, rasterio
from collections import Counter
from rasterio.features import shapes, rasterize
from rasterio.warp import transform_geom, transform as trf
from scipy import ndimage as ndi
from shapely.geometry import shape, mapping
from shapely.ops import unary_union

IS, GJ, TIPJ, OUT = sys.argv[1:5]
os.makedirs(OUT, exist_ok=True)
t0 = time.time()
log = lambda *a: print('[%4.0f sn]' % (time.time() - t0), *a, flush=True)
CRS = json.load(open(os.path.join(IS, 'crs.json')))['crs']
z = np.load(os.path.join(IS, 'katman.npz')); Lz = np.load(os.path.join(IS, 'lca.npz'))
T0 = rasterio.Affine(*z['T']); H0, W0 = int(z['H']), int(z['W'])
F = int(Lz['F']); TB = T0 * rasterio.Affine.scale(F)
dem, wc, hid, egim, lf, relyef, au, akr = (z[k] for k in ('dem', 'wc', 'hid', 'egim', 'lf', 'relyef', 'akarsu_uz', 'akr'))
maske = hid > 0
havzalar = json.load(open(GJ))['features']
ids = [str(int(f['properties']['HYBAS_ID'])) for f in havzalar]

# ---- tipler: küme no → sıra, ad, renk, tanım
TIP = json.load(open(TIPJ))                     # [{küme, ad, kisa, renk, tanim}], sırası tip numarasıdır
et_k = Lz['etiket']; et = np.zeros_like(et_k)
for i, t in enumerate(TIP, 1): et[et_k == t['kume']] = i
K = len(TIP)
Hb, Wb = et.shape
up = lambda a: np.repeat(np.repeat(a, F, 0), F, 1)
et30 = np.zeros((H0, W0), 'int16'); et30[:Hb * F, :Wb * F] = up(et)
et30[~maske] = 0

WCAD = {10: 'ağaç', 20: 'çalı', 30: 'çayır/mera', 40: 'tarım', 50: 'yapılaşma', 60: 'çıplak/seyrek', 80: 'su', 90: 'sulak alan'}
WCR = {10: ['Ağaç', '#3e7d3a'], 20: ['Çalı', '#a7b65c'], 30: ['Çayır/mera', '#cfd97a'], 40: ['Tarım', '#e8c25a'], 50: ['Yapılaşma', '#c0392b'],
       60: ['Çıplak/seyrek', '#bfb5a3'], 80: ['Su', '#3b7dc4'], 90: ['Sulak alan', '#6fa8a0']}
LFAD = {1: 'vadi tabanı', 2: 'düzlük', 3: 'yamaç', 4: 'yamaç içi dere', 5: 'sırt/tepe', 6: 'omuz/yerel sırt'}

# ---- potansiyel görsel kalite (Savrun S0 formülü; ölçekleme Ceyhan geneli dağılıma göre)
HEM = {10: 3, 20: 3, 30: 4, 40: 5, 50: 7, 60: 4, 70: 2, 80: 2, 90: 2, 95: 2, 100: 3, 0: 5}
hem = np.full(wc.shape, 5.0, 'float32')
for k, v in HEM.items(): hem[wc == k] = v
pen = lambda a: ndi.uniform_filter(a.astype('float32'), 24, mode='nearest')
dogallik = pen((7 - hem) / 6); del hem
sh = np.zeros(wc.shape, 'float32')
for k in (10, 20, 30, 40, 50, 60, 80, 90):
    p = pen(wc == k); sh -= np.where(p > 0, p * np.log(np.maximum(p, 1e-9)), 0); del p
bozulma = pen(wc == 50)
ruly = np.log1p(relyef); lo_r = ruly[maske].min(); ruly = np.clip((ruly - lo_r) / (np.percentile(ruly[maske], 99) - lo_r), 0, 1)
su = np.exp(-au / 300.0)
vq = 0.25 * (dogallik + np.clip(sh / np.percentile(sh[maske], 99), 0, 1) + ruly + su) - 0.25 * bozulma
del sh, ruly, su, bozulma
lo, hi = np.percentile(vq[maske], 1), np.percentile(vq[maske], 99)
vq = np.clip((vq - lo) / (hi - lo), 0, 1).astype('float32')
log('görsel kalite hazır')

# ---- görünürlük: yerleşim kümelerinden (WorldCover 50, ≥ ~1 ha) 10 km, 90 m DEM, 1,7 m göz yüksekliği (Savrun ile aynı)
G = 3
Hc, Wc = H0 // G * G, W0 // G * G
d90 = dem[:Hc, :Wc].reshape(Hc // G, G, Wc // G, G).mean(axis=(1, 3))
yap = ndi.binary_opening(wc == 50, iterations=1)
lab, n = ndi.label(yap)
boy = np.bincount(lab.ravel()); merk = ndi.center_of_mass(yap, lab, range(1, n + 1))
gozcu = [(int(r // G), int(c // G), s) for (r, c), s in zip(merk, boy[1:]) if s >= 12 and r < Hc and c < Wc and maske[int(r), int(c)]]
del lab, yap
gozcu.sort(key=lambda q: -q[2])
sec, izgara = [], {}
for r, c, s in gozcu:                          # ≥ 1 km seyreltme (ızgara hücreli hızlı komşuluk)
    key = (r // 11, c // 11)
    if any((r - a) ** 2 + (c - b) ** 2 < 121 for i in (-1, 0, 1) for j in (-1, 0, 1) for a, b in izgara.get((key[0] + i, key[1] + j), [])): continue
    sec.append((r, c)); izgara.setdefault(key, []).append((r, c))
log('gözcü', len(sec))
RMAX = 111
aci = np.linspace(0, 2 * np.pi, 1400, endpoint=False); adim = np.arange(1, RMAX + 1)
dr, dc = np.outer(np.cos(aci), adim), np.outer(np.sin(aci), adim); mesafe = adim[None, :] * 90.0
gor = np.zeros(d90.shape, 'int16')
for (r0, c0) in sec:
    rr = np.rint(r0 - dr).astype(int); cc = np.rint(c0 + dc).astype(int)
    ok = (rr >= 0) & (rr < d90.shape[0]) & (cc >= 0) & (cc < d90.shape[1])
    rr2, cc2 = np.clip(rr, 0, d90.shape[0] - 1), np.clip(cc, 0, d90.shape[1] - 1)
    e = (d90[rr2, cc2] - (d90[r0, c0] + 1.7)) / mesafe
    onceki = np.maximum.accumulate(np.c_[np.full(len(aci), -np.inf), e[:, :-1]], axis=1)
    v = np.zeros(d90.shape, bool); g = (e >= onceki) & ok; v[rr2[g], cc2[g]] = True
    gor += v
gor30 = np.zeros((H0, W0), bool); gor30[:Hc, :Wc] = up_g = np.repeat(np.repeat(gor > 0, G, 0), G, 1)
gozcu_rc = np.array([(r * G + 1, c * G + 1) for r, c in sec]) if sec else np.zeros((0, 2), int)
del gor, up_g
log('görünürlük hazır')

# ---- yardımcılar (W_: alt havza penceresi; sec_: pencere içindeki boolean seçim)
def ortu(w):
    n_ = max(1, w.size)
    return {WCAD[k]: round(float((w == k).sum() / n_ * 100), 1) for k in WCAD if (w == k).sum() / n_ > 0.005}
def ozet(W_, sec_):
    dz = dem[W_][sec_]; l_ = lf[W_][sec_]
    return {'alan_km2': round(sec_.sum() * 0.0009, 1),
            'yukselti': [int(np.percentile(dz, 5)), int(np.median(dz)), int(np.percentile(dz, 95))],
            'egim_ort': round(float(egim[W_][sec_].mean()), 1), 'ortu': ortu(wc[W_][sec_]),
            'landform': {LFAD[k]: round(float((l_ == k).mean() * 100), 1) for k in LFAD if (l_ == k).mean() > 0.02},
            'vq': round(float(vq[W_][sec_].mean()), 3), 'dogallik': round(float(dogallik[W_][sec_].mean()), 3),
            'gorunurluk': round(float(gor30[W_][sec_].mean() * 100), 1)}
def vektor(rs, tr, ozellik, tol=60):
    out = {}
    for g, v in shapes(rs.astype('int16'), mask=rs > 0, transform=tr):
        out.setdefault(int(v), []).append(shape(g))
    feats = []
    for v in sorted(out):
        geo = unary_union(out[v]).simplify(tol)
        if geo.is_empty: continue
        feats.append({'type': 'Feature', 'properties': ozellik(v), 'geometry': transform_geom(CRS, 'EPSG:4326', mapping(geo), precision=4)})
    return {'type': 'FeatureCollection', 'features': feats}
ROMA = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII', 'XIII', 'XIV', 'XV']
YON8 = ['kuzey', 'kuzeydoğu', 'doğu', 'güneydoğu', 'güney', 'güneybatı', 'batı', 'kuzeybatı']
def yon(dx, dy):                               # dx doğu, dy kuzey
    return YON8[int(((math.degrees(math.atan2(dx, dy)) + 360 + 22.5) % 360) // 45)]
fmt = lambda v, b=0: ('{:,.%df}' % b).format(v).replace(',', 'X').replace('.', ',').replace('X', '.')
def buyuk(s): return s[:1].upper() + s[1:]
def iyelik(v):                                 # Türkçe sayı iyelik eki: %21’i, %32’si, %40’ı …
    n = int(round(v))
    if n == 0: return 'ı'
    son = n % 10
    if son: return {1: 'i', 2: 'si', 3: 'ü', 4: 'ü', 5: 'i', 6: 'sı', 7: 'si', 8: 'i', 9: 'u'}[son]
    on = (n // 10) % 10
    if on: return {1: 'u', 2: 'si', 3: 'u', 4: 'ı', 5: 'si', 6: 'ı', 7: 'i', 8: 'i', 9: 'ı'}[on]
    return 'ü'

def mudahale(d, kiyi_acik):
    o = d['ortu']; g = lambda k: o.get(k, 0)
    acik = g('çayır/mera') + g('çıplak/seyrek')
    kiyi = f' Akarsu kıyısının (30 m) %{fmt(kiyi_acik)}’{iyelik(kiyi_acik)} doğal bitkisiz.' if kiyi_acik is not None and kiyi_acik >= 20 else ''
    if g('yapılaşma') >= 25: m = 'Kentsel dere koridorlarında yeşil altyapı (riparyan şerit, geçirimli yüzey, yağmur bahçeleri); kent kenarında taşkın tutma alanları.'
    elif g('su') >= 30: m = 'Su kıyısında tampon bitki kuşağı ve kıyı erozyonu kontrolü; göle akan derelerde riparyan şerit ve sediment tutma.'
    elif g('tarım') >= 40 and d['egim_ort'] < 5: m = 'Akarsu kenarlarında riparyan tampon şerit; taşkın ovasında sulak alan / taşkın çayırı adayları; tarla sınırlarında ağaç sıraları (agroforestry).'
    elif g('tarım') >= 25: m = 'Eğimli tarım alanlarında agroforestry, kontur sürümü ve teraslama; dere kenarında riparyan şerit.'
    elif g('ağaç') >= 50: m = 'Öncelik mevcut orman örtüsünün korunmasıdır; açıklık ve bozuk alanlarda doğal gençleştirme.'
    elif acik >= 50 and d['egim_ort'] >= 15: m = 'Dik ve seyrek örtülü yamaçlarda doğal gençleştirme, otlatma yönetimi ve kontur yapıları (erozyon kontrolü).'
    else: m = 'Örtü mozaiğinin korunması; seyrek örtülü yamaçlarda gençleştirme, dere kenarlarında riparyan şerit.'
    return m + kiyi

def tanim_yaz(a, t, d):
    o = sorted(d['ortu'].items(), key=lambda x: -x[1])[:2]
    lfm = sorted(d['landform'].items(), key=lambda x: -x[1])[:2]
    c = [f"Alt havzanın {a['yer'].lower()} kesiminde {fmt(d['alan_km2'], 1)} km²’lik {t['ad'][:1].lower() + t['ad'][1:]} alanı.",
         f"Yükselti {fmt(d['yukselti'][0])}–{fmt(d['yukselti'][2])} m, ortalama eğim {fmt(d['egim_ort'], 1)}°; örtüde " +
         ' ve '.join(f'{k} (%{fmt(v)})' for k, v in o) + ' baskın.']
    if lfm: c.append('Landform: ' + ', '.join(f'{k} %{fmt(v)}' for k, v in lfm) + '.')
    g = d['gorunurluk']
    c.append('Yerleşimlerden çok görülen bir peyzaj.' if g >= 60 else ('Yerleşimlerden kısmen görülür.' if g >= 25 else 'Yerleşimlerden az görülen, kapalı bir peyzaj.'))
    return ' '.join(c)

# ---- 1. geçiş: tüm alt havzalar için göstergeler (Ceyhan ortancası ve Savrun karşılaştırması için)
SAVRUN = '2090701910'
obj = ndi.find_objects(hid)
hid_b = Lz['hid_b']
PAY = 100
pencereler, gost_hepsi = {}, {}
for i, hb in enumerate(ids, 1):
    sl = obj[i - 1] if i - 1 < len(obj) else None
    if sl is None: continue
    r0, r1 = max(0, sl[0].start - PAY) // F * F, min(Hb * F, (sl[0].stop + PAY + F - 1) // F * F)
    c0, c1 = max(0, sl[1].start - PAY) // F * F, min(Wb * F, (sl[1].stop + PAY + F - 1) // F * F)
    W_ = (slice(r0, r1), slice(c0, c1)); Wb_ = (slice(r0 // F, r1 // F), slice(c0 // F, c1 // F))
    m = hid[W_] == i
    if m.sum() < 200: continue
    wcW = wc[W_]; w = wcW[m]; nn = w.size
    p_ = {k: (w == k).sum() / nn for k in WCAD}
    shannon = -sum(p * math.log(p) for p in p_.values() if p > 0)
    lab_, k_ = ndi.label(np.isin(wcW, (10, 20)) & m)
    lpi = float(np.bincount(lab_.ravel())[1:].max() / nn * 100) if k_ else 0.0
    kiyi = (au[W_] <= 30) & m & (wcW != 80)
    kiyi_dogal = float(np.isin(wcW[kiyi], (10, 20, 30, 90)).mean() * 100) if kiyi.sum() > 50 else None
    gost_hepsi[hb] = {
        'Odunsu örtü (ağaç + çalı), %': round((p_[10] + p_[20]) * 100, 1),
        'Tarım alanı, %': round(p_[40] * 100, 1),
        'Yapılaşmış alan, %': round(p_[50] * 100, 2),
        'Akarsu kıyısında (30 m) doğal bitkili şerit, %': round(kiyi_dogal, 1) if kiyi_dogal is not None else None,
        'Ortalama doğallık (hemerobi, 0–1)': round(float(dogallik[W_][m].mean()), 3),
        'Peyzaj çeşitliliği (Shannon, alt havza)': round(shannon, 2),
        'Odunsu örtü en büyük yama indeksi (LPI), %': round(lpi, 1),
        'Ortalama potansiyel görsel kalite (0–1)': round(float(vq[W_][m].mean()), 3),
        'Yerleşimlerden görünen alan, %': round(float(gor30[W_][m].mean() * 100), 1),
        'Ortalama eğim (°)': round(float(egim[W_][m].mean()), 1),
    }
    pencereler[hb] = (i, W_, Wb_, (r0, c0), kiyi_dogal)
log('göstergeler', len(gost_hepsi))
anahtar = list(next(iter(gost_hepsi.values())))
ortanca = {k: float(np.median([g[k] for g in gost_hepsi.values() if g[k] is not None])) for k in anahtar}

# ---- 2. geçiş: paketler
tip_ozet = [{k: t[k] for k in ('ad', 'kisa', 'renk')} | {'no': n} for n, t in enumerate(TIP, 1)]
boyut = []
for hb, (i, W_, Wb_, (r0, c0), kiyi_dogal) in pencereler.items():
    m = hid[W_] == i
    trW = T0 * rasterio.Affine.translation(c0, r0); trWb = TB * rasterio.Affine.translation(c0 // F, r0 // F)
    e30 = np.where(m, et30[W_], 0)
    eb = np.where(hid_b[Wb_] == i, et[Wb_], 0)
    alan_km2 = m.sum() * 0.0009
    # tipler
    tipler = []
    for t in range(1, K + 1):
        s_ = e30 == t
        if s_.sum() * 0.0009 < 0.3: continue
        d = ozet(W_, s_); d.update({'no': t, 'ad': TIP[t - 1]['ad'], 'kisa': TIP[t - 1]['kisa'], 'renk': TIP[t - 1]['renk'], 'tanim': TIP[t - 1]['tanim']})
        tipler.append(d)
    # karakter alanları: tip parçaları ≥ eşik (küçük alt havzada 4 km², büyükte alan/30); küçükler en yakın büyük alana katılır
    ESIK = max(3.0, alan_km2 / 70) / 0.0576
    alan = np.zeros_like(eb); n_ = 0; alan_tip = {}
    for t in range(1, K + 1):
        l_, k_ = ndi.label(eb == t)
        if not k_: continue
        say = np.bincount(l_.ravel())
        for j in range(1, k_ + 1):
            if say[j] >= ESIK: n_ += 1; alan[l_ == j] = n_; alan_tip[n_] = t
    if not n_:                                  # çok küçük alt havza: en geniş tip tek alan
        t = int(np.bincount(eb[eb > 0]).argmax()); n_ = 1; alan[eb == t] = 1; alan_tip[1] = t
    _, (iy, ix) = ndi.distance_transform_edt(alan == 0, return_indices=True)
    alan = np.where(eb > 0, alan[iy, ix], 0)
    yx = {a: ndi.center_of_mass(alan == a) for a in alan_tip}
    ys = [v[0] for v in yx.values()]; xs = [v[1] for v in yx.values()]
    mb = np.argwhere(hid_b[Wb_] == i); ymin, ymax = mb[:, 0].min(), mb[:, 0].max(); xmin, xmax = mb[:, 1].min(), mb[:, 1].max()
    def yer(a):
        y, x = yx[a]; ry = (y - ymin) / max(1, ymax - ymin); rx = (x - xmin) / max(1, xmax - xmin)
        ns = 'Kuzey' if ry < 0.33 else ('Orta' if ry < 0.66 else 'Güney'); ew = 'batı' if rx < 0.33 else ('' if rx < 0.66 else 'doğu')
        return {'Kuzey': {'batı': 'Kuzeybatı', 'doğu': 'Kuzeydoğu', '': 'Kuzey'}, 'Güney': {'batı': 'Güneybatı', 'doğu': 'Güneydoğu', '': 'Güney'},
                'Orta': {'batı': 'Batı', 'doğu': 'Doğu', '': 'Orta'}}[ns][ew]
    sirali = sorted(alan_tip, key=lambda a: (yx[a][0], yx[a][1]))
    say_t = Counter(alan_tip.values()); gor_t = Counter(); kodlar = {}
    alanlar = []
    alan30 = np.zeros(m.shape, 'int16'); alan30[:alan.shape[0] * F, :alan.shape[1] * F] = up(alan)[:m.shape[0], :m.shape[1]]
    alan30[~m] = 0
    for kno, a in enumerate(sirali, 1):
        t = alan_tip[a]; gor_t[t] += 1
        ad = TIP[t - 1]['kisa'] + (' ' + ROMA[min(gor_t[t], len(ROMA)) - 1] if say_t[t] > 1 else '')
        s_ = alan30 == a
        if s_.sum() < 10: s_ = up(alan == a)[:m.shape[0], :m.shape[1]] & m
        d = ozet(W_, s_)
        kd = (au[W_] <= 30) & s_ & (wc[W_] != 80)
        kiyi_acik = float(100 - np.isin(wc[W_][kd], (10, 20, 30, 90)).mean() * 100) if kd.sum() > 30 else None
        rec = {'kod': 'KA-%d' % kno, 'tip': t, 'ad': ad, 'yer': yer(a)}
        rec.update({k: d[k] for k in ('alan_km2', 'yukselti', 'egim_ort', 'ortu', 'landform')})
        rec['vq'] = d['vq']; rec['gorunur'] = d['gorunurluk']
        rec['tanim'] = tanim_yaz(rec, TIP[t - 1], d); rec['mudahale'] = mudahale(d, kiyi_acik)
        alanlar.append(rec); kodlar[a] = rec
    gj_tip = vektor(np.where(hid_b[Wb_] == i, eb, 0), trWb, lambda v: {'tip': v, 'ad': TIP[v - 1]['ad'], 'renk': TIP[v - 1]['renk']})
    gj_alan = vektor(alan, trWb, lambda v: {'kod': kodlar[v]['kod'], 'ad': kodlar[v]['ad'], 'tip': kodlar[v]['tip'], 'renk': TIP[kodlar[v]['tip'] - 1]['renk']})
    # kesitler: ağırlık merkezinden uzun eksen (A) ve ona dik (B)
    py, px = np.nonzero(m); cy, cx = py.mean(), px.mean()
    cov = np.cov(np.vstack([px - cx, py - cy])); ev, evec = np.linalg.eigh(cov)
    eksenler = {'A': evec[:, 1], 'B': evec[:, 0]}
    kes = {}
    for ad, v in eksenler.items():
        vx, vy = v
        # başlangıç ucu: eksen daha çok kuzey–güney ise kuzey, doğu–batı ise batı (v ters yöne baksın)
        if (abs(vy) >= abs(vx) and vy < 0) or (abs(vx) > abs(vy) and vx < 0): vx, vy = -vx, -vy
        proj = (px - cx) * vx + (py - cy) * vy
        # hattın alt havzayı kestiği aralık (hat üzerindeki ±1 piksel şerit)
        dik = np.abs((px - cx) * -vy + (py - cy) * vx) <= 1.5
        if dik.sum() < 5: dik = np.ones_like(proj, bool)
        t0_, t1_ = proj[dik].min(), proj[dik].max(); ek = (t1_ - t0_) * 0.04
        t0_, t1_ = t0_ - ek, t1_ + ek
        L = (t1_ - t0_) * 30 / 1000
        n_ = int(min(800, max(150, L * 1000 / 45)))
        tt = np.linspace(t0_, t1_, n_)
        rr, cc = cy + tt * vy, cx + tt * vx
        ri = np.clip(np.rint(rr).astype(int), 0, m.shape[0] - 1); ci = np.clip(np.rint(cc).astype(int), 0, m.shape[1] - 1)
        icinde = m[ri, ci]
        zz = dem[W_][ri, ci]; ww = np.where(icinde, wc[W_][ri, ci], 0); tp = np.where(icinde, e30[ri, ci], 0)
        ak = akr[W_][ri, ci] & icinde
        dd = np.linspace(0, L, n_)
        nokta = [[round(float(a_), 3), round(float(b_), 1), int(c_), int(d_), 0, int(e_)] for a_, b_, c_, d_, e_ in zip(dd, zz, ww, tp, ak)]
        xs_, ys_ = trW * (np.array([cc[0], cc[-1]]) + 0.5, np.array([rr[0], rr[-1]]) + 0.5)
        lon, lat = trf(CRS, 'EPSG:4326', list(xs_), list(ys_))
        bas, son = yon(-vx, vy), yon(vx, -vy)            # piksel satırı aşağı doğru artar: kuzey = −y
        kes[ad] = {'baslik': f"{'Uzun eksen' if ad == 'A' else 'Enine'}: {bas} ({ad}) → {son} ({ad}′)", 'uzunluk_km': round(L, 2), 'nokta': nokta,
                   'uc': [[round(lat[0], 5), round(lon[0], 5)], [round(lat[1], 5), round(lon[1], 5)]]}
    wc_var = sorted(set(int(x) for x in np.unique(wc[W_][m]) if int(x) in WCR))
    paket = {
        'id': hb, 'alan_km2': round(alan_km2, 1), 'tip_sayisi': K, 'bolgesel': True,
        'ozet': {'tipler': tipler, 'alanlar': alanlar}, 'tipler': gj_tip, 'alanlar': gj_alan,
        'kesitler': {'kesitler': kes, 'tip': tip_ozet, 'wc': {str(k): WCR[k] for k in wc_var}, 's5': {}},
        'gostergeler': {k: [gost_hepsi[hb][k], round(ortanca[k], 3), gost_hepsi.get(SAVRUN, {}).get(k)] for k in anahtar if gost_hepsi[hb][k] is not None},
        'gorsel': {'gozcu_sayisi': int(sum(1 for r, c in gozcu_rc if hid[min(r, H0 - 1), min(c, W0 - 1)] == i)), 'gorunen_pay': gost_hepsi[hb]['Yerleşimlerden görünen alan, %']},
        'kaynak': 'Copernicus GLO-30 DEM, ESA WorldCover 2021 (v200), HydroSHEDS düzey 9; Ceyhan bölgesel karakter tipolojisi (k-ortalamalar, 240 m)',
    }
    yol = os.path.join(OUT, hb + '.json')
    json.dump(paket, open(yol, 'w'), ensure_ascii=False, separators=(',', ':'))
    boyut.append(os.path.getsize(yol))
    ozet_tum.append({'id': hb, 'tipler': len(tipler), 'alanlar': len(alanlar)}) if 'ozet_tum' in globals() else None
log('paket', len(boyut), 'toplam %.1f MB, en büyük %.0f kB' % (sum(boyut) / 1e6, max(boyut) / 1e3))
json.dump({'tipler': [{'no': n, **{k: t[k] for k in ('ad', 'kisa', 'renk', 'tanim')}} for n, t in enumerate(TIP, 1)], 'ortanca': ortanca,
           'alt_havza': {hb: gost_hepsi[hb] for hb in gost_hepsi}}, open(os.path.join(OUT, '_bolgesel.json'), 'w'), ensure_ascii=False)
