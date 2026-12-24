/* Diagnostika natijalari: maktab, sinf va fanlar kesimida avtomatik tahlil */
(() => {
  const CFG = window.ATTEST_CONFIG || {};
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = (v) => (v === null || v === 0 ? '' : String(Math.round(v * 10) / 10).replace('.', ','));
  const pct = (v) => (v === null ? '—' : String(Math.round(v * 10) / 10).replace('.', ',') + '%');
  const mean = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : null);
  const LEVELS = [
    { min: 80, cls: 'l4', title: 'Namunali', range: '80–100%' },
    { min: 65, cls: 'l3', title: 'Yaxşi', range: '65–79%' },
    { min: 50, cls: 'l2', title: 'Örtaça', range: '50–64%' },
    { min: 0, cls: 'l1', title: 'Qöllab-quvvatlaşga muhtoj', range: '50% dan past' }
  ];
  const level = (v) => LEVELS.find((l) => v >= l.min);
  const cls = (v) => (v === null ? 'l0' : level(v).cls);
  const classSort = (a, b) => a.localeCompare(b, 'uz', { numeric: true });
  const keyOf = (r) => `${r.school}|${r.klass}|${String(r.name).toLowerCase()}`;

  // Takror urinişlarda eng past natija olinadi
  function lowest(list) {
    const m = new Map();
    list.forEach((r) => {
      const k = keyOf(r) + '|' + r.subject;
      if (!m.has(k) || r.percent < m.get(k).percent) m.set(k, r);
    });
    return [...m.values()];
  }

  const group = (list, f) => list.reduce((m, r) => { const k = f(r); if (!m.has(k)) m.set(k, []); m.get(k).push(r); return m; }, new Map());
  const avgOf = (list) => mean(list.map((r) => r.percent));
  const ranked = (list, f) => [...group(list, f)].map(([key, l]) => ({ key, avg: avgOf(l), n: l.length })).sort((a, b) => b.avg - a.avg);

  function topicStats(list) {
    const m = new Map();
    list.forEach((r) => r.topics.forEach((t) => {
      const k = `${r.subject}|${r.grade}|${t.topic}`;
      const x = m.get(k) || { subject: r.subject, grade: r.grade, topic: t.topic, c: 0, t: 0 };
      x.c += t.correct; x.t += t.total; m.set(k, x);
    }));
    return [...m.values()].map((x) => ({ ...x, avg: x.t ? (x.c / x.t) * 100 : 0 })).sort((a, b) => a.avg - b.avg);
  }

  const stat = (roster, list) => {
    const pupils = new Set(list.map(keyOf)).size;
    return { total: roster.length, pupils, missed: Math.max(0, roster.length - pupils), part: roster.length ? (pupils / roster.length) * 100 : 0, avg: avgOf(list), list };
  };

  function bar(label, v, extra = '') {
    return `<div class="bar-row"><span class="bar-label">${esc(label)}</span><span class="bar-track"><span class="bar-fill ${cls(v)}" style="width:${v === null ? 0 : Math.max(2, v)}%"></span></span><b class="t-${cls(v)}">${pct(v)}</b>${extra ? `<small>${extra}</small>` : ''}</div>`;
  }

  function donut(list) {
    const counts = LEVELS.map((l) => list.filter((r) => level(r.percent) === l).length);
    let acc = 0;
    const colors = ['var(--l4)', 'var(--l3)', 'var(--l2)', 'var(--l1)'];
    const parts = counts.map((n, i) => { const a = acc; acc += (n / (list.length || 1)) * 100; return `${colors[i]} ${a}% ${acc}%`; });
    return `<div class="donut-wrap"><div class="donut" style="background:conic-gradient(${list.length ? parts.join(',') : 'var(--border) 0 100%'})"><span><b>${list.length}</b>natija</span></div>
      <ul class="legend">${LEVELS.map((l, i) => `<li><i class="${l.cls}"></i>${l.title} <small>(${l.range})</small> <b>${counts[i] || ''}</b></li>`).join('')}</ul></div>`;
  }

  // Maktab yoki sinf böyiça «diagnoz»: faqat maʼlumotlardan kelib çiqadi
  function diagnosis(s, all) {
    if (s.avg === null) return '<p>Hali natija yöq.</p>';
    const subj = ranked(s.list, (r) => r.subject), kl = ranked(s.list, (r) => r.klass), topics = topicStats(s.list).filter((t) => t.avg < 60).slice(0, 4);
    const good = subj.filter((x) => x.avg >= 65), low = [...subj].reverse().filter((x) => x.avg < 65);
    const diff = s.avg - all;
    const li = [];
    li.push(`Örtaça natija <b>${pct(s.avg)}</b>${Math.abs(diff) >= 1 ? `, umumiy körsatkiçdan <b class="${diff > 0 ? 'plus' : 'minus'}">${num(Math.abs(diff))} foiz punkti ${diff > 0 ? 'yuqori' : 'past'}</b>` : ', umumiy körsatkiç darajasida'}.`);
    if (good.length) li.push(`<b class="plus">Kuçli tomoni:</b> ${good.slice(0, 3).map((x) => `${esc(x.key)} (${pct(x.avg)})`).join(', ')}.`);
    if (low.length) li.push(`<b class="minus">Orqada qolayotgan fanlar:</b> ${low.slice(0, 3).map((x) => `${esc(x.key)} (${pct(x.avg)})`).join(', ')}.`);
    if (kl.length > 1) li.push(`Eng yuqori sinf: <b>${esc(kl[0].key)}</b> (${pct(kl[0].avg)}), eng past sinf: <b>${esc(kl[kl.length - 1].key)}</b> (${pct(kl[kl.length - 1].avg)}).`);
    if (topics.length) li.push(`Özlaştirilmagan mavzular: ${topics.map((t) => `${esc(t.topic)} <small>(${t.grade}-sinf, ${pct(t.avg)})</small>`).join('; ')}.`);
    if (s.part < 90) li.push(`<b class="minus">Qatnaşuv ${pct(s.part)}</b>: ${s.missed} nafar öquvçi hali test işlamagan, xulosa dastlabki.`);
    return `<ul>${li.map((x) => `<li>${x}</li>`).join('')}</ul>`;
  }

  function heatmap(list, roster) {
    const subjects = (CFG.subjects || []).filter((s) => list.some((r) => r.subject === s));
    const klasses = [...new Set(roster.map((r) => r.klass))].sort(classSort);
    const cell = (l) => { const v = avgOf(l); return `<td class="heat ${cls(v)}">${v === null ? '' : pct(v)}</td>`; };
    const rows = klasses.map((k) => {
      const l = list.filter((r) => r.klass === k), s = stat(roster.filter((r) => r.klass === k), l);
      return `<tr><th>${esc(k)}</th><td>${s.total}</td><td>${num(s.pupils)}</td><td class="minus">${num(s.missed)}</td>${subjects.map((f) => cell(l.filter((r) => r.subject === f))).join('')}${cell(l)}</tr>`;
    }).join('');
    const s = stat(roster, list);
    return `<div class="table-wrap"><table class="data-table heat-table"><thead><tr><th>Sinf</th><th>Jami</th><th>Qatnaşdi</th><th>Qatnaşmadi</th>${subjects.map((f) => `<th>${esc(f)}</th>`).join('')}<th>Sinf örtaçasi</th></tr></thead>
      <tbody>${rows}<tr class="total-row"><th>Fan örtaçasi</th><td>${s.total}</td><td>${num(s.pupils)}</td><td class="minus">${num(s.missed)}</td>${subjects.map((f) => cell(list.filter((r) => r.subject === f))).join('')}${cell(list)}</tr></tbody></table></div>`;
  }

  const card = (title, body, extra = '') => `<section class="panel-card ${esc(extra)}"><h3>${esc(title)}</h3>${body}</section>`;

  function render() {
    const root = $('report');
    if (!DN.ready()) { root.innerHTML = ''; return; }
    const fs = $('fSchool'), fk = $('fClass'), ff = $('fSubject');
    const roster = DN.roster(), res = DN.results(), fb = $('fStage');
    if (!fb.dataset.picked) fb.value = res.some((r) => DN.stage(r.ts) === 'yakuniy') ? 'yakuniy' : 'boshlangich';
    const all = lowest(res.filter((r) => DN.stage(r.ts) === fb.value));
    const fill = (el, first, items) => { const v = el.value; el.innerHTML = `<option value="">${esc(first)}</option>` + items.map((x) => `<option>${esc(x)}</option>`).join(''); el.value = items.includes(v) ? v : ''; };
    const schools = CFG.schools || [...new Set(roster.map((r) => r.school))];
    fill(fs, 'Barça maktablar', schools);
    fill(fk, 'Barça sinflar', [...new Set(roster.filter((r) => !fs.value || r.school === fs.value).map((r) => r.klass))].sort(classSort));
    fill(ff, 'Barça fanlar', CFG.subjects || []);
    const match = (r) => (!fs.value || r.school === fs.value) && (!fk.value || r.klass === fk.value) && (!ff.value || r.subject === ff.value);
    const list = all.filter(match);
    const ros = roster.filter((r) => (!fs.value || r.school === fs.value) && (!fk.value || r.klass === fk.value));
    const s = stat(ros, list), shown = fs.value ? [fs.value] : schools;
    const allAvg = avgOf(all.filter((r) => !ff.value || r.subject === ff.value));

    let html = `<div class="kpi-grid">
      <div class="big-kpi c1"><b>${s.total}</b><span>Jami öquvçi</span></div>
      <div class="big-kpi c2"><b>${s.pupils}</b><span>Qatnaşdi (${pct(s.part)})</span></div>
      <div class="big-kpi c3"><b>${s.missed}</b><span>Qatnaşmadi</span></div>
      <div class="big-kpi c4"><b>${list.length}</b><span>Topşirilgan test</span></div>
      <div class="big-kpi ${cls(s.avg)}"><b>${pct(s.avg)}</b><span>Örtaça natija</span></div></div>`;

    if (!list.length) { root.innerHTML = html + card('Natijalar', '<p class="empty-state">Bu tanlov böyiça hali natija yöq. Öquvçi testni yakunlaşi bilan bu yerda çiqadi.</p>'); return; }

    const schoolStats = shown.map((name) => ({ name, ...stat(ros.filter((r) => r.school === name), list.filter((r) => r.school === name)) }))
      .sort((a, b) => (b.avg ?? -1) - (a.avg ?? -1));
    html += `<div class="school-grid">${schoolStats.map((x, i) => `<article class="school-card b-${cls(x.avg)}">
      <header><div><h3>${esc(x.name)}</h3><span class="badge ${cls(x.avg)}">${x.avg === null ? 'Natija yöq' : level(x.avg).title}</span></div><div class="school-score t-${cls(x.avg)}">${pct(x.avg)}${schoolStats.length > 1 && x.avg !== null ? `<small>${i + 1}-örin</small>` : ''}</div></header>
      ${bar('Qatnaşuv', x.part, `${x.pupils}/${x.total}`)}
      <h4>Diagnoz</h4>${diagnosis(x, allAvg)}</article>`).join('')}</div>`;

    html += `<div class="two">${card('Natijalar darajasi', donut(list))}${card('Fanlar kesimida', ranked(list, (r) => r.subject).map((x) => bar(x.key, x.avg, `${x.n} test`)).join(''))}</div>`;

    schoolStats.forEach((x) => {
      if (!x.list.length) return;
      const ro = ros.filter((r) => r.school === x.name);
      html += card(`${esc(x.name)}: sinf × fan (gorizontal va vertikal tahlil)`, heatmap(x.list, ro));
      const klasses = [...new Set(ro.map((r) => r.klass))].sort(classSort);
      html += card(`${esc(x.name)}: har bir sinf tahlili`, `<div class="class-grid">${klasses.map((k) => {
        const cr = ro.filter((r) => r.klass === k), cs = stat(cr, x.list.filter((r) => r.klass === k));
        return `<details class="class-card b-${cls(cs.avg)}"><summary><b>${esc(k)}</b><span class="badge ${cls(cs.avg)}">${pct(cs.avg)}</span><small>${cs.pupils}/${cs.total} qatnaşdi</small></summary>
          ${ranked(cs.list, (r) => r.subject).map((f) => bar(f.key, f.avg)).join('')}${diagnosis(cs, allAvg)}
</details>`;
      }).join('')}</div>`);
    });

    const topics = topicStats(list);
    html += `<div class="two">${card('Eng qiyin mavzular', topics.slice(0, 10).map((t) => bar(t.topic, t.avg, `${esc(t.subject)}, ${t.grade}-sinf`)).join(''), 'topics')}${card('Eng yaxşi özlaştirilgan mavzular', topics.slice(-10).reverse().map((t) => bar(t.topic, t.avg, `${esc(t.subject)}, ${t.grade}-sinf`)).join(''), 'topics')}</div>`;
    const bySubject = [...group(topics, (t) => `${t.subject}, ${t.grade}-sinf`)].sort((x, y) => classSort(x[0], y[0]));
    html += card('Barça mavzular kesimida (fan va sinf böyiça)', `<div class="class-grid">${bySubject.map(([k, l]) =>
      `<details class="class-card b-${cls(mean(l.map((t) => t.avg)))}"><summary><b>${esc(k)}</b><small>${l.length} mavzu</small></summary>${l.map((t) => bar(t.topic, t.avg)).join('')}</details>`).join('')}</div>`, 'topics');
    const open = [...root.querySelectorAll('details[open] summary b')].map((e) => e.closest('.panel-card').querySelector('h3').textContent + e.textContent);
    root.innerHTML = html + '<p class="note">Bir öquvçi bir fandan bir neça marta topşirgan bölsa, eng past natija hisobga olinadi.</p>';
    root.querySelectorAll('details').forEach((d) => { if (open.includes(d.closest('.panel-card').querySelector('h3').textContent + d.querySelector('summary b').textContent)) d.open = true; });
  }

  DN.gate($('gate'));
  DN.onChange(() => { $('filters').hidden = !DN.ready(); render(); });
  $('filters').hidden = !DN.ready();
  $('fStage').addEventListener('change', () => { $('fStage').dataset.picked = '1'; });
  ['fStage', 'fSchool', 'fClass', 'fSubject'].forEach((id) => $(id).addEventListener('change', render));
  $('btnPrint').addEventListener('click', () => { document.querySelectorAll('details').forEach((d) => (d.open = true)); window.print(); });
  const theme = () => { try { return localStorage.getItem('diag_theme_v1'); } catch (_) { return null; } };
  const apply = (t) => { if (t) document.documentElement.setAttribute('data-theme', t); };
  apply(theme());
  $('themeToggle').addEventListener('click', () => {
    const t = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
    apply(t);
    try { localStorage.setItem('diag_theme_v1', t); } catch (_) {}
  });
  render();
})();
