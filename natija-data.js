/* Natijalarni serverdan (Driveʼdagi natijalar.json) öqiş. Monitoring, davomat va natijalar sahifasi uçun umumiy. */
(() => {
  const CFG = window.ATTEST_CONFIG || {};
  const K_CODE = 'diag_mon_code', K_DATA = 'diag_mon_data';
  const get = (k) => { try { return sessionStorage.getItem(k); } catch (_) { return null; } };
  const set = (k, v) => { try { v === null ? sessionStorage.removeItem(k) : sessionStorage.setItem(k, v); } catch (_) {} };
  const subs = [];
  let data = null, code = get(K_CODE) || '', error = '', busy = false, demo = false, at = null;
  try { data = JSON.parse(get(K_DATA)); } catch (_) {}

  // server yozuvi -> sayt yozuvi
  function toRecord(r) {
    const topics = (r.mavzular || []).map(([topic, correct, total]) => ({ topic, correct, total, percent: total ? Math.round((correct / total) * 100) : 0 }))
      .sort((a, b) => a.percent - b.percent || b.total - a.total);
    const m = /(\d\d)\.(\d\d)\.(\d{4}) (\d\d):(\d\d)/.exec(r.vaqt || '');
    return {
      id: r.id, date: r.vaqt, ts: m ? new Date(+m[3], +m[2] - 1, +m[1], +m[4], +m[5]).getTime() : 0,
      school: r.maktab, klass: r.sinf, grade: parseInt(r.sinf, 10), subject: r.fan, name: r.ism,
      correct: r.togri, total: r.jami, percent: r.foiz, skipped: r.javobsiz || 0, wrong: Math.max(0, r.jami - r.togri - (r.javobsiz || 0)),
      timeText: r.sarf, switches: r.chiqish, topics, weakTopics: topics.filter((t) => t.percent < 60).slice(0, 3).map((t) => t.topic)
    };
  }

  const emit = () => subs.forEach((f) => f());

  async function refresh() {
    if (demo || !code || busy || !CFG.rosterUrl) return;
    busy = true;
    try {
      const r = await fetch(CFG.rosterUrl + '?' + new URLSearchParams({ tur: 'natijalar', kod: code, t: Date.now() }), { cache: 'no-store' });
      const j = await r.json();
      if (j.ok && j.natijalar) {
        data = { natijalar: j.natijalar, royxat: j.royxat };
        error = ''; at = new Date();
        set(K_CODE, code); set(K_DATA, JSON.stringify(data));
      } else {
        error = j.error || 'Maʼlumot olinmadi';
        if (j.kod || !data) { code = ''; data = null; set(K_CODE, null); set(K_DATA, null); }
      }
    } catch (_) {
      error = 'Server bilan aloqa yöq. Qayta urinilmoqda.';
    }
    busy = false;
    emit();
  }

  // Körinişni sinab köriş uçun uydirma maʼlumot (haqiqiy öquvçilar emas)
  function loadDemo() {
    let seed = 7;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const royxat = [], natijalar = [];
    Object.entries(CFG.classes || {}).forEach(([school, klasslar], si) => klasslar.forEach((klass) => {
      for (let i = 1; i <= 14; i++) {
        const name = `Namuna öquvçi ${klass}-${i}`;
        royxat.push([school, klass, name]);
        if (rnd() < 0.2) continue;
        ['Matematika', 'Ona tili', 'Xorijiy til'].forEach((fan, fi) => {
          const base = [0.62, 0.74, 0.5][fi] + (si ? 0.08 : 0) + (rnd() - 0.5) * 0.5 - (parseInt(klass, 10) % 3) * 0.05;
          const mavzular = ['1-mavzu', '2-mavzu', '3-mavzu', '4-mavzu'].map((t, k) => [`${fan}: namuna ${t}`, Math.round(5 * Math.min(1, Math.max(0, base + (k - 1.5) * 0.08 + (rnd() - 0.5) * 0.4))), 5]);
          const yoz = (vaqt, mz) => { const t = mz.reduce((s, m) => s + m[1], 0); natijalar.push({ id: `d${natijalar.length}`, vaqt, maktab: school, sinf: klass, fan, ism: name, togri: t, jami: 20, foiz: t * 5, javobsiz: 0, sarf: '12:00', chiqish: 0, mavzular: mz }); };
          yoz('20.01.2027 10:00', mavzular);
          yoz('15.05.2027 10:00', mavzular.map(([t, c, n]) => [t, Math.min(n, c + (rnd() < 0.55 ? 1 : 0)), n]));
        });
      }
    }));
    demo = true; data = { natijalar, royxat }; error = ''; emit();
  }

  /* Kod oynasi: maʼlumot yöq bölsa körsatiladi, bor bölsa holat qatori */
  function gate(box) {
    if (!box) return;
    const render = () => {
      if (data) {
        box.className = 'dn-bar';
        box.innerHTML = demo
          ? '<b>NAMUNA KÖRİNİŞİ — maʼlumotlar haqiqiy emas.</b> <button type="button" class="btn btn-outline btn-sm" data-dn="out">Yopiş</button>'
          : `<span>${error ? '⚠️ ' + error : '🟢 Avtomatik yangilanadi (har 30 soniyada)' + (at ? ' · oxirgisi ' + at.toLocaleTimeString('ru-RU') : '')}</span>
             <span><button type="button" class="btn btn-outline btn-sm" data-dn="now">Yangilaş</button> <button type="button" class="btn btn-ghost btn-sm" data-dn="out">Çiqiş</button></span>`;
      } else if (!box.querySelector('input')) {
        box.className = 'dn-gate panel-card';
        box.innerHTML = `<h3>🔒 Masʼul xodimlar uçun</h3><p>Öquvçilar natijalarini köriş uçun kodni kiriting.</p>
          <form><input type="password" class="search-box" inputmode="numeric" autocomplete="off" placeholder="Kod" aria-label="Kod" /><button class="btn btn-primary">Kiriş</button></form>
          <p class="dn-err"></p><button type="button" class="btn btn-ghost btn-sm" data-dn="demo">Namuna körinişini köriş</button>`;
        box.querySelector('form').addEventListener('submit', (e) => {
          e.preventDefault();
          code = box.querySelector('input').value.trim();
          box.querySelector('.dn-err').textContent = code ? 'Tekşirilmoqda…' : 'Kodni kiriting';
          refresh();
        });
      }
      const err = box.querySelector('.dn-err');
      if (err && error) err.textContent = error;
    };
    box.addEventListener('click', (e) => {
      const a = e.target.closest('[data-dn]')?.dataset.dn;
      if (a === 'now') refresh();
      if (a === 'demo') loadDemo();
      if (a === 'out') { demo = false; data = null; code = ''; error = ''; set(K_CODE, null); set(K_DATA, null); box.innerHTML = ''; emit(); }
    });
    subs.push(render);
    render();
  }

  setInterval(() => { if (!document.hidden) refresh(); }, 30000);
  refresh();

  // 2027-yil apreldan boşlab topşirilgan test yakuniy diagnostika hisoblanadi
  const stage = (ts) => (ts >= new Date(2027, 3, 1).getTime() ? 'yakuniy' : 'boshlangich');

  window.DN = {
    gate, refresh, loadDemo, stage,
    onChange: (f) => subs.push(f),
    ready: () => !!data,
    results: () => (data ? data.natijalar.map(toRecord).sort((a, b) => b.ts - a.ts) : []),
    roster: () => (data ? data.royxat.map(([school, klass, name]) => ({ school, klass, name })) : [])
  };
})();
