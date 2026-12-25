(() => {
  'use strict';

  const CFG = window.ATTEST_CONFIG || {};
  const KEYS = {
    visits: 'diag_visits_v1',
    theme: 'diag_theme_v1',
    session: 'diag_active_session_v1',
    results: 'diag_results_v1'
  };

  const state = {
    questions: [],
    results: [],
    remote: { status: '', notice: '' }, // '' — server hali javob bermagan
    exam: {
      active: false,
      teacher: '',
      school: '',
      subject: '',
      list: [],
      answers: {},
      flagged: new Set(),
      index: 0,
      endAt: 0,
      switches: 0,
      awayStart: 0,
      timerId: null
    },
    lastResult: null,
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
    // Umumiy maʼlumot faqat Monitoring yoki Davomat oçiq turganda söraladi
    DN.watch(() => !$('view-monitoring').hidden || !$('view-davomat').hidden);
    flushPending();
    setInterval(flushPending, 30000);
    bindUI();
    await loadLocalData();
    loadResults();
    populateGate();
    renderAll();
    checkSavedSession();
    const hash = location.hash.slice(1);
    if (!state.exam.active && (hash === 'monitoring' || hash === 'davomat')) switchView(hash);
    await syncHolat();
    setInterval(() => { if (!state.remote.status && !document.hidden) syncHolat(); }, 20000);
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
      const res = await fetch('data/questions.json?t=' + Date.now());
      if (res.ok) state.questions = await res.json();
    } catch (e) {
      console.error('Maʼlumotlarni yuklaşda xatolik:', e);
    }
  }

  function loadResults() {
    try {
      const raw = JSON.parse(localStorage.getItem(KEYS.results) || '[]');
      if (Array.isArray(raw)) state.results = raw;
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

    $('btnLoadRoster')?.addEventListener('click', () => { rosterKey = ''; loadRoster(); });
    $('gatePin')?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && $('gateTeacher')?.disabled) {
        e.preventDefault();
        rosterKey = '';
        loadRoster();
      }
    });
    $('gateSchool').addEventListener('change', fillClasses);
    $('gateGrade').addEventListener('change', () => {
      fillGateSubjects();
      rosterKey = '';
      loadRoster();
    });
    $('entryForm').addEventListener('submit', onEntrySubmit);
    $('btnResend').addEventListener('click', resendRejected);

    $('btnPrevQ').addEventListener('click', () => goQuestion(state.exam.index - 1));
    $('btnNextQ').addEventListener('click', () => goQuestion(state.exam.index + 1));
    $('btnFlagQ').addEventListener('click', toggleFlag);
    $('btnFinishExam').addEventListener('click', confirmFinishExam);
    $('btnQuitExam').addEventListener('click', confirmQuitExam);

    $('btnGoMonitoring').addEventListener('click', () => switchView('monitoring'));
    $('btnBackHome').addEventListener('click', () => switchView('home'));

    ['monStage', 'davStage'].forEach((id) => $(id).addEventListener('change', () => { $(id).dataset.picked = '1'; }));
    ['monStage', 'monSchool', 'monClass', 'monSubject', 'monStatus'].forEach((id) => $(id).addEventListener('change', renderMonitoring));
    ['davStage', 'davSchool', 'davSubject'].forEach((id) => $(id).addEventListener('change', renderDavomat));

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

    // Köçirişdan himoya
    setupAntiCheatListeners();

    $('btnBlockedHome')?.addEventListener('click', () => switchView('home'));
    $('btnUnlockTeacher')?.addEventListener('click', unlockBlockedTeacher);
    $('btnCloseTeacherModal')?.addEventListener('click', () => $('teacherDetailModal')?.classList.remove('open'));
    $('teacherDetailModal')?.addEventListener('click', (e) => {
      if (e.target.id === 'teacherDetailModal') e.currentTarget.classList.remove('open');
    });
  }

  async function unlockBlockedTeacher() {
    const pin = ($('unlockMasterPin')?.value || '').trim();
    if (!pin) return showToast('Masʼul xodim kodini kiriting!', '🚫');
    const ex = state.exam;
    if (!CFG.rosterUrl) return showToast('Server ulanmagan!', '🚫');
    const btn = $('btnUnlockTeacher');
    if (btn) btn.disabled = true;
    try {
      const j = await api({ tur: 'ochish', school: ex.school, klass: ex.klass || ex.grade, subject: ex.subject, name: ex.teacher, pin });
      if (!j.ok) return showToast(j.error || 'Kod notöğri!', '🚫');
      if ($('unlockMasterPin')) $('unlockMasterPin').value = '';
      showToast('Blokdan muvaffaqiyatli çiqarildi!', '🔓');
      switchView('home');
    } catch (_) {
      showToast('Server bilan aloqa yöq!', '🚫');
    } finally {
      if (btn) btn.disabled = false;
    }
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
            <button type="button" class="btn btn-primary" id="btnResumeFocus">TESTGA QAYTIŞ →</button>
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
    navbatga({ tur: 'blok', id: 'blok_' + Date.now(), token: ex.token, switches: ex.switches || 4 });

    if ($('blockedReasonText')) {
      $('blockedReasonText').textContent = `${ex.teacher} (${ex.school}) — test maydonidan 4 marta çiqilgani sababli uriniş 0 ball bilan bloklandi.${CFG.rosterUrl ? ' Qayta ruxsatni masʼul xodim beradi.' : ''}`;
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
        showModal('⚠️', 'OGOHLANTIRIŞ (1/3)!', `Test maydonidan çiqib, boşqa ilova, oyna yoki yon panelga (AI va h.k.) ötdingiz (<b>${awaySec} soniya</b>).<br><b style="color:var(--bad);">4-marta takrorlansa, testingiz avtomatik BLOKLANADI!</b>`);
      } else if (c === 2) {
        showModal('⚠️', 'OGOHLANTIRIŞ (2/3)!', `Siz yana test maydonidan çiqdingiz (${awaySec} soniya).<br>Diqqatingizni testda saqlang! Yana 2 ta çiqiş qoldi.`);
      } else if (c === 3) {
        showModal('🚨', 'OXIRGI OGOHLANTIRIŞ (3/3)!', `<b style="color:var(--bad);">OGOH BÖLING! Yana 1 marta çiqsangiz (4-marta), test şu zahotiyoq BLOKLANADI va 0 BALL bilan bekor qilinadi!</b>`);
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
        showToast('Klaviatura orqali köçiriş çeklangan!', '🚫');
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
    if (name === 'monitoring') { renderMonitoring(); DN.refresh(); }
    if (name === 'davomat') { renderDavomat(); DN.refresh(); }
    if (location.hash.slice(1) !== name) history.replaceState(null, '', name === 'home' ? location.pathname : name === 'monitoring' || name === 'davomat' ? '#' + name : location.pathname);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  // ---------- RENDER HOME ----------
  function renderAll() {
    const st = String(state.remote.status).toLowerCase(), isOpen = st !== 'yopiq';
    $('statusPill').classList.toggle('closed', !isOpen);
    $('statusPill').classList.toggle('checking', !st);
    $('statusText').textContent = !st ? 'TEKŞIRILMOQDA' : isOpen ? 'OÇIQ' : 'YOPIQ';
    showGateAlert(isOpen ? '' : 'Test tizimi hozirda yopiq.');
    $('systemNoticeText').textContent = state.remote.notice || '';
    $('systemNoticeBox').hidden = !state.remote.notice;

    const fanlar = new Set(), sinflar = new Set();
    bankFanlari().forEach((list, grade) => { sinflar.add(grade); list.forEach((s) => fanlar.add(s)); });
    $('kpiSubjects').textContent = String(fanlar.size);
    $('kpiQuestions').textContent = formatNum(state.questions.length);
    $('kpiTeachers').textContent = String(sinflar.size);
    renderRejected();
  }

  // Sinf -> fanlar röyxati: bitta test uçun yetarli savoli bor fanlargina çiqadi
  let bankCache = null;
  function bankFanlari() {
    if (bankCache && bankCache.n === state.questions.length) return bankCache.m;
    const soni = new Map(), m = new Map();
    state.questions.forEach((q) => { const k = q.grade + '|' + q.subject; soni.set(k, (soni.get(k) || 0) + 1); });
    const tartib = [...new Set([...(CFG.subjects || []), ...state.questions.map((q) => q.subject)])];
    [...new Set(state.questions.map((q) => q.grade))].forEach((g) => m.set(g, tartib.filter((s) => (soni.get(g + '|' + s) || 0) >= (CFG.questionsPerTest || 20))));
    bankCache = { n: state.questions.length, m };
    return m;
  }

  function fillGateSubjects() {
    const prev = $('gateSubject').value, list = bankFanlari().get(parseInt($('gateGrade').value, 10)) || [];
    $('gateSubject').innerHTML = '<option value="">Fanni tanlang...</option>' + list.map((s) => `<option value="${esc(s)}">${esc(s)}</option>`).join('');
    if (list.includes(prev)) $('gateSubject').value = prev;
  }

  function populateGate() {
    $('gateSchool').innerHTML = '<option value="">Maktabni tanlang...</option>' +
      CFG.schools.map((s) => `<option value="${esc(s)}">${esc(s)}</option>`).join('');
    $('gateTeacher').innerHTML = '<option value="">Avval maktab, sinf va PIN kiriting</option>';
    $('gateHintNote').textContent = 'Har bir sinfning öz PIN-kodi bor. Uni öqituvçidan oling.';
  }

  // Sörovlar POST bilan: PIN manzil qatoriga tuşmaydi. q — qurilma belgisi (notöğri urinişlarni sanaş uçun)
  function deviceId() {
    try {
      let v = localStorage.getItem('diag_q_v1');
      if (!v) { v = Date.now().toString(36) + Math.random().toString(36).slice(2, 12); localStorage.setItem('diag_q_v1', v); }
      return v;
    } catch (_) { return 'xotirasiz'; }
  }
  async function api(params) {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 30000);
    try {
      const res = await fetch(CFG.rosterUrl, { method: 'POST', body: JSON.stringify({ ...params, q: deviceId() }), signal: ctl.signal });
      return await res.json();
    } finally {
      clearTimeout(t);
    }
  }

  async function syncHolat() {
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
    fillGateSubjects();
    rosterKey = '';
    loadRoster();
  }

  async function loadRoster() {
    const school = $('gateSchool').value, klass = $('gateGrade').value;
    const pin = ($('gatePin')?.value || '').trim();
    const sel = $('gateTeacher');
    const hint = (t) => { sel.innerHTML = `<option value="">${esc(t)}</option>`; sel.disabled = true; };
    if (!school || !klass) { rosterKey = ''; return hint('Avval maktab va sinfni tanlang'); }
    if (!pin) { rosterKey = ''; return hint('PIN-kodni kiritib «Röyxatni oçiş» ni bosing'); }
    const key = `${school}|${klass}|${pin}`;
    if (key === rosterKey) return;
    rosterKey = key;
    showGateAlert('');
    hint('Röyxat yuklanmoqda...');
    try {
      const data = await api({ tur: 'royxat', school, klass, pin });
      if (key !== rosterKey) return;
      if (!data.ok) {
        rosterKey = '';
        showGateAlert(data.error || 'PIN-kod notöğri');
        return hint('Avval töğri PIN-kodni kiriting');
      }
      sel.disabled = false;
      sel.innerHTML = '<option value="">Ism-familiyangizni tanlang...</option>' +
        data.names.map((n) => `<option value="${esc(n)}">${esc(n)}</option>`).join('');
    } catch (e) {
      if (key !== rosterKey) return;
      rosterKey = '';
      hint('Röyxat yuklanmadi, internetni tekşiring');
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
    const teacher = $('gateTeacher').value.trim();
    const pin = $('gatePin').value.trim();

    if (!school) return showGateAlert('Iltimos, maktabni tanlang.');
    if (!grade) return showGateAlert('Sinfni tanlang.');
    if (!pin) return showGateAlert('Iltimos, PIN-kodni kiriting.');
    if (!teacher) return showGateAlert('Iltimos, F.I.Ş. ni tanlang.');
    if (!subject) return showGateAlert('Iltimos, fanni tanlang.');

    // Holat, PIN, blok va haftalik qoidani server tekşiradi, savollarni server tanlaydi va test kodi (token) beradi
    let j;
    $('btnStartDiagnostic').disabled = true;
    try { j = await api({ tur: 'kirish', school, klass, subject, name: teacher, pin }); }
    catch (_) { return showGateAlert('Server bilan aloqa yöq. Internetni tekşirib, qayta urining.'); }
    finally { $('btnStartDiagnostic').disabled = false; }
    if (!j.ok) return showGateAlert(j.error);
    if (!j.token || !Array.isArray(j.ids)) return showGateAlert('Server hali yangilanmagan. Masʼul xodimga murojaat qiling.');

    // Öşa test qayta oçilsa, qurilmada saqlangan javoblar bilan davom etadi
    const saved = readSession();
    if (saved && saved.token === j.token) return resumeExam({ ...saved, endAt: Date.now() + j.qoldi * 1000 });

    const byId = new Map(state.questions.map((q) => [q.id, q]));
    const selected = j.ids.map((id) => byId.get(id)).filter(Boolean).map(shuffleQuestionOptions);
    if (selected.length < j.ids.length) return showGateAlert('Savollar yuklanmadi. Sahifani yangilab, qayta urining.');
    startExam({ teacher, school, grade, klass, subject, list: selected, token: j.token, qoldi: j.qoldi });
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
    const order = shuffleArray(opts.map((_, idx) => idx));
    return { ...q, options: order.map((k) => opts[k]), orig: order };
  }

  function startExam({ teacher, school, grade, klass, subject, list, token, qoldi }) {
    resumeExam({ teacher, school, grade, klass, subject, token, list, answers: {}, flagged: [], index: 0, switches: 0, endAt: Date.now() + (qoldi || list.length * 120) * 1000 });
  }

  function resumeExam(saved) {
    clearInterval(state.exam.timerId);
    state.exam = { ...saved, active: true, flagged: new Set(saved.flagged || []), awayStart: 0, timerId: null };
    $('examSubjectTitle').textContent = saved.subject;
    $('examTeacherMeta').textContent = `${saved.teacher} · ${saved.school}, ${saved.klass || saved.grade} sinf`;
    $('switchCount').textContent = String(saved.switches || 0);
    $('totalCount').textContent = String(saved.list.length);
    switchView('exam');
    renderQuestion();
    startTimer();
    saveSession();
  }

  // Vaqt soat böyiça sanaladi: sahifa yopilsa ham, telefon uxlasa ham töxtamaydi
  const secondsLeft = () => Math.max(0, Math.round((state.exam.endAt - Date.now()) / 1000));

  function startTimer() {
    updateTimerDisplay();
    state.exam.timerId = setInterval(() => {
      updateTimerDisplay();
      if (secondsLeft() <= 0) {
        clearInterval(state.exam.timerId);
        finishExam();
      }
    }, 1000);
  }

  function updateTimerDisplay() {
    const s = secondsLeft();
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
    const s = secondsLeft();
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
    showModal('⚠️', 'Testdan çiqiş', 'Test hali yakunlanmadi. Vaqt töxtamaydi. Qaytib kirsangiz, öşa savollar va javoblaringiz bilan davom etasiz.', () => {
      saveSession();
      clearInterval(state.exam.timerId);
      state.exam.active = false;
      if (typeof afterFn === 'function') afterFn();
      else switchView('home');
    }, true);
  }

  function finishExam() {
    clearInterval(state.exam.timerId);
    const ex = state.exam;
    ex.active = false;
    localStorage.removeItem(KEYS.session);

    // Javoblar asl variant tartibida (0=A ... 3=D) serverga yuboriladi; ballni server hisoblaydi
    const answers = {};
    let skipped = 0;
    ex.list.forEach((q, i) => {
      const a = ex.answers[i];
      if (a === undefined) { skipped++; answers[q.id] = null; }
      else answers[q.id] = Array.isArray(q.orig) ? q.orig[a] : a;
    });
    const total = ex.list.length;
    const spentSec = Math.max(1, 2400 - Math.max(0, Math.round((ex.endAt - Date.now()) / 1000)));
    const timeText = `${String(Math.floor(spentSec / 60)).padStart(2, '0')}:${String(spentSec % 60).padStart(2, '0')}`;

    const record = {
      id: 'att_' + Date.now(),
      ts: Date.now(),
      date: new Date().toLocaleString('uz-UZ'),
      school: ex.school,
      grade: ex.grade,
      klass: ex.klass,
      subject: ex.subject,
      name: ex.teacher,
      pending: true,
      skipped,
      total,
      timeText,
      switches: ex.switches,
      weakTopics: [],
      topics: []
    };

    state.lastResult = record;
    state.results.unshift(record);
    saveResults();
    navbatga({ tur: 'natija', token: ex.token, id: record.id, answers, switches: ex.switches });

    renderAll();
    renderResultView(record);
    switchView('result');
  }

  // Server hisoblagan ball natijaga yoziladi
  function applyServerScore(id, j) {
    const r = state.results.find((x) => x.id === id);
    if (!r) return;
    delete r.pending;
    delete r.error;
    if (j.ok) {
      Object.assign(r, {
        correct: j.correct, wrong: j.wrong, skipped: j.skipped, total: j.total, percent: j.percent,
        topics: (j.topics || []).map((t) => ({ ...t, percent: t.total ? Math.round((t.correct / t.total) * 100) : 0 }))
          .sort((a, b) => a.percent - b.percent || b.total - a.total),
        weakTopics: j.weakTopics || []
      });
    } else {
      r.error = j.error || 'Natija qabul qilinmadi';
    }
    saveResults();
    if (state.lastResult && state.lastResult.id === id && !$('view-result').hidden) renderResultView(r);
  }

  // Natija serverga yetib borguncha qurilmada navbatda turadi va qayta yuboriladi.
  // Server butunlay rad etsa (rad: yoq, blok, muddat, takror), javoblar öçirilmaydi: alohida röyxatda qoladi.
  const PENDING = 'diag_pending_v1', REJECTED = 'diag_rad_v1';
  const readList = (k) => { try { return JSON.parse(localStorage.getItem(k) || '[]'); } catch (_) { return []; } };
  const writeList = (k, list) => { try { localStorage.setItem(k, JSON.stringify(list)); } catch (_) {} };
  let sending = false;

  function navbatga(body) {
    writeList(PENDING, [...readList(PENDING), body]);
    flushPending();
  }

  async function flushPending() {
    if (sending || !CFG.rosterUrl) return;
    sending = true;
    let qoldi = false;
    for (const body of readList(PENDING)) {
      let j;
      try { j = await api(body); } catch (_) { j = null; }
      if (!j || (!j.ok && !j.rad)) { qoldi = true; continue; } // aloqa yöq yoki server band: navbatda qoladi
      if (j.rad && body.tur === 'natija') writeList(REJECTED, [...readList(REJECTED).filter((x) => x.id !== body.id), { ...body, sabab: j.error }]);
      writeList(PENDING, readList(PENDING).filter((x) => x.id !== body.id));
      if (body.tur === 'natija') applyServerScore(body.id, j);
    }
    if (qoldi) showToast('Natija hali yuborilmadi. Avtomatik qayta yuboriladi, sahifani yopmang.', '⏳');
    sending = false;
    renderRejected();
  }

  function renderRejected() {
    const list = readList(REJECTED);
    $('rejectedBox').hidden = !list.length;
    if (list.length) $('rejectedText').textContent = `Server qabul qilmagan ${list.length} ta test javoblari şu qurilmada saqlanib turibdi (${list[list.length - 1].sabab}). Masʼul xodim ruxsat bersa, qayta yuboring.`;
  }

  function resendRejected() {
    const list = readList(REJECTED);
    writeList(REJECTED, []);
    writeList(PENDING, [...readList(PENDING), ...list.map(({ sabab, ...b }) => b)]);
    flushPending();
  }

  // ---------- SESSION AUTO-SAVE ----------
  function saveSession() {
    if (!state.exam.active) return;
    const { teacher, school, grade, klass, subject, token, list, answers, flagged, index, endAt, switches } = state.exam;
    try {
      localStorage.setItem(KEYS.session, JSON.stringify({ teacher, school, grade, klass, subject, token, list, answers, flagged: [...flagged], index, endAt, switches }));
    } catch (_) {}
  }

  function readSession() {
    try {
      const s = JSON.parse(localStorage.getItem(KEYS.session) || 'null');
      return s && s.list?.length && s.token && s.endAt ? s : null;
    } catch (_) { return null; }
  }

  function checkSavedSession() {
    const saved = readSession();
    if (!saved) return;
    if (saved.endAt <= Date.now()) return resumeExam(saved); // vaqt tugagan: javoblar darhol yuboriladi
    showModal('🔄', 'Tugallanmagan test topildi', `${esc(saved.teacher)} (${esc(saved.subject)}) uçun davom etayotgan diagnostika mavjud. Davom ettirasizmi?`, () => resumeExam(saved), true);
  }

  // ---------- RESULT VIEW ----------
  function renderResultView(r) {
    const ready = typeof r.correct === 'number';
    $('resScore').textContent = ready ? `${r.correct}/${r.total}` : `…/${r.total}`;
    $('resPercent').textContent = ready ? `${String(r.percent).replace('.', ',')}%` : '';
    $('resSubjectBadge').textContent = r.subject;
    $('resTeacherTitle').textContent = `${r.name} · ${r.school}, ${r.klass || r.grade} sinf`;
    $('resCorrect').textContent = ready ? String(r.correct) : '…';
    $('resWrong').textContent = ready ? String(r.wrong) : '…';
    $('resSkipped').textContent = String(r.skipped ?? 0);
    $('resTime').textContent = r.timeText;

    let verdict = '';
    if (r.error) verdict = `Natija qabul qilinmadi: ${r.error}. Javoblaringiz şu qurilmada saqlandi.`;
    else if (!ready) verdict = navigator.onLine === false
      ? 'Javoblaringiz saqlandi. Internet ulangaç serverga yuboriladi va ball hisoblanadi.'
      : 'Javoblaringiz serverga yuborildi, ball hisoblanmoqda…';
    else verdict = {
      l4: 'Namunali natija. Asosiy mavzular yaxşi özlaştirilgan.',
      l3: 'Yaxşi natija. Pastdagi sust mavzularni takrorlaş tavsiya etiladi.',
      l2: 'Örtaça natija. Pastdagi sust mavzular böyiça qöşimça tayyorgarlik tavsiya etiladi.',
      l1: 'Qöllab-quvvatlaş kerak. Quyidagi qizil belgilangan mavzular böyiça maqsadli darslar zarur.'
    }[DN.level(r.percent).cls];
    $('resVerdict').textContent = verdict;
    renderReviewList();
  }

  // Savollar va töğri javoblar körsatilmaydi (kalitlar maxfiy): faqat mavzular böyiça natija
  function renderReviewList() {
    const r = state.lastResult;
    if (!r) return;
    if (!r.topics || !r.topics.length) {
      $('reviewList').innerHTML = `<div class="empty-state">${typeof r.correct === 'number' ? 'Mavzular böyiça maʼlumot yöq.' : 'Ball hisoblangaç, mavzular böyiça natija şu yerda çiqadi.'}</div>`;
      return;
    }
    $('reviewList').innerHTML = r.topics.map((t) => {
      const pc = t.total ? Math.round((t.correct / t.total) * 100) : 0;
      return `
      <div class="review-item ${pc >= DN.chegara[2] ? 'is-correct' : 'is-wrong'}">
        <div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;">
          <strong style="font-size:0.86rem;">${esc(t.topic)}</strong>
          <span style="font-weight:700;color:${pc >= DN.chegara[2] ? 'var(--ok)' : 'var(--bad)'};">${t.correct}/${t.total} · ${pc}%</span>
        </div>
      </div>`;
    }).join('');
  }

  function classList(school) {
    return [...new Set(DN.roster().filter((r) => !school || r.school === school).map((r) => r.klass))].sort((a, b) => a.localeCompare(b, 'uz', { numeric: true }));
  }

  function fillSelect(el, first, items) {
    const v = el.value;
    el.innerHTML = `<option value="">${esc(first)}</option>` + items.map((x) => `<option>${esc(x)}</option>`).join('');
    el.value = items.includes(v) ? v : '';
  }

  // Yakuniy natija bor bölsa, yakuniy bosqiç; aks holda boşlanğiç
  function pickStage(el, results) {
    if (!el.dataset.picked) el.value = results.some((r) => DN.stage(r.ts) === 'yakuniy') ? 'yakuniy' : 'boshlangich';
    return el.value;
  }

  // ---------- MONITORING ----------
  function renderMonitoring() {
    $('monContent').hidden = !DN.ready();
    if (!DN.ready()) return;
    const results = DN.results();
    const stage = pickStage($('monStage'), results), past = DN.chegara[2];
    fillSelect($('monSchool'), 'Barça maktablar', CFG.schools);
    fillSelect($('monSubject'), 'Barça fanlar', CFG.subjects);
    $('lblHigh').textContent = `${past}% va yuqori`;
    $('lblLow').textContent = `${past}% dan past`;
    $('monStatus').options[1].textContent = `${past}% dan past (diqqat talab)`;
    $('monStatus').options[2].textContent = `${past}% va yuqori`;
    fillSelect($('monClass'), 'Barça sinflar', classList($('monSchool').value));
    const klass = $('monClass').value;
    const school = $('monSchool').value;
    const subject = $('monSubject').value;
    const status = $('monStatus').value;

    // Bir öquvçi bir fandan bir neça marta topşirgan bölsa, eng past natija olinadi
    const filtered = DN.lowest(results.filter((r) => DN.stage(r.ts) === stage)).filter((r) => {
      if (klass && r.klass !== klass) return false;
      if (school && r.school !== school) return false;
      if (subject && r.subject !== subject) return false;
      if (status === 'low' && r.percent >= past) return false;
      if (status === 'good' && r.percent < past) return false;
      return true;
    });

    $('monTotal').textContent = String(filtered.length);
    const avg = filtered.length ? (filtered.reduce((a, b) => a + b.percent, 0) / filtered.length).toFixed(1) : '0';
    $('monAvg').textContent = `${String(avg).replace('.', ',')}%`;
    $('monHigh').textContent = String(filtered.filter((r) => r.percent >= past).length);
    $('monLow').textContent = String(filtered.filter((r) => r.percent < past).length);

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
      const cls = DN.level(r.percent).tag;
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
          <td><button type="button" class="teacher-link" data-res-id="${esc(r.id)}">📊 Körsatiş</button></td>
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
      const chain = allAttempts.map((a, i) => `${i + 1}-uriniş: <b>${String(a.percent).replace('.', ',')}%</b>`).join(' → ');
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

    $('tdName').textContent = 'Test tahlili';
    $('tdMeta').textContent = `${target.school} · ${target.klass} sinf · ${target.subject}`;

    const renderBody = (selected) => {
      const wrong = selected.wrong ?? Math.max(0, (selected.total || 40) - (selected.correct || 0) - (selected.skipped || 0));
      const skipped = selected.skipped ?? 0;
      const topics = (selected.topics && selected.topics.length)
        ? [...selected.topics].sort((a, b) => a.percent - b.percent || b.total - a.total)
        : [];

      const attemptsRows = allAttempts.map((a, i) => `
        <tr>
          <td>${i + 1}-uriniş</td>
          <td>${esc(a.date || '—')}</td>
          <td><b>${a.correct} / ${a.total}</b></td>
          <td><b>${String(a.percent).replace('.', ',')}%</b></td>
          <td>${esc(a.timeText || '—')}</td>
          <td>
            <button type="button" class="btn ${a.id === selected.id ? 'btn-primary' : 'btn-outline'} btn-sm" data-pick-attempt="${esc(a.id)}">
              ${a.id === selected.id ? '✓ Körsatilmoqda' : 'Körsatiş'}
            </button>
          </td>
        </tr>
      `).join('');

      const topicRows = topics.length
        ? topics.map((t) => {
            const cls = DN.level(t.percent).tag;
            return `
              <tr>
                <td>${esc(t.topic)}</td>
                <td style="text-align:center;">${t.correct}</td>
                <td style="text-align:center;">${t.total}</td>
                <td style="text-align:center;"><span class="status-tag ${cls}">${t.percent}%</span></td>
              </tr>
            `;
          }).join('')
        : '<tr><td colspan="4" class="empty-state">Mavzular kesimidagi tafsilotlar bu uriniş uçun yozilmagan.</td></tr>';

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
    const roster = DN.roster(), results = DN.results(), stage = pickStage($('davStage'), results);
    fillSelect($('davSchool'), 'Barça maktablar', CFG.schools);
    fillSelect($('davSubject'), 'Barça fanlar', CFG.subjects);
    const subject = $('davSubject').value;
    // öquvçi -> şu bosqiçda topşirgan fanlari
    const done = new Map();
    results.forEach((r) => {
      if (DN.stage(r.ts) !== stage || (subject && r.subject !== subject)) return;
      const k = `${r.school}|${r.klass}|${r.name}`;
      if (!done.has(k)) done.set(k, new Set());
      done.get(k).add(r.subject);
    });
    const rows = [], j = { total: 0, came: 0, full: 0, tests: 0, plan: 0 };
    CFG.schools.filter((s) => !$('davSchool').value || s === $('davSchool').value).forEach((school) => {
      classList(school).forEach((klass) => {
        const fanlar = (bankFanlari().get(parseInt(klass, 10)) || []).filter((f) => !subject || f === subject);
        if (!fanlar.length) return; // bu sinfda bu fandan test yöq
        const list = roster.filter((r) => r.school === school && r.klass === klass);
        const soni = list.map((r) => { const d = done.get(`${r.school}|${r.klass}|${r.name}`); return d ? fanlar.filter((f) => d.has(f)).length : 0; });
        const x = { school, klass, total: list.length, came: soni.filter(Boolean).length, full: soni.filter((n) => n === fanlar.length).length,
          tests: soni.reduce((a, b) => a + b, 0), plan: list.length * fanlar.length, fan: fanlar.length };
        x.taqsimot = fanlar.map((_, i) => [i + 1, soni.filter((n) => n === i + 1).length]).filter(([, n]) => n).map(([i, n]) => `${i} fan: ${n} nafar`).join(', ');
        Object.keys(j).forEach((k) => { j[k] += x[k]; });
        rows.push(x);
      });
    });
    const foiz = (x) => (x.plan ? Math.round((x.tests / x.plan) * 100) : 0);
    $('davTotal').textContent = String(j.total);
    $('davDone').textContent = String(j.came);
    $('davDebt').textContent = String(j.total - j.came);
    $('davFull').textContent = String(j.full);
    $('davPct').textContent = `${foiz(j)}%`;
    $('davomatBody').innerHTML = rows.map((r) => {
      const pc = foiz(r);
      return `
      <tr>
        <td>${esc(r.school)}</td>
        <td><b>${esc(r.klass)}</b></td>
        <td>${r.total}</td>
        <td style="color:var(--ok);font-weight:700;">${r.came || ''}</td>
        <td style="color:var(--bad);font-weight:700;">${r.total - r.came || ''}</td>
        <td>${r.taqsimot || '—'} <small style="color:var(--muted);">(jami ${r.fan} fan)</small></td>
        <td>${r.tests}/${r.plan}</td>
        <td><span class="status-tag ${pc < 60 ? 'weak' : pc < 90 ? 'mid' : 'good'}">${pc}%</span></td>
      </tr>`;
    }).join('') || '<tr><td colspan="8" class="empty-state">Bu tanlov böyiça sinf yöq.</td></tr>';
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
