/* Peyzaj bölümü: karakter haritası, etkileşimli kesitler, performans ve görsel kalite tabloları */
(function () {
  'use strict';
  const $ = (s) => document.querySelector(s);
  if (!$('#peyzaj')) return;
  const sayi = (v, b = 1) => (v === null || v === undefined || isNaN(v)) ? '—' : Number(v).toLocaleString('tr-TR', { minimumFractionDigits: b, maximumFractionDigits: b });
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  // Karakter tiplerinin kısa tanımları (istatistiklerden yorumlanmıştır)
  const TANIM = {
    1: 'Havzayı kuzeyde çevreleyen Toros sırtları. Dik, açık çayırlar ve kayalık–seyrek örtü baskın; ağaç örtüsü dağınık. Geniş panoramik görüş sunar. Yamaçta doğal gençleştirme adaylarının büyük bölümü (yaklaşık 2.100 ha) bu seyrek örtülü dik çayırlardadır.',
    2: 'Kapalı orman örtüsüyle kaplı, sırt–dar vadi ardışıklığından oluşan dağlık kuşak; havzanın su üreten bölümü. Örtü zaten büyük ölçüde doğal olduğundan müdahale gereksinimi düşüktür: öncelik korumadır.',
    3: 'Yüksek kotlarda vadi tabanları ve yayla düzlüklerinde çayır, orman ve küçük tarım parsellerinin oluşturduğu mozaik. Çeşitliliği nedeniyle potansiyel görsel kalitesi en yüksek tiptir; küçük ölçekli agroforestry ve gençleştirme adayları içerir.',
    4: 'Ovaya bakan alçak ve orta yükseklikteki ormanlık/makilik yamaçlar. Yamaçlar baskın, ağaç örtüsü yüksek; orman açıklıklarındaki eğimli tarım alanları agroforestry adayıdır.',
    5: 'Ova kenarındaki tepelik geçiş kuşağı: tarım, orman ve çayır parçalarının iç içe geçtiği mozaik. Eğimli tarım nedeniyle agroforestry adaylarının yoğunlaştığı, yerleşimlerden çok görülen bir peyzajdır.',
    6: 'Kadirli Ovası’nın düz, açık ve geniş ölçekli tarım peyzajı. Agroforestry ve sulak alan adaylarının en büyük bölümü buradadır. Bugün potansiyel görsel kalitesi kent dışındaki en düşük tip; bütünleşik senaryoda en büyük artış burada görülür.',
    7: 'Kadirli kenti ve yakın çevresi. Yapılaşma baskın; senaryoların etkisi kent kenarındaki akarsu koridoruyla sınırlıdır.',
  };
  const ORTU_RENK = { 'ağaç': '#3e7d3a', 'çalı': '#a7b65c', 'çayır/mera': '#cfd97a', 'tarım': '#e8c25a', 'yapılaşma': '#c0392b', 'çıplak/seyrek': '#bfb5a3', 'su': '#3b7dc4' };
  const TOPRAK_RENK = { 'Kahverengi Orman': '#86b9d6', 'Alüvyal': '#9b9fdb', 'Kırmızı Akdeniz': '#d9725f', 'Kireçsiz Kahverengi Orman': '#93c18c', 'Kolüvyal': '#a39d92',
    'Kireçsiz Kahverengi': '#eea04e', 'Kırmızı Kahverengi Akdeniz': '#c9cf4f', 'Kırmızı Kahverengi': '#6f9a35', 'Bazaltik': '#7b5aa8', 'Yerleşim': '#e4e2dc', 'Sınıflandırılmamış (kaya, çıplak)': '#cfccc4' };
  const D = 'data/peyzaj/';
  const al = (f) => fetch(D + f, { cache: 'no-cache' }).then((r) => { if (!r.ok) throw new Error(f); return r.json(); });

  Promise.all([al('peyzaj_karakter_ozet.json'), al('peyzaj_karakter_tipleri.geojson'), al('peyzaj_karakter_alanlari.geojson'), al('kesitler.json'), al('performans_gorsel.json')])
    .then(([oz, gTip, gAlan, kes, perf]) => { harita(oz, gTip, gAlan, perf); kesitler(kes); tablolar(perf); })
    .catch((e) => { const d = $('#pzDetay'); if (d) d.innerHTML = '<p class="note">Peyzaj verisi yüklenemedi (' + esc(e.message) + ').</p>'; });

  // ---------------- Karakter haritası
  function ortuCubuk(ortu, renk = ORTU_RENK) {
    const p = Object.entries(ortu).sort((a, b) => b[1] - a[1]);
    return '<div class="pz-cubuk" aria-hidden="true">' + p.map(([k, v]) => `<span style="width:${v}%;background:${renk[k] || '#ccc'}" title="${esc(k)} %${sayi(v)}"></span>`).join('') + '</div>' +
      '<p class="note" style="margin:0 0 .6em">' + p.filter(([, v]) => v >= 3).map(([k, v]) => `${esc(k)} %${sayi(v, 0)}`).join(' · ') + '</p>';
  }
  const toprakHtml = (x) => x.toprak ? `<p class="note" style="margin:0">Toprak (büyük toprak grubu, TUCBS)</p>${ortuCubuk(x.toprak, TOPRAK_RENK)}${x.toprak_not ? `<p class="note">${esc(x.toprak_not)}</p>` : ''}` : '';
  const toprakKisa = (x) => x.toprak ? Object.entries(x.toprak).sort((a, b) => b[1] - a[1]).slice(0, 2).map(([k, v]) => `${esc(k)} %${sayi(v, 0)}`).join(', ') : '';
  const kSay = (k) => (k === null || k === undefined) ? 'EPIC (OpenLandMap)' : sayi(k, 3);
  const toprakDetay = (p) => `<p class="kod">Büyük toprak grubu · ${esc(p.kod)}</p><h3><span class="sw" style="background:${p.renk}"></span>${esc(p.sinif)}</h3>
    <dl><dt>Alan</dt><dd>${sayi(p.alan_km2, p.alan_km2 < 1 ? 2 : 1)} km² (%${sayi(p.oran, p.oran < 1 ? 2 : 1)})</dd>
    <dt>Aşınabilirlik <i>K</i></dt><dd>${kSay(p.K)}${p.K !== null ? ' <span class="note">t·ha·h·ha⁻¹·MJ⁻¹·mm⁻¹</span>' : ''}</dd>
    <dt>Hidrolojik toprak grubu</dt><dd>${esc(p.hsg)}</dd></dl>
    ${p.tipler && p.tipler.length ? `<p class="note" style="margin:0">Görüldüğü karakter tipleri (yaklaşık pay)</p><p>${p.tipler.map(([n, a, v]) => `${n}. ${esc(a)} %${sayi(v, 0)}`).join(' · ')}</p>` : ''}
    <p class="note">${p.K === null ? 'Yerleşim alanlarında K, OpenLandMap kum, kil ve organik karbon verisinden EPIC (Williams) denklemiyle hesaplanır.' : 'K değeri Cebel vd. (2013) Tarsus bölgesi büyük toprak grubu değeridir; yüksek K toprağın yağışla daha kolay aşındığını gösterir.'}</p>`;
  const toprakGenel = (fs) => `<p class="kod">Toprak</p><h3>Büyük toprak grupları</h3>
    <p class="note">TUCBS büyük toprak grupları haritası. RUSLE ve InVEST SDR hesaplarındaki <i>K</i> faktörü bu gruplardan alınmıştır. Bir gruba tıklayın.</p>
    <div class="table-wrap"><table class="pz-toprak-tablo"><thead><tr><th>Grup</th><th>%</th><th><i>K</i></th></tr></thead><tbody>${fs.map((f) => f.properties).sort((x, y) => y.oran - x.oran)
      .map((p) => `<tr data-kod="${esc(p.kod)}"><td><span class="sw" style="background:${p.renk}"></span>${esc(p.kisa)}</td><td>${p.oran < 0.1 ? '< 0,1' : sayi(p.oran)}</td><td>${p.K === null ? 'EPIC' : sayi(p.K, 3)}</td></tr>`).join('')}</tbody></table></div>
    <p class="note">Kaynak: TUCBS (Tarım ve Orman Bakanlığı); <i>K</i>: Cebel vd. (2013).</p>`;
  function harita(oz, gTip, gAlan, perf) {
    const tipVq = perf.tip_gorsel_kalite || [];
    const detay = $('#pzDetay');
    const tipHtml = (t) => {
      const v = tipVq[t.no - 1] || {};
      const lf = Object.entries(t.landform).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k, x]) => `${esc(k)} %${sayi(x, 0)}`).join(', ');
      const nbs = Object.entries(t.nbs_ha).filter(([, x]) => x >= 1).sort((a, b) => b[1] - a[1]).map(([k, x]) => `${esc(k)} ${sayi(x, 0)} ha`).join(' · ') || '—';
      return `<p class="kod">Karakter tipi ${t.no}</p><h3><span class="sw" style="background:${t.renk}"></span>${esc(t.ad)}</h3>
        <dl><dt>Alan</dt><dd>${sayi(t.alan_km2)} km²</dd><dt>Yükselti (%5–%95)</dt><dd>${sayi(t.yukselti[0], 0)}–${sayi(t.yukselti[2], 0)} m</dd>
        <dt>Ortalama eğim</dt><dd>${sayi(t.egim_ort)}°</dd><dt>Görsel kalite S0 → S5</dt><dd>${sayi(v.s0, 2)} → ${sayi(v.s5, 2)}</dd>
        <dt>Yerleşimlerden görünen</dt><dd>%${sayi(v.gorunurluk, 0)}</dd></dl>
        <p class="note" style="margin:0">Arazi örtüsü</p>${ortuCubuk(t.ortu)}${toprakHtml(t)}
        <p>${TANIM[t.no] || ''}</p><p class="note">Landform: ${lf}</p><p class="note">S5 aday alanı (GEE v18.6, 30 m): ${nbs}</p>`;
    };
    const mudHtml = (a) => {
      const m = Object.entries(a.s5_ha || {}).filter(([, x]) => x >= 1).sort((x, y) => y[1] - x[1]).map(([k, x]) => `${esc(k)} ${sayi(x, 0)} ha`).join(' · ');
      return m || '—';
    };
    const alanHtml = (a) => {
      const t = oz.tipler[a.tip - 1];
      return `<p class="kod">${esc(a.kod)} · ${esc(a.yer || a.konum)}</p><h3><span class="pz-no" style="--r:${t.renk}">${a.kod.replace('KA-', '')}</span>${esc(a.ad)}</h3>
        <dl><dt>Karakter tipi</dt><dd>${esc(t.kisa)}</dd><dt>Alan</dt><dd>${sayi(a.alan_km2)} km²</dd>
        <dt>Yükselti (%5–%95)</dt><dd>${sayi(a.yukselti[0], 0)}–${sayi(a.yukselti[2], 0)} m</dd><dt>Ortalama eğim</dt><dd>${sayi(a.egim_ort)}°</dd>
        ${a.vq ? `<dt>Görsel kalite S0 → S5</dt><dd>${sayi(a.vq[0], 2)} → ${sayi(a.vq[1], 2)}</dd><dt>Yerleşimlerden görünen</dt><dd>%${sayi(a.gorunur, 0)}</dd>` : ''}</dl>
        <p class="note" style="margin:0">Arazi örtüsü</p>${ortuCubuk(a.ortu)}${toprakHtml(a)}<p>${esc(a.tanim || TANIM[a.tip] || '')}</p>
        ${a.mudahale ? `<p class="note"><b>Senaryo (S5):</b> ${esc(a.mudahale)}</p>` : ''}<p class="note">S5 müdahale alanı (GEE v18.6, 30 m): ${mudHtml(a)}</p>`;
    };
    // alan kartları
    const alanKart = $('#pzAlanlar');
    const sirali = oz.alanlar.slice().sort((x, y) => +x.kod.slice(3) - +y.kod.slice(3));
    alanKart.innerHTML = sirali.map((a) => {
      const t = oz.tipler[a.tip - 1];
      const ana = Object.entries(a.ortu).sort((x, y) => y[1] - x[1]).slice(0, 2).map(([k, v]) => `${esc(k)} %${sayi(v, 0)}`).join(', ');
      return `<button class="pz-alan" data-kod="${a.kod}">
        <span class="pz-alan-bas"><span class="pz-no" style="--r:${t.renk}">${a.kod.replace('KA-', '')}</span><span><b>${esc(a.ad)}</b><small>${esc(a.yer || a.konum)} · ${esc(t.kisa)}</small></span></span>
        <span class="pz-alan-sayi">${sayi(a.alan_km2)} km² · ${sayi(a.yukselti[0], 0)}–${sayi(a.yukselti[2], 0)} m · eğim ${sayi(a.egim_ort, 0)}° · ${ana}</span>
        ${a.toprak ? `<span class="pz-alan-sayi">Toprak: ${toprakKisa(a)}</span>` : ''}
        <span class="pz-alan-tanim">${esc(a.tanim || '')}${a.toprak_not ? ' ' + esc(a.toprak_not) : ''}</span>
        ${a.mudahale ? `<span class="pz-alan-mud"><b>S5:</b> ${esc(a.mudahale)}</span>` : ''}
      </button>`;
    }).join('');
    // tip kartları
    const kartlar = $('#pzTipler');
    kartlar.innerHTML = oz.tipler.map((t) => `<button class="pz-tip" data-tip="${t.no}"><b><span class="sw" style="background:${t.renk}"></span>${t.no}. ${esc(t.kisa)}</b><small>${sayi(t.alan_km2, 0)} km² · ${sayi(t.yukselti[1], 0)} m · eğim ${sayi(t.egim_ort, 0)}°</small></button>`).join('');
    const tipLejant = oz.tipler.map((t) => `<span><i class="sw" style="background:${t.renk}"></i>${esc(t.kisa)}</span>`).join('');
    let toprakLejant = '';
    $('#pzLegend').innerHTML = tipLejant;

    if (typeof L === 'undefined') { detay.innerHTML = '<p class="note">Harita kütüphanesi yüklenemedi.</p>'; return; }
    const map = L.map('pzMap', { scrollWheelZoom: true, wheelPxPerZoomLevel: 90, zoomSnap: 0.5, zoomDelta: 0.5 });
    const gri = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}', { maxZoom: 16, attribution: '© Esri, HERE, Garmin, © OpenStreetMap katkıcıları' }).addTo(map);
    const uydu = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', { maxZoom: 18, attribution: '© Esri, Maxar' });
    let secili = null;
    const stil = (f) => ({ color: '#2b3a36', weight: 0.6, fillColor: f.properties.renk, fillOpacity: 0.62 });
    const vurgula = (lyr) => { if (secili) secili.setStyle(secili.feature.properties.sinif ? { weight: 0.4, color: '#4a4a44' } : { weight: secili.feature.properties.kod ? 1 : 0.6, color: '#2b3a36' }); secili = lyr; if (lyr) { lyr.setStyle({ weight: 2.6, color: '#111' }); lyr.bringToFront(); } };
    const tipKatman = L.geoJSON(gTip, { style: stil, onEachFeature: (f, l) => l.on('click', () => { vurgula(l); detay.innerHTML = tipHtml(oz.tipler[f.properties.tip - 1]); kartSec(f.properties.tip); }) });
    const alanKatman = L.geoJSON(gAlan, {
      style: (f) => Object.assign(stil(f), { weight: 1 }),
      onEachFeature: (f, l) => {
        l.bindTooltip(f.properties.kod.replace('KA-', ''), { permanent: true, direction: 'center', className: 'pz-etiket' });
        l.on('click', () => { vurgula(l); const a = oz.alanlar.find((x) => x.kod === f.properties.kod); if (a) detay.innerHTML = alanHtml(a); kartSec(f.properties.tip); });
      },
    });
    let toprakKatman = null, toprakVeri = null;
    fetch(D + 'toprak_gruplari.geojson').then((r) => { if (!r.ok) throw new Error('toprak'); return r.json(); }).then((g) => {
      toprakVeri = g;
      toprakLejant = g.features.map((f) => f.properties).sort((x, y) => y.oran - x.oran)
        .map((p) => `<span><i class="sw" style="background:${p.renk}"></i>${esc(p.kisa)}</span>`).join('');
      toprakKatman = L.geoJSON(g, {
        style: (f) => ({ color: '#4a4a44', weight: 0.4, fillColor: f.properties.renk, fillOpacity: 0.75 }),
        onEachFeature: (f, l) => {
          l.bindTooltip(`${f.properties.kisa} · K ${f.properties.K === null ? 'EPIC' : sayi(f.properties.K, 3)}`, { sticky: true });
          l.on('click', () => { vurgula(l); detay.innerHTML = toprakDetay(f.properties); });
        },
      });
      if (S_mod === 'toprak') goster('toprak');
    }).catch(() => { const b = document.querySelector('.pz-seg-btn[data-pz="toprak"]'); if (b) b.disabled = true; });
    let S_mod = 'tip';
    function goster(m) {
      S_mod = m; segAyarla(m); vurgula(null);
      [tipKatman, alanKatman, toprakKatman].forEach((k) => { if (k && map.hasLayer(k)) map.removeLayer(k); });
      if (m === 'toprak') {
        $('#pzLegend').innerHTML = toprakLejant;
        if (!toprakKatman) { detay.innerHTML = '<p class="note">Toprak haritası yükleniyor…</p>'; return; }
        toprakKatman.addTo(map); detay.innerHTML = toprakGenel(toprakVeri.features);
        detay.querySelectorAll('tr[data-kod]').forEach((tr) => tr.addEventListener('click', () => {
          toprakKatman.eachLayer((l) => { if (l.feature.properties.kod === tr.dataset.kod) { vurgula(l); detay.innerHTML = toprakDetay(l.feature.properties); map.fitBounds(l.getBounds(), { padding: [20, 20], maxZoom: 12 }); } });
        }));
      } else {
        $('#pzLegend').innerHTML = tipLejant;
        (m === 'alan' ? alanKatman : tipKatman).addTo(map);
      }
    }
    tipKatman.addTo(map);
    map.fitBounds(tipKatman.getBounds(), { padding: [10, 10] });
    L.control.layers({ 'Açık gri': gri, 'Uydu': uydu }, null, { position: 'topright' }).addTo(map);
    function kartSec(no) { kartlar.querySelectorAll('.pz-tip').forEach((b) => b.classList.toggle('is-on', +b.dataset.tip === no)); }
    kartlar.querySelectorAll('.pz-tip').forEach((b) => b.addEventListener('click', () => {
      const no = +b.dataset.tip; kartSec(no); detay.innerHTML = tipHtml(oz.tipler[no - 1]);
      if (S_mod !== 'tip') goster('tip');
      tipKatman.eachLayer((l) => { if (l.feature.properties.tip === no) { vurgula(l); map.fitBounds(l.getBounds(), { padding: [20, 20], maxZoom: 12 }); } });
    }));
    function segAyarla(m) { document.querySelectorAll('.pz-seg-btn').forEach((x) => x.classList.toggle('is-on', x.dataset.pz === m)); }
    document.querySelectorAll('.pz-seg-btn').forEach((b) => b.addEventListener('click', () => {
      goster(b.dataset.pz);
    }));
    function alanSec(kod) {
      alanKart.querySelectorAll('.pz-alan').forEach((b) => b.classList.toggle('is-on', b.dataset.kod === kod));
    }
    alanKart.querySelectorAll('.pz-alan').forEach((b) => b.addEventListener('click', () => {
      const kod = b.dataset.kod; const a = oz.alanlar.find((x) => x.kod === kod);
      if (S_mod !== 'alan') goster('alan');
      alanKatman.eachLayer((l) => { if (l.feature.properties.kod === kod) { vurgula(l); map.fitBounds(l.getBounds(), { padding: [20, 20], maxZoom: 12 }); } });
      detay.innerHTML = alanHtml(a); kartSec(a.tip); alanSec(kod);
      $('#pzMap').scrollIntoView({ behavior: 'smooth', block: 'center' });
    }));
    alanKatman.eachLayer((l) => l.on('click', () => alanSec(l.feature.properties.kod)));
    detay.innerHTML = tipHtml(oz.tipler[5]); kartSec(6);
    new ResizeObserver(() => map.invalidateSize()).observe($('#pzMap'));
  }

  // ---------------- Etkileşimli kesitler
  function kesitler(K) {
    const kutu = $('#pzKesit'), sekme = $('#pzKesitTabs');
    const adlar = Object.keys(K.kesitler);
    sekme.innerHTML = adlar.map((a, i) => `<button class="pz-tab${i ? '' : ' is-on'}" data-k="${a}" role="tab">${a}–${a}′</button>`).join('');
    sekme.querySelectorAll('.pz-tab').forEach((b) => b.addEventListener('click', () => { sekme.querySelectorAll('.pz-tab').forEach((x) => x.classList.toggle('is-on', x === b)); ciz(b.dataset.k); }));
    const tipR = (t) => (t > 0 ? K.tip[t - 1].renk : '#e6e6e6');
    const wcR = (w) => (w > 0 && K.wc[w] ? K.wc[w][1] : '#f1f1f1');
    const s5R = (s, w) => (s > 0 ? K.s5[s][1] : (w > 0 ? '#ffffff' : '#f1f1f1'));
    // açıklama
    const lej = ['<span class="grup">Gövde: karakter tipi</span>'].concat(K.tip.map((t) => `<span><i class="sw" style="background:${t.renk}"></i>${esc(t.ad)}</span>`))
      .concat(['<span class="grup">S0 arazi örtüsü</span>'], Object.entries(K.wc).filter(([k]) => k !== '80').map(([, v]) => `<span><i class="sw" style="background:${v[1]}"></i>${esc(v[0])}</span>`))
      .concat(['<span class="grup">S5 müdahale (GEE v18.6)</span>'], Object.values(K.s5).map((v) => `<span><i class="sw" style="background:${v[1]}"></i>${esc(v[0])}</span>`))
      .concat(['<span><b style="color:#2a6fb0">▼</b> akarsu geçişi</span>']);
    $('#pzKesitLej').innerHTML = lej.join('');

    function ciz(ad) {
      const k = K.kesitler[ad], p = k.nokta, n = p.length;
      const W = 900, H = 380, m = { l: 52, r: 12, t: 30, b: 30 }, bant = 13;
      const yAlt = H - m.b - 2 * bant - 10;
      const zs = p.map((q) => q[1]); const zmin = Math.min(...zs), zmax = Math.max(...zs);
      const zr = zmax - zmin || 1, z0 = zmin - zr * 0.06, z1 = zmax + zr * 0.08;
      const X = (d) => m.l + (d / p[n - 1][0]) * (W - m.l - m.r);
      const Y = (z) => m.t + (1 - (z - z0) / (z1 - z0)) * (yAlt - m.t);
      const abartma = (p[n - 1][0] * 1000 / (W - m.l - m.r)) / ((z1 - z0) / (yAlt - m.t));
      let s = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(k.baslik)} kesiti">`;
      s += `<text x="${m.l}" y="16" font-size="13" font-weight="600" fill="#1f3a34">${ad}–${ad}′  ${esc(k.baslik)}</text>`;
      s += `<text x="${W - m.r}" y="16" font-size="11" fill="#6b837d" text-anchor="end">${sayi(k.uzunluk_km)} km · düşey abartma ≈ ${sayi(abartma, 0)}×</text>`;
      // ızgara + y ekseni
      const adim = [50, 100, 200, 250, 500].find((a) => (z1 - z0) / a <= 6) || 1000;
      for (let z = Math.ceil(z0 / adim) * adim + 0; z <= z1; z += adim) {
        if (Object.is(z, -0)) z = 0;
        s += `<line x1="${m.l}" x2="${W - m.r}" y1="${Y(z)}" y2="${Y(z)}" stroke="#e3ece8"/><text x="${m.l - 6}" y="${Y(z) + 4}" font-size="10.5" fill="#6b837d" text-anchor="end">${sayi(z, 0)}</text>`;
      }
      s += `<text transform="translate(12 ${(m.t + yAlt) / 2}) rotate(-90)" font-size="10.5" fill="#6b837d" text-anchor="middle">Yükselti (m)</text>`;
      // gövde, şeritler (aynı renkli ardışık noktalar tek poligon)
      const parca = (renkF, ciz1) => {
        let i = 0;
        while (i < n - 1) {
          let j = i; const r = renkF(i);
          while (j + 1 < n - 1 && renkF(j + 1) === r) j++;
          s += ciz1(i, j + 1, r); i = j + 1;
        }
      };
      parca((i) => tipR(p[i][3]), (i, j, r) => {
        let d = `M${X(p[i][0])},${yAlt}`;
        for (let q = i; q <= j; q++) d += `L${X(p[q][0]).toFixed(1)},${Y(p[q][1]).toFixed(1)}`;
        return `<path d="${d}L${X(p[j][0])},${yAlt}Z" fill="${r}" fill-opacity=".88" stroke="${r}" stroke-width=".4"/>`;
      });
      s += `<path d="${p.map((q, i) => (i ? 'L' : 'M') + X(q[0]).toFixed(1) + ',' + Y(q[1]).toFixed(1)).join('')}" fill="none" stroke="#3a2a1a" stroke-width="1.3"/>`;
      const b1 = yAlt + 4, b2 = b1 + bant + 3;
      parca((i) => wcR(p[i][2]), (i, j, r) => `<rect x="${X(p[i][0])}" y="${b1}" width="${Math.max(0.6, X(p[j][0]) - X(p[i][0]))}" height="${bant}" fill="${r}"/>`);
      parca((i) => s5R(p[i][4], p[i][2]), (i, j, r) => `<rect x="${X(p[i][0])}" y="${b2}" width="${Math.max(0.6, X(p[j][0]) - X(p[i][0]))}" height="${bant}" fill="${r}"/>`);
      s += `<rect x="${m.l}" y="${b2}" width="${W - m.l - m.r}" height="${bant}" fill="none" stroke="#d5dfdb"/>`;
      s += `<text x="${m.l - 6}" y="${b1 + 10}" font-size="10" fill="#3c5a53" text-anchor="end">S0</text><text x="${m.l - 6}" y="${b2 + 10}" font-size="10" fill="#3c5a53" text-anchor="end">S5</text>`;
      // akarsu geçişleri
      p.forEach((q, i) => { if (q[5] && !(i && p[i - 1][5])) s += `<path d="M${X(q[0]) - 5},${Y(q[1]) - 14}h10l-5,8z" fill="#2a6fb0"/>`; });
      // x ekseni
      const xa = [1, 2, 5, 10].find((a) => p[n - 1][0] / a <= 8) || 20;
      const xy = b2 + bant + 13;
      for (let d = 0; d <= p[n - 1][0] + 1e-6; d += xa) s += `<text x="${X(d)}" y="${xy}" font-size="10.5" fill="#6b837d" text-anchor="middle">${d} km</text>`;
      s += `<text x="${m.l}" y="${m.t - 2}" font-size="11" font-weight="700" fill="#c0392b">${ad}</text><text x="${W - m.r}" y="${m.t - 2}" font-size="11" font-weight="700" fill="#c0392b" text-anchor="end">${ad}′</text>`;
      s += `<line id="pzImlec" x1="0" x2="0" y1="${m.t}" y2="${b2 + bant}" stroke="#1f3a34" stroke-dasharray="3 3" visibility="hidden"/><circle id="pzNokta" r="4" fill="#fff" stroke="#1f3a34" stroke-width="1.5" visibility="hidden"/>`;
      s += `<rect x="${m.l}" y="${m.t}" width="${W - m.l - m.r}" height="${b2 + bant - m.t}" fill="transparent" id="pzAlan"/></svg><div class="ipucu" hidden></div>`;
      kutu.innerHTML = s;
      const svg = kutu.querySelector('svg'), ip = kutu.querySelector('.ipucu'), im = svg.querySelector('#pzImlec'), nk = svg.querySelector('#pzNokta');
      const goster = (ev) => {
        const r = svg.getBoundingClientRect(); const x = (ev.clientX - r.left) * (W / r.width);
        const d = Math.max(0, Math.min(p[n - 1][0], (x - m.l) / (W - m.l - m.r) * p[n - 1][0]));
        let i = Math.round(d / p[n - 1][0] * (n - 1)); i = Math.max(0, Math.min(n - 1, i));
        const q = p[i]; const px = X(q[0]), py = Y(q[1]);
        im.setAttribute('x1', px); im.setAttribute('x2', px); im.setAttribute('visibility', 'visible');
        nk.setAttribute('cx', px); nk.setAttribute('cy', py); nk.setAttribute('visibility', 'visible');
        const tip = q[3] > 0 ? K.tip[q[3] - 1] : null, wc = q[2] > 0 ? K.wc[q[2]] : null, s5 = q[4] > 0 ? K.s5[q[4]] : null;
        ip.innerHTML = `<b>${sayi(q[0], 1)} km · ${sayi(q[1], 0)} m</b><br>` + (tip ? `<i class="sw" style="background:${tip.renk}"></i>${esc(tip.ad)}<br>` : 'Havza dışı<br>') +
          (wc ? `<i class="sw" style="background:${wc[1]}"></i>S0: ${esc(wc[0])}<br>` : '') + (s5 ? `<i class="sw" style="background:${s5[1]}"></i>S5: ${esc(s5[0])}` : (tip ? 'S5: müdahale yok' : '')) + (q[5] ? '<br><span style="color:#2a6fb0">akarsu</span>' : '');
        ip.hidden = false; ip.style.left = Math.max(80, Math.min(r.width - 80, px * r.width / W)) + 'px'; ip.style.top = (py * r.height / H) + 'px';
      };
      const gizle = () => { ip.hidden = true; im.setAttribute('visibility', 'hidden'); nk.setAttribute('visibility', 'hidden'); };
      svg.addEventListener('pointermove', goster); svg.addEventListener('pointerdown', goster); svg.addEventListener('pointerleave', gizle);
    }
    ciz(adlar[0]);
  }

  // ---------------- Tablolar
  function tablolar(P) {
    const rows = Object.entries(P.performans).map(([k, v]) => {
      const [a, b, kaynak] = v; const ondalik = Math.abs(a) < 2 && Math.abs(b) < 2 ? 3 : 1;
      const f = b - a; const fs = (f > 0 ? '+' : '') + sayi(f, ondalik);
      return `<tr><td>${esc(k)}${kaynak ? ' <span class="note">(' + esc(kaynak) + ')</span>' : ''}</td><td>${sayi(a, ondalik)}</td><td>${sayi(b, ondalik)}</td><td>${fs}</td></tr>`;
    });
    $('#pzPerf').innerHTML = '<thead><tr><th>Gösterge</th><th>S0</th><th>S5</th><th>Fark</th></tr></thead><tbody>' + rows.join('') + '</tbody>';
    const g = P.gorsel;
    $('#pzPerfNot').innerHTML = `Toprak kaybı ve FSI senaryo modelinden; diğerleri GEE v18.6’nın 30 m’lik atanmış müdahale pikselleriyle (tüm aday alan) hesaplanan peyzaj göstergeleridir. Shannon çeşitliliğindeki artışın bir kısmı yeni örtü sınıflarının (agroforestry, sulak alan) eklenmesinden kaynaklanır. En az bir yerleşimden görülen alanın payı müdahale alanında %${sayi(g.mudahale_gorunen_payi, 0)}, havzanın tamamında %${sayi(g.havzanin_gorunen_payi, 0)}.`;
    $('#pzGorsel').innerHTML = '<thead><tr><th>Karakter tipi</th><th>S0</th><th>S5</th><th>Görünür</th><th>Artış</th></tr></thead><tbody>' +
      P.tip_gorsel_kalite.map((t) => `<tr><td>${esc(t.tip)}</td><td>${sayi(t.s0, 2)}</td><td>${sayi(t.s5, 2)}</td><td>%${sayi(t.gorunurluk, 0)}</td><td>+${sayi(t.s5 - t.s0, 2)}</td></tr>`).join('') + '</tbody>';
    $('#pzGorselNot').innerHTML = `Potansiyel görsel kalite 0–1 (S0 dağılımına göre ölçekli). “Görünür”: tipin en az bir yerleşimden (${g.gozcu_sayisi} yerleşim merkezi, 10 km) görülen alan payı. Bütünleşik senaryoyla gösterge havza alanının %${sayi(g.kalite_artan_pay, 0)} kadarında artmaktadır` + (g.kalite_azalan_pay > 0 ? `; azaldığı alanın payı %${sayi(g.kalite_azalan_pay, 1)}.` : '.');
  }
})();
