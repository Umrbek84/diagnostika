(() => {
  'use strict';

  const CFG = window.ATTEST_CONFIG || {};
  const KEYS = {
    visits: 'diag_visits_v1',
    theme: 'diag_theme_v1',
    session: 'diag_active_session_v1',
    results: 'diag_results_v1',
    blocked: 'diag_blocked_v1'
  };

  const state = {
    questions: [],
    subjectsMeta: [],
    teachers: [], // [{school, subject, name, pin, prevScore}]
    results: [],
    remote: {
      status: CFG.defaultStatus || 'Ochiq',
      pin: CFG.defaultPin || '2026',
      masterPin: CFG.masterPin || '1984',
      notice: ''
    },
    exam: {
      active: false,
      teacher: '',
      school: '',
      subject: '',
      isRetryWrong: false,
      list: [],
      answers: {},
      flagged: new Set(),
      index: 0,
      secondsLeft: (CFG.defaultMinutes || 60) * 60,
      startTime: 0,
      switches: 0,
      awayStart: 0,
      timerId: null
    },
    lastResult: null,
    reviewFilter: 'all'
  };

  const $ = (id) => document.getElementById(id);

  // ---------- INIT ----------
  document.addEventListener('DOMContentLoaded', async () => {
    initTheme();
    initVisitorCounter();
    DN.gate($('gateMon'));
    DN.gate($('gateDav'));
    DN.onChange(() => {
      if (!$('view-monitoring').hidden) renderMonitoring();
      if (!$('view-davomat').hidden) renderDavomat();
    });
    flushPending();
    setInterval(flushPending, 30000);
    bindUI();
    await loadLocalData();
    loadResults();
    renderAll();
    checkSavedSession();
    const hash = location.hash.slice(1);
    if (!state.exam.active && (hash === 'monitoring' || hash === 'davomat')) switchView(hash);
    await syncRemoteSheets();
    syncHolat();
    renderAll();
  });

  function initTheme() {
    const saved = localStorage.getItem(KEYS.theme) || 'light';
    document.documentElement.setAttribute('data-theme', saved);
    $('themeToggle').addEventListener('click', () => {
      const next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
      document.documentElement.setAttribute('data-theme', next);
      localStorage.setItem(KEYS.theme, next);
    });
  }

  // Attestatsiya saytidagi hisoblagiç: uşbu qurilmadan kirişlar soni
  function initVisitorCounter() {
    let n = 1;
    try {
      n = (parseInt(localStorage.getItem(KEYS.visits) || '0', 10) || 0) + 1;
      localStorage.setItem(KEYS.visits, String(n));
    } catch (e) {}
    if ($('visitLocalCount')) $('visitLocalCount').textContent = String(n);
  }

  async function loadLocalData() {
    try {
      const bust = `?t=${Date.now()}`;
      const [qRes, mRes, tRes, qmRes] = await Promise.all([
        fetch('data/questions.json' + bust),
        fetch('data/subjects_meta.json').catch(() => null),
        null,
        null
      ]);
      if (qRes.ok) state.questions = await qRes.json();
      if (mRes && mRes.ok) state.subjectsMeta = await mRes.json();
      if (tRes && tRes.ok) state.teachers = await tRes.json();
      if (qmRes && qmRes.ok) {
        const qm = await qmRes.json();
        const box = $('questionsUpdateBox');
        const txt = $('questionsUpdateText');
        if (box && txt && qm && qm.updatedAt) {
          const todayStr = new Date().toISOString().slice(0, 10);
          const when = qm.dateLabel === todayStr ? `Bugun (${qm.updatedAt})` : qm.updatedAt;
          txt.textContent = `${when} yangi savollar çiqarildi: ${qm.week}-bosqiç · ${formatNum(qm.totalQuestions)} ta savol (har bir fandan ${qm.perSubject} tadan).`;
          box.style.display = 'flex';
        }
      }
    } catch (e) {
      console.error('Maʼlumotlarni yuklaşda xatolik:', e);
    }
  }

  // ---------- CSV PARSER ----------
  function parseCsv(text) {
    const rows = [];
    let row = [], cell = '', inQuotes = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i], next = text[i + 1];
      if (inQuotes) {
        if (ch === '"' && next === '"') { cell += '"'; i++; }
        else if (ch === '"') inQuotes = false;
        else cell += ch;
      } else {
        if (ch === '"') inQuotes = true;
        else if (ch === ',') { row.push(cell.trim()); cell = ''; }
        else if (ch === '\n' || ch === '\r') {
          if (ch === '\r' && next === '\n') i++;
          row.push(cell.trim());
          if (row.some((v) => v !== '')) rows.push(row);
          row = []; cell = '';
        } else cell += ch;
      }
    }
    if (cell.length || row.length) {
      row.push(cell.trim());
      if (row.some((v) => v !== '')) rows.push(row);
    }
    return rows;
  }

  async function syncRemoteSheets() {
    const s = CFG.sheets || {};
    // 1. Control sheet
    if (s.controlCsvUrl) {
      try {
        const sep = s.controlCsvUrl.includes('?') ? '&' : '?';
        const res = await fetch(`${s.controlCsvUrl}${sep}_t=${Date.now()}`, { cache: 'no-store' });
        if (res.ok) {
          const text = await res.text();
          if (!text.trim().startsWith('<!')) {
            const rows = parseCsv(text);
            rows.forEach((r) => {
              const k = (r[0] || '').toLowerCase();
              const v = (r[1] || '').trim();
              if (!v) return;
              if (k.includes('status') || k.includes('holat')) state.remote.status = v;
              else if (k === 'pin' || k.includes('kunlik')) state.remote.pin = v;
              else if (k.includes('master')) state.remote.masterPin = v;
              else if (k.includes('notice') || k.includes('elon')) state.remote.notice = v;
            });
          }
        }
      } catch (e) { console.warn('Control sync error', e); }
    }

    // 2. Teachers list sheet
    if (s.teachersCsvUrl) {
      try {
        const res = await fetch(s.teachersCsvUrl, { cache: 'no-store' });
        if (res.ok) {
          const rows = parseCsv(await res.text());
          const body = rows.slice(1);
          const parsed = body.map((r) => ({
            school: r[0] || '',
            subject: r[1] || '',
            name: r[2] || '',
            pin: r[3] || '',
            prevScore: r[4] || ''
          })).filter((t) => t.name && t.subject);
          if (parsed.length) state.teachers = parsed;
        }
      } catch (e) { console.warn('Teachers sync error', e); }
    }

    // 3. Results: avval Drive'dagi natijalar.json (Apps Script doGet) dan o'qiymiz, bo'lmasa Sheet CSV dan
    let loadedFromJson = false;
    if (s.submitScriptUrl) {
      try {
        const jRes = await fetch(`${s.submitScriptUrl}?action=results&t=${Date.now()}`, { cache: 'no-store' });
        if (jRes.ok) {
          const ct = jRes.headers.get('content-type') || '';
          if (ct.includes('application/json') || ct.includes('text/plain')) {
            const arr = await jRes.json();
            if (Array.isArray(arr)) {
              state.results = arr.filter((x) => x && x.name && x.subject);
              saveResults();
              loadedFromJson = true;
            }
          }
        }
      } catch (e) { console.warn('Drive JSON sync fallback to CSV:', e); }
    }

    if (!loadedFromJson && s.resultsCsvUrl) {
      try {
        const res = await fetch(s.resultsCsvUrl, { cache: 'no-store' });
        if (res.ok) {
          const rows = parseCsv(await res.text()).slice(1);
          const remoteRes = rows.map((r) => ({
            id: r[0] || ('r_' + Math.random().toString(36).slice(2, 8)),
            date: r[1] || '',
            school: r[2] || '',
            subject: r[3] || '',
            name: r[4] || '',
            correct: Number(r[5]) || 0,
            total: Number(r[6]) || 40,
            percent: Number(r[7]) || 0,
            timeText: r[8] || '',
            weakTopics: (r[9] || '').split(';').map((x) => x.trim()).filter(Boolean),
            topics: []
          })).filter((x) => x.name && x.subject);
          const localById = new Map(state.results.map((x) => [x.id, x]));
          state.results = remoteRes.map((r) => {
            const loc = localById.get(r.id);
            return loc ? { ...r, topics: loc.topics || [], details: loc.details || [] } : r;
          });
          saveResults();
        }
      } catch (e) { console.warn('Results sync error', e); }
    }
  }

  function mergeResults(localArr, remoteArr) {
    const map = new Map();
    [...remoteArr, ...localArr].forEach((item) => {
      const key = item.id || `${item.name}|${item.subject}|${item.date}`;
      map.set(key, item);
    });
    return Array.from(map.values()).sort((a, b) => (b.ts || 0) - (a.ts || 0));
  }

  function loadResults() {
    try {
      const raw = JSON.parse(localStorage.getItem(KEYS.results) || '[]');
      if (Array.isArray(raw)) state.results = mergeResults(raw, state.results);
    } catch (_) {}
  }

  function saveResults() {
    try {
      localStorage.setItem(KEYS.results, JSON.stringify(state.results.slice(0, 500)));
    } catch (_) {}
  }

  // ---------- UI BINDINGS ----------
  function bindUI() {
    $('brandHome').addEventListener('click', () => switchView('home'));
    document.querySelectorAll('[data-nav]').forEach((btn) => {
      btn.addEventListener('click', () => switchView(btn.dataset.nav));
    });

    $('togglePinBtn').addEventListener('click', () => {
      const inp = $('gatePin');
      const show = inp.type === 'password';
      inp.type = show ? 'text' : 'password';
      $('togglePinBtn').innerHTML = show
        ? '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"></path><line x1="1" y1="1" x2="23" y2="23"></line></svg>'
        : '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path><circle cx="12" cy="12" r="3"></circle></svg>';
    });

    $('gateSchool').addEventListener('change', onGateSchoolChange);
    $('gateGrade').addEventListener('change', () => {
      const prev = $('gateSubject').value;
      const list = parseInt($('gateGrade').value, 10) === 4 ? ['Matematika', 'Ona tili'] : getSubjects().filter((s) => s !== 'Ona tili');
      $('gateSubject').innerHTML = '<option value="">Fanni tanlang...</option>' +
        list.map((s) => `<option value="${esc(s)}">${esc(s)}</option>`).join('');
      if (list.includes(prev)) $('gateSubject').value = prev;
      loadRoster();
    });
    $('gateSubject').addEventListener('change', onGateSubjectChange);
    $('entryForm').addEventListener('submit', onEntrySubmit);
    $('subjectSearch')?.addEventListener('input', renderSubjectsGrid);

    $('btnPrevQ').addEventListener('click', () => goQuestion(state.exam.index - 1));
    $('btnNextQ').addEventListener('click', () => goQuestion(state.exam.index + 1));
    $('btnFlagQ').addEventListener('click', toggleFlag);
    $('btnFinishExam').addEventListener('click', confirmFinishExam);
    $('btnQuitExam').addEventListener('click', confirmQuitExam);

    $('btnGoMonitoring').addEventListener('click', () => switchView('monitoring'));
    $('btnBackHome').addEventListener('click', () => switchView('home'));

    document.querySelectorAll('[data-review-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('[data-review-filter]').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        state.reviewFilter = btn.dataset.reviewFilter;
        renderReviewList();
      });
    });

    ['monSearch', 'monSchool', 'monClass', 'monSubject', 'monStatus'].forEach((id) => {
      $(id).addEventListener('input', renderMonitoring);
      $(id).addEventListener('change', renderMonitoring);
    });
    $('topicSubjectFilter')?.addEventListener('change', renderTopicsMatrix);

    document.querySelectorAll('[data-dav-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('[data-dav-tab]').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        state.davomatTab = btn.dataset.davTab;
        renderDavomat();
      });
    });
    $('davSchool').addEventListener('change', renderDavomat);
    $('davSubject').addEventListener('change', renderDavomat);

    // Keyboard shortcuts during exam
    document.addEventListener('keydown', (e) => {
      if (!state.exam.active) return;
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) return;
      if (e.key === 'ArrowRight') goQuestion(state.exam.index + 1);
      else if (e.key === 'ArrowLeft') goQuestion(state.exam.index - 1);
      else if (['1', '2', '3', '4'].includes(e.key)) {
        selectOption(parseInt(e.key, 10) - 1);
      }
    });

    // Full Anti-Cheat & AI Copy Protection (cloned from pedagog.umamatov.uz)
    setupAntiCheatListeners();

    $('btnBlockedHome')?.addEventListener('click', () => switchView('home'));
    $('btnUnlockTeacher')?.addEventListener('click', unlockBlockedTeacher);
    $('btnCloseTeacherModal')?.addEventListener('click', () => $('teacherDetailModal')?.classList.remove('open'));
    $('teacherDetailModal')?.addEventListener('click', (e) => {
      if (e.target.id === 'teacherDetailModal') e.currentTarget.classList.remove('open');
    });
  }

  function getBlockedMap() {
    try { return JSON.parse(localStorage.getItem(KEYS.blocked) || '{}'); } catch (_) { return {}; }
  }

  function isTeacherBlocked(school, subject, name) {
    const map = getBlockedMap();
    return Boolean(map[`${school}|${subject}|${name}`]);
  }

  function setTeacherBlocked(school, subject, name, blocked) {
    const map = getBlockedMap();
    const key = `${school}|${subject}|${name}`;
    if (blocked) map[key] = { school, subject, name, at: new Date().toISOString() };
    else delete map[key];
    try { localStorage.setItem(KEYS.blocked, JSON.stringify(map)); } catch (_) {}
  }

  function unlockBlockedTeacher() {
    const pin = ($('unlockMasterPin')?.value || '').trim();
    if (pin !== String(state.remote.masterPin)) {
      return showToast('Kod notöğri!', '🚫');
    }
    const ex = state.exam;
    setTeacherBlocked(ex.school, ex.subject, ex.teacher, false);
    if ($('unlockMasterPin')) $('unlockMasterPin').value = '';
    showToast('Blokdan muvaffaqiyatli çiqarildi!', '🔓');
    switchView('home');
  }

  function showToast(msg, icon = '⚠️') {
    const box = $('toastContainer');
    if (!box) return;
    const item = document.createElement('div');
    item.className = 'toast-item';
    item.textContent = `${icon} ${msg}`;
    box.appendChild(item);
    setTimeout(() => item.remove(), 3500);
  }

  function applyExamBlurMask(isBlur) {
    const layout = document.querySelector('#view-exam .exam-layout');
    let overlay = $('examSecurityOverlay');

    if (isBlur && state.exam.active) {
      // DOM matnini tozalash (Gemini/ChatGPT kengaytmalari va yon panel öqiy olmasligi uçun!)
      if ($('qText')) $('qText').textContent = '🔒 Xavfsizlik tizimi: Test maydoni nofaol bölgani uçun savol matni yaşirildi.';
      if ($('optionsList')) $('optionsList').innerHTML = '';
      if ($('qTopic')) $('qTopic').textContent = '🔒 Yaşirildi';
      if (layout) layout.classList.add('exam-blurred');

      if (!overlay) {
        overlay = document.createElement('div');
        overlay.id = 'examSecurityOverlay';
        overlay.className = 'exam-security-overlay';
        overlay.innerHTML = `
          <div class="exam-security-card">
            <div style="font-size:2.8rem;margin-bottom:8px;">🚨</div>
            <h3 style="color:var(--bad);margin:0 0 8px;font-weight:800;">DIQQAT: TEST MAYDONI NOFAOL!</h3>
            <p style="color:var(--ink-2);font-size:0.9rem;line-height:1.5;margin-bottom:14px;">
              Kursoringiz test maydonidan taşqariga (sunʼiy intellekt, boşqa oyna yoki yon panelga) ötdi!<br>
              <b>Xavfsizlik maqsadida savollar xotiradan yaşirildi va vaqt hisoblanmoqda.</b>
            </p>
            <div style="background:var(--bad-soft);color:var(--bad);padding:10px;border-radius:10px;font-weight:700;font-size:0.84rem;margin-bottom:14px;">
              ⚠️ 4 marta takrorlansa, test avtomatik 0 ball bilan BLOKLANADI!
            </div>
            <button type="button" class="btn btn-primary" id="btnResumeFocus">TESTGA QAYTİŞ →</button>
          </div>
        `;
        document.body.appendChild(overlay);
        $('btnResumeFocus').addEventListener('click', () => {
          window.focus();
          applyExamBlurMask(false);
        });
      }
      overlay.style.display = 'flex';
    } else {
      if (layout) layout.classList.remove('exam-blurred');
      if (overlay) overlay.style.display = 'none';
      if (state.exam.active) renderQuestion();
    }
  }

  function blockExamDueToCheating() {
    clearInterval(state.exam.timerId);
    const ex = state.exam;
    ex.active = false;
    localStorage.removeItem(KEYS.session);
    applyExamBlurMask(false);
    if (!CFG.rosterUrl) setTeacherBlocked(ex.school, ex.subject, ex.teacher, true);
    else $('unlockMasterPin').closest('div').parentElement.hidden = true;
    sendBlockToSheet(ex);

    if ($('blockedReasonText')) {
      $('blockedReasonText').textContent = `${ex.teacher} (${ex.school}) — test maydonidan 4 marta çiqilgani sababli urinış 0 ball bilan bloklandi.${CFG.rosterUrl ? ' Qayta ruxsatni masʼul xodim beradi.' : ''}`;
    }
    switchView('blocked');
  }

  function setupAntiCheatListeners() {
    const triggerViolation = (awayMs) => {
      if (!state.exam.active) return;
      if ($('appModal')?.classList.contains('open')) return;

      state.exam.switches++;
      if ($('switchCount')) $('switchCount').textContent = String(state.exam.switches);
      saveSession();

      const awaySec = Math.max(1, Math.round(awayMs / 1000));
      const c = state.exam.switches;
      if (c === 1) {
        showModal('⚠️', 'OGOHLANTİRİŞ (1/3)!', `Test maydonidan çiqib, boşqa ilova, oyna yoki yon panelga (AI va h.k.) ötdingiz (<b>${awaySec} soniya</b>).<br><b style="color:var(--bad);">4-marta takrorlansa, testingiz avtomatik BLOKLANADI!</b>`);
      } else if (c === 2) {
        showModal('⚠️', 'OGOHLANTİRİŞ (2/3)!', `Siz yana test maydonidan çiqdingiz (${awaySec} soniya).<br>Diqqatingizni testda saqlang! Yana 2 ta çiqiş qoldi.`);
      } else if (c === 3) {
        showModal('🚨', 'OXIRGI OGOHLANTİRİŞ (3/3)!', `<b style="color:var(--bad);">OGOH BÖLING! Yana 1 marta çiqsangiz (4-marta), test şu zahotiyoq BLOKLANADI va 0 BALL bilan bekor qilinadi!</b>`);
      } else if (c >= 4) {
        blockExamDueToCheating();
      }
    };

    const handleLeave = () => {
      if (!state.exam.active) return;
      applyExamBlurMask(true);
      if ($('appModal')?.classList.contains('open')) return;
      if (!state.exam.awayStart) state.exam.awayStart = Date.now();
    };

    const handleReturn = () => {
      if (!state.exam.active) return;
      applyExamBlurMask(false);
      if (state.exam.awayStart > 0) {
        const awayMs = Date.now() - state.exam.awayStart;
        state.exam.awayStart = 0;
        if (awayMs >= 3000) {
          triggerViolation(awayMs);
        } else if (awayMs >= 800) {
          showToast(`Qisqa çalğiş (${Math.max(1, Math.round(awayMs / 1000))} s). Test maydonidan çiqmang!`, '⚠️');
        }
      }
    };

    document.addEventListener('visibilitychange', () => (document.hidden ? handleLeave() : handleReturn()));
    window.addEventListener('blur', handleLeave);
    window.addEventListener('focus', handleReturn);

    document.addEventListener('contextmenu', (e) => {
      if (state.exam.active) {
        e.preventDefault();
        showToast('Test paytida öng tugmani oçiş taqiqlangan!', '🚫');
      }
    });
    document.addEventListener('copy', (e) => {
      if (state.exam.active) {
        e.preventDefault();
        showToast('Savollarni sunʼiy intellektga köçiriş qatʼiyan taqiqlangan!', '🚫');
      }
    });
    document.addEventListener('cut', (e) => {
      if (state.exam.active) e.preventDefault();
    });
    document.addEventListener('selectstart', (e) => {
      if (state.exam.active && !e.target.closest('input, textarea')) e.preventDefault();
    });
    document.addEventListener('keydown', (e) => {
      if (!state.exam.active) return;
      if ((e.ctrlKey || e.metaKey) && ['c', 'a', 'u', 's', 'p'].includes(e.key.toLowerCase())) {
        e.preventDefault();
        showToast('Klaviatura orqali köçiriş cheklangan!', '🚫');
      }
      if (e.key === 'F12' || e.key === 'PrintScreen' || ((e.ctrlKey || e.metaKey) && e.shiftKey && ['i', 'j', 'c'].includes(e.key.toLowerCase()))) {
        e.preventDefault();
        showToast('Taqiqlangan tugma!', '🚫');
      }
    });
  }

  function switchView(name) {
    if (state.exam.active && name !== 'exam') {
      confirmQuitExam(() => switchView(name));
      return;
    }
    ['home', 'exam', 'result', 'monitoring', 'davomat', 'blocked'].forEach((v) => {
      const el = $('view-' + v);
      if (el) el.hidden = v !== name;
    });
    const examSection = $('view-exam');
    if (examSection) examSection.classList.toggle('exam-protected', name === 'exam');
    document.querySelectorAll('[data-nav]').forEach((b) => {
      b.classList.toggle('active', b.dataset.nav === name);
    });
    if (name === 'monitoring') renderMonitoring();
    if (name === 'davomat') renderDavomat();
    if (location.hash.slice(1) !== name) history.replaceState(null, '', name === 'home' ? location.pathname : name === 'monitoring' || name === 'davomat' ? '#' + name : location.pathname);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  // ---------- RENDER HOME ----------
  function renderAll() {
    const subjects = getSubjects();
    const isOpen = String(state.remote.status).toLowerCase() !== 'yopiq';
    $('statusPill').classList.toggle('closed', !isOpen);
    $('statusText').textContent = isOpen ? 'OCHIQ' : 'YOPIQ';
    if (!isOpen) {
      showGateAlert(CFG.rosterUrl ? 'Test tizimi hozirda yopiq.' : 'Test tizimi hozirda yopiq. Faqat masʼul xodim kodi orqali kiriş mumkin.');
    } else {
      showGateAlert('');
    }
    $('systemNoticeText').textContent = state.remote.notice || '';
    $('systemNoticeBox').hidden = !state.remote.notice;

    $('kpiSubjects').textContent = String(subjects.length);
    $('kpiQuestions').textContent = formatNum(state.questions.length);
    $('kpiTeachers').textContent = String(new Set(state.questions.map((q) => q.grade)).size);
    if ($('visitSessionTests')) $('visitSessionTests').textContent = formatNum(state.results.length);

    populateGateDropdowns(subjects);
    renderSubjectsGrid();
    populateFilterDropdowns(subjects);
  }

  function getSubjects() {
    return Array.from(new Set([...(CFG.subjects || []), ...state.questions.map((q) => q.subject)]));
  }

  function getDefaultSchools() {
    if (CFG.schools && CFG.schools.length) return CFG.schools;
    const fromTeachers = Array.from(new Set(state.teachers.map((t) => t.school).filter(Boolean)));
    if (fromTeachers.length) return fromTeachers.sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    const list = [];
    for (let i = 1; i <= 55; i++) list.push(`${i}-maktab`);
    return list;
  }

  function populateGateDropdowns(subjects) {
    const schools = getDefaultSchools();
    $('gateSchool').innerHTML = '<option value="">Maktabni tanlang...</option>' +
      schools.map((s) => `<option value="${esc(s)}">${esc(s)}</option>`).join('');

    $('gateSubject').innerHTML = '<option value="">Fanni tanlang...</option>' +
      subjects.map((s) => `<option value="${esc(s)}">${esc(s)}</option>`).join('');

    const hasTeachers = state.teachers.length > 0;
    $('gateTeacher').style.display = hasTeachers ? 'block' : 'none';
    $('gateTeacherInput').style.display = hasTeachers ? 'none' : 'block';
    $('gateHintNote').textContent = hasTeachers
      ? `${state.teachers.length} nafar öquvçi röyxati ulangan. PIN-kod bilan kiring.`
      : `Namuna rejimi faol (PIN: ${state.remote.pin}). `;
    setupRosterFields();
  }

  // Holat, PIN, röyxat va bloklar Google Sheetda (Apps Script orqali)
  async function api(params) {
    const q = new URLSearchParams(params);
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 15000);
    try {
      return await (await fetch(`${CFG.rosterUrl}?${q}`, { signal: ctl.signal, cache: 'no-store' })).json();
    } finally {
      clearTimeout(t);
    }
  }

  async function syncHolat() {
    if (!CFG.rosterUrl) return;
    try {
      const j = await api({ tur: 'holat' });
      if (!j.ok) return;
      state.remote.status = j.status;
      state.remote.notice = j.notice;
      renderAll();
    } catch (_) {}
  }

  let rosterKey = '';
  function fillClasses() {
    const list = (CFG.classes || {})[$('gateSchool').value] || [];
    $('gateGrade').innerHTML = '<option value="">Sinfni tanlang...</option>' +
      list.map((c) => `<option value="${esc(c)}">${esc(c)} sinf</option>`).join('');
    $('gateSubject').innerHTML = '<option value="">Fanni tanlang...</option>';
    loadRoster();
  }

  async function loadRoster() {
    if (!CFG.rosterUrl) return;
    const school = $('gateSchool').value, klass = $('gateGrade').value;
    const sel = $('gateTeacher');
    const key = `${school}|${klass}`;
    if (key === rosterKey) return;
    rosterKey = key;
    const hint = (t) => { sel.innerHTML = `<option value="">${esc(t)}</option>`; };
    if (!school || !klass) return hint('Avval maktab va sinfni tanlang');
    hint('Röyxat yuklanmoqda...');
    try {
      const data = await api({ tur: 'royxat', school, klass });
      if (key !== rosterKey) return;
      if (!data.ok) { rosterKey = ''; return hint(data.error || 'Röyxat yuklanmadi'); }
      sel.innerHTML = '<option value="">Ism-familiyangizni tanlang...</option>' +
        data.names.map((n) => `<option value="${esc(n)}">${esc(n)}</option>`).join('');
    } catch (e) {
      if (key !== rosterKey) return;
      rosterKey = '';
      hint('Röyxat yuklanmadi, internetni tekşiring');
    }
  }

  function setupRosterFields() {
    if (!CFG.rosterUrl) return;
    const pinField = $('gatePin').closest('.field');
    const nameField = $('gateTeacher').closest('.field');
    const subjectField = $('gateSubject').closest('.field');
    subjectField.parentNode.insertBefore(nameField, subjectField);
    pinField.querySelector('label span').textContent = '5. PIN-kod';
    nameField.querySelector('label span').textContent = '3. Ism-familiya';
    subjectField.querySelector('label span').textContent = '4. Fan';
    $('gateTeacher').style.display = 'block';
    $('gateTeacherInput').style.display = 'none';
    $('gateTeacher').innerHTML = '<option value="">Avval maktab va sinfni tanlang</option>';
    $('gateHintNote').textContent = 'PIN-kodni öqituvçidan oling.';
  }

  function onGateSchoolChange() {
    fillClasses();
    if (!state.teachers.length) return;
    const school = $('gateSchool').value;
    const subs = Array.from(new Set(
      state.teachers.filter((t) => !school || t.school === school).map((t) => t.subject)
    )).sort();
    $('gateSubject').innerHTML = '<option value="">Fanni tanlang...</option>' +
      subs.map((s) => `<option value="${esc(s)}">${esc(s)}</option>`).join('');
    onGateSubjectChange();
  }

  function onGateSubjectChange() {
    if (!state.teachers.length) return;
    const school = $('gateSchool').value;
    const subject = $('gateSubject').value;
    const list = state.teachers.filter((t) => (!school || t.school === school) && (!subject || t.subject === subject));
    $('gateTeacher').innerHTML = '<option value="">Öquvçini tanlang...</option>' +
      list.map((t) => `<option value="${esc(t.name)}">${esc(t.name)}</option>`).join('');
  }

  function renderSubjectsGrid() {
    if (!$('subjectsGrid')) return;
    const q = ($('subjectSearch')?.value || '').toLowerCase().trim();
    const subjects = getSubjects().filter((s) => !q || s.toLowerCase().includes(q));
    if (!subjects.length) {
      $('subjectsGrid').innerHTML = '<div class="empty-state" style="grid-column:1/-1;">Fan topilmadi.</div>';
      return;
    }

    $('subjectsGrid').innerHTML = subjects.map((sub) => {
      const qs = state.questions.filter((x) => x.subject === sub);
      const topicsCount = new Set(qs.map((x) => x.topic)).size;
      return `
        <div class="subject-card">
          <div class="subject-top">
            <h3 class="subject-name">${esc(sub)}</h3>
            <span class="subject-badge">${qs.length} savol</span>
          </div>
          <div class="subject-meta">
            <span>📌 ${topicsCount} ta mavzu</span>
            <span>⏱ 40 daqiqa</span>
          </div>
          <div class="subject-actions">
            <button type="button" class="btn btn-primary btn-sm btn-block" data-quick-sub="${esc(sub)}">
              Tanlaş va boşlaş
            </button>
          </div>
        </div>
      `;
    }).join('');

    $('subjectsGrid').querySelectorAll('[data-quick-sub]').forEach((btn) => {
      btn.addEventListener('click', () => {
        $('gateSubject').value = btn.dataset.quickSub;
        onGateSubjectChange();
        $('gateSchool').scrollIntoView({ behavior: 'smooth', block: 'center' });
        $('gatePin').focus();
      });
    });
  }

  function populateFilterDropdowns(subjects) {
    const schools = Array.from(new Set([...getDefaultSchools(), ...state.results.map((r) => r.school).filter(Boolean)]))
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    $('monSchool').innerHTML = '<option value="">Barça maktablar</option>' +
      schools.map((s) => `<option value="${esc(s)}">${esc(s)}</option>`).join('');
    $('monSubject').innerHTML = '<option value="">Barça fanlar</option>' +
      subjects.map((s) => `<option value="${esc(s)}">${esc(s)}</option>`).join('');
    if ($('topicSubjectFilter')) {
      $('topicSubjectFilter').innerHTML = '<option value="">Barça fanlar</option>' +
        subjects.map((s) => `<option value="${esc(s)}">${esc(s)}</option>`).join('');
    }
  }

  // ---------- ENTRY & EXAM START ----------
  function showGateAlert(msg) {
    const el = $('gateAlert');
    el.textContent = msg;
    el.hidden = !msg;
  }

  async function onEntrySubmit(e) {
    e.preventDefault();
    showGateAlert('');

    const school = $('gateSchool').value.trim();
    const subject = $('gateSubject').value.trim();
    const klass = $('gateGrade').value;
    const grade = klass.split('-')[0];
    const useList = Boolean(CFG.rosterUrl) || state.teachers.length > 0;
    const teacher = (useList ? $('gateTeacher').value : $('gateTeacherInput').value).trim();
    const pin = $('gatePin').value.trim();

    if (!school) return showGateAlert('Iltimos, maktabni tanlang.');
    if (!grade) return showGateAlert('Sinfni tanlang.');
    if (!subject) return showGateAlert('Iltimos, fanni tanlang.');
    if (!teacher) return showGateAlert('Iltimos, F.I.Sh. ni kiriting yoki tanlang.');
    if (!pin) return showGateAlert('Iltimos, PIN-kodni kiriting.');

    let isMaster = false;
    if (CFG.rosterUrl) {
      // Holat, PIN va blokni server tekşiradi; aloqa bölmasa test boşlanmaydi
      let j;
      $('btnStartDiagnostic').disabled = true;
      try { j = await api({ tur: 'kirish', school, klass, subject, name: teacher, pin }); }
      catch (_) { return showGateAlert('Server bilan aloqa yöq. Internetni tekşirib, qayta urining.'); }
      finally { $('btnStartDiagnostic').disabled = false; }
      if (!j.ok) return showGateAlert(j.error);
    } else {
      if (String(state.remote.status).toLowerCase() === 'yopiq') return showGateAlert('Test tizimi hozirda yopiq.');
      isMaster = pin === String(state.remote.masterPin);
    }

    // Haftasiga 1 martalik himoya (Master PIN bundan mustasno)
    if (!isMaster) {
      const curWeek = getWeekKey(new Date());
      const prevThisWeek = state.results.find(
        (r) => r.school === school && (r.klass || r.grade) === (klass || grade) && r.subject === subject && r.name === teacher && getWeekKey(r) === curWeek
      );
      if (prevThisWeek) {
        return showGateAlert(
          `Siz joriy haftada diagnostikani allaqachon topşirgansiz (${prevThisWeek.correct}/${prevThisWeek.total} · ${String(prevThisWeek.percent).replace('.', ',')}%). Keyingi hafta qayta topşirişingiz mumkin.`
        );
      }
    }

    if (CFG.rosterUrl) {
      // yuqorida serverda tekşirilgan
    } else if (state.teachers.length) {
      const rec = state.teachers.find((t) => t.school === school && t.subject === subject && t.name === teacher);
      if (!rec && !isMaster) return showGateAlert('Siz uşbu diagnostika röyxatida topilmadingiz.');
      const validPin = String(state.remote.pin || CFG.defaultPin);
      if (pin !== validPin && !isMaster) return showGateAlert('PIN-kod notöğri. Qayta tekşiring.');
    } else if (CFG.allowDemoMode) {
      if (pin !== String(state.remote.pin) && !isMaster) {
        return showGateAlert(`PIN-kod notöğri (namuna rejimi PIN-kodi: ${state.remote.pin}).`);
      }
    }

    const pool = shuffleArray(state.questions.filter((q) => q.subject === subject && String(q.grade) === grade));
    if (!pool.length) return showGateAlert(`${grade}-sinf uçun bu fandan savollar hali yuklanmagan.`);

    const selected = pool.slice(0, CFG.questionsPerTest || 40).map(shuffleQuestionOptions);
    startExam({ teacher, school, grade, klass, subject, list: selected, isRetryWrong: false });
  }

  function shuffleArray(arr) {
    const copy = arr.slice();
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }

  function shuffleQuestionOptions(q) {
    const opts = Array.isArray(q.options) ? q.options : [];
    const indexed = opts.map((text, idx) => ({ text, isCorrect: idx === q.correct }));
    const shuffled = shuffleArray(indexed);
    const newCorrect = shuffled.findIndex((o) => o.isCorrect);
    return {
      ...q,
      options: shuffled.map((o) => o.text),
      correct: newCorrect >= 0 ? newCorrect : 0
    };
  }

  function startExam({ teacher, school, grade, klass, subject, list, isRetryWrong }) {
    clearInterval(state.exam.timerId);
    state.exam = {
      active: true,
      teacher,
      school,
      grade,
      klass,
      subject,
      isRetryWrong,
      list,
      answers: {},
      flagged: new Set(),
      index: 0,
      secondsLeft: Math.max(10, list.length * 120), // 20 savol = 40 daqiqa
      startTime: Date.now(),
      switches: 0,
      awayStart: 0,
      timerId: null
    };

    $('examSubjectTitle').textContent = isRetryWrong ? `${subject} — Xatolar ustida işlaş` : subject;
    $('examTeacherMeta').textContent = `${teacher} · ${school}, ${klass || grade} sinf`;
    $('switchCount').textContent = '0';
    $('totalCount').textContent = String(list.length);

    switchView('exam');
    renderQuestion();
    renderMap();
    startTimer();
    saveSession();
  }

  function startTimer() {
    updateTimerDisplay();
    state.exam.timerId = setInterval(() => {
      state.exam.secondsLeft--;
      updateTimerDisplay();
      if (state.exam.secondsLeft % 10 === 0) saveSession();
      if (state.exam.secondsLeft <= 0) {
        clearInterval(state.exam.timerId);
        finishExam();
      }
    }, 1000);
  }

  function updateTimerDisplay() {
    const s = Math.max(0, state.exam.secondsLeft);
    const mm = String(Math.floor(s / 60)).padStart(2, '0');
    const ss = String(s % 60).padStart(2, '0');
    const el = $('examTimer');
    el.textContent = `${mm}:${ss}`;
    el.classList.toggle('danger', s <= 300);
    const mEl = $('modalTimeLeft');
    if (mEl) mEl.textContent = `${mm}:${ss}`;
  }

  function renderQuestion() {
    const ex = state.exam;
    const q = ex.list[ex.index];
    if (!q) return;

    $('qCounter').textContent = `${ex.index + 1} / ${ex.list.length}`;
    $('qTopic').textContent = q.topic || 'Umumiy mavzu';
    $('qText').textContent = q.question;
    $('btnFlagQ').setAttribute('aria-pressed', ex.flagged.has(ex.index) ? 'true' : 'false');
    $('btnFlagQ').textContent = ex.flagged.has(ex.index) ? 'Belgilangan ★' : 'Belgilab qöyiş';

    const letters = ['A', 'B', 'C', 'D'];
    const chosen = ex.answers[ex.index];
    $('optionsList').innerHTML = (q.options || []).map((opt, idx) => `
      <button type="button" class="option-btn ${chosen === idx ? 'selected' : ''}" data-opt="${idx}">
        <span class="opt-key">${letters[idx] || idx + 1}</span>
        <span>${esc(opt)}</span>
      </button>
    `).join('');

    $('optionsList').querySelectorAll('[data-opt]').forEach((btn) => {
      btn.addEventListener('click', () => selectOption(parseInt(btn.dataset.opt, 10)));
    });

    renderMath($('qText'));
    if (Array.isArray(q.images) && q.images.length) {
      const imgsWrap = document.createElement('div');
      imgsWrap.className = 'q-images';
      q.images.forEach((src) => {
        const img = document.createElement('img');
        img.src = src;
        img.alt = 'Savol rasmi';
        img.className = 'q-image';
        img.loading = 'lazy';
        imgsWrap.appendChild(img);
      });
      $('qText').appendChild(imgsWrap);
    }
    renderMath($('optionsList'));

    $('qExplanation').hidden = true;
    $('btnPrevQ').disabled = ex.index === 0;
    $('btnNextQ').textContent = ex.index === ex.list.length - 1 ? 'Yakunlaş ✓' : 'Keyingi →';

    const answered = Object.keys(ex.answers).length;
    $('answeredCount').textContent = String(answered);
    $('examProgressFill').style.width = `${Math.round((answered / ex.list.length) * 100)}%`;
    renderMap();
  }

  function selectOption(idx) {
    state.exam.answers[state.exam.index] = idx;
    saveSession();
    renderQuestion();
  }

  function goQuestion(idx) {
    if (idx < 0) return;
    if (idx >= state.exam.list.length) return confirmFinishExam();
    state.exam.index = idx;
    renderQuestion();
  }

  function toggleFlag() {
    if (state.exam.flagged.has(state.exam.index)) state.exam.flagged.delete(state.exam.index);
    else state.exam.flagged.add(state.exam.index);
    saveSession();
    renderQuestion();
  }

  function renderMap() {
    const ex = state.exam;
    $('mapGrid').innerHTML = ex.list.map((_, i) => {
      const cls = ['map-btn'];
      if (ex.answers[i] !== undefined) cls.push('answered');
      if (ex.flagged.has(i)) cls.push('flagged');
      if (i === ex.index) cls.push('current');
      return `<button type="button" class="${cls.join(' ')}" data-map="${i}">${i + 1}</button>`;
    }).join('');
    $('mapGrid').querySelectorAll('[data-map]').forEach((b) => {
      b.addEventListener('click', () => goQuestion(parseInt(b.dataset.map, 10)));
    });
  }

  function confirmFinishExam() {
    const ex = state.exam;
    const total = ex.list.length;
    const unansweredNums = [];
    for (let i = 0; i < total; i++) {
      if (ex.answers[i] === undefined) unansweredNums.push(i + 1);
    }
    const answered = total - unansweredNums.length;
    const s = Math.max(0, ex.secondsLeft);
    const timeLeft = `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;

    const previewNums = unansweredNums.slice(0, 10).join(', ') + (unansweredNums.length > 10 ? ` va yana ${unansweredNums.length - 10} ta` : '');
    const subLine = unansweredNums.length > 0
      ? `${total} ta savoldan ${answered} tasiga javob berdingiz.<br><b>Javobsiz:</b> ${previewNums}`
      : `Barça ${total} ta savolga javob berdingiz!`;

    const bodyHtml = `
      <p style="margin:0 0 10px;">${subLine}</p>
      <p style="margin:0 0 14px;font-size:0.82rem;color:var(--ink-3);">Yakunlagandan keyin javoblarni özgartirib bölmaydi.</p>
      <div class="finish-stats-grid">
        <div class="finish-stat-box is-ok">
          <strong>${answered}</strong>
          <span>Javob berildi</span>
        </div>
        <div class="finish-stat-box is-warn">
          <strong>${unansweredNums.length}</strong>
          <span>Javobsiz</span>
        </div>
        <div class="finish-stat-box is-time">
          <strong id="modalTimeLeft">${timeLeft}</strong>
          <span>Qoldi</span>
        </div>
      </div>
    `;
    showModal('🏴', 'Testni yakunlaysizmi?', bodyHtml, finishExam, true, {
      okText: 'Yakunlaş',
      cancelText: 'Testga qaytiş'
    });
  }

  function confirmQuitExam(afterFn) {
    showModal('⚠️', 'Testdan çiqiş', 'Test hali yakunlanmadi. Çiqsangiz, joriy urinış töxtatiladi.', () => {
      clearInterval(state.exam.timerId);
      state.exam.active = false;
      localStorage.removeItem(KEYS.session);
      if (typeof afterFn === 'function') afterFn();
      else switchView('home');
    }, true);
  }

  function finishExam() {
    clearInterval(state.exam.timerId);
    const ex = state.exam;
    ex.active = false;
    localStorage.removeItem(KEYS.session);

    let correct = 0, wrong = 0, skipped = 0;
    const topicMap = new Map();
    const details = ex.list.map((q, i) => {
      const userAns = ex.answers[i];
      const isSkipped = userAns === undefined;
      const isCorrect = !isSkipped && userAns === q.correct;
      if (isSkipped) skipped++;
      else if (isCorrect) correct++;
      else wrong++;

      const t = q.topic || 'Umumiy mavzu';
      if (!topicMap.has(t)) topicMap.set(t, { topic: t, correct: 0, total: 0 });
      const tm = topicMap.get(t);
      tm.total++;
      if (isCorrect) tm.correct++;

      return { ...q, userAns, isSkipped, isCorrect, isFlagged: ex.flagged.has(i) };
    });

    const total = ex.list.length;
    const percent = total ? Math.round((correct / total) * 1000) / 10 : 0;
    const spentSec = Math.max(1, Math.round((Date.now() - ex.startTime) / 1000));
    const timeText = `${String(Math.floor(spentSec / 60)).padStart(2, '0')}:${String(spentSec % 60).padStart(2, '0')}`;

    const topics = Array.from(topicMap.values())
      .map((t) => ({ ...t, percent: Math.round((t.correct / t.total) * 100) }))
      .sort((a, b) => a.percent - b.percent || b.total - a.total);

    const weakTopics = topics.filter((t) => t.percent < 60).slice(0, 3).map((t) => t.topic);

    const record = {
      id: 'att_' + Date.now(),
      ts: Date.now(),
      date: new Date().toLocaleString('uz-UZ'),
      school: ex.school,
      grade: ex.grade,
      klass: ex.klass,
      subject: ex.subject,
      name: ex.teacher,
      correct,
      wrong,
      skipped,
      total,
      percent,
      timeText,
      switches: ex.switches,
      weakTopics,
      topics,
      details
    };

    state.lastResult = record;
    if (!ex.isRetryWrong) {
      state.results.unshift(record);
      saveResults();
      sendResultToSheet(record);
    }

    renderAll();
    renderResultView(record);
    switchView('result');
  }

  // Bloklangan öquvçini jadvalga (BLOKLANGANLAR) yozish — admin botda ruxsat beradi
  async function sendBlockToSheet(ex) {
    const url = CFG.rosterUrl;
    if (!url) return;
    try {
      await fetch(url, {
        method: 'POST',
        mode: 'no-cors',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tur: 'blok', klass: ex.klass, school: ex.school, subject: ex.subject, name: ex.teacher, switches: ex.switches || 4 })
      });
    } catch (_) {}
  }

  // Jadvaldagi oxirgi blok holati: 'Yopiq' | 'Ochiq' | '' (yözuv yöq yoki aloqa yöq)
  async function fetchBlockState(school, subject, name) {
    const url = CFG.sheets && CFG.sheets.submitScriptUrl;
    if (!url) return '';
    try {
      const q = '?tur=blokHolat&school=' + encodeURIComponent(school) + '&subject=' + encodeURIComponent(subject) + '&name=' + encodeURIComponent(name);
      const ctl = new AbortController();
      const t = setTimeout(() => ctl.abort(), 4000);
      const r = await fetch(url + q, { signal: ctl.signal });
      clearTimeout(t);
      const j = await r.json();
      return j && j.ok ? String(j.ruxsat || '') : '';
    } catch (_) { return ''; }
  }

  // Natija serverga yetib borguncha qurilmada navbatda turadi va qayta yuboriladi
  const PENDING = 'diag_pending_v1';
  const readPending = () => { try { return JSON.parse(localStorage.getItem(PENDING) || '[]'); } catch (_) { return []; } };
  const writePending = (list) => { try { localStorage.setItem(PENDING, JSON.stringify(list)); } catch (_) {} };
  let sending = false;

  function sendResultToSheet(record) {
    if (!CFG.rosterUrl) return;
    const { details, ...body } = record;
    body.topics = record.topics.map(({ topic, correct, total }) => ({ topic, correct, total }));
    body.weakTopics = record.weakTopics.join('; ');
    writePending([...readPending(), body]);
    flushPending();
  }

  async function flushPending() {
    if (sending || !CFG.rosterUrl) return;
    sending = true;
    try {
      for (const body of readPending()) {
        // Content-Type berilmaydi: oddiy söröv, javobini öqisa böladi
        const res = await fetch(CFG.rosterUrl, { method: 'POST', body: JSON.stringify(body), keepalive: true });
        const j = await res.json();
        writePending(readPending().filter((x) => x.id !== body.id));
        if (!j.ok) console.warn('Natija qabul qilinmadi', body.id);
        else DN.refresh();
      }
    } catch (_) {
      showToast('Natija hali yuborilmadi. Internet ulangaç, avtomatik yuboriladi.', '⏳');
    }
    sending = false;
  }

  // ---------- SESSION AUTO-SAVE ----------
  function saveSession() {
    if (!state.exam.active) return;
    try {
      localStorage.setItem(KEYS.session, JSON.stringify({
        teacher: state.exam.teacher,
        school: state.exam.school,
        grade: state.exam.grade,
        klass: state.exam.klass,
        subject: state.exam.subject,
        isRetryWrong: state.exam.isRetryWrong,
        list: state.exam.list,
        answers: state.exam.answers,
        flagged: Array.from(state.exam.flagged),
        index: state.exam.index,
        secondsLeft: state.exam.secondsLeft,
        startTime: state.exam.startTime,
        switches: state.exam.switches
      }));
    } catch (_) {}
  }

  function checkSavedSession() {
    try {
      const raw = localStorage.getItem(KEYS.session);
      if (!raw) return;
      const saved = JSON.parse(raw);
      if (!saved || !saved.list?.length) return;
      showModal('🔄', 'Tugallanmagan test topildi', `${saved.teacher} (${saved.subject}) uçun davom etayotgan diagnostika mavjud. Davom ettirasizmi?`, () => {
        state.exam = {
          ...saved,
          active: true,
          flagged: new Set(saved.flagged || []),
          awayStart: 0,
          timerId: null
        };
        $('examSubjectTitle').textContent = saved.subject;
        $('examTeacherMeta').textContent = `${saved.teacher} · ${saved.school}, ${saved.klass || saved.grade} sinf`;
        $('switchCount').textContent = String(saved.switches || 0);
        $('totalCount').textContent = String(saved.list.length);
        switchView('exam');
        renderQuestion();
        renderMap();
        startTimer();
      }, true);
    } catch (_) {}
  }

  // ---------- RESULT VIEW ----------
  function renderResultView(r) {
    $('resScore').textContent = `${r.correct}/${r.total}`;
    $('resPercent').textContent = `${String(r.percent).replace('.', ',')}%`;
    $('resSubjectBadge').textContent = r.subject;
    $('resTeacherTitle').textContent = `${r.name} · ${r.school}, ${r.klass || r.grade} sinf`;
    $('resCorrect').textContent = String(r.correct);
    $('resWrong').textContent = String(r.wrong);
    $('resSkipped').textContent = String(r.skipped);
    $('resTime').textContent = r.timeText;

    let verdict = '';
    if (r.percent >= 80) verdict = 'Yuqori daraja. Asosiy mavzular yaxşi özlaştiriilgan.';
    else if (r.percent >= 60) verdict = 'Qoniqarli daraja. Pastdagi sust mavzular böyiça qöşimça tayyorgarlik tavsiya etiladi.';
    else verdict = 'Diqqat talab etiladi. Quyidagi qizil belgilangan mavzular böyiça maqsadli darslar zarur.';
    $('resVerdict').textContent = verdict;

    state.reviewFilter = 'all';
    document.querySelectorAll('[data-review-filter]').forEach((b) => b.classList.toggle('active', b.dataset.reviewFilter === 'all'));
    renderReviewList();
  }

  function renderReviewList() {
    const r = state.lastResult;
    if (!r) return;
    const letters = ['A', 'B', 'C', 'D'];
    const items = r.details.filter((d) => {
      if (state.reviewFilter === 'wrong') return !d.isCorrect;
      if (state.reviewFilter === 'flagged') return d.isFlagged;
      return true;
    });
    if (!items.length) {
      $('reviewList').innerHTML = '<div class="empty-state">Tanlangan filtr böyiça savol yöq.</div>';
      return;
    }
    $('reviewList').innerHTML = items.map((d, i) => {
      const statusHtml = d.isSkipped
        ? '<span style="color:var(--warn);font-weight:700;">⚠️ Javob berilmagan</span>'
        : d.isCorrect
          ? '<span style="color:var(--ok);font-weight:700;">✅ Töğri</span>'
          : '<span style="color:var(--bad);font-weight:700;">❌ Xato</span>';
      const imgsHtml = Array.isArray(d.images) && d.images.length
        ? `<div class="q-images">${d.images.map((src) => `<img src="${esc(src)}" alt="Savol rasmi" class="q-image" loading="lazy">`).join('')}</div>`
        : '';
      return `
      <div class="review-item ${d.isCorrect ? 'is-correct' : 'is-wrong'}">
        <div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:6px;">
          <strong style="font-size:0.86rem;">${i + 1}. ${esc(d.question)}</strong>
          <span class="q-topic-pill">${esc(d.topic)}</span>
        </div>
        ${imgsHtml}
        <div style="font-size:0.82rem;color:var(--ink-2);display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;">
          <span>Sizning javobingiz: <b>${d.isSkipped ? 'Javob berilmagan' : letters[d.userAns] + ') ' + esc(d.options[d.userAns])}</b></span>
          <span>${statusHtml}</span>
        </div>
      </div>
    `;
    }).join('');
    renderMath($('reviewList'));
  }

  function classList(school) {
    return [...new Set(DN.roster().filter((r) => !school || r.school === school).map((r) => r.klass))].sort((a, b) => a.localeCompare(b, 'uz', { numeric: true }));
  }

  function fillSelect(el, first, items) {
    const v = el.value;
    el.innerHTML = `<option value="">${first}</option>` + items.map((x) => `<option>${esc(x)}</option>`).join('');
    el.value = items.includes(v) ? v : '';
  }

  // ---------- MONITORING ----------
  function renderMonitoring() {
    $('monContent').hidden = !DN.ready();
    if (!DN.ready()) return;
    const results = DN.results();
    fillSelect($('monClass'), 'Barça sinflar', classList($('monSchool').value));
    const klass = $('monClass').value;
    const q = ($('monSearch').value || '').toLowerCase().trim();
    const school = $('monSchool').value;
    const subject = $('monSubject').value;
    const status = $('monStatus').value;

    const filtered = results.filter((r) => {
      if (klass && r.klass !== klass) return false;
      if (q && !(r.name || '').toLowerCase().includes(q)) return false;
      if (school && r.school !== school) return false;
      if (subject && r.subject !== subject) return false;
      if (status === 'low' && r.percent >= 60) return false;
      if (status === 'good' && r.percent < 60) return false;
      return true;
    });

    $('monTotal').textContent = String(filtered.length);
    const avg = filtered.length ? (filtered.reduce((a, b) => a + b.percent, 0) / filtered.length).toFixed(1) : '0';
    $('monAvg').textContent = `${String(avg).replace('.', ',')}%`;
    $('monHigh').textContent = String(filtered.filter((r) => r.percent >= 60).length);
    $('monLow').textContent = String(filtered.filter((r) => r.percent < 60).length);

    if (!filtered.length) {
      $('monitoringBody').innerHTML = '<tr><td colspan="9" class="empty-state">Hozirça natijalar mavjud emas.</td></tr>';
      return;
    }

    // Öquvçilar kesimida ösiş dinamikasi (xronologik tartibda)
    const historyMap = new Map();
    results.forEach((r) => {
      const k = `${r.school}|${r.klass}|${r.subject}|${r.name}`;
      if (!historyMap.has(k)) historyMap.set(k, []);
      historyMap.get(k).push(r);
    });
    historyMap.forEach((arr) => arr.sort((a, b) => getResultTime(a) - getResultTime(b)));

    $('monitoringBody').innerHTML = filtered.map((r, idx) => {
      const cls = r.percent < 60 ? 'weak' : r.percent < 80 ? 'mid' : 'good';
      const hist = historyMap.get(`${r.school}|${r.klass}|${r.subject}|${r.name}`) || [];
      let dynHtml = '';
      if (hist.length >= 2) {
        const chain = hist.map((h) => `${String(h.percent).replace('.', ',')}%`).join(' → ');
        const diff = Math.round((hist[hist.length - 1].percent - hist[0].percent) * 10) / 10;
        const diffStr = diff > 0 ? `+${String(diff).replace('.', ',')}%` : `${String(diff).replace('.', ',')}%`;
        const diffColor = diff >= 0 ? 'var(--ok)' : 'var(--bad)';
        dynHtml = `<div style="font-size:0.71rem;color:var(--ink-2);margin-top:3px;white-space:nowrap;">${chain} <b style="color:${diffColor}">(${diffStr})</b></div>`;
      }
      return `
        <tr>
          <td>${idx + 1}</td>
          <td><button type="button" class="teacher-link" data-res-id="${esc(r.id)}">${esc(r.name)}</button></td>
          <td>${esc(r.school)}, ${esc(r.klass || r.grade)} sinf</td>
          <td>${esc(r.subject)}</td>
          <td>${r.correct}/${r.total}</td>
          <td><span class="status-tag ${cls}">${String(r.percent).replace('.', ',')}%</span>${dynHtml}</td>
          <td style="font-size:0.77rem;color:var(--muted);">${r.weakTopics?.length ? esc(r.weakTopics.join(', ')) : '—'}</td>
          <td>${esc(r.timeText || '—')}</td>
          <td style="font-size:0.76rem;color:var(--muted);white-space:nowrap;">${esc(r.date || '—')}</td>
        </tr>
      `;
    }).join('');

    $('monitoringBody').querySelectorAll('.teacher-link').forEach((btn) => {
      btn.addEventListener('click', () => openTeacherDetailModal(btn.dataset.resId));
    });
  }

  function openTeacherDetailModal(resId) {
    const results = DN.results();
    const target = results.find((r) => r.id === resId);
    if (!target) return;

    const allAttempts = results
      .filter((r) => r.name === target.name && r.school === target.school && r.klass === target.klass && r.subject === target.subject)
      .sort((a, b) => getResultTime(a) - getResultTime(b));

    let dynamicsBanner = '';
    if (allAttempts.length >= 2) {
      const chain = allAttempts.map((a, i) => `${i + 1}-urinış: <b>${String(a.percent).replace('.', ',')}%</b>`).join(' → ');
      const diff = Math.round((allAttempts[allAttempts.length - 1].percent - allAttempts[0].percent) * 10) / 10;
      const diffStr = diff > 0 ? `+${String(diff).replace('.', ',')}%` : `${String(diff).replace('.', ',')}%`;
      const diffCol = diff >= 0 ? 'var(--ok)' : 'var(--bad)';
      dynamicsBanner = `
        <div style="background:var(--surface-alt);border:1px solid var(--border);border-radius:10px;padding:10px 14px;margin-bottom:14px;font-size:0.84rem;">
          📈 <b>Ösiş dinamikasi:</b> ${chain}
          <span style="margin-left:8px;font-weight:800;color:${diffCol};">(${diffStr})</span>
        </div>
      `;
    }

    $('tdName').textContent = target.name;
    $('tdMeta').textContent = `${target.school} · ${target.klass} sinf · ${target.subject}`;

    const renderBody = (selected) => {
      const wrong = selected.wrong ?? Math.max(0, (selected.total || 40) - (selected.correct || 0) - (selected.skipped || 0));
      const skipped = selected.skipped ?? 0;
      const topics = (selected.topics && selected.topics.length)
        ? [...selected.topics].sort((a, b) => a.percent - b.percent || b.total - a.total)
        : [];

      const attemptsRows = allAttempts.map((a, i) => `
        <tr>
          <td>${i + 1}-urinış</td>
          <td>${esc(a.date || '—')}</td>
          <td><b>${a.correct} / ${a.total}</b></td>
          <td><b>${String(a.percent).replace('.', ',')}%</b></td>
          <td>${esc(a.timeText || '—')}</td>
          <td>${a.switches ?? 0}</td>
          <td>
            <button type="button" class="btn ${a.id === selected.id ? 'btn-primary' : 'btn-outline'} btn-sm" data-pick-attempt="${esc(a.id)}">
              ${a.id === selected.id ? '✓ Körsatilmoqda' : 'Körsatiş'}
            </button>
          </td>
        </tr>
      `).join('');

      const topicRows = topics.length
        ? topics.map((t) => {
            const cls = t.percent < 60 ? 'weak' : t.percent < 80 ? 'mid' : 'good';
            return `
              <tr>
                <td>${esc(t.topic)}</td>
                <td style="text-align:center;">${t.correct}</td>
                <td style="text-align:center;">${t.total}</td>
                <td style="text-align:center;"><span class="status-tag ${cls}">${t.percent}%</span></td>
              </tr>
            `;
          }).join('')
        : '<tr><td colspan="4" class="empty-state">Mavzular kesimidagi tafsilotlar bu urinış uçun yozilmagan.</td></tr>';

      $('tdBody').innerHTML = `
        ${dynamicsBanner}
        <h4 style="margin:0 0 8px;font-size:0.9rem;">📋 Urinişlar böyiça natijalar</h4>
        <div class="table-wrap" style="margin-bottom:14px;">
          <table class="data-table">
            <thead>
              <tr>
                <th>Uriniş</th>
                <th>Sana</th>
                <th>Ball</th>
                <th>Foiz</th>
                <th>Vaqt</th>
                <th>Çiqişlar</th>
                <th>Tahlil</th>
              </tr>
            </thead>
            <tbody>${attemptsRows}</tbody>
          </table>
        </div>

        <h4 style="margin:0 0 8px;font-size:0.9rem;">📊 Savollar böyiça svod-tahlil</h4>
        <div class="td-kpi-grid">
          <div class="td-kpi ok"><b>${selected.correct}</b><span>Töğri</span></div>
          <div class="td-kpi bad"><b>${wrong}</b><span>Notöğri</span></div>
          <div class="td-kpi"><b>${skipped}</b><span>Javobsiz</span></div>
          <div class="td-kpi info"><b>${selected.total}</b><span>Jami savol</span></div>
        </div>
        <div style="font-size:0.8rem;color:var(--muted);margin-bottom:14px;">
          ⏱ Savollarga sarflangan vaqt: <b>${esc(selected.timeText || '—')}</b>
        </div>

        <h4 style="margin:0 0 8px;font-size:0.9rem;">📌 Mavzular kesimida (Özlaştiriş):</h4>
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>Mavzu</th>
                <th style="text-align:center;">Töğri</th>
                <th style="text-align:center;">Jami</th>
                <th style="text-align:center;">Özlaştiriş</th>
              </tr>
            </thead>
            <tbody>${topicRows}</tbody>
          </table>
        </div>
      `;

      $('tdBody').querySelectorAll('[data-pick-attempt]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const next = allAttempts.find((x) => x.id === btn.dataset.pickAttempt);
          if (next) renderBody(next);
        });
      });
    };

    renderBody(target);
    $('teacherDetailModal').classList.add('open');
  }

  // ---------- DAVOMAT ----------
  function renderDavomat() {
    $('davContent').hidden = !DN.ready();
    if (!DN.ready()) return;
    const roster = DN.roster();
    const schools = getDefaultSchools();
    fillSelect($('davSchool'), 'Barça maktablar', schools);
    fillSelect($('davSubject'), 'Barça fanlar', CFG.subjects || []);
    const subject = $('davSubject').value;
    const done = new Set(DN.results().filter((r) => !subject || r.subject === subject).map((r) => `${r.school}|${r.klass}|${r.name}`));
    const rows = [];
    let total = 0, came = 0;
    schools.filter((s) => !$('davSchool').value || s === $('davSchool').value).forEach((school) => {
      classList(school).forEach((klass) => {
        const list = roster.filter((r) => r.school === school && r.klass === klass);
        const missed = list.filter((r) => !done.has(`${r.school}|${r.klass}|${r.name}`)).map((r) => r.name);
        const n = list.length - missed.length;
        const pc = list.length ? Math.round((n / list.length) * 100) : 0;
        total += list.length;
        came += n;
        rows.push({ school, klass, total: list.length, n, missed, pc });
      });
    });
    $('davTotal').textContent = String(total);
    $('davDone').textContent = String(came);
    $('davDebt').textContent = String(total - came);
    $('davPct').textContent = `${total ? Math.round((came / total) * 100) : 0}%`;
    const open = new Set([...$('davomatBody').querySelectorAll('details[open]')].map((d) => d.dataset.k));
    $('davomatBody').innerHTML = rows.map((r) => `
      <tr>
        <td>${esc(r.school)}</td>
        <td><b>${esc(r.klass)}</b></td>
        <td>${r.total}</td>
        <td style="color:var(--ok);font-weight:700;">${r.n || ''}</td>
        <td style="color:var(--bad);font-weight:700;">${r.missed.length || ''}</td>
        <td><span class="status-tag ${r.pc < 60 ? 'weak' : r.pc < 90 ? 'mid' : 'good'}">${r.pc}%</span></td>
        <td>${r.missed.length ? `<details data-k="${esc(r.school + r.klass)}" ${open.has(r.school + r.klass) ? 'open' : ''}><summary>Röyxat</summary>${r.missed.map(esc).join('<br>')}</details>` : '✅'}</td>
      </tr>`).join('');
  }

  // ---------- TOPICS MATRIX ----------
  function renderTopicsMatrix() {
    const subFilter = $('topicSubjectFilter').value;
    const agg = new Map();
    state.results.forEach((r) => {
      if (subFilter && r.subject !== subFilter) return;
      (r.topics || []).forEach((t) => {
        const key = `${r.subject}||${t.topic}`;
        if (!agg.has(key)) agg.set(key, { subject: r.subject, topic: t.topic, correct: 0, total: 0 });
        const a = agg.get(key);
        a.correct += t.correct;
        a.total += t.total;
      });
    });

    const rows = Array.from(agg.values())
      .map((a) => ({ ...a, percent: a.total ? Math.round((a.correct / a.total) * 100) : 0 }))
      .sort((a, b) => a.percent - b.percent || b.total - a.total);

    if (!rows.length) {
      $('topicsMatrixContainer').innerHTML = '<div class="empty-state">Hozirça mavzular kesimida natijalar yiğilmagan. Birinçi diagnostika topşirilgandan söng uşbu jadval avtomatik töldiriladi.</div>';
      return;
    }

    $('topicsMatrixContainer').innerHTML = `<div class="topic-list">${rows.map((t) => {
      const cls = t.percent < 60 ? 'weak' : t.percent < 80 ? 'mid' : 'good';
      const label = t.percent < 60 ? 'Sust' : t.percent < 80 ? 'Örta' : 'Yaxşi';
      return `
        <div class="topic-row">
          <div class="topic-name">
            ${esc(t.topic)}
            <div style="font-size:0.72rem;font-weight:500;color:var(--muted);">${esc(t.subject)}</div>
          </div>
          <div class="topic-bar-track"><div class="topic-bar-fill ${cls}" style="width:${t.percent}%"></div></div>
          <div class="topic-score">${t.correct}/${t.total} (${t.percent}%)</div>
          <span class="status-tag ${cls}">${label}</span>
        </div>
      `;
    }).join('')}</div>`;
  }

  // ---------- CSV EXPORT ----------
  function downloadCsv(filename, rows) {
    const csv = '\uFEFF' + rows.map((r) => r.map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  function exportCurrentResultCsv() {
    const r = state.lastResult;
    if (!r) return;
    const rows = [['Mavzu', 'Töğri', 'Jami', 'Foiz (%)']];
    r.topics.forEach((t) => rows.push([t.topic, t.correct, t.total, t.percent]));
    downloadCsv(`diagnostika_${r.subject}_${r.name}.csv`, rows);
  }

  function downloadJson(filename, data) {
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json;charset=utf-8;' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  function exportCurrentResultJson() {
    const r = state.lastResult;
    if (!r) return;
    downloadJson(`natija_${r.subject}_${r.name}.json`, {
      id: r.id,
      date: r.date,
      school: r.school,
      subject: r.subject,
      name: r.name,
      correct: r.correct,
      total: r.total,
      percent: r.percent,
      timeText: r.timeText,
      switches: r.switches,
      weakTopics: r.weakTopics,
      topics: r.topics,
      answers: (r.details || []).map((d) => ({
        id: d.id,
        topic: d.topic,
        userAns: d.userAns ?? null,
        correct: d.correct,
        isCorrect: d.isCorrect
      }))
    });
  }

  function exportMonitoringJson() {
    downloadJson('natijalar.json', state.results);
  }

  function exportMonitoringCsv() {
    const rows = [['F.I.Sh.', 'Maktab', 'Fan', 'Töğri', 'Jami', 'Foiz (%)', 'Eng sust mavzular', 'Vaqt', 'Sana']];
    state.results.forEach((r) => rows.push([r.name, r.school, r.subject, r.correct, r.total, r.percent, (r.weakTopics || []).join('; '), r.timeText, r.date]));
    downloadCsv('attestatsiya_monitoring.csv', rows);
  }

  // ---------- MODAL ----------
  function showModal(icon, title, body, onOk, showCancel = false, labels = {}) {
    $('modalIcon').textContent = icon;
    $('modalTitle').textContent = title;
    $('modalBody').innerHTML = body;
    $('modalCancelBtn').hidden = !showCancel;
    $('modalCancelBtn').textContent = labels.cancelText || 'Bekor qiliş';
    $('modalOkBtn').textContent = labels.okText || (showCancel ? 'Tasdiqlaş' : 'Tüşunarli');
    const ov = $('appModal');
    ov.classList.add('open');

    const close = () => ov.classList.remove('open');
    $('modalCancelBtn').onclick = close;
    $('modalOkBtn').onclick = () => {
      close();
      if (typeof onOk === 'function') onOk();
    };
  }

  // ---------- HELPERS ----------
  function getResultTime(r) {
    if (!r) return 0;
    if (typeof r.ts === 'number' && r.ts > 0) return r.ts;
    const idMatch = String(r.id || '').match(/att_(\d+)/);
    if (idMatch) return Number(idMatch[1]);
    const parsed = Date.parse(String(r.date || '').replace(' ', 'T'));
    return Number.isFinite(parsed) ? parsed : 0;
  }

  function getWeekKey(input) {
    let d;
    if (input instanceof Date) {
      d = new Date(input.getTime());
    } else if (input && typeof input === 'object') {
      const ms = getResultTime(input);
      d = ms ? new Date(ms) : null;
    }
    if (!d || isNaN(d.getTime())) return '';
    const day = (d.getDay() + 6) % 7;
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() - day);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  function renderMath(el) {
    if (!el || typeof window.renderMathInElement !== 'function') return;
    try {
      window.renderMathInElement(el, {
        delimiters: [
          { left: '$$', right: '$$', display: true },
          { left: '$', right: '$', display: false }
        ],
        throwOnError: false
      });
    } catch (_) {}
  }

  function esc(str) {
    return String(str ?? '').replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
  }
  function formatNum(n) {
    return String(n || 0).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  }
})();
