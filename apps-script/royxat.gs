// diagnostika-royxat-api: holat, sinf PINʼlari, röyxat, bloklar, boşlangan testlar va natijalar şu jadvalda.
// Töğri javoblar alohida kalitlar.gs faylida (repoga qöyilmaydi).
// Birinçi marta va yangilangandan keyin: ornatish() ni qölda işga tuşiring.
var PAPKA_ID = '1ifpd8c6zwJXToOK0k4u8yegyAgei7-mx'; // Drive: diagnostika.umamatov.uz
var SAVOL_SONI = 20;  // bitta testdagi savollar soni
var DAQIQA = 40;      // test vaqti
var MUDDAT = 45;      // şu daqiqadan keyin javob qabul qilinmaydi
var PIN_UZUNLIGI = 6;
var SUST = 0.5;       // mavzu şundan past bölsa «sust» (config.js dagi darajalarning uçinçisi bilan bir xil)
var TEST_USTUN = ['Test kodi', 'Boşlandi (ms)', 'Vaqt', 'Kalit', 'Holat', 'Maʼlumot (JSON)'];

// ---------- QÖLDA IŞGA TUŞIRILADI ----------
function ornatish() {
  testVaraq_();
  var yangi = sinfPinlariniYarat();
  var n = eskiTestlarniTozala_();
  var kam = [], fanlar = {};
  HAVZALAR.forEach(function (h) { fanlar[h] = havza_(h).length; if (fanlar[h] < 2 * SAVOL_SONI) kam.push(h + ' (' + fanlar[h] + ')'); });
  oqi_();
  Logger.log('Tayyor. Yangi sinf PINʼlari: ' + yangi + ' ta; öçirilgan eski testlar: ' + n + ' ta.');
  Logger.log(kam.length ? 'DIQQAT, savoli 40 tadan kam: ' + kam.join(', ') : 'Har bir fan va sinfda kamida 40 ta savol bor.');
  if (!sozlama_().master) Logger.log('DIQQAT: Sozlama varağida Master kod yöq.');
}

// Royxat dagi har bir sinfga alohida 6 xonali PIN. PINʼi bor sinfga tegilmaydi;
// PINʼni almaştiriş uçun katakni böşatib, şu funksiyani qayta işga tuşiring.
function sinfPinlariniYarat() {
  var sh = pinVaraq_(), d = sh.getDataRange().getDisplayValues(), bor = {}, band = {}, soni = 0;
  d.slice(1).forEach(function (r, i) { bor[r[0] + '|' + r[1]] = i + 2; if (r[2]) band[r[2]] = 1; });
  var yangiPin = function () { var p; do { p = raqam_(PIN_UZUNLIGI); } while (band[p]); band[p] = 1; soni++; return "'" + p; };
  d.slice(1).forEach(function (r, i) { if (r[0] && r[1] && !String(r[2]).trim()) sh.getRange(i + 2, 3).setValue(yangiPin()); });
  var sinflar = {};
  varaq_('Royxat').getDataRange().getDisplayValues().slice(1).forEach(function (r) { if (r[0] && r[1] && r[2]) sinflar[r[0] + '|' + r[1]] = [r[0], r[1]]; });
  Object.keys(sinflar).forEach(function (k) {
    if (!bor[k]) sh.appendRow([matn_(sinflar[k][0]), matn_(sinflar[k][1]), yangiPin()]);
  });
  return soni;
}

// 60 kundan eski testlar öçiriladi. Test ketmayotgan paytda işga tuşiring.
function eskiTestlarniTozala_() {
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var sh = testVaraq_(), oxirgi = sh.getLastRow(), n = 0, chegara = Date.now() - 60 * 86400000;
    if (oxirgi < 2) return 0;
    var v = sh.getRange(2, 2, oxirgi - 1, 1).getValues();
    while (n < v.length && Number(v[n][0]) < chegara) n++;
    if (n) sh.deleteRows(2, n);
    return n;
  } finally { lock.releaseLock(); }
}

// ---------- SÖROVLAR ----------
function doGet(e) { return bajar_((e && e.parameter) || {}); }
function doPost(e) {
  var p = {};
  try { p = JSON.parse(e.postData.contents || '{}'); } catch (err) {}
  return bajar_(p);
}
function bajar_(p) {
  try {
    if (p.tur === 'ochiq') return ContentService.createTextOutput(ochiqKesh_()).setMimeType(ContentService.MimeType.JSON);
    if (!Object.prototype.hasOwnProperty.call(AMAL, p.tur)) throw xato_('Notöğri söröv');
    var o = AMAL[p.tur](p);
    o.ok = true;
    return out_(o);
  } catch (err) {
    console.error(err);
    var j = { ok: false, error: String(err.message || err) };
    if (err.kod) j.rad = err.kod;
    if (err.blok) j.blok = true;
    return out_(j);
  }
}

var AMAL = {
  holat: function () {
    var s = sozlama_();
    return { status: s.ochiq ? 'Oçiq' : 'Yopiq', notice: s.elon };
  },
  // Ismli röyxat va natijalar: faqat master kod bilan (test yopiq bölsa ham)
  natijalar: function (p) {
    masterKirish_(p, p.kod);
    return { natijalar: oqi_(), royxat: royxat_() };
  },
  // Blokdan çiqariş: faqat master kod bilan
  ochish: function (p) {
    masterKirish_(p, p.pin);
    var sh = varaq_('BLOKLANGANLAR'), b = blok_(sh, kalit_(p.school, p.klass, p.subject, p.name));
    if (b && !ochiqmi_(b.ruxsat)) sh.getRange(b.row, 7).setValue('Oçiq');
    return {};
  },
  royxat: function (p) { return { names: sinfKirish_(p).names }; },
  // Test boşlaş. Tugallanmagan test bölsa, öşa kod, öşa savollar va qolgan vaqt qaytadi.
  kirish: function (p) {
    var a = sinfKirish_(p);
    if (a.names.indexOf(p.name) < 0) throw xato_('Siz röyxatda topilmadingiz');
    var k = kalit_(p.school, p.klass, p.subject, p.name);
    var shB = varaq_('BLOKLANGANLAR'), b = blok_(shB, k);
    if (b && !ochiqmi_(b.ruxsat)) {
      if (!a.master) { var x = xato_('Siz bloklangansiz. Masʼul xodimga murojaat qiling'); x.blok = true; throw x; }
      shB.getRange(b.row, 7).setValue('Oçiq');
    }
    if (!a.master && haftadaBormi_(k)) throw xato_('Siz joriy haftada bu fandan testni topşirgansiz. Keyingi hafta qayta topşirasiz');
    var pool = havza_(p.subject + '|' + parseInt(p.klass, 10));
    if (pool.length < SAVOL_SONI) throw xato_('Bu sinf uçun bu fandan savollar hali yuklanmagan');

    var sh = testVaraq_(), korgan = {}, eski = testlari_(sh, k);
    for (var i = 0; i < eski.length; i++) {
      var t = eski[i], daq = (Date.now() - t.t0) / 60000;
      (t.d.ids || []).forEach(function (id) { korgan[id] = 1; });
      if (t.holat !== 'Faol' || daq >= MUDDAT) continue;
      if (daq >= DAQIQA) throw xato_('Oldingi testingiz vaqti tugadi. 5 daqiqadan söng qayta kiring');
      return { token: t.token, ids: t.d.ids, qoldi: Math.round((DAQIQA - daq) * 60), davom: true };
    }
    // Avval bu öquvçi körmagan savollar tanlanadi, yetmasa qolganlari qöşiladi
    var yangi = pool.filter(function (id) { return !korgan[id]; }), kor = pool.filter(function (id) { return korgan[id]; });
    var ids = aralash_(aralash_(yangi).concat(aralash_(kor)).slice(0, SAVOL_SONI));
    var d = { s: p.school, k: p.klass, f: p.subject, n: p.name, m: a.master ? 1 : 0, ids: ids,
      javob: ids.map(function (id) { return KALIT[id][1]; }), mavzu: ids.map(function (id) { return MAVZULAR[KALIT[id][2]]; }) };
    var token = Utilities.getUuid();
    sh.appendRow([token, Date.now(), matn_(sana_()), matn_(k), 'Faol', JSON.stringify(d)]);
    SpreadsheetApp.flush();
    return { token: token, ids: ids, qoldi: DAQIQA * 60 };
  },
  // Ball faqat serverda, test boşlanganda saqlangan kalit böyiça hisoblanadi
  natija: function (p) {
    var sh = testVaraq_(), t = testTop_(sh, p.token), now = Date.now();
    if (!t) throw xato_('Test kodi topilmadi. Masʼul xodimga murojaat qiling', 'yoq');
    if (t.holat === 'Topşirildi') return t.d.javobi; // javob yetib bormay, qayta yuborilgan
    // Masʼul xodim TESTLAR varağida Holat katagiga «Ruxsat» deb yozsa, keçikkan yoki rad etilgan javob ham qabul qilinadi
    var ruxsat = t.holat === 'Ruxsat';
    if (t.holat === 'Bloklandi') throw xato_('Bu test bloklangan', 'blok');
    if (!ruxsat && now - t.t0 > MUDDAT * 60000) throw xato_('Test vaqti (' + MUDDAT + ' daqiqa) ötib ketgan, natija qabul qilinmadi', 'muddat');
    if (!ruxsat && !t.d.m && haftadaBormi_(t.kalit)) throw xato_('Joriy haftada bu fandan natijangiz bor. Takroriy natija qabul qilinmaydi', 'takror');

    var d = t.d, ans = p.answers && typeof p.answers === 'object' ? p.answers : {};
    var togri = 0, javobsiz = 0, mz = {}, tartib = [];
    d.ids.forEach(function (qid, i) {
      var m = d.mavzu[i], a = ans[qid];
      if (!mz[m]) { mz[m] = [m, 0, 0]; tartib.push(m); }
      mz[m][2]++;
      if (a === null || a === undefined || a === '') javobsiz++;
      else if (Number(a) === d.javob[i]) { togri++; mz[m][1]++; }
    });
    var jami = d.ids.length, foiz = Math.round((togri / jami) * 1000) / 10;
    var mavzular = tartib.map(function (m) { return mz[m]; });
    var sust = mavzular.filter(function (m) { return m[1] / m[2] < SUST; })
      .sort(function (a, b) { return a[1] / a[2] - b[1] / b[2] || b[2] - a[2]; }).slice(0, 3).map(function (m) { return m[0]; });
    var sek = Math.min(DAQIQA * 60, Math.max(1, Math.round((now - t.t0) / 1000)));
    var sarf = ('0' + Math.floor(sek / 60)).slice(-2) + ':' + ('0' + sek % 60).slice(-2);
    var javob = { correct: togri, wrong: jami - togri - javobsiz, skipped: javobsiz, total: jami, percent: foiz,
      topics: mavzular.map(function (m) { return { topic: m[0], correct: m[1], total: m[2] }; }), weakTopics: sust };

    var lock = LockService.getScriptLock();
    if (!lock.tryLock(25000)) throw xato_('Server band. Javoblar saqlandi, birozdan söng qayta yuboriladi');
    try {
      var hozir = testOqi_(sh, t.row); // kutiş vaqtida boşqa söröv yozib qöygan böliş mumkin
      if (hozir.token !== t.token) throw xato_('Qayta yuborilmoqda');
      if (hozir.holat === 'Topşirildi') return hozir.d.javobi;
      if (hozir.holat !== 'Faol' && hozir.holat !== 'Ruxsat') throw xato_('Bu test bloklangan', 'blok');
      natijaVaraq_().appendRow([matn_(sana_()), matn_(d.s), matn_(d.k), matn_(d.f), matn_(d.n), togri, jami, foiz, matn_(sarf),
        Number(p.switches) || 0, matn_(sust.join('; ')), JSON.stringify(mavzular), matn_(t.token.slice(0, 13)), javobsiz]);
      sh.getRange(t.row, 5, 1, 2).setValues([['Topşirildi', JSON.stringify({ ids: d.ids, javobi: javob })]]);
      SpreadsheetApp.flush();
    } finally { lock.releaseLock(); }
    return javob;
  },
  blok: function (p) {
    var sh = testVaraq_(), t = testTop_(sh, p.token);
    if (!t || t.holat !== 'Faol') return {};
    var lock = LockService.getScriptLock();
    lock.waitLock(25000);
    try {
      if (testOqi_(sh, t.row).holat !== 'Faol') return {};
      varaq_('BLOKLANGANLAR').appendRow([matn_(sana_()), matn_(t.d.n), matn_(t.d.s), matn_(t.d.k), matn_(t.d.f), Number(p.switches) || 4, 'Yopiq']);
      sh.getRange(t.row, 5).setValue('Bloklandi');
      SpreadsheetApp.flush();
    } finally { lock.releaseLock(); }
    return {};
  }
};

// ---------- KIRIŞ ÇEKLOVI ----------
// Avval çeklov, keyin PIN tekşiriladi. Xatolar qurilma va sinf kesimida sanaladi: boşqa sinflar töxtamaydi.
function chekla_(kesim) {
  var c = CacheService.getScriptCache();
  var son = kesim.map(function (k) { return Number(c.get(k[0]) || 0); });
  if (son.some(function (n, i) { return n >= kesim[i][1]; })) throw xato_('Notöğri urinişlar köp. 10 daqiqadan keyin qayta köring');
  return function () { kesim.forEach(function (k, i) { c.put(k[0], String(son[i] + 1), 600); }); };
}
function qurilma_(p) { return String(p.q || '').replace(/[^\w-]/g, '').slice(0, 40) || 'nomalum'; }
function masterKirish_(p, kod) {
  var xatoYoz = chekla_([['xa|' + qurilma_(p), 5], ['xa_hamma', 200]]), s = sozlama_();
  if (s.master !== '' && String(kod || '').trim() === s.master) return;
  xatoYoz();
  throw xato_('Kod notöğri');
}
function sinfKirish_(p) {
  var pin = String(p.pin || '').trim(), sinf = String(p.school || '').slice(0, 40) + '|' + String(p.klass || '').slice(0, 10);
  var xatoYoz = chekla_([['xq|' + qurilma_(p), 10], ['xs|' + sinf, 60]]);
  var s = sozlama_();
  if (!s.ochiq) throw xato_('Test tizimi yopiq');
  var master = s.master !== '' && pin === s.master;
  var names = royxat_().filter(function (r) { return r[0] === p.school && r[1] === p.klass; }).map(function (r) { return r[2]; });
  var pinlar = pinVaraq_().getDataRange().getDisplayValues().slice(1)
    .filter(function (r) { return r[0] === p.school && r[1] === p.klass; }).map(function (r) { return String(r[2]).trim(); });
  if (!names.length || (!master && !(pin.length === PIN_UZUNLIGI && pinlar.indexOf(pin) >= 0))) {
    xatoYoz();
    throw xato_(names.length ? 'PIN-kod notöğri' : 'Maktab yoki sinf röyxatda topilmadi');
  }
  return { names: names, master: master };
}

// ---------- SAYTDAGI OÇIQ TAHLIL ----------
// Ism-familiyasiz (öquvçi örnida tiklab bölmaydigan belgi). Tayyor javob 60 soniya keşda turadi.
function ochiqKesh_() {
  var c = CacheService.getScriptCache(), bosh = c.get('oq');
  if (bosh) {
    var b = bosh.split('|'), kalitlar = [];
    for (var i = 0; i < Number(b[1]); i++) kalitlar.push('oq|' + b[0] + '|' + i);
    var bor = c.getAll(kalitlar);
    if (kalitlar.every(function (k) { return bor[k]; })) {
      var bayt = Utilities.base64Decode(kalitlar.map(function (k) { return bor[k]; }).join(''));
      return Utilities.ungzip(Utilities.newBlob(bayt, 'application/x-gzip')).getDataAsString('UTF-8');
    }
  }
  var matn = JSON.stringify(ochiq_());
  try { // keş bölagi 100 KB dan oşmasligi kerak
    var z = Utilities.base64Encode(Utilities.gzip(Utilities.newBlob(matn, 'application/json')).getBytes());
    var ver = String(Date.now()), o = {}, n = 0;
    for (var j = 0; j < z.length; j += 90000) o['oq|' + ver + '|' + n++] = z.slice(j, j + 90000);
    c.putAll(o, 90);
    c.put('oq', ver + '|' + n, 60);
  } catch (err) { console.error(err); }
  return matn;
}
function ochiq_() {
  var props = PropertiesService.getScriptProperties(), tuz = props.getProperty('tuz'), bor = {};
  if (!tuz) { tuz = Utilities.getUuid(); props.setProperty('tuz', tuz); }
  var belgi = function (maktab, sinf, ism) {
    var k = maktab + '|' + sinf + '|' + ism;
    if (!bor[k]) bor[k] = Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature(k, tuz, Utilities.Charset.UTF_8)).slice(0, 12);
    return bor[k];
  };
  var royxat = royxat_().map(function (r) { return [r[0], r[1], belgi(r[0], r[1], r[2])]; })
    .sort(function (a, b) { return a[2] < b[2] ? -1 : 1; });
  var natijalar = oqi_().map(function (r) {
    return { id: r.id, vaqt: String(r.vaqt).slice(0, 10) + ' 00:00', maktab: r.maktab, sinf: r.sinf, fan: r.fan, ism: belgi(r.maktab, r.sinf, r.ism),
      togri: r.togri, jami: r.jami, foiz: r.foiz, javobsiz: r.javobsiz, sarf: r.sarf, mavzular: r.mavzular };
  }).reverse();
  return { ok: true, natijalar: natijalar, royxat: royxat };
}

// ---------- NATIJALAR ----------
function natijaVaraq_() {
  var sh = varaq_('NATIJALAR');
  if (sh.getMaxColumns() < 14) sh.insertColumnsAfter(sh.getMaxColumns(), 14 - sh.getMaxColumns());
  if (!sh.getRange(1, 12).getValue()) sh.getRange(1, 12, 1, 3).setValues([['Mavzular', 'ID', 'Javobsiz']]).setFontWeight('bold');
  return sh;
}
function jadvaldan_() {
  var d = natijaVaraq_().getDataRange().getDisplayValues().slice(1);
  return d.filter(function (r) { return r[4]; }).map(function (r, i) {
    var m = [];
    try { m = JSON.parse(r[11] || '[]'); } catch (e) {}
    return { id: r[12] || 'q' + i, vaqt: r[0], maktab: r[1], sinf: r[2], fan: r[3], ism: r[4], togri: Number(r[5]) || 0, jami: Number(r[6]) || 0,
      foiz: Number(String(r[7]).replace(',', '.')) || 0, sarf: r[8], chiqish: Number(r[9]) || 0, mavzular: m, javobsiz: Number(r[13]) || 0 };
  });
}
// Yagona manba — NATIJALAR varaği. natijalar.json uning nusxasi: faqat şu yerda va faqat varaq özgargan bölsa yoziladi.
function oqi_() {
  var list = jadvaldan_(), matn = JSON.stringify(list), props = PropertiesService.getScriptProperties();
  try {
    var iz = Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, matn, Utilities.Charset.UTF_8));
    if (props.getProperty('natija_iz') !== iz) {
      var papka = DriveApp.getFolderById(PAPKA_ID), it = papka.getFilesByName('natijalar.json');
      if (it.hasNext()) it.next().setContent(matn); else papka.createFile('natijalar.json', matn, 'application/json');
      props.setProperty('natija_iz', iz);
    }
  } catch (err) { console.error(err); } // nusxa yozilmasa ham monitoring işlaydi
  return list;
}
// Hafta raqami: duşanbadan yakşanbagaça, Toşkent vaqti (UTC+5)
function hafta_(ms) { return Math.floor((Math.floor((ms + 18000000) / 86400000) + 3) / 7); }
function vaqtMs_(s) {
  var m = /(\d{1,2})\.(\d{1,2})\.(\d{4})(?:\D+(\d{1,2}):(\d{2}))?/.exec(String(s || ''));
  return m ? Date.UTC(+m[3], +m[2] - 1, +m[1], +(m[4] || 12) - 5, +(m[5] || 0)) : 0;
}
function haftadaBormi_(k) {
  var h = hafta_(Date.now());
  return natijaVaraq_().getDataRange().getDisplayValues().slice(1).some(function (r) {
    var v = vaqtMs_(r[0]);
    return v && hafta_(v) === h && kalit_(r[1], r[2], r[3], r[4]) === k;
  });
}

// ---------- TESTLAR ----------
function testTop_(sh, token) {
  token = String(token || '').replace(/[^\w-]/g, '');
  if (token.length < 30) return null;
  var f = sh.getRange('A:A').createTextFinder(token).matchEntireCell(true).findNext();
  return f ? testOqi_(sh, f.getRow()) : null;
}
function testOqi_(sh, row) {
  var v = sh.getRange(row, 1, 1, TEST_USTUN.length).getValues()[0];
  return { row: row, token: String(v[0]), t0: Number(v[1]), kalit: String(v[3]), holat: String(v[4]), d: JSON.parse(v[5] || '{}') };
}
function testlari_(sh, k) {
  return sh.getRange('D:D').createTextFinder(k).matchEntireCell(true).findAll().map(function (r) { return testOqi_(sh, r.getRow()); });
}
function blok_(sh, k) {
  var d = sh.getDataRange().getDisplayValues();
  for (var i = d.length - 1; i >= 1; i--) if (kalit_(d[i][2], d[i][3], d[i][4], d[i][1]) === k) return { row: i + 1, ruxsat: d[i][6] };
  return null;
}
// Fan va sinf böyiça savollar ID lari (kalitlar.gs dagi KALIT dan)
function havza_(nom) {
  var n = HAVZALAR.indexOf(nom);
  return n < 0 ? [] : Object.keys(KALIT).filter(function (id) { return KALIT[id][0] === n; });
}

// ---------- YORDAMÇI ----------
function sozlama_() {
  var m = {};
  varaq_('Sozlama').getDataRange().getDisplayValues().forEach(function (r) { m[r[0]] = String(r[1]).trim(); });
  return { ochiq: ochiqmi_(m['Holat']), master: m['Master kod'] || '', elon: m['Elon'] || m['Eʼlon'] || '' };
}
function royxat_() {
  return varaq_('Royxat').getDataRange().getDisplayValues().slice(1).filter(function (r) { return r[2]; }).map(function (r) { return [r[0], r[1], r[2]]; });
}
function varaq_(n) { return SpreadsheetApp.getActiveSpreadsheet().getSheetByName(n); }
function yangiVaraq_(n, ustun) {
  var sh = varaq_(n);
  if (!sh) { sh = SpreadsheetApp.getActiveSpreadsheet().insertSheet(n); sh.appendRow(ustun); sh.setFrozenRows(1); }
  return sh;
}
function testVaraq_() { return yangiVaraq_('TESTLAR', TEST_USTUN); }
function pinVaraq_() { return yangiVaraq_('SINF_PIN', ['Maktab', 'Sinf', 'PIN-kod']); }
function ochiqmi_(v) { return /^o(ç|ch)iq$/.test(String(v || '').trim().toLowerCase()); }
function kalit_() { return Array.prototype.map.call(arguments, function (x) { return String(x || '').trim().toLowerCase(); }).join('|'); }
function sana_() { return Utilities.formatDate(new Date(), 'Asia/Tashkent', 'dd.MM.yyyy HH:mm'); }
function matn_(v) { return "'" + String(v === undefined || v === null ? '' : v).slice(0, 300); } // jadval matnni sana yoki formulaga aylantirmasin
function raqam_(n) {
  var s = '';
  while (s.length < n) s += parseInt(Utilities.getUuid().replace(/-/g, '').slice(0, 10), 16) % 1000000007;
  s = s.slice(-n);
  return s[0] === '0' ? '7' + s.slice(1) : s;
}
function aralash_(a) {
  a = a.slice();
  for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)), x = a[i]; a[i] = a[j]; a[j] = x; }
  return a;
}
function xato_(matn, kod) { var e = new Error(matn); e.kod = kod; return e; }
function out_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

// ---------- SAVOLLAR JADVALI ----------
// Bir marta qölda işga tuşiriladi (kalitlar.gs qöşilgandan va sayt yangilangandan söng):
// "savollar bazasi" Google Sheet ini saytdagi savollar matni + kalitlar.gs dagi töğri javoblar bilan qayta yozadi.
var SAVOL_JADVAL_ID = '1KAoIw6bgbjYPFIgdFFZLkfyeqUfO8QJ-wWPba7Ywgw4';
function savollarJadvaliniYangila() {
  var url = 'https://raw.githubusercontent.com/Umrbek84/diagnostika/main/data/questions.json?t=' + Date.now();
  var qs = JSON.parse(UrlFetchApp.fetch(url).getContentText());
  var harf = ['A', 'B', 'C', 'D'];
  var rows = [['ID', 'Sinf', 'Fan', 'Mavzu', 'Savol', 'A', 'B', 'C', 'D', 'Töğri javob', 'Rasm', 'Manba']];
  qs.forEach(function (q) {
    var k = KALIT[q.id], o = q.options || [];
    rows.push([q.id, q.grade, q.subject, q.topic, q.question, o[0] || '', o[1] || '', o[2] || '', o[3] || '',
      k ? harf[k[1]] : '?', (q.images || []).join(', '), q.source || '']);
  });
  var ss = SpreadsheetApp.openById(SAVOL_JADVAL_ID), sh = ss.getSheetByName('Savollar') || ss.insertSheet('Savollar');
  sh.clearContents();
  sh.getRange(1, 1, rows.length, rows[0].length).setValues(rows);
  sh.getRange(1, 1, 1, rows[0].length).setFontWeight('bold');
  sh.setFrozenRows(1);
  DriveApp.getFileById(SAVOL_JADVAL_ID).setName('diagnostika.umamatov.uz savollar bazasi (' + qs.length + ' ta)');
  var yoq = qs.filter(function (q) { return !KALIT[q.id]; }).length;
  Logger.log(qs.length + ' ta savol yozildi; kalitsiz: ' + yoq);
}
