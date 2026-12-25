/** diagnostika.umamatov.uz sozlamalari */
window.ATTEST_CONFIG = {
  questionsPerTest: 20,
  // Baholaş darajalari (foiz): namunali, yaxşi, örtaça. Undan pasti — qöllab-quvvatlaşga muhtoj.
  // Monitoring, Natijalar, Tahlil va natija oynasi şu bitta qatordan oladi.
  darajalar: [80, 65, 50],
  schools: ["27-maktab", "51-maktab"],
  // parallel sinflar (ism-familiyasiz)
  classes: {"27-maktab": ["4-A", "4-B", "4-D", "5-A", "5-B", "5-D", "6-A", "6-B", "6-D", "7-A", "7-B", "7-D", "8-A", "8-B", "8-D", "9-A", "9-B", "9-H", "10-A", "10-B", "11-A", "11-B", "11-D"], "51-maktab": ["4-A", "5-A", "6-A", "7-A", "8-A", "9-A", "10-A", "11-A"]},
  // Apps Script veb-ilova manzili: holat, sinf PINʼlari, röyxat va bloklar Sheetdan boşqariladi
  rosterUrl: 'https://script.google.com/macros/s/AKfycbycaV8Pak9l9eC4TGE5YcVc--g6VzbWvHbRX-15sw2A0Z1lXeDmxQrWbAwOjCXgujXm/exec',
  // Fanlar tartibi. Qaysi sinfda qaysi fan çiqişi savollar bazasidan olinadi.
  subjects: ['Matematika', 'Ona tili', 'Fizika', 'Kimyo', 'Biologiya', 'Informatika', 'Xorijiy til']
};
