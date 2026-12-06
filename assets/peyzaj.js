/* Peyzaj bölümü: karakter haritası, etkileşimli kesitler, performans ve görsel kalite tabloları.
   Alt havza seçiciye (havza.js) bağlıdır: Savrun için ayrıntılı (yerel tipoloji + S5 senaryo) analiz,
   diğer Ceyhan alt havzaları için bölgesel tipolojiyle üretilmiş paket (data/peyzaj/havza/<id>.json) gösterilir. */
(function () {
  'use strict';
  const $ = (s) => document.querySelector(s);
  if (!$('#peyzaj')) return;
  const sayi = (v, b = 1) => (v === null || v === undefined || isNaN(v)) ? '—' : Number(v).toLocaleString('tr-TR', { minimumFractionDigits: b, maximumFractionDigits: b });
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  // Savrun karakter tiplerinin kısa tanımları (yerel tipoloji; istatistiklerden yorumlanmıştır)
  const TANIM = {
    1: 'Havzayı kuzeyde çevreleyen Toros sırtları. Dik, açık çayırlar ve kayalık–seyrek örtü baskın; ağaç örtüsü dağınık. Geniş panoramik görüş sunar. Yamaçta doğal gençleştirme adaylarının büyük bölümü (yaklaşık 1.900 ha) bu seyrek örtülü dik çayırlardadır.',
    2: 'Kapalı orman örtüsüyle kaplı, sırt–dar vadi ardışıklığından oluşan dağlık kuşak; havzanın su üreten bölümü. Örtü zaten büyük ölçüde doğal olduğundan müdahale gereksinimi düşüktür: öncelik korumadır.',
    3: 'Yüksek kotlarda vadi tabanları ve yayla düzlüklerinde çayır, orman ve küçük tarım parsellerinin oluşturduğu mozaik. Çeşitliliği nedeniyle potansiyel görsel kalitesi en yüksek tiptir; küçük ölçekli agroforestry ve gençleştirme adayları içerir.',
    4: 'Ovaya bakan alçak ve orta yükseklikteki ormanlık/makilik yamaçlar. Yamaçlar baskın, ağaç örtüsü yüksek; orman açıklıklarındaki eğimli tarım alanları agroforestry adayıdır.',
    5: 'Ova kenarındaki tepelik geçiş kuşağı: tarım, orman ve çayır parçalarının iç içe geçtiği mozaik. Eğimli tarım nedeniyle agroforestry adaylarının yoğunlaştığı, yerleşimlerden çok görülen bir peyzajdır.',
    6: 'Kadirli Ovası’nın düz, açık ve geniş ölçekli tarım peyzajı. Agroforestry ve sulak alan adaylarının en büyük bölümü buradadır. Bugün potansiyel görsel kalitesi en düşük tip; bütünleşik senaryoda en büyük artış burada görülür.',
    7: 'Kadirli kenti ve yakın çevresi. Yapılaşma baskın; senaryoların etkisi kent kenarındaki akarsu koridoruyla sınırlıdır.',
  };
  const ORTU_RENK = { 'ağaç': '#3e7d3a', 'çalı': '#a7b65c', 'çayır/mera': '#cfd97a', 'tarım': '#e8c25a', 'yapılaşma': '#c0392b', 'çıplak/seyrek': '#bfb5a3', 'su': '#3b7dc4', 'sulak alan': '#6fa8a0' };
  const D = 'data/peyzaj/';
  const al = (f) => fetch(D + f).then((r) => { if (!r.ok) throw new Error(f); return r.json(); });
  const P = { map: null, tipKatman: null, alanKatman: null, kesitKatman: null, havzaKat: null, mod: 'tip', secili: null, veri: null, onbellek: {}, istek: 0 };

  // Savrun: beş ayrı dosya → ortak veri yapısı
  function savrunYukle() {
    return Promise.all([al('peyzaj_karakter_ozet.json'), al('peyzaj_karakter_tipleri.geojson'), al('peyzaj_karakter_alanlari.geojson'), al('kesitler.json'), al('performans_gorsel.json')])
      .then(([oz, gTip, gAlan, kes, perf]) => {
        const vq = perf.tip_gorsel_kalite || [];
        oz.tipler.forEach((t, i) => { t.tanim = TANIM[t.no]; t.vq = vq[i] ? [vq[i].s0, vq[i].s5] : null; t.gorunurluk = vq[i] ? vq[i].gorunurluk : null; });
        return { savrun: true, oz, gTip, gAlan, kes, perf, varsayilanTip: 6 };
      });
  }
  function havzaYukle(id) {
    return fetch(D + 'havza/' + id + '.json').then((r) => { if (!r.ok) throw new Error('havza/' + id + '.json'); return r.json(); })
      .then((j) => ({ savrun: false, oz: j.ozet, gTip: j.tipler, gAlan: j.alanlar, kes: j.kesitler, gost: j.gostergeler, gorsel: j.gorsel, bilgi: j, varsayilanTip: null }));
  }
  function yukle(id) {
    const n = ++P.istek;
    const savrun = !window.HAVZA || HAVZA.savrunMu(id);
    const anahtar = savrun ? 'savrun' : id;
    const p = P.onbellek[anahtar] || (P.onbellek[anahtar] = (savrun ? savrunYukle() : havzaYukle(id)).catch((e) => { delete P.onbellek[anahtar]; throw e; }));
    $('#pzDetay').innerHTML = '<p class="note">Yükleniyor…</p>';
    p.then((v) => { if (n === P.istek) ciz(v); })
      .catch((e) => { if (n === P.istek) hata(e); });
  }
  function hata(e) {
    $('#pzDetay').innerHTML = '<p class="note">Bu alt havzanın peyzaj verisi yüklenemedi (' + esc(e.message) + ').</p>';
    ['#pzTipler', '#pzAlanlar', '#pzKesit', '#pzKesitLej', '#pzLegend'].forEach((s) => { const el = $(s); if (el) el.innerHTML = ''; });
    if (P.tipKatman) P.map.removeLayer(P.tipKatman);
    if (P.alanKatman) P.map.removeLayer(P.alanKatman);
  }

  // ---------------- Karakter haritası
  function ortuCubuk(ortu) {
    const p = Object.entries(ortu || {}).sort((a, b) => b[1] - a[1]);
    return '<div class="pz-cubuk" aria-hidden="true">' + p.map(([k, v]) => `<span style="width:${v}%;background:${ORTU_RENK[k] || '#ccc'}" title="${esc(k)} %${sayi(v)}"></span>`).join('') + '</div>' +
      '<p class="note" style="margin:0 0 .6em">' + p.filter(([, v]) => v >= 3).map(([k, v]) => `${esc(k)} %${sayi(v, 0)}`).join(' · ') + '</p>';
  }
  function haritaKur() {
    if (P.map || typeof L === 'undefined') return;
    const map = L.map('pzMap', { scrollWheelZoom: true, wheelPxPerZoomLevel: 90, zoomSnap: 0.5, zoomDelta: 0.5 });
    const gri = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}', { maxZoom: 16, attribution: '© Esri, HERE, Garmin, © OpenStreetMap katkıcıları' }).addTo(map);
    const uydu = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', { maxZoom: 18, attribution: '© Esri, Maxar' });
    L.control.layers({ 'Açık gri': gri, 'Uydu': uydu }, null, { position: 'topright' }).addTo(map);
    map.setView([37.6, 36.3], 9);
    P.map = map;
    if (window.HAVZA && HAVZA.geojson) P.havzaKat = HAVZA.sinirKatmani(map, { renk: '#7d8f8a' }).addTo(map);
    new ResizeObserver(() => map.invalidateSize()).observe($('#pzMap'));
    document.querySelectorAll('.pz-seg-btn').forEach((b) => b.addEventListener('click', () => { modAyarla(b.dataset.pz); vurgula(null); }));
  }
  function modAyarla(m) {
    P.mod = m;
    document.querySelectorAll('.pz-seg-btn').forEach((x) => x.classList.toggle('is-on', x.dataset.pz === m));
    if (!P.tipKatman) return;
    if (m === 'alan') { P.map.removeLayer(P.tipKatman); P.alanKatman.addTo(P.map); } else { P.map.removeLayer(P.alanKatman); P.tipKatman.addTo(P.map); }
    if (P.kesitKatman) P.kesitKatman.bringToFront();
  }
  function vurgula(lyr) {
    if (P.secili) P.secili.setStyle({ weight: P.secili.feature.properties.kod ? 1 : 0.6, color: '#2b3a36' });
    P.secili = lyr;
    if (lyr) { lyr.setStyle({ weight: 2.6, color: '#111' }); lyr.bringToFront(); }
  }

  function ciz(v) {
    P.veri = v;
    const oz = v.oz, detay = $('#pzDetay');
    const tipBul = (no) => oz.tipler.find((t) => t.no === no) || { no, ad: 'Tip ' + no, kisa: 'Tip ' + no, renk: '#ccc', ortu: {}, landform: {} };
    kapsamYaz(v);
    const tipHtml = (t) => {
      const lf = Object.entries(t.landform || {}).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k, x]) => `${esc(k)} %${sayi(x, 0)}`).join(', ');
      const vq = v.savrun ? (t.vq ? `<dt>Görsel kalite S0 → S5</dt><dd>${sayi(t.vq[0], 2)} → ${sayi(t.vq[1], 2)}</dd>` : '') : (t.vq != null ? `<dt>Potansiyel görsel kalite</dt><dd>${sayi(t.vq, 2)}</dd>` : '');
      const nbs = v.savrun ? (Object.entries(t.nbs_ha || {}).filter(([, x]) => x >= 1).sort((a, b) => b[1] - a[1]).map(([k, x]) => `${esc(k)} ${sayi(x, 0)} ha`).join(' · ') || '—') : null;
      return `<p class="kod">Karakter tipi ${t.no}${v.savrun ? '' : ' · Ceyhan bölgesel tipolojisi'}</p><h3><span class="sw" style="background:${t.renk}"></span>${esc(t.ad)}</h3>
        <dl><dt>Bu alt havzada alan</dt><dd>${sayi(t.alan_km2)} km²</dd><dt>Yükselti (%5–%95)</dt><dd>${sayi(t.yukselti[0], 0)}–${sayi(t.yukselti[2], 0)} m</dd>
        <dt>Ortalama eğim</dt><dd>${sayi(t.egim_ort)}°</dd>${vq}
        ${t.gorunurluk != null ? `<dt>Yerleşimlerden görünen</dt><dd>%${sayi(t.gorunurluk, 0)}</dd>` : ''}</dl>
        <p class="note" style="margin:0">Arazi örtüsü</p>${ortuCubuk(t.ortu)}
        <p>${esc(t.tanim || '')}</p>${lf ? `<p class="note">Landform: ${lf}</p>` : ''}${nbs ? `<p class="note">S5 aday alanı (yaklaşık): ${nbs}</p>` : ''}`;
    };
    const mudHtml = (a) => Object.entries(a.s5_ha || {}).filter(([, x]) => x >= 1).sort((x, y) => y[1] - x[1]).map(([k, x]) => `${esc(k)} ${sayi(x, 0)} ha`).join(' · ') || '—';
    const alanHtml = (a) => {
      const t = tipBul(a.tip);
      const vq = v.savrun ? (a.vq ? `<dt>Görsel kalite S0 → S5</dt><dd>${sayi(a.vq[0], 2)} → ${sayi(a.vq[1], 2)}</dd>` : '') : (a.vq != null ? `<dt>Potansiyel görsel kalite</dt><dd>${sayi(a.vq, 2)}</dd>` : '');
      return `<p class="kod">${esc(a.kod)} · ${esc(a.yer || a.konum)}</p><h3><span class="pz-no" style="--r:${t.renk}">${a.kod.replace('KA-', '')}</span>${esc(a.ad)}</h3>
        <dl><dt>Karakter tipi</dt><dd>${esc(t.kisa)}</dd><dt>Alan</dt><dd>${sayi(a.alan_km2)} km²</dd>
        <dt>Yükselti (%5–%95)</dt><dd>${sayi(a.yukselti[0], 0)}–${sayi(a.yukselti[2], 0)} m</dd><dt>Ortalama eğim</dt><dd>${sayi(a.egim_ort)}°</dd>
        ${vq}${a.gorunur != null ? `<dt>Yerleşimlerden görünen</dt><dd>%${sayi(a.gorunur, 0)}</dd>` : ''}</dl>
        <p class="note" style="margin:0">Arazi örtüsü</p>${ortuCubuk(a.ortu)}<p>${esc(a.tanim || t.tanim || '')}</p>
        ${a.mudahale ? `<p class="note"><b>${v.savrun ? 'Senaryo (S5)' : 'Olası doğa temelli çözüm yönü'}:</b> ${esc(a.mudahale)}</p>` : ''}
        ${v.savrun ? `<p class="note">S5 müdahale alanı (yaklaşık): ${mudHtml(a)}</p>` : ''}`;
    };

    // alan kartları
    const alanKart = $('#pzAlanlar');
    const sirali = oz.alanlar.slice().sort((x, y) => +x.kod.slice(3) - +y.kod.slice(3));
    alanKart.innerHTML = sirali.map((a) => {
      const t = tipBul(a.tip);
      const ana = Object.entries(a.ortu).sort((x, y) => y[1] - x[1]).slice(0, 2).map(([k, x]) => `${esc(k)} %${sayi(x, 0)}`).join(', ');
      return `<button class="pz-alan" data-kod="${a.kod}">
        <span class="pz-alan-bas"><span class="pz-no" style="--r:${t.renk}">${a.kod.replace('KA-', '')}</span><span><b>${esc(a.ad)}</b><small>${esc(a.yer || a.konum)} · ${esc(t.kisa)}</small></span></span>
        <span class="pz-alan-sayi">${sayi(a.alan_km2)} km² · ${sayi(a.yukselti[0], 0)}–${sayi(a.yukselti[2], 0)} m · eğim ${sayi(a.egim_ort, 0)}° · ${ana}</span>
        ${a.tanim ? `<span class="pz-alan-tanim">${esc(a.tanim)}</span>` : ''}
        ${a.mudahale ? `<span class="pz-alan-mud"><b>${v.savrun ? 'S5' : 'NbS yönü'}:</b> ${esc(a.mudahale)}</span>` : ''}
      </button>`;
    }).join('');
    const alanSayi = $('#pzAlanSayi'); if (alanSayi) alanSayi.textContent = oz.alanlar.length;
    // tip kartları
    const kartlar = $('#pzTipler');
    kartlar.innerHTML = oz.tipler.map((t) => `<button class="pz-tip" data-tip="${t.no}"><b><span class="sw" style="background:${t.renk}"></span>${t.no}. ${esc(t.kisa)}</b><small>${sayi(t.alan_km2, 0)} km² · ${sayi(t.yukselti[1], 0)} m · eğim ${sayi(t.egim_ort, 0)}°</small></button>`).join('');
    $('#pzLegend').innerHTML = oz.tipler.map((t) => `<span><i class="sw" style="background:${t.renk}"></i>${esc(t.kisa)}</span>`).join('');

    if (typeof L === 'undefined') { detay.innerHTML = '<p class="note">Harita kütüphanesi yüklenemedi.</p>'; kesitler(v); tablolar(v); return; }
    haritaKur();
    const map = P.map;
    [P.tipKatman, P.alanKatman, P.kesitKatman].forEach((k) => { if (k) map.removeLayer(k); });
    P.secili = null;
    const stil = (f) => ({ color: '#2b3a36', weight: 0.6, fillColor: f.properties.renk, fillOpacity: 0.62 });
    const kartSec = (no) => kartlar.querySelectorAll('.pz-tip').forEach((b) => b.classList.toggle('is-on', +b.dataset.tip === no));
    const alanSec = (kod) => alanKart.querySelectorAll('.pz-alan').forEach((b) => b.classList.toggle('is-on', b.dataset.kod === kod));
    P.tipKatman = L.geoJSON(v.gTip, { style: stil, onEachFeature: (f, l) => l.on('click', () => { vurgula(l); detay.innerHTML = tipHtml(tipBul(f.properties.tip)); kartSec(f.properties.tip); }) });
    P.alanKatman = L.geoJSON(v.gAlan, {
      style: (f) => Object.assign(stil(f), { weight: 1 }),
      onEachFeature: (f, l) => {
        l.bindTooltip(f.properties.kod.replace('KA-', ''), { permanent: true, direction: 'center', className: 'pz-etiket' });
        l.on('click', () => { vurgula(l); const a = oz.alanlar.find((x) => x.kod === f.properties.kod); if (a) detay.innerHTML = alanHtml(a); kartSec(f.properties.tip); alanSec(f.properties.kod); });
      },
    });
    // kesit hatları (bölgesel paketlerde koordinatlar veride; Savrun'da ayrı görselde)
    const hatlar = Object.entries((v.kes && v.kes.kesitler) || {}).filter(([, k]) => k.uc);
    if (hatlar.length) {
      P.kesitKatman = L.featureGroup(hatlar.map(([ad, k]) => L.polyline(k.uc, { color: '#c0392b', weight: 2.2, dashArray: '6 4', interactive: false })
        .bindTooltip(`${ad}–${ad}′`, { permanent: true, direction: 'top', className: 'pz-etiket pz-kesit-etiket' }))).addTo(map);
    }
    modAyarla(P.mod);
    map.fitBounds(P.tipKatman.getBounds(), { padding: [10, 10] });
    if (P.havzaKat) P.havzaKat.yenile();

    kartlar.querySelectorAll('.pz-tip').forEach((b) => b.addEventListener('click', () => {
      const no = +b.dataset.tip; kartSec(no); detay.innerHTML = tipHtml(tipBul(no));
      if (P.mod !== 'tip') modAyarla('tip');
      P.tipKatman.eachLayer((l) => { if (l.feature.properties.tip === no) { vurgula(l); map.fitBounds(l.getBounds(), { padding: [20, 20], maxZoom: 12 }); } });
    }));
    alanKart.querySelectorAll('.pz-alan').forEach((b) => b.addEventListener('click', () => {
      const kod = b.dataset.kod; const a = oz.alanlar.find((x) => x.kod === kod);
      if (P.mod !== 'alan') modAyarla('alan');
      P.alanKatman.eachLayer((l) => { if (l.feature.properties.kod === kod) { vurgula(l); map.fitBounds(l.getBounds(), { padding: [20, 20], maxZoom: 12 }); } });
      detay.innerHTML = alanHtml(a); kartSec(a.tip); alanSec(kod);
      $('#pzMap').scrollIntoView({ behavior: 'smooth', block: 'center' });
    }));
    // başlangıçta en geniş tip (Savrun'da ova tarımı)
    const ilk = v.varsayilanTip ? tipBul(v.varsayilanTip) : oz.tipler.slice().sort((a, b) => b.alan_km2 - a.alan_km2)[0];
    if (ilk) { detay.innerHTML = tipHtml(ilk); kartSec(ilk.no); }
    kesitler(v);
    tablolar(v);
  }

  // Savrun'a özgü içerik (senaryo diyagramları, blok diyagram, S5 haritaları) diğer alt havzalarda gizlenir
  function kapsamYaz(v) {
    document.querySelectorAll('#peyzaj .pz-savrun').forEach((el) => { el.hidden = !v.savrun; });
    document.querySelectorAll('#peyzaj .pz-bolgesel').forEach((el) => { el.hidden = v.savrun; });
    const k = $('#pzKapsam');
    const lead = $('#pzLcaLead');
    if (v.savrun) {
      k.hidden = true;
      if (lead) lead.innerHTML = 'Yükselti, eğim, rölyef, landform (vadi, yamaç, sırt, düzlük), akarsuya uzaklık ve arazi örtüsü 240 m hücrelerde birlikte sınıflandırılarak (k-ortalamalar) <b>7 karakter tipi</b> ve bunların coğrafi olarak ayrık parçaları olan <b>13 karakter alanı</b> belirlendi. Haritada bir alana tıklayın.';
    } else {
      const b = v.bilgi || {};
      k.hidden = false;
      k.innerHTML = `<b>${esc(window.HAVZA ? HAVZA.uzunAd(b.id) : b.id)}</b> için gösterilen analiz, Ceyhan’ın 116 alt havzasının birlikte sınıflandırıldığı <b>bölgesel tipolojiden</b> (${b.tip_sayisi || ''} karakter tipi) üretilmiştir; tipler alt havzalar arasında karşılaştırılabilir. Senaryo modeli (S1–S5) yalnızca Savrun pilot alanında çalıştırıldığı için müdahale önerileri genel yönlerdir; senaryo diyagramları ve S5 haritaları Savrun’a özgüdür.`;
      if (lead) lead.innerHTML = `Ceyhan’ın tamamında aynı ölçütlerle (yükselti, eğim, rölyef, landform, akarsuya uzaklık, arazi örtüsü; 240 m hücre, k-ortalamalar) bulunan karakter tiplerinden <b>${v.oz.tipler.length}</b> tanesi bu alt havzada yer alıyor; coğrafi olarak ayrık parçaları <b>${v.oz.alanlar.length} karakter alanı</b> oluşturuyor. Haritada bir alana tıklayın.`;
    }
  }

  // ---------------- Etkileşimli kesitler
  function kesitler(v) {
    const K = v.kes, kutu = $('#pzKesit'), sekme = $('#pzKesitTabs');
    if (!K || !K.kesitler || !Object.keys(K.kesitler).length) { kutu.innerHTML = '<p class="note">Bu alt havza için kesit üretilemedi.</p>'; sekme.innerHTML = ''; $('#pzKesitLej').innerHTML = ''; return; }
    const adlar = Object.keys(K.kesitler);
    const s5Var = K.s5 && Object.keys(K.s5).length > 0;
    const kl = $('#pzKesitLead');
    if (kl) kl.textContent = s5Var ? 'Kesitler sayısal yükselti modelinden çıkarıldı. Gövde rengi karakter tipini; alttaki iki şerit mevcut arazi örtüsünü (S0) ve bütünleşik senaryodaki müdahaleyi (S5) gösterir. Kesitin üzerinde gezinin.'
      : 'Kesitler sayısal yükselti modelinden, alt havzanın uzun ekseni (A–A′) ve ona dik doğrultuda (B–B′) otomatik çıkarıldı; hatlar karakter haritasında kırmızı kesikli çizgiyle gösterilir. Gövde rengi karakter tipini, alttaki şerit arazi örtüsünü gösterir. Kesitin üzerinde gezinin.';
    sekme.innerHTML = adlar.map((a, i) => `<button class="pz-tab${i ? '' : ' is-on'}" data-k="${a}" role="tab">${a}–${a}′</button>`).join('');
    sekme.querySelectorAll('.pz-tab').forEach((b) => b.addEventListener('click', () => { sekme.querySelectorAll('.pz-tab').forEach((x) => x.classList.toggle('is-on', x === b)); kesitCiz(b.dataset.k); }));
    const tipler = {}; K.tip.forEach((t, i) => { tipler[t.no || i + 1] = t; });
    const tipR = (t) => (t > 0 && tipler[t] ? tipler[t].renk : '#e6e6e6');
    const wcR = (w) => (w > 0 && K.wc[w] ? K.wc[w][1] : '#f1f1f1');
    const s5R = (s, w) => (s > 0 ? K.s5[s][1] : (w > 0 ? '#ffffff' : '#f1f1f1'));
    let lej = ['<span class="grup">Gövde: karakter tipi</span>'].concat(K.tip.map((t) => `<span><i class="sw" style="background:${t.renk}"></i>${esc(t.ad)}</span>`))
      .concat([`<span class="grup">${s5Var ? 'S0 arazi örtüsü' : 'Arazi örtüsü (ESA WorldCover 2021)'}</span>`], Object.entries(K.wc).filter(([k]) => k !== '80' || !s5Var).map(([, x]) => `<span><i class="sw" style="background:${x[1]}"></i>${esc(x[0])}</span>`));
    if (s5Var) lej = lej.concat(['<span class="grup">S5 müdahale (yaklaşık konum)</span>'], Object.values(K.s5).map((x) => `<span><i class="sw" style="background:${x[1]}"></i>${esc(x[0])}</span>`));
    $('#pzKesitLej').innerHTML = lej.concat(['<span><b style="color:#2a6fb0">▼</b> akarsu geçişi</span>']).join('');

    function kesitCiz(ad) {
      const k = K.kesitler[ad], p = k.nokta, n = p.length;
      const W = 900, H = s5Var ? 380 : 364, m = { l: 52, r: 12, t: 30, b: 30 }, bant = 13;
      const yAlt = H - m.b - (s5Var ? 2 : 1) * bant - 10 - (s5Var ? 0 : 3);
      const zs = p.map((q) => q[1]); const zmin = Math.min(...zs), zmax = Math.max(...zs);
      const zr = zmax - zmin || 1, z0 = zmin - zr * 0.06, z1 = zmax + zr * 0.08;
      const X = (d) => m.l + (d / p[n - 1][0]) * (W - m.l - m.r);
      const Y = (z) => m.t + (1 - (z - z0) / (z1 - z0)) * (yAlt - m.t);
      const abartma = (p[n - 1][0] * 1000 / (W - m.l - m.r)) / ((z1 - z0) / (yAlt - m.t));
      let s = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(k.baslik)} kesiti">`;
      s += `<text x="${m.l}" y="16" font-size="13" font-weight="600" fill="#1f3a34">${ad}–${ad}′  ${esc(k.baslik)}</text>`;
      s += `<text x="${W - m.r}" y="16" font-size="11" fill="#6b837d" text-anchor="end">${sayi(k.uzunluk_km)} km · düşey abartma ≈ ${sayi(abartma, 0)}×</text>`;
      const adim = [10, 20, 25, 50, 100, 200, 250, 500].find((a) => (z1 - z0) / a <= 6) || 1000;
      for (let z = Math.ceil(z0 / adim) * adim + 0; z <= z1; z += adim) {
        if (Object.is(z, -0)) z = 0;
        s += `<line x1="${m.l}" x2="${W - m.r}" y1="${Y(z)}" y2="${Y(z)}" stroke="#e3ece8"/><text x="${m.l - 6}" y="${Y(z) + 4}" font-size="10.5" fill="#6b837d" text-anchor="end">${sayi(z, 0)}</text>`;
      }
      s += `<text transform="translate(12 ${(m.t + yAlt) / 2}) rotate(-90)" font-size="10.5" fill="#6b837d" text-anchor="middle">Yükselti (m)</text>`;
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
      const b1 = yAlt + 4, b2 = b1 + bant + 3, son = s5Var ? b2 : b1;
      parca((i) => wcR(p[i][2]), (i, j, r) => `<rect x="${X(p[i][0])}" y="${b1}" width="${Math.max(0.6, X(p[j][0]) - X(p[i][0]))}" height="${bant}" fill="${r}"/>`);
      if (s5Var) {
        parca((i) => s5R(p[i][4], p[i][2]), (i, j, r) => `<rect x="${X(p[i][0])}" y="${b2}" width="${Math.max(0.6, X(p[j][0]) - X(p[i][0]))}" height="${bant}" fill="${r}"/>`);
        s += `<rect x="${m.l}" y="${b2}" width="${W - m.l - m.r}" height="${bant}" fill="none" stroke="#d5dfdb"/>`;
        s += `<text x="${m.l - 6}" y="${b1 + 10}" font-size="10" fill="#3c5a53" text-anchor="end">S0</text><text x="${m.l - 6}" y="${b2 + 10}" font-size="10" fill="#3c5a53" text-anchor="end">S5</text>`;
      } else {
        s += `<text x="${m.l - 6}" y="${b1 + 10}" font-size="10" fill="#3c5a53" text-anchor="end">Örtü</text>`;
      }
      p.forEach((q, i) => { if (q[5] && !(i && p[i - 1][5])) s += `<path d="M${X(q[0]) - 5},${Y(q[1]) - 14}h10l-5,8z" fill="#2a6fb0"/>`; });
      const xa = [1, 2, 5, 10, 20].find((a) => p[n - 1][0] / a <= 8) || 50;
      const xy = son + bant + 13;
      for (let d = 0; d <= p[n - 1][0] + 1e-6; d += xa) s += `<text x="${X(d)}" y="${xy}" font-size="10.5" fill="#6b837d" text-anchor="middle">${d} km</text>`;
      s += `<text x="${m.l}" y="${m.t - 2}" font-size="11" font-weight="700" fill="#c0392b">${ad}</text><text x="${W - m.r}" y="${m.t - 2}" font-size="11" font-weight="700" fill="#c0392b" text-anchor="end">${ad}′</text>`;
      s += `<line id="pzImlec" x1="0" x2="0" y1="${m.t}" y2="${son + bant}" stroke="#1f3a34" stroke-dasharray="3 3" visibility="hidden"/><circle id="pzNokta" r="4" fill="#fff" stroke="#1f3a34" stroke-width="1.5" visibility="hidden"/>`;
      s += `<rect x="${m.l}" y="${m.t}" width="${W - m.l - m.r}" height="${son + bant - m.t}" fill="transparent" id="pzAlan"/></svg><div class="ipucu" hidden></div>`;
      kutu.innerHTML = s;
      const svg = kutu.querySelector('svg'), ip = kutu.querySelector('.ipucu'), im = svg.querySelector('#pzImlec'), nk = svg.querySelector('#pzNokta');
      const goster = (ev) => {
        const r = svg.getBoundingClientRect(); const x = (ev.clientX - r.left) * (W / r.width);
        const d = Math.max(0, Math.min(p[n - 1][0], (x - m.l) / (W - m.l - m.r) * p[n - 1][0]));
        let i = Math.round(d / p[n - 1][0] * (n - 1)); i = Math.max(0, Math.min(n - 1, i));
        const q = p[i]; const px = X(q[0]), py = Y(q[1]);
        im.setAttribute('x1', px); im.setAttribute('x2', px); im.setAttribute('visibility', 'visible');
        nk.setAttribute('cx', px); nk.setAttribute('cy', py); nk.setAttribute('visibility', 'visible');
        const tip = q[3] > 0 ? tipler[q[3]] : null, wc = q[2] > 0 ? K.wc[q[2]] : null, s5 = s5Var && q[4] > 0 ? K.s5[q[4]] : null;
        ip.innerHTML = `<b>${sayi(q[0], 1)} km · ${sayi(q[1], 0)} m</b><br>` + (tip ? `<i class="sw" style="background:${tip.renk}"></i>${esc(tip.ad)}<br>` : 'Alt havza dışı<br>') +
          (wc ? `<i class="sw" style="background:${wc[1]}"></i>${s5Var ? 'S0: ' : ''}${esc(wc[0])}<br>` : '') +
          (s5Var ? (s5 ? `<i class="sw" style="background:${s5[1]}"></i>S5: ${esc(s5[0])}` : (tip ? 'S5: müdahale yok' : '')) : '') + (q[5] ? '<br><span style="color:#2a6fb0">akarsu</span>' : '');
        ip.hidden = false; ip.style.left = Math.max(80, Math.min(r.width - 80, px * r.width / W)) + 'px'; ip.style.top = (py * r.height / H) + 'px';
      };
      const gizle = () => { ip.hidden = true; im.setAttribute('visibility', 'hidden'); nk.setAttribute('visibility', 'hidden'); };
      svg.addEventListener('pointermove', goster); svg.addEventListener('pointerdown', goster); svg.addEventListener('pointerleave', gizle);
    }
    kesitCiz(adlar[0]);
  }

  // ---------------- Tablolar
  function tablolar(v) {
    const perfBaslik = $('#pzPerfBaslik'), gorBaslik = $('#pzGorselBaslik');
    if (v.savrun) {
      const P2 = v.perf;
      if (perfBaslik) perfBaslik.textContent = 'Senaryo performans kartı (S0 → S5)';
      if (gorBaslik) gorBaslik.textContent = 'Karakter tiplerine göre görsel kalite';
      const rows = Object.entries(P2.performans).map(([k, x]) => {
        const [a, b, kaynak] = x; const ondalik = Math.abs(a) < 2 && Math.abs(b) < 2 ? 3 : 1;
        const f = b - a; const fs = (f > 0 ? '+' : '') + sayi(f, ondalik);
        return `<tr><td>${esc(k)}${kaynak ? ' <span class="note">(' + esc(kaynak) + ')</span>' : ''}</td><td>${sayi(a, ondalik)}</td><td>${sayi(b, ondalik)}</td><td>${fs}</td></tr>`;
      });
      $('#pzPerf').innerHTML = '<thead><tr><th>Gösterge</th><th>S0</th><th>S5</th><th>Fark</th></tr></thead><tbody>' + rows.join('') + '</tbody>';
      const g = P2.gorsel;
      $('#pzPerfNot').innerHTML = `Toprak kaybı ve FSI senaryo modelinden; diğerleri müdahalelerin 30 m’lik yaklaşık yerleşimiyle hesaplanan peyzaj göstergeleridir. Shannon çeşitliliğindeki artışın bir kısmı yeni örtü sınıflarının (agroforestry, sulak alan) eklenmesinden kaynaklanır. Müdahale alanının %${sayi(g.mudahale_gorunen_payi, 0)}’i en az bir yerleşimden görülmektedir (havzanın tamamında %${sayi(g.havzanin_gorunen_payi, 0)}).`;
      $('#pzGorsel').innerHTML = '<thead><tr><th>Karakter tipi</th><th>S0</th><th>S5</th><th>Görünür</th><th>Artış</th></tr></thead><tbody>' +
        P2.tip_gorsel_kalite.map((t) => `<tr><td>${esc(t.tip)}</td><td>${sayi(t.s0, 2)}</td><td>${sayi(t.s5, 2)}</td><td>%${sayi(t.gorunurluk, 0)}</td><td>+${sayi(t.s5 - t.s0, 2)}</td></tr>`).join('') + '</tbody>';
      $('#pzGorselNot').innerHTML = `Potansiyel görsel kalite 0–1 (S0 dağılımına göre ölçekli). “Görünür”: tipin en az bir yerleşimden (${g.gozcu_sayisi} yerleşim merkezi, 10 km) görülen alan payı. Bütünleşik senaryoyla havzanın %${sayi(g.kalite_artan_pay, 0)}’inde gösterge artmaktadır.`;
      return;
    }
    // bölgesel paket: mevcut durum göstergeleri, Ceyhan ortancası ve Savrun ile karşılaştırma
    if (perfBaslik) perfBaslik.textContent = 'Peyzaj göstergeleri (mevcut durum)';
    if (gorBaslik) gorBaslik.textContent = 'Karakter tiplerine göre görsel kalite';
    const G = v.gost || {};
    const rows = Object.entries(G).map(([k, x]) => {
      const [a, ort, sav] = x; const ondalik = Math.abs(a) < 2 && Math.abs(ort) < 2 ? 3 : 1;
      const fark = a - ort; const ok = Math.abs(fark) < Math.pow(10, -ondalik) ? '' : (fark > 0 ? ' <span class="note">▲</span>' : ' <span class="note">▼</span>');
      return `<tr><td>${esc(k)}</td><td><b>${sayi(a, ondalik)}</b>${ok}</td><td>${sayi(ort, ondalik)}</td><td>${sayi(sav, ondalik)}</td></tr>`;
    });
    $('#pzPerf').innerHTML = '<thead><tr><th>Gösterge</th><th>Bu alt havza</th><th>Ceyhan ortancası</th><th>Savrun</th></tr></thead><tbody>' + rows.join('') + '</tbody>';
    const g = v.gorsel || {};
    $('#pzPerfNot').innerHTML = `Göstergeler ESA WorldCover 2021 ve Copernicus DEM’den, 116 alt havzanın hepsi için aynı yöntemle hesaplandı; “Ceyhan ortancası” 116 alt havzanın ortanca değeridir (▲▼ ortancaya göre). Senaryo modeli bu alt havzada çalıştırılmadığından S5 karşılaştırması yoktur. En az bir yerleşimden görülen alan payı: %${sayi(g.gorunen_pay, 0)}.`;
    $('#pzGorsel').innerHTML = '<thead><tr><th>Karakter tipi</th><th>Alan (km²)</th><th>Görsel kalite</th><th>Doğallık</th><th>Görünür</th></tr></thead><tbody>' +
      v.oz.tipler.map((t) => `<tr><td><i class="sw" style="background:${t.renk}"></i> ${esc(t.kisa)}</td><td>${sayi(t.alan_km2, 1)}</td><td>${sayi(t.vq, 2)}</td><td>${sayi(t.dogallik, 2)}</td><td>%${sayi(t.gorunurluk, 0)}</td></tr>`).join('') + '</tbody>';
    $('#pzGorselNot').innerHTML = `Potansiyel görsel kalite 0–1, Ceyhan’ın tamamındaki dağılıma göre ölçeklidir (alt havzalar arasında karşılaştırılabilir). “Görünür”: tipin en az bir yerleşimden (${sayi(g.gozcu_sayisi, 0)} yerleşim merkezi, 10 km) görülen alan payı.`;
  }

  // ---------------- Başlat
  const ilkId = () => (window.HAVZA ? HAVZA.secili : null);
  if (window.HAVZA) {
    HAVZA.hazir.then(() => yukle(ilkId()));
    document.addEventListener('havza:degis', (e) => yukle(e.detail.id));
  } else yukle(null);
})();
