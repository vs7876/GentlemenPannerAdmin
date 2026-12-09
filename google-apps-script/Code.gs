/**
 * Gentlemen Paneer admin.
 *
 * Use a new Google Sheet, not one of the resident order sheets.
 * Extensions → Apps Script, paste this file, then Run the setup function.
 * Deploy → New deployment → Web app → Execute as: Me → Who has access: Anyone.
 * After later edits, deploy a new version or the admin page keeps the old script.
 */

var STATUS_HEADERS = ['Delivered', 'Payment confirmed', 'Status updated (IST)'];
var EXPENSE_HEADERS = ['Id', 'Date', 'Item', 'Amount (₹)', 'Paid by', 'Note', 'Recorded at (IST)'];

function setup() {
  var ss = ensureAdmin_();
  SpreadsheetApp.openById(ss.getId());
}

function doGet() {
  try {
    ensureAdmin_();
    return json({ ok: true, service: 'gentlemen-paneer-admin' });
  } catch (err) {
    return json({ ok: false, error: cleanError(err) });
  }
}

function doPost(e) {
  try {
    if (!e || !e.postData || !e.postData.contents) {
      return json({ ok: false, error: 'The request could not be read.' });
    }
    var data;
    try {
      data = JSON.parse(e.postData.contents);
    } catch (parseError) {
      return json({ ok: false, error: 'The request could not be read.' });
    }
    return handle_(data);
  } catch (err) {
    return json({ ok: false, error: cleanError(err) });
  }
}

function handle_(data) {
  if (!data || typeof data !== 'object') throw new Error('The request could not be read.');
  assertPin_(data.pin);
  var action = String(data.action || '').trim();
  if (action === 'load') return json(load_());
  if (action === 'updateOrder') return json(updateOrder_(data));
  if (action === 'addExpense') return json(addExpense_(data));
  if (action === 'deleteExpense') return json(deleteExpense_(data));
  throw new Error('That action is not available.');
}

function load_() {
  return withLock_(function () {
    var societies = societies_();
    var orders = [];
    var listed = [];
    for (var i = 0; i < societies.length; i++) {
      var society = societies[i];
      var entry = { key: society.key, name: society.name, ready: false, warning: '' };
      if (!society.spreadsheetId) {
        entry.warning = society.raw
          ? society.name + ' spreadsheet ID could not be read. Paste the ID from the sheet URL.'
          : 'Add the ' + society.name + ' spreadsheet ID on the Societies tab.';
        listed.push(entry);
        continue;
      }
      try {
        var read = readOrders_(society);
        for (var r = 0; r < read.length; r++) orders.push(read[r]);
        entry.ready = true;
      } catch (err) {
        entry.warning = society.name + ' could not be read. ' + cleanError(err);
      }
      listed.push(entry);
    }
    return { ok: true, societies: listed, orders: orders, expenses: readExpenses_() };
  });
}

function updateOrder_(data) {
  var key = String(data.societyKey || '').trim().toLowerCase();
  var orderId = String(data.orderId || '').trim();
  var delivered = requireBool_(data.delivered);
  var paid = requireBool_(data.paymentConfirmed);
  if (!/^[A-Za-z0-9-]{4,40}$/.test(orderId)) throw new Error('The order could not be read.');
  return withLock_(function () {
    var society = findSociety_(key);
    if (!society || !society.spreadsheetId) throw new Error('That society is not connected.');
    var sheet = openOrders_(society);
    ensureStatusColumns_(sheet);
    var found = findOrderRow_(sheet, orderId);
    var now = new Date();
    sheet.getRange(found.row, found.deliveredCol).setValue(delivered ? 'Yes' : 'No');
    sheet.getRange(found.row, found.paidCol).setValue(paid ? 'Yes' : 'No');
    sheet.getRange(found.row, found.updatedCol).setValue(now);
    return {
      ok: true,
      societyKey: society.key,
      orderId: orderId,
      delivered: delivered,
      paymentConfirmed: paid,
      statusUpdatedAt: Utilities.formatDate(now, 'Asia/Kolkata', 'yyyy-MM-dd HH:mm')
    };
  });
}

function addExpense_(data) {
  var date = String(data.date || '').trim();
  var item = safeText_(data.item, 80);
  var paidBy = safeText_(data.paidBy, 40);
  var note = safeText_(data.note, 200);
  var amount = money_(data.amount);
  if (!isRealDate_(date)) throw new Error('Choose the date of this expense.');
  if (displayText_(item).length < 2) throw new Error('Enter the item.');
  if (displayText_(paidBy).length < 2) throw new Error('Enter who paid.');
  if (!(amount > 0) || amount > 10000000) throw new Error('Enter an amount up to ₹1,00,00,000.');
  return withLock_(function () {
    var sheet = ensureAdmin_().getSheetByName('Expenses');
    var now = new Date();
    var id = 'EX-' + Utilities.formatDate(now, 'Asia/Kolkata', 'yyMMddHHmmss') + '-' + Math.floor(1000 + Math.random() * 9000);
    var record = {};
    record.Id = id;
    record.Date = date;
    record.Item = item;
    record['Amount (₹)'] = amount;
    record['Paid by'] = paidBy;
    record.Note = note;
    record['Recorded at (IST)'] = now;
    writeRow_(sheet, record);
    return {
      ok: true,
      expense: {
        id: id,
        date: date,
        item: displayText_(item),
        amount: amount,
        paidBy: displayText_(paidBy),
        note: displayText_(note),
        recordedAt: Utilities.formatDate(now, 'Asia/Kolkata', 'yyyy-MM-dd HH:mm')
      }
    };
  });
}

function deleteExpense_(data) {
  var id = String(data.id || '').trim();
  if (!/^EX-\d{12}-\d{4}$/.test(id)) throw new Error('That expense could not be read.');
  return withLock_(function () {
    var sheet = ensureAdmin_().getSheetByName('Expenses');
    var lastRow = sheet.getLastRow();
    if (lastRow < 2) throw new Error('That expense is no longer on the sheet.');
    var headers = headerRow_(sheet);
    var idCol = headers.indexOf('Id');
    if (idCol < 0) throw new Error('The Expenses tab needs an Id column.');
    var values = sheet.getRange(2, idCol + 1, lastRow - 1, 1).getValues();
    for (var i = 0; i < values.length; i++) {
      if (String(values[i][0]).trim() === id) {
        sheet.deleteRow(i + 2);
        return { ok: true, id: id };
      }
    }
    throw new Error('That expense is no longer on the sheet.');
  });
}

function ensureAdmin_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  ss.setSpreadsheetTimeZone('Asia/Kolkata');
  ensureTable_(ss, 'Societies', ['Society key', 'Society name', 'Spreadsheet ID'], [
    ['elysian', 'Prestige Elysian', ''],
    ['nottinghill', 'Prestige Notting Hill', ''],
    ['sparkle', 'Sparkle Realty', '']
  ]);
  ensureTable_(ss, 'Expenses', EXPENSE_HEADERS, null);
  ensureTable_(ss, 'Settings', ['Key', 'Value'], [
    ['PIN', 'CHANGE-ME'],
    ['Note', 'Replace CHANGE-ME with a private PIN of at least 4 characters.']
  ]);
  applyAdminFormats_(ss);
  removeBlankSheet1_(ss);
  return ss;
}

function ensureTable_(ss, name, headers, seedRows) {
  var sheet = ss.getSheetByName(name);
  if (!sheet) sheet = ss.insertSheet(name);
  if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight('bold');
    sheet.setFrozenRows(1);
    if (seedRows && seedRows.length) {
      sheet.getRange(2, 1, seedRows.length, headers.length).setValues(seedRows);
    }
    sheet.autoResizeColumns(1, headers.length);
  }
  return sheet;
}

function applyAdminFormats_(ss) {
  var settings = ss.getSheetByName('Settings');
  if (settings) settings.getRange('B:B').setNumberFormat('@');
  var societies = ss.getSheetByName('Societies');
  if (societies) societies.getRange('A:C').setNumberFormat('@');
  var expenses = ss.getSheetByName('Expenses');
  if (!expenses) return;
  expenses.getRange('A:C').setNumberFormat('@');
  expenses.getRange('D:D').setNumberFormat('#,##0.00');
  expenses.getRange('E:F').setNumberFormat('@');
  expenses.getRange('G:G').setNumberFormat('yyyy-mm-dd hh:mm');
}

function removeBlankSheet1_(ss) {
  var blank = ss.getSheetByName('Sheet1');
  if (!blank || ss.getSheets().length < 2 || blank.getLastRow() !== 0) return;
  try {
    ss.deleteSheet(blank);
  } catch (err) {}
}

function societies_() {
  var sheet = ensureAdmin_().getSheetByName('Societies');
  var values = sheet.getDataRange().getValues();
  var list = [];
  for (var i = 1; i < values.length; i++) {
    var key = String(values[i][0] == null ? '' : values[i][0]).trim().toLowerCase();
    var name = displayText_(values[i][1]).slice(0, 60);
    var raw = String(values[i][2] == null ? '' : values[i][2]).trim();
    if (!key && !name && !raw) continue;
    if (!/^[a-z0-9-]{2,32}$/.test(key)) continue;
    list.push({
      key: key,
      name: name || key,
      spreadsheetId: spreadsheetId_(raw),
      raw: raw
    });
  }
  return list;
}

function findSociety_(key) {
  var list = societies_();
  for (var i = 0; i < list.length; i++) {
    if (list[i].key === key) return list[i];
  }
  return null;
}

function readOrders_(society) {
  var sheet = openOrders_(society);
  if (sheet.getLastRow() < 1) throw new Error('The Orders tab is empty.');
  ensureStatusColumns_(sheet);
  if (sheet.getLastRow() < 2) return [];
  var values = usedValues_(sheet);
  var headers = values[0];
  var cols = {
    submittedAt: indexOfHeader_(headers, ['Submitted at (IST)']),
    orderId: requireHeader_(headers, ['Order id']),
    deliveryDate: requireHeader_(headers, ['Delivery date']),
    deliveryTime: indexOfHeader_(headers, ['Delivery time']),
    name: requireHeader_(headers, ['Name']),
    mobile: indexOfHeader_(headers, ['Mobile']),
    flat: requireHeader_(headers, ['Flat number']),
    paneerType: requireHeader_(headers, ['Paneer type']),
    grams: requireHeader_(headers, ['Quantity (g)']),
    amount: requireHeader_(headers, ['Amount (₹)', 'Amount (Rs)', 'Amount']),
    upiId: indexOfHeader_(headers, ['UPI ID']),
    residentPaid: requireHeader_(headers, ['Marked as paid']),
    delivered: requireHeader_(headers, ['Delivered']),
    paymentConfirmed: requireHeader_(headers, ['Payment confirmed']),
    statusUpdatedAt: indexOfHeader_(headers, ['Status updated (IST)'])
  };
  var orders = [];
  for (var i = 1; i < values.length; i++) {
    var row = values[i];
    var orderId = String(cell_(row, cols.orderId)).trim();
    if (!orderId) continue;
    orders.push({
      societyKey: society.key,
      societyName: society.name,
      orderId: orderId,
      submittedAt: formatStamp_(cell_(row, cols.submittedAt)),
      deliveryDate: formatDay_(cell_(row, cols.deliveryDate)),
      deliveryTime: formatClock_(cell_(row, cols.deliveryTime)),
      name: displayText_(cell_(row, cols.name)),
      mobile: String(cell_(row, cols.mobile) == null ? '' : cell_(row, cols.mobile)).replace(/\D/g, '').slice(-10),
      flat: displayText_(cell_(row, cols.flat)),
      paneerType: displayText_(cell_(row, cols.paneerType)),
      grams: Math.round(money_(cell_(row, cols.grams))),
      amount: money_(cell_(row, cols.amount)),
      upiId: displayText_(cell_(row, cols.upiId)),
      residentPaid: isYes_(cell_(row, cols.residentPaid)),
      delivered: isYes_(cell_(row, cols.delivered)),
      paymentConfirmed: isYes_(cell_(row, cols.paymentConfirmed)),
      statusUpdatedAt: formatStamp_(cell_(row, cols.statusUpdatedAt))
    });
  }
  return orders;
}

function openOrders_(society) {
  var ss;
  try {
    ss = SpreadsheetApp.openById(society.spreadsheetId);
  } catch (err) {
    throw new Error('Check that this Google account can edit that sheet.');
  }
  var sheet = ss.getSheetByName('Orders');
  if (!sheet) throw new Error('The Orders tab is missing.');
  return sheet;
}

function ensureStatusColumns_(sheet) {
  var headers = headerRow_(sheet);
  var lastCol = headers.length;
  for (var i = 0; i < STATUS_HEADERS.length; i++) {
    if (headers.indexOf(STATUS_HEADERS[i]) !== -1) continue;
    lastCol += 1;
    var header = sheet.getRange(1, lastCol);
    header.setValue(STATUS_HEADERS[i]).setFontWeight('bold');
    var column = sheet.getRange(1, lastCol, sheet.getMaxRows(), 1);
    column.setNumberFormat(STATUS_HEADERS[i] === 'Status updated (IST)' ? 'yyyy-mm-dd hh:mm' : '@');
    headers.push(STATUS_HEADERS[i]);
  }
  SpreadsheetApp.flush();
}

function findOrderRow_(sheet, orderId) {
  var values = usedValues_(sheet);
  var headers = values[0];
  var idCol = requireHeader_(headers, ['Order id']);
  var deliveredCol = requireHeader_(headers, ['Delivered']);
  var paidCol = requireHeader_(headers, ['Payment confirmed']);
  var updatedCol = requireHeader_(headers, ['Status updated (IST)']);
  for (var i = 1; i < values.length; i++) {
    if (String(values[i][idCol]).trim() === orderId) {
      return {
        row: i + 1,
        deliveredCol: deliveredCol + 1,
        paidCol: paidCol + 1,
        updatedCol: updatedCol + 1
      };
    }
  }
  throw new Error('Order ' + orderId + ' was not found.');
}

function readExpenses_() {
  var sheet = ensureAdmin_().getSheetByName('Expenses');
  if (sheet.getLastRow() < 2) return [];
  var values = usedValues_(sheet);
  var headers = values[0];
  var cols = {
    id: indexOfHeader_(headers, ['Id']),
    date: indexOfHeader_(headers, ['Date']),
    item: indexOfHeader_(headers, ['Item']),
    amount: indexOfHeader_(headers, ['Amount (₹)', 'Amount']),
    paidBy: indexOfHeader_(headers, ['Paid by']),
    note: indexOfHeader_(headers, ['Note']),
    recordedAt: indexOfHeader_(headers, ['Recorded at (IST)'])
  };
  var expenses = [];
  for (var i = 1; i < values.length; i++) {
    var row = values[i];
    var id = String(cell_(row, cols.id)).trim();
    if (!id) continue;
    expenses.push({
      id: id,
      date: formatDay_(cell_(row, cols.date)),
      item: displayText_(cell_(row, cols.item)),
      amount: money_(cell_(row, cols.amount)),
      paidBy: displayText_(cell_(row, cols.paidBy)),
      note: displayText_(cell_(row, cols.note)),
      recordedAt: formatStamp_(cell_(row, cols.recordedAt))
    });
  }
  return expenses;
}

function writeRow_(sheet, record) {
  var headers = headerRow_(sheet);
  var names = Object.keys(record);
  for (var i = 0; i < names.length; i++) {
    if (headers.indexOf(names[i]) !== -1) continue;
    headers.push(names[i]);
    sheet.getRange(1, headers.length).setValue(names[i]).setFontWeight('bold');
  }
  var line = [];
  for (var c = 0; c < headers.length; c++) {
    line.push(Object.prototype.hasOwnProperty.call(record, headers[c]) ? record[headers[c]] : '');
  }
  sheet.getRange(sheet.getLastRow() + 1, 1, 1, line.length).setValues([line]);
}

function usedValues_(sheet) {
  var lastRow = sheet.getLastRow();
  var lastCol = Math.max(sheet.getLastColumn(), 1);
  var values = sheet.getRange(1, 1, lastRow, lastCol).getValues();
  values[0] = values[0].map(function (cell) { return String(cell).trim(); });
  return values;
}

function headerRow_(sheet) {
  var lastCol = Math.max(sheet.getLastColumn(), 1);
  return sheet.getRange(1, 1, 1, lastCol).getValues()[0].map(function (cell) {
    return String(cell).trim();
  });
}

function indexOfHeader_(headers, names) {
  for (var i = 0; i < names.length; i++) {
    var index = headers.indexOf(names[i]);
    if (index !== -1) return index;
  }
  return -1;
}

function requireHeader_(headers, names) {
  var index = indexOfHeader_(headers, names);
  if (index < 0) throw new Error('The Orders tab needs a "' + names[0] + '" column.');
  return index;
}

function cell_(row, index) {
  if (index < 0) return '';
  return row[index];
}

function adminPin_() {
  var sheet = ensureAdmin_().getSheetByName('Settings');
  var values = sheet.getDataRange().getValues();
  for (var i = 1; i < values.length; i++) {
    if (String(values[i][0]).trim() === 'PIN') return String(values[i][1] == null ? '' : values[i][1]).trim();
  }
  return '';
}

function assertPin_(given) {
  var expected = adminPin_();
  if (!expected || expected === 'CHANGE-ME' || expected.length < 4) {
    throw new Error('Set a PIN of at least 4 characters in the Settings sheet, then try again.');
  }
  if (String(given == null ? '' : given).trim() !== expected) throw new Error('That PIN is not correct.');
}

function requireBool_(value) {
  if (value === true || value === false) return value;
  if (value === 'Yes' || value === 'true') return true;
  if (value === 'No' || value === 'false') return false;
  throw new Error('The order could not be updated.');
}

function spreadsheetId_(value) {
  var text = String(value == null ? '' : value).trim();
  if (!text) return '';
  var fromUrl = /\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/.exec(text);
  if (fromUrl) return fromUrl[1];
  if (/^[a-zA-Z0-9-_]{20,}$/.test(text)) return text;
  return '';
}

function isYes_(value) {
  return String(value == null ? '' : value).trim().toLowerCase() === 'yes';
}

function isRealDate_(iso) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return false;
  var bits = iso.split('-');
  var year = Number(bits[0]);
  var month = Number(bits[1]);
  var day = Number(bits[2]);
  var date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

function money_(value) {
  var text = typeof value === 'string' ? value.replace(/[₹,\s]/g, '') : value;
  var amount = Number(text);
  if (!isFinite(amount)) return 0;
  return Math.round(amount * 100) / 100;
}

function formatClock_(value) {
  if (Object.prototype.toString.call(value) === '[object Date]' && !isNaN(value.getTime())) {
    return Utilities.formatDate(value, 'Asia/Kolkata', 'HH:mm');
  }
  return String(value == null ? '' : value).trim();
}

function formatDay_(value) {
  if (Object.prototype.toString.call(value) === '[object Date]' && !isNaN(value.getTime())) {
    return Utilities.formatDate(value, 'Asia/Kolkata', 'yyyy-MM-dd');
  }
  var text = String(value == null ? '' : value).trim();
  var match = /^(\d{4}-\d{2}-\d{2})/.exec(text);
  return match ? match[1] : '';
}

function formatStamp_(value) {
  if (Object.prototype.toString.call(value) === '[object Date]' && !isNaN(value.getTime())) {
    return Utilities.formatDate(value, 'Asia/Kolkata', 'yyyy-MM-dd HH:mm');
  }
  return String(value == null ? '' : value).trim();
}

function displayText_(value) {
  var text = String(value == null ? '' : value).trim();
  if (text.charAt(0) === "'") return text.slice(1);
  return text;
}

function safeText_(value, max) {
  var text = String(value == null ? '' : value).trim().slice(0, max);
  if (/^[=+\-@]/.test(text)) return "'" + text;
  return text;
}

function withLock_(fn) {
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(15000);
  } catch (err) {
    throw new Error('The sheet is busy. Try again in a moment.');
  }
  try {
    return fn();
  } finally {
    lock.releaseLock();
  }
}

function cleanError(err) {
  return String(err && err.message ? err.message : err).replace(/^Exception:\s*/, '');
}

function json(data) {
  return ContentService
    .createTextOutput(JSON.stringify(data))
    .setMimeType(ContentService.MimeType.JSON);
}
