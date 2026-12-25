/* Natijalarni serverdan (Driveʼdagi natijalar.json) öqiş. Monitoring, davomat va natijalar sahifasi uçun umumiy. */
(() => {
  const CFG = window.ATTEST_CONFIG || {};
  const subs = [];
  let data = null, error = '', busy = false, demo = false, at = null;
  let faol = () => false; // sahifa maʼlumotga muhtoj bölgandagina söröv yuboriladi (DN.watch)

  // Baholaş darajalari — butun sayt uçun yagona manba: config.js dagi darajalar
  const CH = CFG.darajalar || [80, 65, 50];
  const LEVELS = [
    { min: CH[0], cls: 'l4', tag: 'good', title: 'Namunali', range: `${CH[0]}–100%` },
    { min: CH[1], cls: 'l3', tag: 'good', title: 'Yaxşi', range: `${CH[1]}–${CH[0] - 1}%` },
    { min: CH[2], cls: 'l2', tag: 'mid', title: 'Örtaça', range: `${CH[2]}–${CH[1] - 1}%` },
    { min: 0, cls: 'l1', tag: 'weak', title: 'Qöllab-quvvatlaşga muhtoj', range: `${CH[2]}% dan past` }
  ];
  const level = (v) => LEVELS.find((l) => v >= l.min) || LEVELS[3];
  // eski kodli kiriş maʼlumotlari tozalanadi
  try { sessionStorage.removeItem('diag_mon_code'); sessionStorage.removeItem('diag_mon_data'); } catch (_) {}

  // server yozuvi -> sayt yozuvi
  function toRecord(r) {
    const topics = (r.mavzular || []).map(([topic, correct, total]) => ({ topic, correct, total, percent: total ? Math.round((correct / total) * 100) : 0 }))
      .sort((a, b) => a.percent - b.percent || b.total - a.total);
    const m = /(\d\d)\.(\d\d)\.(\d{4}) (\d\d):(\d\d)/.exec(r.vaqt || '');
    return {
      id: r.id, date: String(r.vaqt || '').slice(0, 10), ts: m ? new Date(+m[3], +m[2] - 1, +m[1], +m[4], +m[5]).getTime() : 0,
      school: r.maktab, klass: r.sinf, grade: parseInt(r.sinf, 10), subject: r.fan, name: r.ism,
      correct: r.togri, total: r.jami, percent: r.foiz, skipped: r.javobsiz || 0, wrong: Math.max(0, r.jami - r.togri - (r.javobsiz || 0)),
      timeText: r.sarf, switches: r.chiqish, topics, weakTopics: topics.filter((t) => t.percent < CH[2]).slice(0, 3).map((t) => t.topic)
    };
  }

  const emit = () => subs.forEach((f) => f());

  async function refresh() {
    if (demo || busy || !CFG.rosterUrl || !faol()) return;
    busy = true;
    try {
      const r = await fetch(CFG.rosterUrl + '?' + new URLSearchParams({ tur: 'ochiq', t: Date.now() }), { cache: 'no-store' });
      const j = await r.json();
      if (!j.ok || !j.natijalar) throw new Error();
      if (!demo) { data = { natijalar: j.natijalar, royxat: j.royxat }; at = new Date(); }
      error = '';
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

  /* Holat qatori */
  function gate(box) {
    if (!box) return;
    const render = () => {
      box.className = 'dn-bar';
      box.innerHTML = demo
        ? '<b>NAMUNA KÖRINIŞI — maʼlumotlar haqiqiy emas.</b> <button type="button" class="btn btn-outline btn-sm" data-dn="out">Yopiş</button>'
        : `<span>${error ? '⚠️ ' + error : data ? '🟢 Avtomatik yangilanadi (har daqiqada)' + (at ? ' · oxirgisi ' + at.toLocaleTimeString('ru-RU') : '') : '⏳ Yuklanmoqda…'}</span>
           <span><button type="button" class="btn btn-outline btn-sm" data-dn="now">Yangilaş</button> <button type="button" class="btn btn-ghost btn-sm" data-dn="demo">Namuna körinişi</button></span>`;
    };
    box.addEventListener('click', (e) => {
      const a = e.target.closest('[data-dn]')?.dataset.dn;
      if (a === 'now') refresh();
      if (a === 'demo') loadDemo();
      if (a === 'out') { demo = false; data = null; error = ''; emit(); refresh(); }
    });
    subs.push(render);
    render();
  }

  function watch(f) { faol = f; refresh(); }
  setInterval(() => { if (!document.hidden) refresh(); }, 60000);

  // 2027-yil apreldan boşlab topşirilgan test yakuniy diagnostika hisoblanadi
  const stage = (ts) => (ts >= new Date(2027, 3, 1).getTime() ? 'yakuniy' : 'boshlangich');

  // Takror urinişlarda eng past natija olinadi (öquvçi + fan + bosqiç kesimida)
  function lowest(list) {
    const m = new Map();
    list.forEach((r) => {
      const k = [r.school, r.klass, String(r.name).toLowerCase(), r.subject, stage(r.ts)].join('|');
      if (!m.has(k) || r.percent < m.get(k).percent) m.set(k, r);
    });
    return [...m.values()];
  }

  window.DN = {
    gate, refresh, watch, loadDemo, stage, lowest, level, LEVELS, chegara: CH,
    onChange: (f) => subs.push(f),
    ready: () => !!data,
    results: () => (data ? data.natijalar.map(toRecord).sort((a, b) => b.ts - a.ts) : []),
    roster: () => (data ? data.royxat.map(([school, klass, name]) => ({ school, klass, name })) : [])
  };
})();
