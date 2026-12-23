/** @OnlyCurrentDoc */
// diagnostika-royxat-api — sinf röyxatini faqat töğri sinf kodi bilan beradi.
function doGet(e) {
  var p = (e && e.parameter) || {};
  var school = String(p.school || ''), klass = String(p.klass || ''), code = String(p.code || '');
  var cache = CacheService.getScriptCache(), key = 'xato|' + school + '|' + klass;
  var fails = Number(cache.get(key) || 0);
  if (fails >= 30) return out_({ ok: false, error: 'Urinişlar köp. 10 daqiqadan keyin qayta köring' });
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var ok = ss.getSheetByName('Kodlar').getDataRange().getDisplayValues().some(function (r) {
    return r[0] === school && r[1] === klass && r[2] === code;
  });
  if (!ok) {
    cache.put(key, String(fails + 1), 600);
    return out_({ ok: false, error: 'Sinf kodi notöğri' });
  }
  var names = ss.getSheetByName('Royxat').getDataRange().getDisplayValues()
    .filter(function (r) { return r[0] === school && r[1] === klass; })
    .map(function (r) { return r[2]; });
  return out_({ ok: true, names: names });
}

function out_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}
