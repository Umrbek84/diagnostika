var PAPKA_ID = '1ifpd8c6zwJXToOK0k4u8yegyAgei7-mx'; // Drive: diagnostika.umamatov.uz
// diagnostika-royxat-api: holat, PIN, öquvçilar röyxati, bloklar va natijalar shu jadvalda.
function doGet(e) {
  var p = (e && e.parameter) || {};
  var s = sozlama_();
  if (p.tur === 'holat') return out_({ ok: true, status: s.ochiq ? 'Ochiq' : 'Yopiq', notice: s.elon });
  // Saytdagi tahlil hammaga oçiq: ism-familiyasiz (öquvçi örnida tiklab bölmaydigan belgi)
  if (p.tur === 'ochiq') return out_(ochiq_());
  // Ismli röyxat va natijalar: faqat master kod bilan (test yopiq bölsa ham)
  if (p.tur === 'natijalar') {
    var mc = CacheService.getScriptCache(), mn = Number(mc.get('master_xato') || 0);
    if (mn >= 5) return out_({ ok: false, error: 'Urinişlar köp. 15 daqiqadan keyin qayta köring' });
    if (!s.master || p.kod !== s.master) {
      mc.put('master_xato', String(mn + 1), 900);
      return out_({ ok: false, kod: true, error: 'Kod notöğri' });
    }
    var royxat = varaq_('Royxat').getDataRange().getDisplayValues().slice(1).filter(function (r) { return r[2]; })
      .map(function (r) { return [r[0], r[1], r[2]]; });
    return out_({ ok: true, natijalar: oqi_(), royxat: royxat });
  }
  if (!s.ochiq) return out_({ ok: false, yopiq: true, error: 'Test tizimi yopiq' });

  var cache = CacheService.getScriptCache();
  var gKey = 'xato_umumiy', gFails = Number(cache.get(gKey) || 0);
  if (gFails >= 300) return out_({ ok: false, error: 'Urinişlar köp. 10 daqiqadan keyin qayta köring' });

  var names = varaq_('Royxat').getDataRange().getDisplayValues().slice(1)
    .filter(function (r) { return r[0] === p.school && r[1] === p.klass && r[2]; })
    .map(function (r) { return r[2]; });
  if (!names.length) {
    cache.put(gKey, String(gFails + 1), 600);
    return out_({ ok: false, error: 'Maktab yoki sinf röyxatda topilmadi' });
  }

  var mFails = Number(cache.get('master_xato') || 0);
  var master = s.master !== '' && mFails < 5 && p.pin === s.master;

  if (p.tur === 'ochish') {
    if (mFails >= 5) return out_({ ok: false, error: 'Urinişlar köp. 15 daqiqadan keyin qayta köring' });
    if (!master) {
      cache.put('master_xato', String(mFails + 1), 900);
      return out_({ ok: false, error: 'Kod notöğri' });
    }
    var shO = varaq_('BLOKLANGANLAR'), dO = shO.getDataRange().getDisplayValues();
    for (var j = dO.length - 1; j >= 1; j--) {
      if (kalit_(dO[j][2], dO[j][3], dO[j][4], dO[j][1]) !== kalit_(p.school, p.klass, p.subject, p.name)) continue;
      if (String(dO[j][6]).trim().toLowerCase() !== 'ochiq') shO.getRange(j + 1, 7).setValue('Ochiq');
      break;
    }
    return out_({ ok: true });
  }

  var key = 'xato|' + p.school + '|' + p.klass;
  var fails = Number(cache.get(key) || 0);
  if (fails >= 12) return out_({ ok: false, error: 'Bu sinfda xato urinişlar köp. 3 daqiqadan keyin qayta köring' });

  if (p.pin !== s.pin && !master) {
    cache.put(gKey, String(gFails + 1), 600);
    cache.put(key, String(fails + 1), 180);
    return out_({ ok: false, error: 'PIN-kod notöğri' });
  }

  // Ismlar röyxati faqat töğri PIN (yoki master kod) tasdiqlangandan keyin beriladi
  if (p.tur === 'royxat') return out_({ ok: true, names: names });

  if (p.tur === 'kirish') {
    if (names.indexOf(p.name) < 0) return out_({ ok: false, error: 'Siz röyxatda topilmadingiz' });
    var sh = varaq_('BLOKLANGANLAR'), d = sh.getDataRange().getDisplayValues();
    for (var i = d.length - 1; i >= 1; i--) {
      if (kalit_(d[i][2], d[i][3], d[i][4], d[i][1]) !== kalit_(p.school, p.klass, p.subject, p.name)) continue;
      if (String(d[i][6]).trim().toLowerCase() === 'ochiq') break;
      if (!master) return out_({ ok: false, blok: true, error: 'Siz bloklangansiz. Masʼul xodimga murojaat qiling' });
      sh.getRange(i + 1, 7).setValue('Ochiq');
      break;
    }
    // Savollarni server tanlaydi (40 tadan 20 tasi) va bir martalik test kodi (token) beradi
    var pool = havza_(p.subject, parseInt(p.klass, 10));
    if (!pool.length) return out_({ ok: false, error: 'Bu sinf uçun bu fandan savollar hali yuklanmagan' });
    var ids = aralash_(pool).slice(0, SAVOL_SONI);
    var token = Utilities.getUuid();
    CacheService.getScriptCache().put('tok|' + token, JSON.stringify({ s: p.school, k: p.klass, f: p.subject, n: p.name, ids: ids }), 21600);
    return out_({ ok: true, token: token, ids: ids });
  }
  return out_({ ok: false, error: 'Notöğri söröv' });
}

function ochiq_() {
  var props = PropertiesService.getScriptProperties(), tuz = props.getProperty('tuz');
  if (!tuz) { tuz = Utilities.getUuid(); props.setProperty('tuz', tuz); }
  var belgi = function (maktab, sinf, ism) {
    return Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature(maktab + '|' + sinf + '|' + ism, tuz, Utilities.Charset.UTF_8)).slice(0, 12);
  };
  var royxat = varaq_('Royxat').getDataRange().getDisplayValues().slice(1).filter(function (r) { return r[2]; })
    .map(function (r) { return [r[0], r[1], belgi(r[0], r[1], r[2])]; })
    .sort(function (a, b) { return a[2] < b[2] ? -1 : 1; });
  var natijalar = oqi_().map(function (r) {
    return { id: r.id, vaqt: String(r.vaqt).slice(0, 10) + ' 00:00', maktab: r.maktab, sinf: r.sinf, fan: r.fan, ism: belgi(r.maktab, r.sinf, r.ism),
      togri: r.togri, jami: r.jami, foiz: r.foiz, javobsiz: r.javobsiz, sarf: r.sarf, mavzular: r.mavzular };
  }).reverse();
  return { ok: true, natijalar: natijalar, royxat: royxat };
}

function doPost(e) {
  var p = JSON.parse(e.postData.contents || '{}');
  var token = String(p.token || '').replace(/[^\w-]/g, '').slice(0, 40);
  if (!token) return out_({ ok: false, error: 'Test kodi yöq. Sahifani yangilab, testga qaytadan kiring' });
  var cache = CacheService.getScriptCache();
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  var javob;
  try {
    // natija qayta yuborilsa (javob yetib bormagan bölsa), avvalgi hisob qaytariladi
    var eski = cache.get('res|' + token);
    if (eski) return out_(JSON.parse(eski));
    var raw = cache.get('tok|' + token);
    if (!raw) return out_({ ok: false, error: 'Test kodi eskirgan yoki notöğri. Testga qaytadan kiring' });
    var t = JSON.parse(raw);
    var vaqt = Utilities.formatDate(new Date(), 'Asia/Tashkent', 'dd.MM.yyyy HH:mm');
    if (p.tur === 'blok') {
      varaq_('BLOKLANGANLAR').appendRow([vaqt, matn_(t.n), matn_(t.s), matn_(t.k), matn_(t.f), Number(p.switches) || 4, 'Yopiq']);
      cache.remove('tok|' + token);
      return out_({ ok: true });
    }
    // Ball faqat serverda, kalitlar (kalitlar.gs) böyiça hisoblanadi
    var answers = (p.answers && typeof p.answers === 'object') ? p.answers : {};
    var togri = 0, javobsiz = 0, mz = {}, tartib = [];
    t.ids.forEach(function (qid) {
      var k = KALIT[qid];
      if (!k) return;
      var mavzu = MAVZULAR[k[2]];
      if (!mz[mavzu]) { mz[mavzu] = [mavzu, 0, 0]; tartib.push(mavzu); }
      mz[mavzu][2]++;
      var a = answers[qid];
      if (a === null || a === undefined || a === '') { javobsiz++; return; }
      if (Number(a) === k[1]) { togri++; mz[mavzu][1]++; }
    });
    var jami = t.ids.length, foiz = jami ? Math.round((togri / jami) * 1000) / 10 : 0;
    var mavzular = tartib.map(function (m) { return mz[m]; });
    var sust = mavzular.map(function (m) { return [m[0], m[2] ? m[1] / m[2] : 0, m[2]]; })
      .filter(function (m) { return m[1] < 0.6; })
      .sort(function (a, b) { return a[1] - b[1] || b[2] - a[2]; }).slice(0, 3).map(function (m) { return m[0]; });
    var id = String(p.id || '').replace(/[^\w-]/g, '').slice(0, 40) || token.slice(0, 12);
    natijaVaraq_().appendRow([vaqt, matn_(t.s), matn_(t.k), matn_(t.f), matn_(t.n),
      togri, jami, foiz, matn_(p.timeText), Number(p.switches) || 0, matn_(sust.join('; ')),
      JSON.stringify(mavzular), id, javobsiz]);
    javob = { ok: true, correct: togri, wrong: jami - togri - javobsiz, skipped: javobsiz, total: jami, percent: foiz,
      topics: mavzular.map(function (m) { return { topic: m[0], correct: m[1], total: m[2] }; }), weakTopics: sust };
    cache.put('res|' + token, JSON.stringify(javob), 21600);
    cache.remove('tok|' + token);
  } finally {
    lock.releaseLock();
  }
  // natijalar.json darhol yangilanadi; ulgurmasa, monitoring oçilganda yangilanadi
  try {
    if (lock.tryLock(8000)) { try { yangila_(); } finally { lock.releaseLock(); } }
  } catch (err) { console.error(err); }
  return out_(javob);
}

var SAVOL_SONI = 20; // har bir testda öquvçiga beriladigan savollar soni

// Fan va sinf böyiça savollar ID lari (kalitlar.gs dagi KALIT dan)
function havza_(fan, sinf) {
  var nom = fan + '|' + sinf, n = HAVZALAR.indexOf(nom);
  if (n < 0) return [];
  return Object.keys(KALIT).filter(function (id) { return KALIT[id][0] === n; });
}

function aralash_(a) {
  a = a.slice();
  for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)), x = a[i]; a[i] = a[j]; a[j] = x; }
  return a;
}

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

// Jadvaldan natijalar.json faylini qayta yozadi
function yangila_() {
  var list = jadvaldan_(), matn = JSON.stringify(list), papka = DriveApp.getFolderById(PAPKA_ID);
  var it = papka.getFilesByName('natijalar.json');
  if (it.hasNext()) it.next().setContent(matn); else papka.createFile('natijalar.json', matn, 'application/json');
  PropertiesService.getScriptProperties().setProperty('soni', String(natijaVaraq_().getLastRow()));
  return list;
}

function oqi_() {
  try {
    var it = DriveApp.getFolderById(PAPKA_ID).getFilesByName('natijalar.json');
    // jadvaldan qatorlar öçirilgan yoki qöşilgan bölsa, fayl yangilanadi
    if (!it.hasNext() || PropertiesService.getScriptProperties().getProperty('soni') !== String(natijaVaraq_().getLastRow())) return yangila_();
    return JSON.parse(it.next().getBlob().getDataAsString());
  } catch (err) {
    console.error(err);
    return jadvaldan_();
  }
}

// Bir marta qölda işga tuşiriladi: Drive ruxsati va boş natijalar.json
function sozlash() { yangila_(); }

function sozlama_() {
  var m = {};
  varaq_('Sozlama').getDataRange().getDisplayValues().forEach(function (r) { m[r[0]] = String(r[1]).trim(); });
  return { ochiq: String(m['Holat']).toLowerCase() === 'ochiq', pin: m['PIN-kod'] || '', master: m['Master kod'] || '', elon: m['Elon'] || '' };
}

function kalit_() {
  return Array.prototype.map.call(arguments, function (x) { return String(x || '').trim().toLowerCase(); }).join('|');
}

function varaq_(n) { return SpreadsheetApp.getActiveSpreadsheet().getSheetByName(n); }

function matn_(v) {
  v = String(v || '').slice(0, 300);
  return /^[=+\-@]/.test(v) ? "'" + v : v;
}

function out_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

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
