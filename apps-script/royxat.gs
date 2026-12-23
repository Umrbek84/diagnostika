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
    var c = CacheService.getScriptCache(), n = Number(c.get('mon') || 0);
    if (n >= 30) return out_({ ok: false, error: 'Urinişlar köp. 10 daqiqadan keyin qayta köring' });
    if (!s.master || p.kod !== s.master) {
      c.put('mon', String(n + 1), 600);
      return out_({ ok: false, kod: true, error: 'Kod notöğri' });
    }
    var royxat = varaq_('Royxat').getDataRange().getDisplayValues().slice(1).filter(function (r) { return r[2]; })
      .map(function (r) { return [r[0], r[1], r[2]]; });
    return out_({ ok: true, natijalar: oqi_(), royxat: royxat });
  }
  if (!s.ochiq) return out_({ ok: false, yopiq: true, error: 'Test tizimi yopiq' });

  var names = varaq_('Royxat').getDataRange().getDisplayValues()
    .filter(function (r) { return r[0] === p.school && r[1] === p.klass; })
    .map(function (r) { return r[2]; });
  // ismlar röyxati PINʼsiz, faqat holat Ochiq bölganda beriladi
  if (p.tur === 'royxat') return out_({ ok: true, names: names });

  var cache = CacheService.getScriptCache(), key = 'xato|' + p.school + '|' + p.klass;
  var fails = Number(cache.get(key) || 0);
  if (fails >= 40) return out_({ ok: false, error: 'Urinişlar köp. 10 daqiqadan keyin qayta köring' });
  var master = s.master !== '' && p.pin === s.master;
  if (p.pin !== s.pin && !master) {
    cache.put(key, String(fails + 1), 600);
    return out_({ ok: false, error: 'PIN-kod notöğri' });
  }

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
    return out_({ ok: true });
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
  var bor = varaq_('Royxat').getDataRange().getDisplayValues()
    .some(function (r) { return r[0] === p.school && r[1] === p.klass && r[2] === p.name; });
  if (!bor) return out_({ ok: false });
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var vaqt = Utilities.formatDate(new Date(), 'Asia/Tashkent', 'dd.MM.yyyy HH:mm');
    if (p.tur === 'blok') {
      varaq_('BLOKLANGANLAR').appendRow([vaqt, matn_(p.name), matn_(p.school), matn_(p.klass), matn_(p.subject), Number(p.switches) || 4, 'Yopiq']);
      return out_({ ok: true });
    }
    var sh = natijaVaraq_(), id = String(p.id || '').replace(/[^\w-]/g, '').slice(0, 40);
    // bir natija qayta yuborilsa, ikki marta yozilmaydi
    if (id && sh.getLastRow() > 1 && sh.getRange(2, 13, sh.getLastRow() - 1, 1).getValues().some(function (r) { return r[0] === id; })) return out_({ ok: true });
    var mavzular = (Array.isArray(p.topics) ? p.topics : []).slice(0, 40).map(function (t) {
      return [String(t.topic || '').slice(0, 120), Number(t.correct) || 0, Number(t.total) || 0];
    });
    sh.appendRow([vaqt, matn_(p.school), matn_(p.klass), matn_(p.subject), matn_(p.name),
      Number(p.correct) || 0, Number(p.total) || 0, Number(p.percent) || 0, matn_(p.timeText), Number(p.switches) || 0, matn_(p.weakTopics),
      JSON.stringify(mavzular), id, Number(p.skipped) || 0]);
  } finally {
    lock.releaseLock();
  }
  // natijalar.json darhol yangilanadi; ulgurmasa, monitoring oçilganda yangilanadi
  try {
    if (lock.tryLock(8000)) { try { yangila_(); } finally { lock.releaseLock(); } }
  } catch (err) { console.error(err); }
  return out_({ ok: true });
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
