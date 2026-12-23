const STORAGE_KEY = 'qoshkopir_diagnostika_v1';

const SUBJECTS_BY_GRADE = {
  4: ['Matematika', 'Ona tili'],
  default: ['Matematika', 'Fizika', 'Kimyo', 'Biologiya', 'Informatika', 'Xorijiy til'],
};

const ALL_SUBJECTS = [
  'Matematika',
  'Ona tili',
  'Fizika',
  'Kimyo',
  'Biologiya',
  'Informatika',
  'Xorijiy til',
];

let records = loadRecords();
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

const addModal = document.getElementById('addModal');
const addForm = document.getElementById('addForm');
const inpGrade = document.getElementById('inpGrade');
const inpSubject = document.getElementById('inpSubject');

function loadRecords() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function saveRecords() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(records));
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

function getSubjectsForGrade(grade) {
  return Number(grade) === 4 ? SUBJECTS_BY_GRADE[4] : SUBJECTS_BY_GRADE.default;
}

function populateSubjectSelect(selectEl, gradeVal, includeAll = false) {
  const list = gradeVal === 'ALL' ? ALL_SUBJECTS : getSubjectsForGrade(gradeVal);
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

function aggregate(list) {
  if (!list.length) {
    return { students: 0, avg: null, passRate: null, qualityRate: null };
  }
  let students = 0;
  let weightedSum = 0;
  let passSum = 0;
  let qualitySum = 0;

  list.forEach((r) => {
    students += r.students;
    weightedSum += r.avgScore * r.students;
    passSum += r.passCount;
    qualitySum += r.qualityCount;
  });

  if (students === 0) {
    return { students: 0, avg: null, passRate: null, qualityRate: null };
  }

  return {
    students,
    avg: weightedSum / students,
    passRate: (passSum / students) * 100,
    qualityRate: (qualitySum / students) * 100,
  };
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
    tbody.innerHTML = `<tr><td colspan="${cols}" style="text-align:center;color:#64748b;padding:24px;">Maʼlumot yöq. «Namuna maʼlumot» yoki «+ Natija kiritiş» tugmasini bosing.</td></tr>`;
    return;
  }

  tbody.innerHTML = rows
    .map((r, idx) => {
      const numCell = numbered ? `<td>${idx + 1}</td>` : '';
      return `
        <tr>
          ${numCell}
          <td><strong>${r.key}</strong></td>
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
          labels: { font: { family: 'Montserrat', weight: '600' } },
        },
      },
      scales: {
        y: {
          beginAtZero: true,
          max: 100,
          ticks: { font: { family: 'Montserrat' } },
        },
        x: {
          ticks: { font: { family: 'Montserrat', weight: '600' } },
        },
      },
    },
  });
}

function renderAll() {
  populateSchoolFilter();
  const filtered = getFilteredRecords();
  recordCountEl.textContent = `${fmtNum(filtered.length)} ta yozuv körib çiqilmoqda (jami ${fmtNum(records.length)})`;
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

// Modal boshqaruvi
function openModal() {
  populateSubjectSelect(inpSubject, inpGrade.value, false);
  addModal.classList.remove('hidden');
}

function closeModal() {
  addModal.classList.add('hidden');
}

inpGrade.addEventListener('change', () => {
  populateSubjectSelect(inpSubject, inpGrade.value, false);
});

addForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const school = document.getElementById('inpSchool').value.trim();
  const stage = document.getElementById('inpStage').value;
  const grade = Number(inpGrade.value);
  const subject = inpSubject.value;
  const students = Number(document.getElementById('inpStudents').value);
  const avgScore = Number(document.getElementById('inpAvg').value);
  const passCount = Math.min(students, Number(document.getElementById('inpPassCount').value));
  const qualityCount = Math.min(passCount, Number(document.getElementById('inpQualityCount').value));

  const idx = records.findIndex(
    (r) => r.school === school && r.stage === stage && r.grade === grade && r.subject === subject
  );
  const item = {
    id: idx >= 0 ? records[idx].id : `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    school,
    stage,
    grade,
    subject,
    students,
    avgScore,
    passCount,
    qualityCount,
  };

  if (idx >= 0) records[idx] = item;
  else records.push(item);

  saveRecords();
  closeModal();
  renderAll();
});

// Excel shablon yuklab olish
document.getElementById('btnTemplate').addEventListener('click', () => {
  const sample = [
    {
      Maktab: '51-maktab',
      Bosqiç: 'Boşlanğiç',
      Sinf: 4,
      Fan: 'Matematika',
      'Öquvçi soni': 32,
      'Örtaça ball': 54.5,
      '56+ ball soni': 18,
      '71+ ball soni': 6,
    },
    {
      Maktab: '51-maktab',
      Bosqiç: 'Yakuniy',
      Sinf: 4,
      Fan: 'Matematika',
      'Öquvçi soni': 32,
      'Örtaça ball': 66.2,
      '56+ ball soni': 25,
      '71+ ball soni': 12,
    },
    {
      Maktab: '27-maktab',
      Bosqiç: 'Boşlanğiç',
      Sinf: 8,
      Fan: 'Fizika',
      'Öquvçi soni': 28,
      'Örtaça ball': 51.0,
      '56+ ball soni': 14,
      '71+ ball soni': 4,
    },
  ];
  const ws = XLSX.utils.json_to_sheet(sample);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Şablon');
  XLSX.writeFile(wb, 'diagnostika_shablon.xlsx');
});

// Excel / CSV yuklash
document.getElementById('fileInput').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  try {
    const data = await file.arrayBuffer();
    const wb = XLSX.read(data, { type: 'array' });
    const firstSheet = wb.Sheets[wb.SheetNames[0]];
    const rows = XLSX.utils.sheet_to_json(firstSheet, { defval: '' });

    let added = 0;
    rows.forEach((row) => {
      const normalized = {};
      Object.keys(row).forEach((k) => {
        normalized[k.toLowerCase().trim()] = row[k];
      });

      const school = String(
        normalized['maktab'] || normalized['school'] || ''
      ).trim();
      const stageRaw = String(
        normalized['bosqiç'] || normalized['bosqich'] || normalized['stage'] || ''
      )
        .toLowerCase()
        .trim();
      const stage = stageRaw.includes('yakun') ? 'yakuniy' : 'boshlangich';
      const grade = parseInt(normalized['sinf'] || normalized['grade'], 10);
      const subject = String(normalized['fan'] || normalized['subject'] || '').trim();
      const students = Number(
        normalized['öquvçi soni'] || normalized["o'quvchi soni"] || normalized['students'] || 0
      );
      const avgScore = Number(
        String(
          normalized['örtaça ball'] || normalized["o'rtacha ball"] || normalized['avg'] || 0
        ).replace(',', '.')
      );
      const passCount = Number(
        normalized['56+ ball soni'] || normalized['pass'] || 0
      );
      const qualityCount = Number(
        normalized['71+ ball soni'] || normalized['quality'] || 0
      );

      if (!school || !grade || !subject || !students) return;

      const idx = records.findIndex(
        (r) =>
          r.school === school && r.stage === stage && r.grade === grade && r.subject === subject
      );
      const item = {
        id: idx >= 0 ? records[idx].id : `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        school,
        stage,
        grade,
        subject,
        students,
        avgScore,
        passCount: Math.min(students, passCount),
        qualityCount: Math.min(students, qualityCount),
      };
      if (idx >= 0) records[idx] = item;
      else records.push(item);
      added++;
    });

    saveRecords();
    renderAll();
    alert(`${added} ta yozuv muvaffaqiyatli yuklandi.`);
  } catch (err) {
    alert('Faylni öqişda xatolik yuz berdi. Şablon formatini tekşiring.');
    console.error(err);
  } finally {
    e.target.value = '';
  }
});

// Excelga eksport
document.getElementById('btnExportExcel').addEventListener('click', () => {
  const filtered = getFilteredRecords();
  if (!filtered.length) {
    alert('Eksport qiliş uçun maʼlumot yöq.');
    return;
  }

  const toSheetData = (rows, label) =>
    rows.map((r) => ({
      [label]: r.key,
      'Öquvçi soni': r.students,
      'Boşlanğiç örtaça': r.boshAvg !== null ? Number(r.boshAvg.toFixed(1)) : '',
      'Yakuniy örtaça': r.yakAvg !== null ? Number(r.yakAvg.toFixed(1)) : '',
      'Farq (ösiş)': r.delta !== null ? Number(r.delta.toFixed(1)) : '',
      'Özlaştiriş (%)': r.passRate !== null ? Number(r.passRate.toFixed(1)) : '',
      'Sifat (%)': r.qualityRate !== null ? Number(r.qualityRate.toFixed(1)) : '',
    }));

  const schoolRows = groupAndSummarize(filtered, (r) => r.school);
  const gradeRows = groupAndSummarize(filtered, (r) => `${r.grade}-sinf`).sort(
    (a, b) => parseInt(a.key, 10) - parseInt(b.key, 10)
  );
  const subjectRows = groupAndSummarize(filtered, (r) => r.subject);

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(toSheetData(schoolRows, 'Maktab')),
    'Maktablar'
  );
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(toSheetData(gradeRows, 'Sinf')),
    'Sinflar'
  );
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(toSheetData(subjectRows, 'Fan')),
    'Fanlar'
  );
  XLSX.writeFile(wb, 'Qoshkopir_diagnostika_tahlili.xlsx');
});

// Demo ma'lumotlar (27-maktab va 51-maktab)
document.getElementById('btnDemo').addEventListener('click', () => {
  const demo = [];
  const schools = ['27-maktab', '51-maktab'];
  let idCounter = 1;

  schools.forEach((school, sIdx) => {
    for (let grade = 4; grade <= 11; grade++) {
      const subjects = getSubjectsForGrade(grade);
      subjects.forEach((subject, fIdx) => {
        const students = 26 + ((grade + sIdx) % 7);
        const baseAvg = 48 + ((grade * 3 + fIdx * 4 + sIdx * 3) % 16);
        const yakAvg = Math.min(92, baseAvg + 7.5 + ((fIdx + sIdx) % 5));

        const bPass = Math.round(students * (baseAvg / 100));
        const bQual = Math.round(bPass * 0.42);
        const yPass = Math.min(students, Math.round(students * (yakAvg / 100) + 2));
        const yQual = Math.round(yPass * 0.54);

        demo.push({
          id: `demo-${idCounter++}`,
          school,
          stage: 'boshlangich',
          grade,
          subject,
          students,
          avgScore: Number(baseAvg.toFixed(1)),
          passCount: bPass,
          qualityCount: bQual,
        });
        demo.push({
          id: `demo-${idCounter++}`,
          school,
          stage: 'yakuniy',
          grade,
          subject,
          students,
          avgScore: Number(yakAvg.toFixed(1)),
          passCount: yPass,
          qualityCount: yQual,
        });
      });
    }
  });

  records = demo;
  saveRecords();
  renderAll();
});

// Hodisalar
document.getElementById('btnOpenAdd').addEventListener('click', openModal);
document.getElementById('btnCloseModal').addEventListener('click', closeModal);
document.getElementById('btnCancelModal').addEventListener('click', closeModal);
document.getElementById('modalBackdrop').addEventListener('click', closeModal);

document.getElementById('btnPrint').addEventListener('click', () => window.print());
document.getElementById('btnClear').addEventListener('click', () => {
  if (confirm('Barça saqlangan maʼlumotlar öçirilsinmi?')) {
    records = [];
    saveRecords();
    renderAll();
  }
});

filterSchool.addEventListener('change', renderAll);
filterStage.addEventListener('change', renderAll);
filterGrade.addEventListener('change', () => {
  populateSubjectSelect(filterSubject, filterGrade.value, true);
  renderAll();
});
filterSubject.addEventListener('change', renderAll);

// Boshlang'ich yuklash
populateSubjectSelect(filterSubject, 'ALL', true);
renderAll();
