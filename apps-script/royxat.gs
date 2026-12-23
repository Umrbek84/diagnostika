/** @OnlyCurrentDoc */
// diagnostika-royxat-api: holat, PIN, öquvçilar röyxati, bloklar va natijalar shu jadvalda.
function doGet(e) {
  var p = (e && e.parameter) || {};
  var s = sozlama_();
  if (p.tur === 'holat') return out_({ ok: true, status: s.ochiq ? 'Ochiq' : 'Yopiq', notice: s.elon });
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

function doPost(e) {
  var p = JSON.parse(e.postData.contents || '{}');
  var bor = varaq_('Royxat').getDataRange().getDisplayValues()
    .some(function (r) { return r[0] === p.school && r[1] === p.klass && r[2] === p.name; });
  if (!bor) return out_({ ok: false });
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var vaqt = Utilities.formatDate(new Date(), 'Asia/Tashkent', 'dd.MM.yyyy HH:mm');
    if (p.tur === 'blok') {
      varaq_('BLOKLANGANLAR').appendRow([vaqt, matn_(p.name), matn_(p.school), matn_(p.klass), matn_(p.subject), Number(p.switches) || 4, 'Yopiq']);
    } else {
      varaq_('NATIJALAR').appendRow([vaqt, matn_(p.school), matn_(p.klass), matn_(p.subject), matn_(p.name),
        Number(p.correct) || 0, Number(p.total) || 0, Number(p.percent) || 0, matn_(p.timeText), Number(p.switches) || 0, matn_(p.weakTopics)]);
    }
  } finally {
    lock.releaseLock();
  }
  return out_({ ok: true });
}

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
