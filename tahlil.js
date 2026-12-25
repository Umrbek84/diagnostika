const ALL_SUBJECTS = [
  'Matematika',
  'Ona tili',
  'Fizika',
  'Kimyo',
  'Biologiya',
  'Informatika',
  'Xorijiy til',
];

// Eski qölda kiritilgan yozuvlar endi işlatilmaydi
try { localStorage.removeItem('qoshkopir_diagnostika_v1'); } catch (_) {}

let records = [];
let charts = { school: null, grade: null, subject: null };

// DOM elementlari
const filterSchool = document.getElementById('filterSchool');
const filterStage = document.getElementById('filterStage');
const filterGrade = document.getElementById('filterGrade');
const filterSubject = document.getElementById('filterSubject');
const recordCountEl = document.getElementById('recordCount');
const printMetaEl = document.getElementById('printMeta');

const kpiStudents = document.getElementById('kpiStudents');
const kpiStudentsSub = document.getElementById('kpiStudentsSub');
const kpiAvgScore = document.getElementById('kpiAvgScore');
const kpiAvgScoreSub = document.getElementById('kpiAvgScoreSub');
const kpiPassRate = document.getElementById('kpiPassRate');
const kpiPassRateSub = document.getElementById('kpiPassRateSub');
const kpiQualityRate = document.getElementById('kpiQualityRate');
const kpiQualityRateSub = document.getElementById('kpiQualityRateSub');

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function fmtNum(n) {
  return Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
}

function fmtDec(n, digits = 1) {
  if (n === null || n === undefined || Number.isNaN(n)) return '—';
  return n.toFixed(digits).replace('.', ',');
}

function fmtDelta(delta) {
  if (delta === null || delta === undefined || Number.isNaN(delta)) {
    return '<span class="delta-flat">—</span>';
  }
  const sign = delta > 0 ? '+' : '';
  const cls = delta > 0.05 ? 'delta-up' : delta < -0.05 ? 'delta-down' : 'delta-flat';
  return `<span class="${cls}">${sign}${fmtDec(delta)}</span>`;
}

function populateSubjectSelect(selectEl, gradeVal, includeAll = false) {
  const list = ALL_SUBJECTS;
  const prev = selectEl.value;
  selectEl.innerHTML = includeAll ? '<option value="ALL">Barça fanlar</option>' : '';
  list.forEach((subj) => {
    const opt = document.createElement('option');
    opt.value = subj;
    opt.textContent = subj;
    selectEl.appendChild(opt);
  });
  if (list.includes(prev)) {
    selectEl.value = prev;
  }
}

function populateSchoolFilter() {
  const prev = filterSchool.value;
  const schools = Array.from(new Set(records.map((r) => r.school))).sort((a, b) =>
    a.localeCompare(b, 'uz')
  );
  filterSchool.innerHTML = '<option value="ALL">Barça maktablar</option>';
  schools.forEach((s) => {
    const opt = document.createElement('option');
    opt.value = s;
    opt.textContent = s;
    filterSchool.appendChild(opt);
  });
  if (schools.includes(prev)) {
    filterSchool.value = prev;
  }
}

function getFilteredRecords() {
  const s = filterSchool.value;
  const g = filterGrade.value;
  const subj = filterSubject.value;
  return records.filter((r) => {
    if (s !== 'ALL' && r.school !== s) return false;
    if (g !== 'ALL' && String(r.grade) !== g) return false;
    if (subj !== 'ALL' && r.subject !== subj) return false;
    return true;
  });
}

// Har bir yozuv: bitta öquvçining bitta fandan natijasi
function aggregate(list) {
  if (!list.length) {
    return { students: 0, avg: null, passRate: null, qualityRate: null };
  }
  const share = (f) => (list.filter(f).length / list.length) * 100;
  return {
    students: new Set(list.map((r) => r.pupil)).size,
    avg: list.reduce((s, r) => s + r.score, 0) / list.length,
    passRate: share((r) => r.score >= DN.chegara[2]),
    qualityRate: share((r) => r.score >= DN.chegara[1]),
  };
}

// Saytdagi natijalardan yozuvlar; takror urinişlarda eng past natija olinadi
function buildRecords() {
  return DN.lowest(DN.results()).map((r) => ({
    school: r.school, stage: DN.stage(r.ts), grade: r.grade, subject: r.subject, pupil: `${r.school}|${r.klass}|${r.name}`, score: r.percent
  }));
}

function groupAndSummarize(list, keyFn) {
  const map = new Map();
  list.forEach((r) => {
    const k = keyFn(r);
    if (!map.has(k)) map.set(k, { bosh: [], yak: [] });
    if (r.stage === 'boshlangich') map.get(k).bosh.push(r);
    else map.get(k).yak.push(r);
  });

  const rows = [];
  map.forEach((val, key) => {
    const b = aggregate(val.bosh);
    const y = aggregate(val.yak);
    const activeStage = filterStage.value;
    const primary =
      activeStage === 'boshlangich' ? b : activeStage === 'yakuniy' ? y : y.students ? y : b;

    const delta = b.avg !== null && y.avg !== null ? y.avg - b.avg : null;
    rows.push({
      key,
      students: primary.students,
      boshAvg: b.avg,
      yakAvg: y.avg,
      delta,
      passRate: primary.passRate,
      qualityRate: primary.qualityRate,
    });
  });

  return rows;
}

function renderKPIs(filtered) {
  const stage = filterStage.value;
  const boshList = filtered.filter((r) => r.stage === 'boshlangich');
  const yakList = filtered.filter((r) => r.stage === 'yakuniy');

  const b = aggregate(boshList);
  const y = aggregate(yakList);
  const main = stage === 'boshlangich' ? b : stage === 'yakuniy' ? y : y.students ? y : b;

  kpiStudents.textContent = fmtNum(main.students);
  kpiAvgScore.textContent = main.avg !== null ? fmtDec(main.avg) : '0,0';
  kpiPassRate.textContent = main.passRate !== null ? `${fmtDec(main.passRate)}%` : '0,0%';
  kpiQualityRate.textContent =
    main.qualityRate !== null ? `${fmtDec(main.qualityRate)}%` : '0,0%';

  if (stage === 'compare' && b.avg !== null && y.avg !== null) {
    const diff = y.avg - b.avg;
    const sign = diff > 0 ? '+' : '';
    kpiAvgScoreSub.textContent = `Boşlanğiç: ${fmtDec(b.avg)} → Yakuniy: ${fmtDec(y.avg)} (${sign}${fmtDec(diff)})`;
    const passDiff = y.passRate - b.passRate;
    kpiPassRateSub.textContent = `Ösiş: ${passDiff > 0 ? '+' : ''}${fmtDec(passDiff)}%`;
    const qualDiff = y.qualityRate - b.qualityRate;
    kpiQualityRateSub.textContent = `Ösiş: ${qualDiff > 0 ? '+' : ''}${fmtDec(qualDiff)}%`;
    kpiStudentsSub.textContent = `Yakuniy bosqiç qamrovi`;
  } else {
    kpiStudentsSub.textContent =
      stage === 'boshlangich' ? 'Boşlanğiç bosqiç qamrovi' : 'Yakuniy bosqiç qamrovi';
    kpiAvgScoreSub.textContent = 'Tanlangan filtr böyiça';
    kpiPassRateSub.textContent = 'Minimal talab bajarilişi';
    kpiQualityRateSub.textContent = 'Yaxşi va aʼlo natija uluşi';
  }
}

function renderTable(tbodySelector, rows, numbered = false) {
  const tbody = document.querySelector(`${tbodySelector} tbody`);
  if (!rows.length) {
    const cols = numbered ? 8 : 7;
    tbody.innerHTML = `<tr><td colspan="${cols}" style="text-align:center;color:#64748b;padding:24px;">Hali natija yöq. Öquvçi testni yakunlaşi bilan bu yerda çiqadi.</td></tr>`;
    return;
  }

  tbody.innerHTML = rows
    .map((r, idx) => {
      const numCell = numbered ? `<td>${idx + 1}</td>` : '';
      return `
        <tr>
          ${numCell}
          <td><strong>${esc(r.key)}</strong></td>
          <td>${fmtNum(r.students)}</td>
          <td>${fmtDec(r.boshAvg)}</td>
          <td>${fmtDec(r.yakAvg)}</td>
          <td>${fmtDelta(r.delta)}</td>
          <td>${r.passRate !== null ? fmtDec(r.passRate) + '%' : '—'}</td>
          <td>${r.qualityRate !== null ? fmtDec(r.qualityRate) + '%' : '—'}</td>
        </tr>
      `;
    })
    .join('');
}

function renderBarChart(canvasId, chartKey, rows) {
  const ctx = document.getElementById(canvasId).getContext('2d');
  if (charts[chartKey]) {
    charts[chartKey].destroy();
  }

  const stage = filterStage.value;
  const labels = rows.map((r) => r.key);
  const datasets = [];

  if (stage === 'boshlangich' || stage === 'compare') {
    datasets.push({
      label: 'Boşlanğiç',
      data: rows.map((r) => (r.boshAvg !== null ? Number(r.boshAvg.toFixed(1)) : 0)),
      backgroundColor: '#99d5cc',
      borderRadius: 6,
    });
  }
  if (stage === 'yakuniy' || stage === 'compare') {
    datasets.push({
      label: 'Yakuniy',
      data: rows.map((r) => (r.yakAvg !== null ? Number(r.yakAvg.toFixed(1)) : 0)),
      backgroundColor: '#0f766e',
      borderRadius: 6,
    });
  }

  charts[chartKey] = new Chart(ctx, {
    type: 'bar',
    data: { labels, datasets },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: {
          position: 'top',
          labels: { font: { family: "'Times New Roman', 'Liberation Serif', Times, serif", weight: '600' } },
        },
      },
      scales: {
        y: {
          beginAtZero: true,
          max: 100,
          ticks: { font: { family: "'Times New Roman', 'Liberation Serif', Times, serif" } },
        },
        x: {
          ticks: { font: { family: "'Times New Roman', 'Liberation Serif', Times, serif", weight: '600' } },
        },
      },
    },
  });
}

function renderAll() {
  records = buildRecords();
  populateSchoolFilter();
  const filtered = getFilteredRecords();
  recordCountEl.textContent = `${fmtNum(filtered.length)} ta test natijasi körib çiqilmoqda (jami ${fmtNum(records.length)})`;
  printMetaEl.textContent = `Maktab: ${filterSchool.value === 'ALL' ? 'Barçasi' : filterSchool.value} | Sinf: ${filterGrade.value === 'ALL' ? '4–11' : filterGrade.value + '-sinf'} | Fan: ${filterSubject.value === 'ALL' ? 'Barçasi' : filterSubject.value}`;

  renderKPIs(filtered);

  const schoolRows = groupAndSummarize(filtered, (r) => r.school).sort((a, b) =>
    a.key.localeCompare(b.key, 'uz')
  );
  const gradeRows = groupAndSummarize(filtered, (r) => `${r.grade}-sinf`).sort(
    (a, b) => parseInt(a.key, 10) - parseInt(b.key, 10)
  );
  const subjectRows = groupAndSummarize(filtered, (r) => r.subject).sort(
    (a, b) => ALL_SUBJECTS.indexOf(a.key) - ALL_SUBJECTS.indexOf(b.key)
  );

  renderTable('#schoolTable', schoolRows, true);
  renderTable('#gradeTable', gradeRows, false);
  renderTable('#subjectTable', subjectRows, false);

  renderBarChart('schoolChart', 'school', schoolRows);
  renderBarChart('gradeChart', 'grade', gradeRows);
  renderBarChart('subjectChart', 'subject', subjectRows);
}

document.getElementById('btnDemo').addEventListener('click', () => DN.loadDemo());
document.getElementById('btnPrint').addEventListener('click', () => window.print());

filterSchool.addEventListener('change', renderAll);
filterStage.addEventListener('change', renderAll);
filterGrade.addEventListener('change', () => {
  populateSubjectSelect(filterSubject, filterGrade.value, true);
  renderAll();
});
filterSubject.addEventListener('change', renderAll);

populateSubjectSelect(filterSubject, 'ALL', true);
document.querySelectorAll('[data-chegara]').forEach((e) => { e.textContent = `${DN.chegara[e.dataset.chegara]}+`; });
DN.gate(document.getElementById('gate'));
DN.onChange(renderAll);
DN.watch(() => true);
renderAll();
