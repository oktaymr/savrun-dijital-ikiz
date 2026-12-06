# Ceyhan alt havzaları – ortak 30 m ızgara ve türev katmanlar (peyzaj karakter analizi girdisi)
# Kaynaklar: Copernicus GLO-30 DEM (AWS açık veri), ESA WorldCover v200 (2021), makro taramadaki 116 alt havza (HydroSHEDS düzey 9).
# Kullanım: python3 ceyhan_hazirla.py <ham_klasör> <alt_havzalar.geojson> <iş_klasörü>
#   ham klasörde: Copernicus_DSM_COG_10_N*_E*_DEM.tif ve wc_N36E033.tif / wc_N36E036.tif (ESA WorldCover 3°'lik paftalar)
import sys, os, glob, json, time, numpy as np, rasterio
from rasterio.warp import reproject, Resampling, transform_geom
from rasterio.features import rasterize
from scipy import ndimage as ndi
from shapely.geometry import shape
from shapely.ops import unary_union

HAM, GJ, IS = sys.argv[1:4]
os.makedirs(IS, exist_ok=True)
t0 = time.time()
log = lambda *a: print('[%4.0f sn]' % (time.time() - t0), *a, flush=True)

# Bölgeye ortalanmış enine Merkatör (Ceyhan iki UTM dilimine yayıldığı için tek, az bozulmalı izdüşüm)
CRS = '+proj=tmerc +lat_0=0 +lon_0=36.5 +k=1 +x_0=500000 +y_0=0 +datum=WGS84 +units=m +no_defs'
RES = 30.0; TAMPON = 3000
g = json.load(open(GJ))['features']
gu = [transform_geom('EPSG:4326', CRS, f['geometry']) for f in g]
x0, y0, x1, y1 = unary_union([shape(a) for a in gu]).bounds
x0, y0 = np.floor((x0 - TAMPON) / RES) * RES, np.floor((y0 - TAMPON) / RES) * RES
x1, y1 = np.ceil((x1 + TAMPON) / RES) * RES, np.ceil((y1 + TAMPON) / RES) * RES
W, H = int((x1 - x0) / RES), int((y1 - y0) / RES)
T = rasterio.transform.from_origin(x0, y1, RES, RES)
log('ızgara', W, 'x', H)

# alt havza kimlik ızgarası (0 = dışarı)
hid = rasterize([(a, i + 1) for i, a in enumerate(gu)], out_shape=(H, W), transform=T, fill=0, dtype='int16')
maske = hid > 0

def ac(desen, res, bos, dtype):
    out = np.full((H, W), bos, dtype=dtype)
    for f in sorted(glob.glob(os.path.join(HAM, desen))):
        with rasterio.open(f) as s:
            tmp = np.full((H, W), bos, dtype=dtype)
            reproject(rasterio.band(s, 1), tmp, dst_transform=T, dst_crs=CRS, resampling=res, src_nodata=bos, dst_nodata=bos, num_threads=4)
            out = np.where(tmp != bos, tmp, out)
        log(' ', os.path.basename(f))
    return out

dem = ac('Copernicus_*.tif', Resampling.bilinear, -9999.0, 'float32')
dem[dem == -9999] = 0
wc = ac('wc_*.tif', Resampling.mode, 0, 'uint8')
log('dem/wc hazır')

gy, gx = np.gradient(dem, RES); gy = -gy
egim = np.degrees(np.arctan(np.hypot(gx, gy))).astype('float32')
del gx, gy

# TPI (yerel 300 m, bölgesel 2000 m; kare pencere ortalaması) ve Weiss (2001) landform sınıfları (Savrun analiziyle aynı kurallar)
tpi_k = dem - ndi.uniform_filter(dem, 21, mode='nearest')
tpi_b = dem - ndi.uniform_filter(dem, 133, mode='nearest')
def std(a): return (a - a[maske].mean()) / a[maske].std()
tk, tb = std(tpi_k), std(tpi_b)
lf = np.zeros(dem.shape, 'uint8'); duz = egim < 5
lf[tb <= -1] = 1
lf[(tb > -1) & (tb < 1) & duz] = 2
lf[(tb > -1) & (tb < 1) & ~duz] = 3
lf[tb >= 1] = 5
lf[(tk <= -1) & (tb > -1)] = 4
lf[(tk >= 1) & (tb < 1) & (tb > -1)] = 6
lf[~maske] = 0
del tk, tb, tpi_k, tpi_b
relyef = (ndi.maximum_filter(dem, 33) - ndi.minimum_filter(dem, 33)).astype('float32')   # ≈ 1 km pencerede yükselti farkı
log('türevler hazır')

# Akarsu ağı: 90 m DEM'den D8 akış birikimi (pysheds), ≥ 5 km² drenaj alanı
if not hasattr(np, 'in1d'): np.in1d = np.isin          # pysheds, NumPy 2.x'te kaldırılan in1d'yi kullanıyor
from pysheds.grid import Grid
from pysheds.view import Raster, ViewFinder
F = 3
H9, W9 = H // F * F, W // F * F
d90 = dem[:H9, :W9].reshape(H9 // F, F, W9 // F, F).mean(axis=(1, 3)).astype('float64')
import pyproj
vf = ViewFinder(affine=T * rasterio.Affine.scale(F), shape=d90.shape, crs=pyproj.Proj(CRS), nodata=-9999.0)
r = Raster(d90, viewfinder=vf)
gr = Grid(viewfinder=vf)
r = gr.fill_pits(r); r = gr.fill_depressions(r); r = gr.resolve_flats(r)
fd = gr.flowdir(r)
acc = np.asarray(gr.accumulation(fd)) * (90 * 90 / 1e6)
ak90 = acc >= 5.0
akr = np.zeros((H, W), bool); akr[:H9, :W9] = np.repeat(np.repeat(ak90, F, 0), F, 1)
log('akarsu pikseli', int(ak90.sum()))
uz, (iy, ix) = ndi.distance_transform_edt(~akr, return_indices=True)
akarsu_uz = (uz * RES).astype('float32'); del uz
hand = (dem - dem[iy, ix]).astype('float32'); del iy, ix
acc30 = np.zeros((H, W), 'float32'); acc30[:H9, :W9] = np.repeat(np.repeat(acc.astype('float32'), F, 0), F, 1)

np.savez(os.path.join(IS, 'katman.npz'), dem=dem, wc=wc, hid=hid, egim=egim, lf=lf, relyef=relyef, akarsu_uz=akarsu_uz, hand=hand, akr=akr,
         acc=acc30, T=np.array(T)[:6], W=W, H=H, ids=np.array([int(f['properties']['HYBAS_ID']) for f in g]))
json.dump({'crs': CRS}, open(os.path.join(IS, 'crs.json'), 'w'))
log('kaydedildi')
