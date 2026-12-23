/**
 * Engenharia vd+ Core - Backend Apps Script
 * Gerencia a renderização de templates, chamadas de sistema, autenticação por papéis (RBAC),
 * hierarquia de feriados e integração com Google Sheets DB.
 */

function doGet(e) {
  return HtmlService.createTemplateFromFile('Index')
    .evaluate()
    .setTitle('Engenharia vd+ Core')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

function include(filename) {
  return HtmlService.createHtmlOutputFromFile(filename).getContent();
}

/**
 * Planilha vinculada. Centraliza erros de OAuth com mensagem acionável.
 */
function getActiveDb() {
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    if (!ss) {
      throw new Error('Planilha vinculada não encontrada.');
    }
    return ss;
  } catch (e) {
    var msg = String(e.message || e.toString());
    if (/permiss|autoriz|oauth|spreadsheets\.currentonly|spreadsheets/i.test(msg)) {
      throw new Error(
        'Sem permissão de planilha neste contexto. A Web App deve rodar como USER_DEPLOYING ' +
        '(ADR 003) e a conta do deploy precisa ter acesso à planilha. Detalhe: ' + msg
      );
    }
    throw e;
  }
}

function getUserEmail() {
  try {
    return Session.getActiveUser().getEmail();
  } catch (e) {
    Logger.log('[UserService] Erro ao obter e-mail do usuário: ' + e.toString());
    return '';
  }
}

/**
 * Valida se o usuário logado está cadastrado na aba 'Integrantes_Squad' (Coluna C - Email).
 */
function isUserAuthorized() {
  try {
    var userEmail = Session.getActiveUser().getEmail();
    if (!userEmail) return false;

    var ss = getActiveDb();
    if (!ss) return false;

    var sheet = ss.getSheetByName('Integrantes_Squad');
    if (!sheet) return false;

    var data = sheet.getDataRange().getDisplayValues();
    if (!data || data.length <= 1) return false;

    userEmail = String(userEmail).trim().toLowerCase();

    // Coluna C é o e-mail (Índice 2 no array base 0)
    for (var i = 1; i < data.length; i++) {
      var emailInSheet = String(data[i][2] || '').trim().toLowerCase();
      if (emailInSheet === userEmail) {
        return true;
      }
    }
    return false;
  } catch (e) {
    Logger.log('[RBAC] Erro ao verificar permissões: ' + e.toString());
    return false;
  }
}

/**
 * Retorna as permissões do usuário ativo para o Frontend.
 */
function getUserPermissions() {
  try {
    var email = Session.getActiveUser().getEmail() || '';
    var canEdit = isUserAuthorized();
    var member = findSquadMemberByEmail(email);
    var papel = member ? member.papel : '';
    var isManager = isManagerPapel(papel);
    return JSON.stringify({
      success: true,
      email: email,
      canEdit: canEdit,
      isManager: isManager,
      papel: papel
    });
  } catch (e) {
    return JSON.stringify({
      success: false,
      canEdit: false,
      isManager: false,
      message: e.toString()
    });
  }
}

function isManagerPapel(papel) {
  return normalizePlace(papel) === 'tech manager';
}

function findSquadMemberByEmail(email) {
  var target = String(email || '').trim().toLowerCase();
  if (!target) return null;

  var ss = getActiveDb();
  if (!ss) return null;

  var rows = sheetRows(ss, 'Integrantes_Squad');
  for (var i = 0; i < rows.length; i++) {
    var rowEmail = String(rows[i][2] || '').trim().toLowerCase();
    if (rowEmail === target) {
      return {
        id: String(rows[i][0] || '').trim(),
        nome: String(rows[i][1] || '').trim(),
        email: rowEmail,
        papel: String(rows[i][3] || '').trim()
      };
    }
  }
  return null;
}

function getCurrentActor() {
  var email = String(Session.getActiveUser().getEmail() || '').trim().toLowerCase();
  var member = findSquadMemberByEmail(email);
  return {
    email: email,
    authorized: !!member,
    isManager: member ? isManagerPapel(member.papel) : false,
    nome: member ? member.nome : '',
    papel: member ? member.papel : ''
  };
}

function canActOnAbsenceTarget(actor, targetEmail) {
  var target = String(targetEmail || '').trim().toLowerCase();
  if (!actor || !actor.authorized || !target) return false;
  if (actor.isManager) return !!findSquadMemberByEmail(target);
  return actor.email === target;
}

function pad2(n) {
  return n < 10 ? '0' + n : String(n);
}

function formatSheetDate(dateObj) {
  return pad2(dateObj.getDate()) + '/' + pad2(dateObj.getMonth() + 1) + '/' + dateObj.getFullYear();
}

function parseSheetDate(str) {
  if (str === null || str === undefined || str === '') return null;
  if (Object.prototype.toString.call(str) === '[object Date]' && !isNaN(str.getTime())) {
    return new Date(str.getFullYear(), str.getMonth(), str.getDate());
  }
  str = String(str).trim();
  // Remove horário exibido (ex.: "03/11/2026 00:00:00")
  str = str.replace(/\s+\d{1,2}:\d{2}(:\d{2})?.*$/, '');
  var iso = str.indexOf('-') !== -1;
  var parts = iso ? str.split('-') : str.split('/');
  if (parts.length !== 3) return null;

  var year;
  var month;
  var day;
  if (iso && parts[0].length === 4) {
    year = parseInt(parts[0], 10);
    month = parseInt(parts[1], 10) - 1;
    day = parseInt(parts[2], 10);
  } else {
    day = parseInt(parts[0], 10);
    month = parseInt(parts[1], 10) - 1;
    year = parseInt(parts[2], 10);
  }

  if (isNaN(year) || isNaN(month) || isNaN(day)) return null;
  if (month < 0 || month > 11 || day < 1 || day > 31) return null;
  return new Date(year, month, day);
}

/** Converte célula da planilha (Date ou texto) para DD/MM/AAAA. */
function cellToSheetDateString(value, displayFallback) {
  // Preferir o texto exibido: evita erro de fuso quando getValues() devolve Date UTC.
  var fromDisplay = parseSheetDate(displayFallback);
  if (fromDisplay) return formatSheetDate(fromDisplay);
  if (Object.prototype.toString.call(value) === '[object Date]' && !isNaN(value.getTime())) {
    try {
      return Utilities.formatDate(value, Session.getScriptTimeZone() || 'America/Sao_Paulo', 'dd/MM/yyyy');
    } catch (e) {
      return formatSheetDate(new Date(value.getFullYear(), value.getMonth(), value.getDate()));
    }
  }
  var fromValue = parseSheetDate(value);
  if (fromValue) return formatSheetDate(fromValue);
  return String(displayFallback || value || '').trim();
}

function startOfToday() {
  var now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate());
}

function normalizeEscalaStatus(status) {
  return String(status || '')
    .trim()
    .toLowerCase()
    .replace(/í/g, 'i')
    .replace(/ú/g, 'u');
}

function expectedEscalaStatus(item, today) {
  if (normalizeEscalaStatus(item && item.status) === 'cancelado') return 'Cancelado';
  var start = parseSheetDate(item.dataInicio);
  var end = parseSheetDate(item.dataFim);
  if (!start || !end) return '';
  if (end.getTime() < today) return 'Concluído';
  if (start.getTime() > today) return 'Programado';
  return 'Ativo';
}

function syncEscalaStatus(sheet, schedules) {
  var today = startOfToday().getTime();
  var updates = [];

  schedules.forEach(function(item) {
    if (normalizeEscalaStatus(item.status) === 'cancelado') return;
    var expected = expectedEscalaStatus(item, today);
    if (!expected || !item.sheetRow) return;
    if (normalizeEscalaStatus(item.status) === normalizeEscalaStatus(expected)) return;
    updates.push([item.sheetRow, expected]);
    item.status = expected;
  });

  updates.forEach(function(update) {
    sheet.getRange(update[0], 7).setValue(update[1]);
  });
}

/**
 * IDs de Controle_Releases com Status = Cancelado (para filtrar espelhos).
 */
function loadCancelledControleReleaseIdSet(ss) {
  var set = {};
  try {
    var loaded = loadControleReleaseRows(ss);
    (loaded.rows || []).forEach(function(row) {
      if (String(row.status || '').trim().toLowerCase() === 'cancelado' && row.id) {
        set[String(row.id).trim()] = true;
      }
    });
  } catch (e) {
    Logger.log('[Escala] Falha ao carregar CRs cancelados: ' + e.toString());
  }
  return set;
}

function isEscalaTurnExcluded(item, cancelledCrSet) {
  if (!item) return true;
  if (normalizeEscalaStatus(item.status) === 'cancelado') return true;
  var cr = String(item.controleReleaseId || '').trim();
  if (cr && cancelledCrSet && cancelledCrSet[cr]) return true;
  return false;
}

var ESCALA_CORE_HEADERS = [
  'ID',
  'Desenvolvedor_Email',
  'Desenvolvedor_Nome',
  'Data_Inicio',
  'Data_Fim',
  'Duracao_Semanas',
  'Status',
  'Observacao'
];

var ESCALA_RELEASE_HEADERS = [
  'Release_Tribo_VD',
  'Controle_Release_ID'
];

/**
 * Garante Escala_Sustentacao com colunas de release no fim (não altera índices 1–8).
 */
function ensureEscalaSheet(ss) {
  var sheet = ss.getSheetByName('Escala_Sustentacao');
  if (!sheet) {
    sheet = ss.insertSheet('Escala_Sustentacao');
    sheet.appendRow(ESCALA_CORE_HEADERS.concat(ESCALA_RELEASE_HEADERS));
    return {
      sheet: sheet,
      releaseTriboCol: 9,
      controleReleaseIdCol: 10
    };
  }

  var lastCol = Math.max(sheet.getLastColumn(), 1);
  var headers = sheet.getRange(1, 1, 1, lastCol).getDisplayValues()[0] || [];
  var map = {};
  headers.forEach(function(h, idx) {
    var key = normalizeHeaderKey(h);
    if (key) map[key] = idx + 1;
  });

  var nextCol = lastCol + 1;
  ESCALA_RELEASE_HEADERS.forEach(function(name) {
    var key = normalizeHeaderKey(name);
    if (map[key]) return;
    sheet.getRange(1, nextCol).setValue(name);
    map[key] = nextCol;
    nextCol += 1;
  });

  return {
    sheet: sheet,
    releaseTriboCol: map[normalizeHeaderKey('Release_Tribo_VD')] || 9,
    controleReleaseIdCol: map[normalizeHeaderKey('Controle_Release_ID')] || 10
  };
}

/**
 * Releases ativas para backfill / enrich da escala.
 */
function loadActiveReleaseWindows(ss) {
  var releases = [];
  var loaded = null;
  try {
    loaded = loadControleReleaseRows(ss);
  } catch (e) {
    Logger.log('[Escala] Controle_Releases indisponível para backfill: ' + e.toString());
    return releases;
  }
  if (!loaded || !loaded.rows) return releases;

  loaded.rows.forEach(function(row) {
    if (String(row.status || '').trim().toLowerCase() === 'cancelado') return;
    var start = parseSheetDate(row.dataInicio);
    var end = parseSheetDate(row.dataFim);
    if (!start || !end) return;
    releases.push({
      id: row.id,
      releaseTribo: row.releaseTribo,
      dataInicio: start,
      dataFim: end
    });
  });
  return releases;
}

/**
 * Maior overlap com release ativa; empate favorece quem cobre o início do turno.
 */
function bestReleaseForTurn(releases, turnStart, turnEnd) {
  var best = null;
  var bestDays = -1;
  releases.forEach(function(rel) {
    if (!rangesIntersect(turnStart, turnEnd, rel.dataInicio, rel.dataFim)) return;
    var days = overlapInclusiveDays(turnStart, turnEnd, rel.dataInicio, rel.dataFim);
    if (days <= 0) return;
    var coversStart = rel.dataInicio.getTime() <= turnStart.getTime() && turnStart.getTime() <= rel.dataFim.getTime();
    var better = false;
    if (!best || days > bestDays) {
      better = true;
    } else if (days === bestDays) {
      var bestCoversStart =
        best.dataInicio.getTime() <= turnStart.getTime() && turnStart.getTime() <= best.dataFim.getTime();
      if (coversStart && !bestCoversStart) better = true;
      else if (coversStart === bestCoversStart && rel.dataInicio.getTime() < best.dataInicio.getTime()) better = true;
    }
    if (better) {
      best = rel;
      bestDays = days;
    }
  });
  return best;
}

/**
 * Preenche Release_Tribo_VD / Controle_Release_ID só quando vazios.
 */
function backfillEscalaReleaseLinks(sheet, schedules, colMap, releases) {
  if (!releases || !releases.length) return;
  schedules.forEach(function(item) {
    if (!item.sheetRow) return;
    if (item.releaseTribo && item.controleReleaseId) return;
    var start = parseSheetDate(item.dataInicio);
    var end = parseSheetDate(item.dataFim);
    if (!start || !end) return;
    var best = bestReleaseForTurn(releases, start, end);
    if (!best) return;
    if (!item.releaseTribo) {
      item.releaseTribo = best.releaseTribo;
      sheet.getRange(item.sheetRow, colMap.releaseTriboCol).setValue(best.releaseTribo);
    }
    if (!item.controleReleaseId) {
      item.controleReleaseId = best.id;
      sheet.getRange(item.sheetRow, colMap.controleReleaseIdCol).setValue(best.id);
    }
  });
}

function nextReleaseId(sheet) {
  var data = sheet.getDataRange().getDisplayValues();
  var max = 0;
  for (var i = 1; i < data.length; i++) {
    var match = String(data[i][0] || '').trim().match(/^REL-(\d+)$/i);
    if (!match) continue;
    var n = parseInt(match[1], 10);
    if (n > max) max = n;
  }
  var num = String(max + 1);
  while (num.length < 3) num = '0' + num;
  return 'REL-' + num;
}

function padIdNumber(n) {
  var num = String(n);
  while (num.length < 3) num = '0' + num;
  return num;
}

function nextAbsenceId(sheet) {
  var data = sheet.getDataRange().getDisplayValues();
  var max = 0;
  for (var i = 1; i < data.length; i++) {
    var match = String(data[i][0] || '').trim().match(/^AUS-(\d+)$/i);
    if (!match) continue;
    var n = parseInt(match[1], 10);
    if (n > max) max = n;
  }
  return 'AUS-' + padIdNumber(max + 1);
}

var ABSENCE_HEADERS = [
  'ID',
  'Desenvolvedor',
  'Data_Inicio',
  'Data_Fim',
  'Tipo',
  'Modalidade',
  'Horas',
  'Observacao',
  'Criado_Por',
  'Status'
];

function normalizeHeaderKey(value) {
  return normalizePlace(value).replace(/\s+/g, '_');
}

function isLegacyAbsencesSheet(headers, firstDataRow) {
  var h0 = normalizeHeaderKey(headers[0]);
  if (h0 === 'id') return false;
  if (h0 === 'desenvolvedor') return true;
  if (firstDataRow && String(firstDataRow[0] || '').indexOf('@') !== -1) return true;
  return false;
}

function ensureAbsencesSheet(ss) {
  var sheet = ss.getSheetByName('Ausencias_e_Eventos');
  if (!sheet) {
    sheet = ss.insertSheet('Ausencias_e_Eventos');
    sheet.appendRow(ABSENCE_HEADERS);
    return sheet;
  }

  var lastRow = sheet.getLastRow();
  var lastCol = Math.max(sheet.getLastColumn(), 1);
  var headers = sheet.getRange(1, 1, 1, lastCol).getDisplayValues()[0];
  var firstData = lastRow > 1 ? sheet.getRange(2, 1, 1, lastCol).getDisplayValues()[0] : null;

  if (isLegacyAbsencesSheet(headers, firstData)) {
    var legacy = sheet.getDataRange().getDisplayValues();
    var migrated = [ABSENCE_HEADERS];
    for (var i = 1; i < legacy.length; i++) {
      var row = legacy[i];
      var email = String(row[0] || '').trim();
      if (!email) continue;
      var hoursText = String(row[4] || '').trim();
      migrated.push([
        'AUS-' + padIdNumber(i),
        email,
        String(row[1] || '').trim(),
        String(row[2] || '').trim(),
        String(row[3] || '').trim(),
        hoursText === '' ? 'Dia' : 'Hora',
        hoursText,
        '',
        '',
        'Ativo'
      ]);
    }
    sheet.clear();
    sheet.getRange(1, 1, migrated.length, ABSENCE_HEADERS.length).setValues(migrated);
    return sheet;
  }

  var headerMap = {};
  headers.forEach(function(h, idx) {
    headerMap[normalizeHeaderKey(h)] = idx;
  });

  var missing = [];
  ABSENCE_HEADERS.forEach(function(name) {
    if (headerMap[normalizeHeaderKey(name)] === undefined) missing.push(name);
  });

  if (missing.length) {
    var startCol = lastCol + 1;
    sheet.getRange(1, startCol, 1, startCol + missing.length - 1).setValues([missing]);
  }

  return sheet;
}

function parseAbsenceModalidade(modalidade, hoursText) {
  var mod = normalizeHeaderKey(modalidade);
  if (mod === 'dia') return 'Dia';
  if (mod === 'hora') return 'Hora';
  return String(hoursText || '').trim() === '' ? 'Dia' : 'Hora';
}

function parseAbsenceStatus(status) {
  var st = normalizeHeaderKey(status);
  if (st === 'cancelado') return 'Cancelado';
  return 'Ativo';
}

function readAbsenceRow(row) {
  var c0 = String(row[0] || '').trim();
  if (c0.indexOf('@') !== -1) {
    var legacyHours = String(row[4] || '').trim();
    return {
      id: '',
      email: c0.toLowerCase(),
      dataInicio: String(row[1] || '').trim(),
      dataFim: String(row[2] || '').trim(),
      tipo: String(row[3] || '').trim(),
      modalidade: parseAbsenceModalidade('', legacyHours),
      horas: legacyHours,
      observacao: '',
      criadoPor: '',
      status: 'Ativo',
      sheetRow: null
    };
  }

  var hoursText = String(row[6] || '').trim();
  return {
    id: c0,
    email: String(row[1] || '').trim().toLowerCase(),
    dataInicio: String(row[2] || '').trim(),
    dataFim: String(row[3] || '').trim(),
    tipo: String(row[4] || '').trim(),
    modalidade: parseAbsenceModalidade(row[5], hoursText),
    horas: hoursText,
    observacao: String(row[7] || '').trim(),
    criadoPor: String(row[8] || '').trim().toLowerCase(),
    status: parseAbsenceStatus(row[9]),
    sheetRow: null
  };
}

function validateAbsencePayload(payload) {
  if (!payload) return { ok: false, message: 'Dados da ausência não informados.' };

  var email = String(payload.desenvolvedor || '').trim().toLowerCase();
  if (!email || email.indexOf('@') === -1) {
    return { ok: false, message: 'Informe o e-mail do colaborador.' };
  }
  if (!findSquadMemberByEmail(email)) {
    return { ok: false, message: 'O colaborador precisa estar em Integrantes_Squad.' };
  }

  var start = parseSheetDate(payload.dataInicio);
  var end = parseSheetDate(payload.dataFim);
  if (!start || !end) {
    return { ok: false, message: 'Informe Data início e Data fim válidas.' };
  }
  if (end.getTime() < start.getTime()) {
    return { ok: false, message: 'Data fim não pode ser anterior à data início.' };
  }

  var modalidade = parseAbsenceModalidade(payload.modalidade, payload.horas);
  var tipo = String(payload.tipo || '').trim();
  if (!tipo) return { ok: false, message: 'Informe o tipo da ausência.' };

  var hoursText = '';
  if (modalidade === 'Hora') {
    var hours = parseFloat(String(payload.horas || '').replace(',', '.'));
    if (isNaN(hours) || hours <= 0) {
      return { ok: false, message: 'Para modalidade Hora, informe uma quantidade de horas maior que zero.' };
    }
    hoursText = String(hours);
  }

  return {
    ok: true,
    email: email,
    dataInicio: formatSheetDate(start),
    dataFim: formatSheetDate(end),
    tipo: tipo,
    modalidade: modalidade,
    horas: hoursText,
    observacao: String(payload.observacao || '').trim()
  };
}

/**
 * Lista integrantes para o seletor de ausências (gestor).
 */
function getSquadMembers() {
  try {
    var ss = getActiveDb();
    if (!ss) return JSON.stringify({ success: false, message: 'Planilha ativa não encontrada.' });

    var members = [];
    sheetRows(ss, 'Integrantes_Squad').forEach(function(row) {
      var email = String(row[2] || '').trim().toLowerCase();
      if (!email) return;
      members.push({
        id: String(row[0] || '').trim(),
        nome: String(row[1] || '').trim(),
        email: email,
        papel: String(row[3] || '').trim()
      });
    });

    members.sort(function(a, b) {
      return String(a.nome || a.email).localeCompare(String(b.nome || b.email), 'pt-BR');
    });

    return JSON.stringify({ success: true, data: members });
  } catch (e) {
    return JSON.stringify({ success: false, message: e.toString() });
  }
}

/**
 * Intervalo [início, fim] do filtro de ausências.
 * year obrigatório; month 1–12 opcional (vazio = ano inteiro).
 */
function getAbsenceFilterRange(year, month) {
  var y = parseInt(year, 10);
  if (isNaN(y) || y < 1970 || y > 2100) {
    return { ok: false, message: 'Informe um ano válido para filtrar as ausências.' };
  }

  var m = null;
  if (month !== null && month !== undefined && String(month).trim() !== '') {
    m = parseInt(month, 10);
    if (isNaN(m) || m < 1 || m > 12) {
      return { ok: false, message: 'Informe um mês válido (1–12) ou deixe em branco.' };
    }
  }

  var rangeStart;
  var rangeEnd;
  if (m === null) {
    rangeStart = new Date(y, 0, 1);
    rangeEnd = new Date(y, 11, 31);
  } else {
    rangeStart = new Date(y, m - 1, 1);
    rangeEnd = new Date(y, m, 0);
  }

  return { ok: true, year: y, month: m, rangeStart: rangeStart, rangeEnd: rangeEnd };
}

function absenceOverlapsRange(item, rangeStart, rangeEnd) {
  var start = parseSheetDate(item.dataInicio);
  var end = parseSheetDate(item.dataFim);
  if (!start || !end) return false;
  return start.getTime() <= rangeEnd.getTime() && end.getTime() >= rangeStart.getTime();
}

/**
 * Lista ausências ativas filtradas por ano (obrigatório) e mês (opcional).
 * Sem mês, retorna todas as ausências que cruzam o ano.
 */
function getAbsences(year, month) {
  try {
    var filter = getAbsenceFilterRange(year, month);
    if (!filter.ok) {
      return JSON.stringify({ success: false, message: filter.message });
    }

    var ss = getActiveDb();
    if (!ss) return JSON.stringify({ success: false, message: 'Planilha ativa não encontrada.' });

    ensureAbsencesSheet(ss);
    var sheet = ss.getSheetByName('Ausencias_e_Eventos');
    var data = sheet.getDataRange().getDisplayValues();
    var nameByEmail = {};
    sheetRows(ss, 'Integrantes_Squad').forEach(function(row) {
      var email = String(row[2] || '').trim().toLowerCase();
      if (email) nameByEmail[email] = String(row[1] || '').trim();
    });

    var items = [];
    for (var i = 1; i < data.length; i++) {
      var item = readAbsenceRow(data[i]);
      if (!item.email) continue;
      if (item.status === 'Cancelado') continue;
      if (!absenceOverlapsRange(item, filter.rangeStart, filter.rangeEnd)) continue;
      item.nome = nameByEmail[item.email] || item.email;
      item.sheetRow = i + 1;
      items.push(item);
    }

    items.sort(function(a, b) {
      var da = parseSheetDate(a.dataInicio);
      var db = parseSheetDate(b.dataInicio);
      if (da && db) return da.getTime() - db.getTime();
      return String(a.dataInicio).localeCompare(String(b.dataInicio));
    });

    return JSON.stringify({
      success: true,
      data: items,
      filter: { year: filter.year, month: filter.month }
    });
  } catch (e) {
    return JSON.stringify({ success: false, message: e.toString() });
  }
}

/**
 * Cria ausência. Colaborador só para si; Tech Manager para qualquer integrante.
 */
function saveAbsence(payload) {
  try {
    var actor = getCurrentActor();
    if (!actor.authorized) {
      return JSON.stringify({
        success: false,
        message: 'Acesso negado: apenas membros da squad vd+ Core podem cadastrar ausências.'
      });
    }

    var validated = validateAbsencePayload(payload);
    if (!validated.ok) {
      return JSON.stringify({ success: false, message: validated.message });
    }

    if (!canActOnAbsenceTarget(actor, validated.email)) {
      return JSON.stringify({
        success: false,
        message: 'Você só pode cadastrar a própria ausência. Peça ao gestor para registrar de outro colaborador.'
      });
    }

    var ss = getActiveDb();
    if (!ss) return JSON.stringify({ success: false, message: 'Planilha ativa não encontrada.' });

    var sheet = ensureAbsencesSheet(ss);
    var idGenerated = nextAbsenceId(sheet);

    sheet.appendRow([
      idGenerated,
      validated.email,
      validated.dataInicio,
      validated.dataFim,
      validated.tipo,
      validated.modalidade,
      validated.horas,
      validated.observacao,
      actor.email,
      'Ativo'
    ]);

    return JSON.stringify({
      success: true,
      message: 'Ausência cadastrada com sucesso!',
      id: idGenerated
    });
  } catch (e) {
    return JSON.stringify({ success: false, message: 'Erro ao salvar: ' + e.toString() });
  }
}

/**
 * Atualiza ausência ativa. Mesmas regras de alvo do cadastro.
 */
function updateAbsence(payload) {
  try {
    var actor = getCurrentActor();
    if (!actor.authorized) {
      return JSON.stringify({
        success: false,
        message: 'Acesso negado: apenas membros da squad vd+ Core podem alterar ausências.'
      });
    }

    if (!payload || !payload.id) {
      return JSON.stringify({ success: false, message: 'ID da ausência não informado.' });
    }

    var validated = validateAbsencePayload(payload);
    if (!validated.ok) {
      return JSON.stringify({ success: false, message: validated.message });
    }

    if (!canActOnAbsenceTarget(actor, validated.email)) {
      return JSON.stringify({
        success: false,
        message: 'Você só pode editar a própria ausência.'
      });
    }

    var ss = getActiveDb();
    if (!ss) return JSON.stringify({ success: false, message: 'Planilha ativa não encontrada.' });

    var sheet = ensureAbsencesSheet(ss);
    var data = sheet.getDataRange().getDisplayValues();
    var rowIndex = -1;
    var current = null;

    for (var i = 1; i < data.length; i++) {
      var item = readAbsenceRow(data[i]);
      if (String(item.id).trim() === String(payload.id).trim()) {
        rowIndex = i + 1;
        current = item;
        break;
      }
    }

    if (rowIndex === -1 || !current) {
      return JSON.stringify({ success: false, message: 'Ausência ' + payload.id + ' não encontrada.' });
    }

    if (current.status === 'Cancelado') {
      return JSON.stringify({ success: false, message: 'Ausência cancelada não pode ser editada.' });
    }

    if (!canActOnAbsenceTarget(actor, current.email)) {
      return JSON.stringify({
        success: false,
        message: 'Você só pode editar a própria ausência.'
      });
    }

    if (!actor.isManager && validated.email !== actor.email) {
      return JSON.stringify({
        success: false,
        message: 'Você não pode transferir a ausência para outro colaborador.'
      });
    }

    sheet.getRange(rowIndex, 1, 1, ABSENCE_HEADERS.length).setValues([[
      current.id,
      validated.email,
      validated.dataInicio,
      validated.dataFim,
      validated.tipo,
      validated.modalidade,
      validated.horas,
      validated.observacao,
      current.criadoPor || actor.email,
      'Ativo'
    ]]);

    return JSON.stringify({
      success: true,
      message: 'Ausência ' + current.id + ' atualizada com sucesso!'
    });
  } catch (e) {
    return JSON.stringify({ success: false, message: 'Erro ao atualizar: ' + e.toString() });
  }
}

/**
 * Exclusão lógica de ausência.
 */
function cancelAbsence(id) {
  try {
    var actor = getCurrentActor();
    if (!actor.authorized) {
      return JSON.stringify({
        success: false,
        message: 'Acesso negado: apenas membros da squad vd+ Core podem cancelar ausências.'
      });
    }

    if (!id) return JSON.stringify({ success: false, message: 'ID da ausência não informado.' });

    var ss = getActiveDb();
    if (!ss) return JSON.stringify({ success: false, message: 'Planilha ativa não encontrada.' });

    var sheet = ensureAbsencesSheet(ss);
    var data = sheet.getDataRange().getDisplayValues();
    var rowIndex = -1;
    var current = null;

    for (var i = 1; i < data.length; i++) {
      var item = readAbsenceRow(data[i]);
      if (String(item.id).trim() === String(id).trim()) {
        rowIndex = i + 1;
        current = item;
        break;
      }
    }

    if (rowIndex === -1 || !current) {
      return JSON.stringify({ success: false, message: 'Ausência ' + id + ' não encontrada.' });
    }

    if (!canActOnAbsenceTarget(actor, current.email)) {
      return JSON.stringify({
        success: false,
        message: 'Você só pode cancelar a própria ausência.'
      });
    }

    sheet.getRange(rowIndex, 10).setValue('Cancelado');

    return JSON.stringify({
      success: true,
      message: 'Ausência ' + id + ' cancelada com sucesso!'
    });
  } catch (e) {
    return JSON.stringify({ success: false, message: 'Erro ao cancelar: ' + e.toString() });
  }
}

var RITUAL_HEADERS = ['ID', 'Nome', 'Horas_Ocorrencia', 'Cadencia', 'Obrigatorio', 'Data_Ancora'];
var RITUAL_SHEET_NAMES = ['Ritos', 'Rituais_e_Overhead'];
var RITUAL_CADENCIAS = {
  diaria: 'Diaria',
  quinzenal: 'Quinzenal',
  mensal: 'Mensal',
  trimestral: 'Trimestral',
  semestral: 'Semestral'
};

function findRitualsSheet(ss) {
  for (var i = 0; i < RITUAL_SHEET_NAMES.length; i++) {
    var sheet = ss.getSheetByName(RITUAL_SHEET_NAMES[i]);
    if (sheet) return sheet;
  }
  return null;
}

function getRitualsSheetName(ss) {
  var sheet = findRitualsSheet(ss);
  return sheet ? sheet.getName() : 'Ritos';
}

function nextRitualId(sheet) {
  var data = sheet.getDataRange().getDisplayValues();
  var max = 0;
  for (var i = 1; i < data.length; i++) {
    var match = String(data[i][0] || '').trim().match(/^RIT-(\d+)$/i);
    if (!match) continue;
    var n = parseInt(match[1], 10);
    if (n > max) max = n;
  }
  return 'RIT-' + padIdNumber(max + 1);
}

function parseRitualObrigatorio(value) {
  return normalizePlace(value) === 'sim' ? 'Sim' : 'Nao';
}

function parseRitualCadencia(value) {
  var key = normalizeHeaderKey(value);
  if (RITUAL_CADENCIAS[key]) return RITUAL_CADENCIAS[key];
  return '';
}

function ritualHeaderMap(headers) {
  var map = {};
  headers.forEach(function(h, idx) {
    map[normalizeHeaderKey(h)] = idx;
  });
  return map;
}

function needsRitualCadenciaMigration(headers) {
  var map = ritualHeaderMap(headers);
  if (map.cadencia === undefined || map.horas_ocorrencia === undefined) return true;
  if (map.data_ancora === undefined) return true;
  return false;
}

function firstWeekdayOfMonth(year, month) {
  var day = new Date(year, month, 1);
  while (day.getDay() === 0 || day.getDay() === 6) {
    day = addDays(day, 1);
  }
  return day;
}

function isoWeekNumber(date) {
  var d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + 3 - ((d.getDay() + 6) % 7));
  var week1 = new Date(d.getFullYear(), 0, 4);
  return 1 + Math.round(((d.getTime() - week1.getTime()) / 86400000 - 3 + ((week1.getDay() + 6) % 7)) / 7);
}

function mondayOfDate(date) {
  var day = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  var dow = day.getDay();
  var offset = dow === 0 ? -6 : 1 - dow;
  return addDays(day, offset);
}

function weekdayOnOrAfter(dateObj) {
  var day = new Date(dateObj.getFullYear(), dateObj.getMonth(), dateObj.getDate());
  while (day.getDay() === 0 || day.getDay() === 6) {
    day = addDays(day, 1);
  }
  return day;
}

function anchoredDayInMonth(year, month, anchor) {
  var lastDay = new Date(year, month + 1, 0).getDate();
  var dayNum = Math.min(anchor.getDate(), lastDay);
  return weekdayOnOrAfter(new Date(year, month, dayNum));
}

/**
 * Datas de ocorrência do rito dentro de [start, end] (inclusive).
 * Com Data_Ancora: quinzenal a cada 14 dias; mensal/… no dia do mês da âncora.
 * Sem âncora: quinzenal = semanas ISO ímpares; mensal/… = 1º dia útil.
 */
function ritualOccurrenceDates(cadencia, start, end, anchor) {
  var dates = [];
  var seen = {};
  function pushDate(dateObj) {
    if (!dateObj) return;
    if (dateObj.getTime() < start.getTime() || dateObj.getTime() > end.getTime()) return;
    var key = formatSheetDate(dateObj);
    if (seen[key]) return;
    seen[key] = true;
    dates.push(new Date(dateObj.getFullYear(), dateObj.getMonth(), dateObj.getDate()));
  }

  if (cadencia === 'Diaria') {
    var cursor = new Date(start.getFullYear(), start.getMonth(), start.getDate());
    while (cursor.getTime() <= end.getTime()) {
      var dow = cursor.getDay();
      if (dow !== 0 && dow !== 6) pushDate(cursor);
      cursor = addDays(cursor, 1);
    }
    return dates;
  }

  if (cadencia === 'Quinzenal') {
    if (anchor) {
      var biweekly = mondayOfDate(anchor);
      while (biweekly.getTime() < start.getTime()) biweekly = addDays(biweekly, 14);
      while (biweekly.getTime() > start.getTime()) biweekly = addDays(biweekly, -14);
      if (biweekly.getTime() < start.getTime()) biweekly = addDays(biweekly, 14);
      while (biweekly.getTime() <= end.getTime()) {
        pushDate(biweekly);
        biweekly = addDays(biweekly, 14);
      }
      return dates;
    }
    var weekCursor = mondayOfDate(start);
    while (weekCursor.getTime() <= end.getTime()) {
      if (isoWeekNumber(weekCursor) % 2 === 1) pushDate(weekCursor);
      weekCursor = addDays(weekCursor, 7);
    }
    return dates;
  }

  var month = new Date(start.getFullYear(), start.getMonth(), 1);
  var endMonth = new Date(end.getFullYear(), end.getMonth(), 1);
  while (month.getTime() <= endMonth.getTime()) {
    var m = month.getMonth() + 1;
    var include = false;
    if (cadencia === 'Mensal') include = true;
    if (cadencia === 'Trimestral' && (m === 1 || m === 4 || m === 7 || m === 10)) include = true;
    if (cadencia === 'Semestral' && (m === 1 || m === 7)) include = true;
    if (include) {
      if (anchor) pushDate(anchoredDayInMonth(month.getFullYear(), month.getMonth(), anchor));
      else pushDate(firstWeekdayOfMonth(month.getFullYear(), month.getMonth()));
    }
    month = new Date(month.getFullYear(), month.getMonth() + 1, 1);
  }
  return dates;
}

function ensureRitualsSheet(ss) {
  var sheet = findRitualsSheet(ss);
  if (!sheet) {
    sheet = ss.insertSheet('Ritos');
    sheet.appendRow(RITUAL_HEADERS);
    return sheet;
  }

  if (sheet.getName() !== 'Ritos') {
    try {
      sheet.setName('Ritos');
    } catch (renameErr) {
      Logger.log('[Ritos] Não foi possível renomear a aba: ' + renameErr.toString());
    }
  }

  var lastCol = Math.max(sheet.getLastColumn(), 1);
  var headers = sheet.getRange(1, 1, 1, lastCol).getDisplayValues()[0];
  if (!needsRitualCadenciaMigration(headers)) return sheet;

  var legacy = sheet.getDataRange().getDisplayValues();
  var map = ritualHeaderMap(legacy[0] || []);
  var migrated = [RITUAL_HEADERS];
  var seq = 0;

  for (var i = 1; i < legacy.length; i++) {
    var row = legacy[i];
    var id = map.id !== undefined ? String(row[map.id] || '').trim() : '';
    var nomeIdx = map.nome !== undefined ? map.nome : (map.ritual !== undefined ? map.ritual : 0);
    var nome = String(row[nomeIdx] || '').trim();
    if (!nome) continue;

    var catIdx = map.categoria;
    if (catIdx !== undefined && parseRitualCategoriaLegacy(row[catIdx]) === 'Overhead') {
      continue;
    }

    var horasSemanaIdx = map.horas_semana;
    var horasOcIdx = map.horas_ocorrencia;
    var cadIdx = map.cadencia;
    var obrIdx = map.obrigatorio !== undefined ? map.obrigatorio : 2;
    var ancoraIdx = map.data_ancora;

    var horasOc = '';
    var cadencia = parseRitualCadencia(cadIdx !== undefined ? row[cadIdx] : '');
    if (horasOcIdx !== undefined && String(row[horasOcIdx] || '').trim()) {
      horasOc = String(row[horasOcIdx]).trim();
    } else if (horasSemanaIdx !== undefined && String(row[horasSemanaIdx] || '').trim()) {
      var weekly = parseFloat(String(row[horasSemanaIdx]).replace(',', '.'));
      if (!isNaN(weekly) && weekly > 0) {
        horasOc = String(Math.round((weekly / 5) * 100) / 100);
        if (!cadencia) cadencia = 'Diaria';
      }
    }
    if (!cadencia) cadencia = 'Diaria';
    if (!horasOc) continue;

    seq += 1;
    if (!id.match(/^RIT-/i)) id = 'RIT-' + padIdNumber(seq);

    var ancora = ancoraIdx !== undefined ? String(row[ancoraIdx] || '').trim() : '';

    migrated.push([
      id,
      nome,
      horasOc,
      cadencia,
      parseRitualObrigatorio(row[obrIdx]) === 'Sim' ? 'Sim' : 'Não',
      ancora
    ]);
  }

  sheet.clear();
  if (migrated.length) {
    var width = migrated[0].length;
    for (var r = 1; r < migrated.length; r++) {
      while (migrated[r].length < width) migrated[r].push('');
      if (migrated[r].length > width) migrated[r] = migrated[r].slice(0, width);
    }
    sheet.getRange(1, 1, migrated.length, width).setValues(migrated);
  }
  return sheet;
}

function parseRitualCategoriaLegacy(value) {
  var key = normalizeHeaderKey(value);
  if (key === 'overhead') return 'Overhead';
  return 'Ritual';
}

function readRitualRow(row) {
  var c0 = String(row[0] || '').trim();
  if (c0.match(/^RIT-/i)) {
    return {
      id: c0,
      nome: String(row[1] || '').trim(),
      horasOcorrencia: String(row[2] || '').trim(),
      cadencia: parseRitualCadencia(row[3]) || 'Diaria',
      obrigatorio: parseRitualObrigatorio(row[4]) === 'Sim' ? 'Sim' : 'Não',
      dataAncora: String(row[5] || '').trim()
    };
  }

  var weekly = parseFloat(String(row[1] || '').replace(',', '.'));
  var horasOc = !isNaN(weekly) && weekly > 0 ? String(Math.round((weekly / 5) * 100) / 100) : '';
  return {
    id: '',
    nome: c0,
    horasOcorrencia: horasOc,
    cadencia: 'Diaria',
    obrigatorio: parseRitualObrigatorio(row[2]) === 'Sim' ? 'Sim' : 'Não',
    dataAncora: ''
  };
}

function loadActiveRituals(ss) {
  var items = [];
  sheetRows(ss, getRitualsSheetName(ss)).forEach(function(row) {
    var item = readRitualRow(row);
    if (!item.nome || item.obrigatorio !== 'Sim') return;
    var hours = parseFloat(String(item.horasOcorrencia || '').replace(',', '.'));
    if (isNaN(hours) || hours <= 0) return;
    var cadencia = parseRitualCadencia(item.cadencia) || 'Diaria';
    items.push({
      nome: item.nome,
      horasOcorrencia: hours,
      cadencia: cadencia,
      ancora: parseSheetDate(item.dataAncora) || null
    });
  });
  return items;
}

function applyRitualsToDayHours(dayHours, rituals, start, end) {
  var cutTotal = 0;
  rituals.forEach(function(ritual) {
    ritualOccurrenceDates(ritual.cadencia, start, end, ritual.ancora).forEach(function(dateObj) {
      var key = formatSheetDate(dateObj);
      if (dayHours[key] === undefined || dayHours[key] <= 0) return;
      var cut = Math.min(dayHours[key], ritual.horasOcorrencia);
      dayHours[key] -= cut;
      cutTotal += cut;
    });
  });
  return cutTotal;
}

function validateRitualPayload(payload) {
  if (!payload) return { ok: false, message: 'Dados não informados.' };
  var nome = String(payload.nome || '').trim();
  if (!nome) return { ok: false, message: 'Informe o nome.' };
  var hours = parseFloat(String(payload.horasOcorrencia || '').replace(',', '.'));
  if (isNaN(hours) || hours <= 0) {
    return { ok: false, message: 'Informe horas por ocorrência maiores que zero.' };
  }
  var cadencia = parseRitualCadencia(payload.cadencia);
  if (!cadencia) {
    return { ok: false, message: 'Informe a cadência (Diaria, Quinzenal, Mensal, Trimestral ou Semestral).' };
  }
  var obrigatorio = parseRitualObrigatorio(payload.obrigatorio);
  var ancoraRaw = String(payload.dataAncora || '').trim();
  var ancora = '';
  if (ancoraRaw) {
    var parsedAncora = parseSheetDate(ancoraRaw);
    if (!parsedAncora) return { ok: false, message: 'Data âncora inválida.' };
    ancora = formatSheetDate(parsedAncora);
  }
  return {
    ok: true,
    nome: nome,
    horasOcorrencia: String(hours),
    cadencia: cadencia,
    obrigatorio: obrigatorio === 'Sim' ? 'Sim' : 'Não',
    dataAncora: ancora
  };
}

function getRituals() {
  try {
    var ss = getActiveDb();
    if (!ss) return JSON.stringify({ success: false, message: 'Planilha ativa não encontrada.' });
    var sheet = ensureRitualsSheet(ss);
    var data = sheet.getDataRange().getDisplayValues();
    var items = [];
    for (var i = 1; i < data.length; i++) {
      var item = readRitualRow(data[i]);
      if (!item.nome) continue;
      items.push(item);
    }
    items.sort(function(a, b) {
      return String(a.nome).localeCompare(String(b.nome), 'pt-BR');
    });
    return JSON.stringify({ success: true, data: items });
  } catch (e) {
    return JSON.stringify({ success: false, message: e.toString() });
  }
}

function saveRitual(payload) {
  try {
    var actor = getCurrentActor();
    if (!actor.authorized || !actor.isManager) {
      return JSON.stringify({
        success: false,
        message: 'Acesso negado: apenas o Tech Manager pode cadastrar ritos.'
      });
    }
    var validated = validateRitualPayload(payload);
    if (!validated.ok) return JSON.stringify({ success: false, message: validated.message });

    var ss = getActiveDb();
    if (!ss) return JSON.stringify({ success: false, message: 'Planilha ativa não encontrada.' });
    var sheet = ensureRitualsSheet(ss);
    var id = nextRitualId(sheet);
    sheet.appendRow([
      id,
      validated.nome,
      validated.horasOcorrencia,
      validated.cadencia,
      validated.obrigatorio,
      validated.dataAncora
    ]);
    return JSON.stringify({ success: true, message: 'Rito cadastrado!', id: id });
  } catch (e) {
    return JSON.stringify({ success: false, message: 'Erro ao salvar: ' + e.toString() });
  }
}

function updateRitual(payload) {
  try {
    var actor = getCurrentActor();
    if (!actor.authorized || !actor.isManager) {
      return JSON.stringify({
        success: false,
        message: 'Acesso negado: apenas o Tech Manager pode alterar ritos.'
      });
    }
    if (!payload || !payload.id) {
      return JSON.stringify({ success: false, message: 'ID não informado.' });
    }
    var validated = validateRitualPayload(payload);
    if (!validated.ok) return JSON.stringify({ success: false, message: validated.message });

    var ss = getActiveDb();
    if (!ss) return JSON.stringify({ success: false, message: 'Planilha ativa não encontrada.' });
    var sheet = ensureRitualsSheet(ss);
    var data = sheet.getDataRange().getDisplayValues();
    var rowIndex = -1;
    for (var i = 1; i < data.length; i++) {
      var item = readRitualRow(data[i]);
      if (String(item.id).trim() === String(payload.id).trim()) {
        rowIndex = i + 1;
        break;
      }
    }
    if (rowIndex === -1) {
      return JSON.stringify({ success: false, message: 'Rito ' + payload.id + ' não encontrado.' });
    }
    sheet.getRange(rowIndex, 1, 1, RITUAL_HEADERS.length).setValues([[
      payload.id,
      validated.nome,
      validated.horasOcorrencia,
      validated.cadencia,
      validated.obrigatorio,
      validated.dataAncora
    ]]);
    return JSON.stringify({ success: true, message: 'Rito ' + payload.id + ' atualizado!' });
  } catch (e) {
    return JSON.stringify({ success: false, message: 'Erro ao atualizar: ' + e.toString() });
  }
}

function deleteRitual(id) {
  try {
    var actor = getCurrentActor();
    if (!actor.authorized || !actor.isManager) {
      return JSON.stringify({
        success: false,
        message: 'Acesso negado: apenas o Tech Manager pode excluir ritos.'
      });
    }
    if (!id) return JSON.stringify({ success: false, message: 'ID não informado.' });

    var ss = getActiveDb();
    if (!ss) return JSON.stringify({ success: false, message: 'Planilha ativa não encontrada.' });
    var sheet = ensureRitualsSheet(ss);
    var data = sheet.getDataRange().getDisplayValues();
    var rowIndex = -1;
    for (var i = 1; i < data.length; i++) {
      var item = readRitualRow(data[i]);
      if (String(item.id).trim() === String(id).trim()) {
        rowIndex = i + 1;
        break;
      }
    }
    if (rowIndex === -1) {
      return JSON.stringify({ success: false, message: 'Rito ' + id + ' não encontrado.' });
    }
    sheet.deleteRow(rowIndex);
    return JSON.stringify({ success: true, message: 'Rito ' + id + ' excluído!' });
  } catch (e) {
    return JSON.stringify({ success: false, message: 'Erro ao excluir: ' + e.toString() });
  }
}

function findVesperaHolidayName(dateObj, feriados) {
  var target = formatSheetDate(dateObj);
  for (var i = 0; i < feriados.length; i++) {
    var item = feriados[i];
    if (!item.bloqueiaDeploy) continue;
    if (item.tipo === 'ponte' || String(item.nome || '').indexOf('Ponte') === 0) continue;
    var holiday = parseSheetDate(item.data);
    if (!holiday) continue;
    var cursor = new Date(holiday.getFullYear(), holiday.getMonth(), holiday.getDate() - 1);
    while (cursor.getDay() === 0 || cursor.getDay() === 6) {
      cursor.setDate(cursor.getDate() - 1);
    }
    if (formatSheetDate(cursor) === target) return item.nome;
  }
  return '';
}

function loadFeriadosForValidation(dateObj) {
  var years = [dateObj.getFullYear()];
  if (dateObj.getMonth() === 0) years.push(dateObj.getFullYear() - 1);
  if (dateObj.getMonth() === 11) years.push(dateObj.getFullYear() + 1);

  var all = [];
  for (var i = 0; i < years.length; i++) {
    var parsed = JSON.parse(getFeriados(years[i]));
    if (parsed && parsed.success && parsed.data) all = all.concat(parsed.data);
  }
  return all;
}

/**
 * Módulo Batman: Busca a escala de sustentação da aba 'Escala_Sustentacao'.
 * O plantonista vigente é o turno cujo intervalo contém a data de hoje.
 * Enriquece / backfill Release_Tribo_VD e Controle_Release_ID (colunas no fim).
 */
function getEscalaBatman() {
  try {
    var ss = getActiveDb();
    if (!ss) {
      return JSON.stringify({ success: false, message: 'Planilha ativa não encontrada.' });
    }

    var colMap = ensureEscalaSheet(ss);
    var sheet = colMap.sheet;
    var data = sheet.getDataRange().getDisplayValues();
    if (!data || data.length <= 1) {
      return JSON.stringify({ success: true, activeDev: null, schedules: [] });
    }

    var rows = data.slice(1);
    var activeDev = null;
    var schedules = [];
    var releaseTriboIdx = colMap.releaseTriboCol - 1;
    var controleReleaseIdx = colMap.controleReleaseIdCol - 1;

    rows.forEach(function(row, index) {
      if (!row || (!row[0] && !row[2])) return;

      var item = {
        sheetRow: index + 2,
        id: String(row[0] || '').trim(),
        email: String(row[1] || '').trim(),
        nome: String(row[2] || '').trim(),
        dataInicio: String(row[3] || '').trim(),
        dataFim: String(row[4] || '').trim(),
        duracaoSemanas: String(row[5] || '').trim(),
        status: String(row[6] || '').trim(),
        observacao: String(row[7] || '').trim(),
        releaseTribo: String(row[releaseTriboIdx] || '').trim(),
        controleReleaseId: String(row[controleReleaseIdx] || '').trim()
      };

      schedules.push(item);
    });

    try {
      syncEscalaStatus(sheet, schedules);
    } catch (writeError) {
      Logger.log('[Escala] Não foi possível atualizar a coluna Status: ' + writeError.toString());
    }

    try {
      var releases = loadActiveReleaseWindows(ss);
      backfillEscalaReleaseLinks(sheet, schedules, colMap, releases);
    } catch (backfillError) {
      Logger.log('[Escala] Backfill de release não aplicado: ' + backfillError.toString());
    }

    var cancelledCr = loadCancelledControleReleaseIdSet(ss);
    schedules.forEach(function(item) {
      if (isEscalaTurnExcluded(item, cancelledCr) && normalizeEscalaStatus(item.status) !== 'cancelado') {
        if (item.controleReleaseId && cancelledCr[String(item.controleReleaseId).trim()] && item.sheetRow) {
          try {
            sheet.getRange(item.sheetRow, 7).setValue('Cancelado');
            item.status = 'Cancelado';
          } catch (stErr) {
            Logger.log('[Escala] Não foi possível marcar espelho cancelado: ' + stErr.toString());
          }
        }
      }
    });

    schedules.sort(function(a, b) {
      var startA = parseSheetDate(a.dataInicio);
      var startB = parseSheetDate(b.dataInicio);
      if (!startA && !startB) return 0;
      if (!startA) return 1;
      if (!startB) return -1;
      return startA.getTime() - startB.getTime();
    });

    var today = startOfToday().getTime();
    schedules.forEach(function(item) {
      if (isEscalaTurnExcluded(item, cancelledCr)) return;
      var start = parseSheetDate(item.dataInicio);
      var end = parseSheetDate(item.dataFim);
      if (!start || !end) return;
      if (start.getTime() <= today && today <= end.getTime()) activeDev = item;
    });

    schedules.forEach(function(item) {
      delete item.sheetRow;
    });

    return JSON.stringify({
      success: true,
      activeDev: activeDev,
      schedules: schedules
    });
  } catch (e) {
    return JSON.stringify({ success: false, message: 'Exceção no servidor: ' + e.toString() });
  }
}

function nextEscalaId(sheet) {
  var data = sheet.getDataRange().getDisplayValues();
  var max = 0;
  for (var i = 1; i < data.length; i++) {
    var match = String(data[i][0] || '').trim().match(/^ESC-(\d+)$/i);
    if (!match) continue;
    var n = parseInt(match[1], 10);
    if (n > max) max = n;
  }
  return max;
}

function loadEscalaRoster(ss) {
  var roster = [];
  sheetRows(ss, 'Integrantes_Squad').forEach(function(row) {
    if (normalizePlace(row[4]) !== 'sim') return;
    var email = String(row[2] || '').trim().toLowerCase();
    var nome = String(row[1] || '').trim();
    if (!email) return;
    roster.push({
      email: email,
      nome: nome,
      ordem: parseInt(row[5], 10) || 0
    });
  });
  roster.sort(function(a, b) { return a.ordem - b.ordem; });
  return roster;
}

/** Integrantes com Ativo_Escala = Sim (para atribuir Batman). */
function getEscalaRosterMembers() {
  try {
    var ss = getActiveDb();
    if (!ss) return JSON.stringify({ success: false, message: 'Planilha ativa não encontrada.' });
    return JSON.stringify({ success: true, data: loadEscalaRoster(ss) });
  } catch (e) {
    return JSON.stringify({ success: false, message: e.toString() });
  }
}

/**
 * Fase C: atribui Batman à release mestre e espelha 1 turno em Escala_Sustentacao.
 * Sem rodízio global — exige controleReleaseId + batmanEmail.
 * payload: { controleReleaseId, batmanEmail }
 */
function regenerateBatmanSchedule(payload) {
  try {
    var actor = getCurrentActor();
    if (!actor.authorized || !actor.isManager) {
      return JSON.stringify({
        success: false,
        message: 'Acesso negado: apenas o Tech Manager pode atribuir Batman.'
      });
    }

    var ss = getActiveDb();
    if (!ss) return JSON.stringify({ success: false, message: 'Planilha ativa não encontrada.' });

    var controleReleaseId = String(payload && payload.controleReleaseId || '').trim();
    if (!controleReleaseId) {
      return JSON.stringify({
        success: false,
        message: 'Escolha a release mestre. O rodízio global foi descontinuado (fase C).'
      });
    }

    var batman = resolveBatmanAssignment(ss, payload && payload.batmanEmail);
    if (!batman.ok) return JSON.stringify({ success: false, message: batman.message });

    var loaded = loadControleReleaseRows(ss);
    var found = null;
    loaded.rows.forEach(function(row) {
      if (row.id === controleReleaseId) found = row;
    });
    if (!found) {
      return JSON.stringify({ success: false, message: 'Release ' + controleReleaseId + ' não encontrada.' });
    }
    if (String(found.status || '').toLowerCase() === 'cancelado') {
      return JSON.stringify({ success: false, message: 'Release cancelada não pode receber Batman.' });
    }

    var start = parseSheetDate(found.dataInicio);
    var end = parseSheetDate(found.dataFim);
    if (!start || !end) {
      return JSON.stringify({ success: false, message: 'Janela da release inválida.' });
    }

    writeReleaseBatmanColumns(loaded, found, batman.email, batman.nome);
    found.batmanEmail = batman.email;
    found.batmanNome = batman.nome;

    var mirror = syncBatmanMirrorToEscala(ss, found);
    if (!mirror.ok) {
      return JSON.stringify({ success: false, message: mirror.message || 'Falha ao espelhar na escala.' });
    }

    return JSON.stringify({
      success: true,
      message: 'Batman ' + batman.nome + ' atribuído a ' + found.releaseTribo +
        (mirror.action === 'created' ? ' e turno criado.' : ' e turno espelhado atualizado.'),
      id: found.id,
      escalaId: mirror.escalaId || '',
      action: mirror.action
    });
  } catch (e) {
    return JSON.stringify({ success: false, message: 'Erro ao atribuir Batman: ' + e.toString() });
  }
}

/** Nome canônico da API de atribuição (alias de regenerateBatmanSchedule). */
function assignBatman(payload) {
  return regenerateBatmanSchedule(payload);
}


var DEPLOYS_CORE_HEADERS = [
  'ID_Deploy', 'Release_Tribo_VD', 'Data_inicio_release',
  'Data_fim_release', 'Release_Sistema', 'Data_Deploy',
  'Responsavel', 'Status', 'Observacao', 'Instancia'
];

var DEPLOYS_HUB_HEADERS = [
  'Controle_Release_ID',
  'Coresponsavel'
];

/**
 * Garante Planejamento_Deploys com colunas hub no fim (não altera índices 1–10).
 * Header canônico da 1ª coluna: ID_Deploy (migra de ID_Release legado).
 */
function ensureDeploysSheet(ss) {
  var sheet = ss.getSheetByName('Planejamento_Deploys');
  if (!sheet) {
    sheet = ss.insertSheet('Planejamento_Deploys');
    sheet.appendRow(DEPLOYS_CORE_HEADERS.concat(DEPLOYS_HUB_HEADERS));
    return {
      sheet: sheet,
      controleReleaseIdCol: 11,
      coresponsavelCol: 12,
      idDeployCol: 1
    };
  }

  var lastCol = Math.max(sheet.getLastColumn(), 1);
  var headers = sheet.getRange(1, 1, 1, lastCol).getDisplayValues()[0] || [];
  if (!String(headers[0] || '').trim()) {
    sheet.getRange(1, 1, 1, DEPLOYS_CORE_HEADERS.length).setValues([DEPLOYS_CORE_HEADERS]);
    headers = sheet.getRange(1, 1, 1, Math.max(sheet.getLastColumn(), 1)).getDisplayValues()[0] || [];
    lastCol = Math.max(sheet.getLastColumn(), 1);
  }

  var map = {};
  headers.forEach(function(h, idx) {
    var key = normalizeHeaderKey(h);
    if (key) map[key] = idx + 1;
  });

  // Dual: ID_Release legado → renomeia header para ID_Deploy (valores REL-xxx intactos).
  if (map[normalizeHeaderKey('ID_Release')] && !map[normalizeHeaderKey('ID_Deploy')]) {
    var legacyIdCol = map[normalizeHeaderKey('ID_Release')];
    sheet.getRange(1, legacyIdCol).setValue('ID_Deploy');
    map[normalizeHeaderKey('ID_Deploy')] = legacyIdCol;
    delete map[normalizeHeaderKey('ID_Release')];
  }

  var nextCol = lastCol + 1;
  DEPLOYS_HUB_HEADERS.forEach(function(name) {
    var key = normalizeHeaderKey(name);
    if (map[key]) return;
    sheet.getRange(1, nextCol).setValue(name);
    map[key] = nextCol;
    nextCol += 1;
  });

  return {
    sheet: sheet,
    controleReleaseIdCol: map[normalizeHeaderKey('Controle_Release_ID')] || 11,
    coresponsavelCol: map[normalizeHeaderKey('Coresponsavel')] || 12,
    idDeployCol: map[normalizeHeaderKey('ID_Deploy')] || map[normalizeHeaderKey('ID_Release')] || 1
  };
}

function findMasterReleaseById(ss, controleReleaseId) {
  var id = String(controleReleaseId || '').trim();
  if (!id) return null;
  var loaded = loadControleReleaseRows(ss);
  var found = null;
  loaded.rows.forEach(function(row) {
    if (row.id === id) found = row;
  });
  return found;
}

function backfillDeployMasterLinks(ss, sheet, colMap, rows) {
  var masters = loadControleReleaseRows(ss).rows.filter(function(r) {
    return String(r.status || '').toLowerCase() !== 'cancelado';
  });
  if (!masters.length) return;

  rows.forEach(function(item) {
    if (!item.sheetRow || item.controleReleaseId) return;
    var key = releaseMatchKey(item.releaseTribo);
    if (!key) return;
    var match = null;
    masters.forEach(function(m) {
      if (releaseMatchKey(m.releaseTribo) === key) match = m;
    });
    if (!match) return;
    item.controleReleaseId = match.id;
    sheet.getRange(item.sheetRow, colMap.controleReleaseIdCol).setValue(match.id);
    if (!item.dataInicio && match.dataInicio) item.dataInicio = match.dataInicio;
    if (!item.dataFim && match.dataFim) item.dataFim = match.dataFim;
  });
}

function resolveDeployMasterFields(ss, payload) {
  var controleReleaseId = String(payload && payload.controleReleaseId || '').trim();
  if (!controleReleaseId) {
    return { ok: false, message: 'Selecione a release mestre (Controle de Releases).' };
  }
  var master = findMasterReleaseById(ss, controleReleaseId);
  if (!master) {
    return { ok: false, message: 'Release mestre ' + controleReleaseId + ' não encontrada.' };
  }
  if (String(master.status || '').toLowerCase() === 'cancelado') {
    return { ok: false, message: 'Release mestre cancelada não pode receber deploy.' };
  }
  var coresponsavel = String(payload && payload.coresponsavel || '').trim().toLowerCase();
  if (!coresponsavel || coresponsavel.indexOf('@') === -1) {
    return { ok: false, message: 'Informe o coresponsável (e-mail da squad).' };
  }
  return {
    ok: true,
    controleReleaseId: master.id,
    releaseTribo: master.releaseTribo,
    dataInicio: master.dataInicio,
    dataFim: master.dataFim,
    coresponsavel: coresponsavel
  };
}

/**
 * Módulo Calendário: Busca a lista de deploys agendados (ocultando registros cancelados).
 */
function getDeploysScheduled() {
  try {
    var ss = getActiveDb();
    if (!ss) return JSON.stringify({ success: false, message: 'Planilha não encontrada.' });

    var colMap = ensureDeploysSheet(ss);
    var sheet = colMap.sheet;
    var data = sheet.getDataRange().getDisplayValues();
    if (!data || data.length <= 1) return JSON.stringify({ success: true, data: [] });

    var crIdx = colMap.controleReleaseIdCol - 1;
    var coIdx = colMap.coresponsavelCol - 1;
    var rows = [];
    var deploys = [];

    for (var i = 1; i < data.length; i++) {
      var row = data[i];
      if (!row || !row[0]) continue;

      var statusVal = String(row[7] || 'Agendado').trim();
      var item = {
        sheetRow: i + 1,
        id: String(row[0] || '').trim(),
        releaseTribo: String(row[1] || '').trim(),
        dataInicio: String(row[2] || '').trim(),
        dataFim: String(row[3] || '').trim(),
        releaseSistema: String(row[4] || '').trim(),
        dataDeploy: String(row[5] || '').trim(),
        responsavel: String(row[6] || '').trim(),
        status: statusVal,
        observacao: String(row[8] || '').trim(),
        instancia: String(row[9] || '').trim(),
        controleReleaseId: String(row[crIdx] || '').trim(),
        coresponsavel: String(row[coIdx] || '').trim()
      };
      rows.push(item);
    }

    try {
      backfillDeployMasterLinks(ss, sheet, colMap, rows);
    } catch (bfErr) {
      Logger.log('[Deploys] backfill CR: ' + bfErr.toString());
    }

    rows.forEach(function(item) {
      if (String(item.status || '').toLowerCase() === 'cancelado') return;
      delete item.sheetRow;
      deploys.push(item);
    });

    return JSON.stringify({ success: true, data: deploys });
  } catch (e) {
    return JSON.stringify({ success: false, message: e.toString() });
  }
}

/**
 * Salva um novo deploy com validação de permissão RBAC e bloqueio de datas.
 * Fase A hub: exige Controle_Release_ID + Coresponsavel; janela vem da mestre.
 */
function saveDeploySchedule(payload) {
  try {
    if (!isUserAuthorized()) {
      return JSON.stringify({
        success: false,
        message: 'Acesso negado: Apenas membros da squad vd+ Core podem realizar agendamentos.'
      });
    }

    var ss = getActiveDb();
    if (!ss) return JSON.stringify({ success: false, message: 'Planilha ativa não encontrada.' });

    var resolved = resolveDeployMasterFields(ss, payload);
    if (!resolved.ok) return JSON.stringify({ success: false, message: resolved.message });

    var colMap = ensureDeploysSheet(ss);
    var sheet = colMap.sheet;

    var nextStatus = 'Agendado';
    var skipsDateCheck = false;
    if (!skipsDateCheck) {
      var isBlocked = validateDeployDate(payload.dataDeploy);
      if (isBlocked.blocked) {
        return JSON.stringify({
          success: false,
          message: 'A data selecionada para o deploy (' + payload.dataDeploy + ') está bloqueada: ' + isBlocked.reason
        });
      }
    }

    var idGenerated = nextReleaseId(sheet);
    var userEmail = Session.getActiveUser().getEmail() || 'usuario@grupoboticario.com.br';

    var rowValues = [
      idGenerated,
      resolved.releaseTribo,
      resolved.dataInicio,
      resolved.dataFim,
      payload.releaseSistema || '',
      payload.dataDeploy || '',
      userEmail,
      nextStatus,
      payload.observacao || '',
      payload.instancia || ''
    ];
    var maxCol = Math.max(colMap.controleReleaseIdCol, colMap.coresponsavelCol, 10);
    while (rowValues.length < maxCol) rowValues.push('');
    rowValues[colMap.controleReleaseIdCol - 1] = resolved.controleReleaseId;
    rowValues[colMap.coresponsavelCol - 1] = resolved.coresponsavel;
    sheet.appendRow(rowValues);

    return JSON.stringify({ success: true, message: 'Deploy agendado com sucesso!', id: idGenerated });
  } catch (e) {
    return JSON.stringify({ success: false, message: 'Erro ao salvar: ' + e.toString() });
  }
}

/**
 * Atualiza um deploy com validação de permissão RBAC.
 * Fase A hub: exige Controle_Release_ID + Coresponsavel; janela vem da mestre.
 */
function updateDeploySchedule(payload) {
  try {
    if (!isUserAuthorized()) {
      return JSON.stringify({
        success: false,
        message: 'Acesso negado: Apenas membros da squad vd+ Core podem alterar agendamentos.'
      });
    }

    if (!payload || !payload.id) {
      return JSON.stringify({ success: false, message: 'ID da release não informado.' });
    }

    var ss = getActiveDb();
    if (!ss) return JSON.stringify({ success: false, message: 'Planilha ativa não encontrada.' });

    var resolved = resolveDeployMasterFields(ss, payload);
    if (!resolved.ok) return JSON.stringify({ success: false, message: resolved.message });

    var colMap = ensureDeploysSheet(ss);
    var sheet = colMap.sheet;

    var nextStatus = payload.status || 'Agendado';
    var skipsDateCheck = nextStatus === 'Em definição' || nextStatus === 'Cancelado';
    if (!skipsDateCheck) {
      var isBlocked = validateDeployDate(payload.dataDeploy);
      if (isBlocked.blocked) {
        return JSON.stringify({
          success: false,
          message: 'A nova data selecionada para o deploy (' + payload.dataDeploy + ') está bloqueada: ' + isBlocked.reason
        });
      }
    }

    var data = sheet.getDataRange().getDisplayValues();
    var rowIndex = -1;
    var currentOwner = '';

    for (var i = 1; i < data.length; i++) {
      if (String(data[i][0]).trim() === String(payload.id).trim()) {
        rowIndex = i + 1;
        currentOwner = String(data[i][6] || '').trim();
        break;
      }
    }

    if (rowIndex === -1) {
      return JSON.stringify({ success: false, message: 'Deploy com ID ' + payload.id + ' não foi encontrado na planilha.' });
    }

    var maxCol = Math.max(colMap.controleReleaseIdCol, colMap.coresponsavelCol, 10);
    var rowValues = [
      payload.id,
      resolved.releaseTribo,
      resolved.dataInicio,
      resolved.dataFim,
      payload.releaseSistema || '',
      payload.dataDeploy || '',
      currentOwner,
      nextStatus,
      payload.observacao || '',
      payload.instancia || ''
    ];
    while (rowValues.length < maxCol) rowValues.push('');
    rowValues[colMap.controleReleaseIdCol - 1] = resolved.controleReleaseId;
    rowValues[colMap.coresponsavelCol - 1] = resolved.coresponsavel;
    sheet.getRange(rowIndex, 1, 1, maxCol).setValues([rowValues]);

    return JSON.stringify({ success: true, message: 'Deploy ' + payload.id + ' atualizado com sucesso!' });
  } catch (e) {
    return JSON.stringify({ success: false, message: 'Erro ao atualizar deploy: ' + e.toString() });
  }
}

/**
 * Exclusão Lógica com validação de permissão RBAC.
 */
function deleteDeploySchedule(id) {
  try {
    if (!isUserAuthorized()) {
      return JSON.stringify({ 
        success: false, 
        message: 'Acesso negado: Apenas membros da squad vd+ Core podem excluir agendamentos.' 
      });
    }

    if (!id) return JSON.stringify({ success: false, message: 'ID da release não informado.' });

    var ss = getActiveDb();
    if (!ss) return JSON.stringify({ success: false, message: 'Planilha ativa não encontrada.' });
    
    var sheet = ss.getSheetByName('Planejamento_Deploys');
    if (!sheet) return JSON.stringify({ success: false, message: 'Aba "Planejamento_Deploys" não encontrada.' });

    var data = sheet.getDataRange().getDisplayValues();
    var rowIndex = -1;

    for (var i = 1; i < data.length; i++) {
      if (String(data[i][0]).trim() === String(id).trim()) {
        rowIndex = i + 1;
        break;
      }
    }

    if (rowIndex === -1) {
      return JSON.stringify({ success: false, message: 'Deploy ' + id + ' não encontrado.' });
    }

    sheet.getRange(rowIndex, 8).setValue('Cancelado');

    return JSON.stringify({ success: true, message: 'Deploy ' + id + ' removido com sucesso!' });
  } catch (e) {
    return JSON.stringify({ success: false, message: 'Erro ao excluir deploy: ' + e.toString() });
  }
}

/**
 * Validação de Bloqueio de Data de Deploy (Finais de Semana, Sextas-feiras, Feriados Nacionais e Pontes).
 */
function validateDeployDate(dateStr) {
  if (!dateStr) return { blocked: true, reason: 'Data de deploy não informada.' };

  var dateObj = parseSheetDate(dateStr);
  if (!dateObj) return { blocked: true, reason: 'Data de deploy inválida.' };

  var dayOfWeek = dateObj.getDay();
  if (dayOfWeek === 0 || dayOfWeek === 6) {
    return { blocked: true, reason: 'Deploys não são permitidos aos finais de semana.' };
  }
  if (dayOfWeek === 5) {
    return { blocked: true, reason: 'Deploys não são permitidos em vésperas de fim de semana (sexta-feira).' };
  }

  var formattedCheckDate = formatSheetDate(dateObj);

  try {
    var feriados = loadFeriadosForValidation(dateObj);
    for (var i = 0; i < feriados.length; i++) {
      var item = feriados[i];
      if (item.data === formattedCheckDate && item.bloqueiaDeploy) {
        return { blocked: true, reason: 'Data bloqueada devido ao feriado/ponte: ' + item.nome };
      }
    }

    var vesperaNome = findVesperaHolidayName(dateObj, feriados);
    if (vesperaNome) {
      return { blocked: true, reason: 'Data bloqueada por ser véspera do feriado: ' + vesperaNome };
    }
  } catch (e) {
    Logger.log('[ValidateDate] Erro ao consultar feriados: ' + e.toString());
  }

  return { blocked: false };
}

/**
 * Módulo Feriados & Recessos: Busca feriados aplicando HIERARQUIA ESTRITA por data:
 * Nacional (Prioridade 1) > Estadual (Prioridade 2) > Municipal (Prioridade 3)
 */
function getFeriados(targetYear) {
  try {
    var currentYear = new Date().getFullYear();
    var yearToFilter = targetYear ? parseInt(targetYear, 10) : currentYear;

    var ss = getActiveDb();
    if (!ss) return JSON.stringify({ success: false, message: 'Planilha ativa não encontrada.' });
    
    var sheets = ss.getSheets();
    var sheet = null;
    for (var i = 0; i < sheets.length; i++) {
      var name = sheets[i].getName().trim().toLowerCase();
      if (name === 'feriados_e_pontes' || name.indexOf('feriado') !== -1) {
        sheet = sheets[i];
        break;
      }
    }

    if (!sheet) {
      return JSON.stringify({ success: false, message: 'Aba "Feriados_e_Pontes" não encontrada.' });
    }
    
    var data = sheet.getDataRange().getDisplayValues();
    if (!data || data.length <= 1) {
      return JSON.stringify({ success: true, year: yearToFilter, data: [] });
    }
    
    var rows = data.slice(1);
    var mapByDate = {};

    var pad = function(n) { return n < 10 ? '0' + n : n; };

    var formatDateStr = function(d) {
      return pad(d.getDate()) + '/' + pad(d.getMonth() + 1) + '/' + d.getFullYear();
    };

    var parseDate = function(str) {
      if (!str) return null;
      var p = str.includes('-') ? str.split('-') : str.split('/');
      if (p.length !== 3) return null;
      
      if (str.includes('-')) {
        return new Date(parseInt(p[0], 10), parseInt(p[1], 10) - 1, parseInt(p[2], 10));
      } else {
        return new Date(parseInt(p[2], 10), parseInt(p[1], 10) - 1, parseInt(p[0], 10));
      }
    };

    var getSpherePriority = function(esferaStr) {
      var esf = String(esferaStr || '').trim().toLowerCase();
      if (esf.indexOf('nacional') !== -1 || esf.indexOf('recesso') !== -1 || esf.indexOf('gb') !== -1) {
        return 1;
      }
      if (esf.indexOf('estadual') !== -1) {
        return 2;
      }
      return 3;
    };

    // 1. Agrupa todas as ocorrências da planilha por data
    rows.forEach(function(row) {
      if (!row || !row[0]) return;
      
      var dataStr = String(row[0] || '').trim();
      var nome = String(row[1] || 'Feriado').trim();
      var esfera = String(row[2] || 'Nacional').trim();
      var regiao = String(row[3] || 'Brasil').trim();

      var dtObj = parseDate(dataStr);
      if (!dtObj) return;

      if (dtObj.getFullYear() === yearToFilter) {
        var normalizedDateStr = formatDateStr(dtObj);
        
        if (!mapByDate[normalizedDateStr]) {
          mapByDate[normalizedDateStr] = [];
        }

        mapByDate[normalizedDateStr].push({
          rawDateStr: normalizedDateStr,
          dateObj: dtObj,
          nome: nome,
          esfera: esfera,
          regiao: regiao,
          priority: getSpherePriority(esfera)
        });
      }
    });

    var winnersByDate = {};

    Object.keys(mapByDate).forEach(function(dateKey) {
      var entries = mapByDate[dateKey];
      entries.sort(function(a, b) {
        return a.priority - b.priority;
      });
      winnersByDate[dateKey] = entries[0];
    });

    var feriadosList = [];

    Object.keys(winnersByDate).forEach(function(dateKey) {
      var winner = winnersByDate[dateKey];
      feriadosList.push({
        data: winner.rawDateStr,
        nome: winner.nome,
        esfera: winner.esfera,
        regiao: winner.regiao,
        bloqueiaDeploy: winner.priority === 1,
        tipo: 'feriado'
      });
    });

    Object.keys(winnersByDate).forEach(function(dateKey) {
      var winner = winnersByDate[dateKey];
      if (winner.priority !== 1) return;

      var dayOfWeek = winner.dateObj.getDay();
      var bridgeObj = null;
      if (dayOfWeek === 4) {
        bridgeObj = new Date(winner.dateObj.getTime());
        bridgeObj.setDate(bridgeObj.getDate() + 1);
      } else if (dayOfWeek === 2) {
        bridgeObj = new Date(winner.dateObj.getTime());
        bridgeObj.setDate(bridgeObj.getDate() - 1);
      }
      if (!bridgeObj) return;

      var bridgeStr = formatDateStr(bridgeObj);
      if (winnersByDate[bridgeStr]) return;

      var alreadyListed = false;
      for (var p = 0; p < feriadosList.length; p++) {
        if (feriadosList[p].data === bridgeStr) {
          alreadyListed = true;
          break;
        }
      }
      if (alreadyListed) return;

      feriadosList.push({
        data: bridgeStr,
        nome: 'Ponte (' + winner.nome + ')',
        esfera: 'Nacional',
        regiao: winner.regiao,
        bloqueiaDeploy: true,
        tipo: 'ponte'
      });
    });

    // 4. Ordenação cronológica final
    feriadosList.sort(function(a, b) {
      var dA = parseDate(a.data);
      var dB = parseDate(b.data);
      return dA - dB;
    });

    return JSON.stringify({
      success: true,
      year: yearToFilter,
      data: feriadosList
    });
  } catch (e) {
    Logger.log('[CalendarService] Erro ao buscar feriados: ' + e.toString());
    return JSON.stringify({ success: false, message: e.toString() });
  }
}

function normalizePlace(value) {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/[áàâã]/g, 'a')
    .replace(/[éê]/g, 'e')
    .replace(/í/g, 'i')
    .replace(/[óôõ]/g, 'o')
    .replace(/ú/g, 'u')
    .replace(/ç/g, 'c');
}

function addDays(date, days) {
  var next = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  next.setDate(next.getDate() + days);
  return next;
}

function capacityParticipationDefault(papel) {
  var role = normalizePlace(papel);
  if (role.indexOf('tech manager') !== -1) return null;
  if (role.indexOf('tech lead') !== -1) return 0.3;
  if (role.indexOf('developer') !== -1) return 1;
  return null;
}

/** Compat: código antigo. Preferir resolveCapacityParticipation. */
function capacityParticipation(papel) {
  return capacityParticipationDefault(papel);
}

function resolveCapacityParticipation(papel, participacaoRaw, ativoRaw) {
  if (normalizePlace(ativoRaw) === 'nao') return null;
  var raw = String(participacaoRaw || '').trim();
  if (raw !== '') {
    var custom = parseFloat(raw.replace(',', '.'));
    if (isNaN(custom) || custom < 0) return null;
    if (custom === 0) return null;
    if (custom > 1) custom = 1;
    return custom;
  }
  return capacityParticipationDefault(papel);
}

function ensureIntegrantesCapacityHeaders(ss) {
  try {
    var sheet = ss.getSheetByName('Integrantes_Squad');
    if (!sheet) return;
    var lastCol = Math.max(sheet.getLastColumn(), 1);
    var headers = sheet.getRange(1, 1, 1, lastCol).getDisplayValues()[0];
    var map = ritualHeaderMap(headers);
    var nextCol = lastCol + 1;
    if (map.participacao_capacidade === undefined) {
      sheet.getRange(1, nextCol).setValue('Participacao_Capacidade');
      nextCol += 1;
    }
    if (map.ativo_capacidade === undefined) {
      sheet.getRange(1, nextCol).setValue('Ativo_Capacidade');
    }
  } catch (e) {
    Logger.log('[Capacity] Não foi possível garantir headers de participação: ' + e.toString());
  }
}

function loadCapacityPeople(ss) {
  var sheet = ss.getSheetByName('Integrantes_Squad');
  if (!sheet) return [];
  ensureIntegrantesCapacityHeaders(ss);
  sheet = ss.getSheetByName('Integrantes_Squad');
  if (!sheet) return [];
  var data = sheet.getDataRange().getDisplayValues();
  if (!data || data.length <= 1) return [];
  var map = ritualHeaderMap(data[0] || []);
  var people = [];
  for (var i = 1; i < data.length; i++) {
    var row = data[i];
    var emailIdx = map.email !== undefined ? map.email : 2;
    var nomeIdx = map.nome !== undefined ? map.nome : 1;
    var papelIdx = map.papel !== undefined ? map.papel : 3;
    var ordemIdx = map.ordem_escala !== undefined ? map.ordem_escala : 5;
    var estadoIdx = map.estado !== undefined ? map.estado : 6;
    var cidadeIdx = map.cidade !== undefined ? map.cidade : 7;
    var partIdx = map.participacao_capacidade;
    var ativoIdx = map.ativo_capacidade;

    var email = String(row[emailIdx] || '').trim().toLowerCase();
    var papel = String(row[papelIdx] || '').trim();
    var participation = resolveCapacityParticipation(
      papel,
      partIdx !== undefined ? row[partIdx] : '',
      ativoIdx !== undefined ? row[ativoIdx] : ''
    );
    if (participation === null || !email) continue;
    people.push({
      nome: String(row[nomeIdx] || '').trim(),
      email: email,
      papel: papel,
      participacao: participation,
      ordem: parseInt(row[ordemIdx], 10) || 0,
      estado: normalizePlace(row[estadoIdx]),
      cidade: normalizePlace(row[cidadeIdx])
    });
  }
  people.sort(function(a, b) {
    if (a.participacao !== b.participacao) return b.participacao - a.participacao;
    return a.ordem - b.ordem;
  });
  return people;
}

function holidayScope(esfera) {
  var value = normalizePlace(esfera);
  if (value.indexOf('nacional') !== -1 || value.indexOf('recesso') !== -1) return 'todos';
  if (value.indexOf('estadual') !== -1) return 'estado';
  return 'cidade';
}

function sheetRows(ss, name) {
  var sheet = ss.getSheetByName(name);
  if (!sheet) return [];
  var data = sheet.getDataRange().getDisplayValues();
  if (!data || data.length <= 1) return [];
  return data.slice(1);
}

function roundHours(value) {
  return Math.round(value * 100) / 100;
}

function sortedDateKeys(map) {
  return Object.keys(map).sort(function(a, b) {
    return parseSheetDate(a) - parseSheetDate(b);
  });
}

function buildCapacityCalendar(rows) {
  var nacional = {};
  var estadual = {};
  var municipal = {};

  rows.forEach(function(row) {
    var date = parseSheetDate(row[0]);
    if (!date) return;
    var key = formatSheetDate(date);
    var entry = {
      nome: String(row[1] || 'Feriado').trim(),
      regiao: normalizePlace(row[3]),
      date: date
    };
    var scope = holidayScope(row[2]);
    if (scope === 'todos') {
      if (!nacional[key]) nacional[key] = entry;
    } else if (scope === 'estado') {
      if (!estadual[key]) estadual[key] = [];
      estadual[key].push(entry);
    } else {
      if (!municipal[key]) municipal[key] = [];
      municipal[key].push(entry);
    }
  });

  var pontes = {};
  Object.keys(nacional).forEach(function(key) {
    var entry = nacional[key];
    var bridge = null;
    if (entry.date.getDay() === 4) bridge = addDays(entry.date, 1);
    if (entry.date.getDay() === 2) bridge = addDays(entry.date, -1);
    if (!bridge) return;
    var bridgeKey = formatSheetDate(bridge);
    if (nacional[bridgeKey] || pontes[bridgeKey]) return;
    pontes[bridgeKey] = 'Ponte (' + entry.nome + ')';
  });

  return { nacional: nacional, estadual: estadual, municipal: municipal, pontes: pontes };
}

function holidayForPerson(calendar, person, key) {
  if (calendar.nacional[key]) return calendar.nacional[key].nome;
  if (calendar.pontes[key]) return calendar.pontes[key];

  var list = calendar.estadual[key] || [];
  var i;
  if (person.estado) {
    for (i = 0; i < list.length; i++) {
      if (list[i].regiao === person.estado) return list[i].nome;
    }
  }

  list = calendar.municipal[key] || [];
  if (person.cidade) {
    for (i = 0; i < list.length; i++) {
      if (list[i].regiao === person.cidade) return list[i].nome;
    }
  }

  return '';
}

function personOnSustainment(shifts, email, time) {
  for (var i = 0; i < shifts.length; i++) {
    var shift = shifts[i];
    if (shift.email !== email) continue;
    if (shift.start <= time && time <= shift.end) return true;
  }
  return false;
}

/**
 * Capacidade da squad no período informado.
 * payload: { inicio: 'AAAA-MM-DD' ou 'DD/MM/AAAA', fim: idem }
 */
function getCapacity(payload) {
  try {
    var ss = getActiveDb();
    if (!ss) return JSON.stringify({ success: false, message: 'Planilha ativa não encontrada.' });

    var controleReleaseId = String(payload && payload.controleReleaseId || '').trim();
    var start = null;
    var end = null;
    var releaseMeta = null;

    if (controleReleaseId) {
      var master = findMasterReleaseById(ss, controleReleaseId);
      if (!master) {
        return JSON.stringify({ success: false, message: 'Release mestre ' + controleReleaseId + ' não encontrada.' });
      }
      if (String(master.status || '').toLowerCase() === 'cancelado') {
        return JSON.stringify({ success: false, message: 'Release mestre cancelada não pode filtrar capacidade.' });
      }
      start = parseSheetDate(master.dataInicio);
      end = parseSheetDate(master.dataFim);
      releaseMeta = {
        controleReleaseId: master.id,
        releaseTribo: master.releaseTribo
      };
    } else {
      start = parseSheetDate(payload && payload.inicio);
      end = parseSheetDate(payload && payload.fim);
    }

    if (!start || !end) {
      return JSON.stringify({ success: false, message: 'Informe o início e o fim do período.' });
    }
    if (start.getTime() > end.getTime()) {
      return JSON.stringify({ success: false, message: 'O início do período é posterior ao fim.' });
    }

    var span = Math.round((end.getTime() - start.getTime()) / 86400000) + 1;
    if (span > 370) {
      return JSON.stringify({ success: false, message: 'O período máximo da consulta é de 370 dias.' });
    }

    var people = loadCapacityPeople(ss);

    var calendar = buildCapacityCalendar(sheetRows(ss, 'Feriados_e_Pontes'));

    try {
      ensureRitualsSheet(ss);
    } catch (ritualEnsureErr) {
      Logger.log('[Capacity] ensureRitualsSheet: ' + ritualEnsureErr.toString());
    }
    var rituals = loadActiveRituals(ss);

    var absences = [];
    sheetRows(ss, 'Ausencias_e_Eventos').forEach(function(row) {
      var item = readAbsenceRow(row);
      if (!item.email || item.status === 'Cancelado') return;
      var from = parseSheetDate(item.dataInicio);
      var to = parseSheetDate(item.dataFim);
      if (!from || !to) return;
      var hours = null;
      if (item.modalidade === 'Hora') {
        hours = parseFloat(String(item.horas || '').replace(',', '.'));
        if (isNaN(hours) || hours < 0) hours = null;
      }
      absences.push({
        email: item.email,
        start: from.getTime(),
        end: to.getTime(),
        hours: hours
      });
    });

    var cancelledCr = loadCancelledControleReleaseIdSet(ss);
    var escalaColMap = ensureEscalaSheet(ss);
    var crColIdx = escalaColMap.controleReleaseIdCol - 1;
    var shifts = [];
    sheetRows(ss, 'Escala_Sustentacao').forEach(function(row) {
      var from = parseSheetDate(row[3]);
      var to = parseSheetDate(row[4]);
      var email = String(row[1] || '').trim().toLowerCase();
      if (!email || !from || !to) return;
      var status = String(row[6] || '').trim();
      var crId = String(row[crColIdx] || '').trim();
      if (isEscalaTurnExcluded({ status: status, controleReleaseId: crId }, cancelledCr)) return;
      shifts.push({ email: email, start: from.getTime(), end: to.getTime() });
    });

    var jornada = 7.5;
    var total = 0;
    var waterfall = { base: 0, feriados: 0, ausencias: 0, batman: 0, rituais: 0 };
    var months = {};
    var monthCursor = new Date(start.getFullYear(), start.getMonth(), 1);
    var monthEnd = new Date(end.getFullYear(), end.getMonth(), 1);
    while (monthCursor.getTime() <= monthEnd.getTime()) {
      months[monthCursor.getFullYear() + '-' + pad2(monthCursor.getMonth() + 1)] = 0;
      monthCursor = new Date(monthCursor.getFullYear(), monthCursor.getMonth() + 1, 1);
    }

    people.forEach(function(person) {
      var dayHours = {};
      var baseHours = 0;
      var holidayCut = 0;

      var cursor = new Date(start.getFullYear(), start.getMonth(), start.getDate());
      while (cursor.getTime() <= end.getTime()) {
        var dow = cursor.getDay();
        if (dow !== 0 && dow !== 6) {
          var key = formatSheetDate(cursor);
          baseHours += jornada;
          if (holidayForPerson(calendar, person, key)) {
            holidayCut += jornada;
          } else {
            dayHours[key] = jornada;
          }
        }
        cursor = addDays(cursor, 1);
      }

      var absenceCut = 0;
      absences.forEach(function(item) {
        if (item.email !== person.email) return;
        var keys = sortedDateKeys(dayHours);
        if (item.hours === null) {
          keys.forEach(function(key) {
            var day = parseSheetDate(key);
            if (!day) return;
            var time = day.getTime();
            if (time < item.start || time > item.end) return;
            absenceCut += dayHours[key];
            dayHours[key] = 0;
          });
          return;
        }

        var remaining = item.hours;
        keys.forEach(function(key) {
          if (remaining <= 0) return;
          var day = parseSheetDate(key);
          if (!day) return;
          var time = day.getTime();
          if (time < item.start || time > item.end) return;
          var cut = Math.min(dayHours[key], remaining);
          dayHours[key] -= cut;
          remaining -= cut;
          absenceCut += cut;
        });
      });

      var batmanCut = 0;
      sortedDateKeys(dayHours).forEach(function(key) {
        var day = parseSheetDate(key);
        if (!day || dayHours[key] <= 0) return;
        if (personOnSustainment(shifts, person.email, day.getTime())) {
          batmanCut += dayHours[key];
          dayHours[key] = 0;
        }
      });

      var ritualCut = applyRitualsToDayHours(dayHours, rituals, start, end);

      var entrega = 0;
      sortedDateKeys(dayHours).forEach(function(key) {
        if (dayHours[key] <= 0) return;
        entrega += dayHours[key];
      });

      var p = person.participacao;
      waterfall.base += p * baseHours;
      waterfall.feriados += p * holidayCut;
      waterfall.ausencias += p * absenceCut;
      waterfall.batman += p * batmanCut;
      waterfall.rituais += p * ritualCut;

      var efetivas = p * entrega;
      total += efetivas;

      if (efetivas <= 0 || entrega <= 0) return;
      sortedDateKeys(dayHours).forEach(function(key) {
        if (dayHours[key] <= 0) return;
        var day = parseSheetDate(key);
        if (!day) return;
        var monthKey = day.getFullYear() + '-' + pad2(day.getMonth() + 1);
        if (months[monthKey] === undefined) return;
        months[monthKey] += efetivas * (dayHours[key] / entrega);
      });
    });

    var monthKeys = Object.keys(months).sort();
    var serie = [];
    var assigned = 0;
    monthKeys.forEach(function(key, index) {
      var horas = roundHours(months[key]);
      if (index === monthKeys.length - 1) horas = roundHours(total - assigned);
      assigned += horas;
      serie.push({ mes: key, horas: horas });
    });

    var result = {
      success: true,
      inicio: formatSheetDate(start),
      fim: formatSheetDate(end),
      jornada: jornada,
      total: roundHours(total),
      rituais: roundHours(waterfall.rituais),
      descontos: {
        base: roundHours(waterfall.base),
        feriados: roundHours(waterfall.feriados),
        ausencias: roundHours(waterfall.ausencias),
        batman: roundHours(waterfall.batman),
        rituais: roundHours(waterfall.rituais)
      },
      meses: serie
    };
    if (releaseMeta) {
      result.controleReleaseId = releaseMeta.controleReleaseId;
      result.releaseTribo = releaseMeta.releaseTribo;
    }
    return JSON.stringify(result);
  } catch (e) {
    Logger.log('[Capacity] ' + e.toString());
    return JSON.stringify({ success: false, message: e.toString() });
  }
}

function throughputRules() {
  return {
    boardId: 335,
    cancelColumns: { '80228': true, '124129': true, '139956': true },
    includedTypes: { story: true, 'technical story': true },
    historyMonths: 6,
    trials: 10000,
    cacheSeconds: 21600,
    pageCap: 20
  };
}

function shiftMonth(year, month, delta) {
  var index = year * 12 + (month - 1) + delta;
  var shiftedYear = Math.floor(index / 12);
  var shiftedMonth = index % 12;
  if (shiftedMonth < 0) {
    shiftedMonth += 12;
    shiftedYear -= 1;
  }
  return { year: shiftedYear, month: shiftedMonth + 1 };
}

function daysInMonth(year, month) {
  return new Date(year, month, 0).getDate();
}

function closedThroughputWindow(now) {
  var rules = throughputRules();
  var stamp = Utilities.formatDate(now || new Date(), 'America/Sao_Paulo', 'yyyy-MM');
  var parts = stamp.split('-');
  var year = parseInt(parts[0], 10);
  var month = parseInt(parts[1], 10);
  var start = shiftMonth(year, month, -rules.historyMonths);
  var end = shiftMonth(year, month, -1);
  var keys = [];
  var cursor = start;
  while (cursor.year < end.year || (cursor.year === end.year && cursor.month <= end.month)) {
    keys.push(cursor.year + '-' + pad2(cursor.month));
    cursor = shiftMonth(cursor.year, cursor.month, 1);
  }
  return {
    from: start.year + '-' + pad2(start.month) + '-01',
    to: end.year + '-' + pad2(end.month) + '-' + pad2(daysInMonth(end.year, end.month)),
    keys: keys
  };
}

function horizonMonths(start, end) {
  var count = (end.getFullYear() - start.getFullYear()) * 12 + (end.getMonth() - start.getMonth()) + 1;
  return count < 1 ? 1 : count;
}

function periodUsesFullMonths(start, end) {
  if (start.getDate() !== 1) return false;
  var lastDay = new Date(end.getFullYear(), end.getMonth() + 1, 0).getDate();
  return end.getDate() === lastDay;
}

function businessmapConfig() {
  var props = PropertiesService.getScriptProperties();
  var base = String(props.getProperty('BUSINESSMAP_BASE_URL') || '').trim().replace(/\/+$/, '');
  var key = String(props.getProperty('BUSINESSMAP_API_KEY') || '').trim();
  if (!base || !key) return null;
  if (!/\/api\/v2$/i.test(base)) base += '/api/v2';
  return { base: base, key: key };
}

function businessmapGet(config, path, query) {
  var url = config.base + path + (query ? '?' + query : '');
  var response = UrlFetchApp.fetch(url, {
    method: 'get',
    muteHttpExceptions: true,
    headers: {
      apikey: config.key,
      Accept: 'application/json'
    }
  });
  var code = response.getResponseCode();
  var parsed = {};
  try {
    parsed = JSON.parse(response.getContentText() || '{}');
  } catch (e) {
    parsed = {};
  }
  if (code < 200 || code >= 300) {
    var detail = businessmapErrorDetail(parsed);
    var failure = new Error('HTTP ' + code + ' em ' + path + ': ' + detail);
    failure.code = code;
    throw failure;
  }
  return parsed;
}

function businessmapErrorDetail(parsed) {
  if (!parsed || !parsed.error) return 'resposta sem detalhe';
  var message = parsed.error.message || 'resposta sem detalhe';
  var details = parsed.error.details;
  if (!details || typeof details !== 'object') return message;
  var parts = [];
  Object.keys(details).forEach(function(key) {
    var value = details[key];
    parts.push(key + ': ' + (Array.isArray(value) ? value.join(' ') : String(value)));
  });
  return parts.length ? message + ' ' + parts.join('; ') : message;
}

function businessmapRows(payload) {
  if (!payload || !payload.data) return [];
  if (Array.isArray(payload.data)) return payload.data;
  if (Array.isArray(payload.data.data)) return payload.data.data;
  return [];
}

function typeIdsFromPayload(payload) {
  var rules = throughputRules();
  var ids = {};
  var found = {};
  businessmapRows(payload).forEach(function(row) {
    var name = normalizePlace(row.name || row.type_name || '');
    if (!rules.includedTypes[name]) return;
    ids[String(row.type_id)] = true;
    found[name] = true;
  });
  if (!found.story || !found['technical story']) return null;
  return ids;
}

function includedThroughputTypeIds(config) {
  var rules = throughputRules();
  var paths = ['/boards/' + rules.boardId + '/cardTypes', '/cardTypes'];
  var i;
  for (i = 0; i < paths.length; i++) {
    try {
      var ids = typeIdsFromPayload(businessmapGet(config, paths[i], ''));
      if (ids) return ids;
      Logger.log('[Throughput] ' + paths[i] + ' sem Story e Technical Story pelo nome.');
    } catch (e) {
      if (e.code !== 404) throw e;
      Logger.log('[Throughput] ' + e.message);
    }
  }
  return { '1': true, '12': true };
}

function monthKeyFromTimestamp(value) {
  if (!value) return '';
  var text = String(value).trim();
  var date = new Date(text);
  if (isNaN(date.getTime())) date = new Date(text.replace(' ', 'T'));
  if (isNaN(date.getTime())) return '';
  return Utilities.formatDate(date, 'America/Sao_Paulo', 'yyyy-MM');
}

function isCancelledThroughputCard(card) {
  var rules = throughputRules();
  var current = String(card.column_id || '');
  var last = String(card.last_column_id || '');
  return !!(rules.cancelColumns[current] || rules.cancelColumns[last]);
}

function listCompletedCards(config, state, fromDate, toDate) {
  var rules = throughputRules();
  var cards = [];
  var page = 1;
  var allPages = 1;
  while (page <= allPages) {
    if (page > rules.pageCap) {
      throw new Error('O histórico de cards passou do limite de páginas da consulta.');
    }
    var query = [
      'board_ids=' + rules.boardId,
      'state=' + encodeURIComponent(state),
      'first_end_from=' + encodeURIComponent(fromDate + ' 00:00:00'),
      'first_end_to=' + encodeURIComponent(toDate + ' 23:59:59'),
      'fields=' + encodeURIComponent('card_id,type_id,column_id,last_column_id,first_end_time'),
      'per_page=1000',
      'page=' + page
    ].join('&');
    var payload = businessmapGet(config, '/cards', query);
    var block = payload.data || {};
    cards = cards.concat(businessmapRows(payload));
    allPages = block.pagination && block.pagination.all_pages ? block.pagination.all_pages : 1;
    page++;
  }
  return cards;
}

function loadThroughputHistory() {
  var rules = throughputRules();
  var window = closedThroughputWindow(new Date());
  var cache = CacheService.getScriptCache();
  var cacheKey = 'vdcore-tp-story-' + rules.boardId + '-' + window.keys[0] + '-' + window.keys[window.keys.length - 1];
  var cached = cache.get(cacheKey);
  if (cached) {
    try {
      var parsed = JSON.parse(cached);
      if (parsed && parsed.historico && parsed.historico.length === window.keys.length) return parsed;
    } catch (e) {
      cached = null;
    }
  }

  var config = businessmapConfig();
  if (!config) {
    throw new Error('Configure BUSINESSMAP_BASE_URL e BUSINESSMAP_API_KEY nas Script Properties.');
  }

  var includedTypes = includedThroughputTypeIds(config);
  var counts = {};
  window.keys.forEach(function(key) { counts[key] = 0; });

  var fetched = 0;
  var counted = 0;
  ['active', 'archived'].forEach(function(state) {
    listCompletedCards(config, state, window.from, window.to).forEach(function(card) {
      fetched += 1;
      if (!includedTypes[String(card.type_id)]) return;
      if (isCancelledThroughputCard(card)) return;
      var month = monthKeyFromTimestamp(card.first_end_time);
      if (counts[month] === undefined) return;
      counts[month] += 1;
      counted += 1;
    });
  });
  Logger.log('[Throughput] lidos=' + fetched + ' contados=' + counted);

  var history = window.keys.map(function(key) {
    return { mes: key, cards: counts[key] };
  });
  var stored = {
    from: window.from,
    to: window.to,
    historico: history
  };
  cache.put(cacheKey, JSON.stringify(stored), rules.cacheSeconds);
  return stored;
}

function throughputPercentile(sorted, percent) {
  var index = Math.ceil(percent / 100 * sorted.length) - 1;
  if (index < 0) index = 0;
  if (index >= sorted.length) index = sorted.length - 1;
  return sorted[index];
}

function simulateThroughput(samples, horizon) {
  var trials = throughputRules().trials;
  var results = [];
  var trial;
  var month;
  var sum;
  for (trial = 0; trial < trials; trial++) {
    sum = 0;
    for (month = 0; month < horizon; month++) {
      sum += samples[Math.floor(Math.random() * samples.length)];
    }
    results.push(sum);
  }
  results.sort(function(a, b) { return a - b; });
  return {
    peloMenos: throughputPercentile(results, 15),
    mediana: throughputPercentile(results, 50),
    teto: throughputPercentile(results, 85)
  };
}

/**
 * Previsão de cards para o horizonte do período.
 * O histórico é fixo: seis meses fechados anteriores ao mês corrente.
 * payload: { inicio, fim } no mesmo formato de getCapacity.
 */
function getThroughputForecast(payload) {
  try {
    var start = parseSheetDate(payload && payload.inicio);
    var end = parseSheetDate(payload && payload.fim);
    if (!start || !end) {
      return JSON.stringify({ success: false, message: 'Informe o início e o fim do período.' });
    }
    if (start.getTime() > end.getTime()) {
      return JSON.stringify({ success: false, message: 'O início do período é posterior ao fim.' });
    }

    var history = loadThroughputHistory();
    var samples = history.historico.map(function(item) { return item.cards; });
    if (!samples.length) {
      return JSON.stringify({ success: false, message: 'O histórico de entrega veio vazio.' });
    }
    var horizon = horizonMonths(start, end);
    var forecast = simulateThroughput(samples, horizon);

    return JSON.stringify({
      success: true,
      horizonteMeses: horizon,
      mesesCheios: periodUsesFullMonths(start, end),
      peloMenos: forecast.peloMenos,
      mediana: forecast.mediana,
      teto: forecast.teto,
      historico: history.historico,
      historicoInicio: history.historico[0].mes,
      historicoFim: history.historico[history.historico.length - 1].mes,
      simulacoes: throughputRules().trials,
      recorte: 'VD Plataforma Core · somente Story e Technical Story, sem cancelados'
    });
  } catch (e) {
    Logger.log('[Throughput] ' + e.toString());
    return JSON.stringify({ success: false, message: e.message || e.toString() });
  }
}

function releaseNoteRules() {
  return {
    releaseBoardId: 879,
    releaseWorkflowId: 8641,
    squadBoardId: 335,
    excludedTypes: { ticket: true },
    excludedTypeIds: { '37': true },
    pageCap: 8
  };
}

function releaseMatchKey(text) {
  var value = normalizePlace(text).replace(/\s+/g, '');
  var match = value.match(/^release\d+(?:\.\d+)*/);
  return match ? match[0] : '';
}

function releaseDisplayName(releaseName) {
  return String(releaseName || '').trim().replace(/^release\s+/i, '');
}

function releaseDisplayDate(value) {
  var date = parseSheetDate(value);
  return date ? formatSheetDate(date) : String(value || '');
}

function releaseNoteCategories() {
  return [
    {
      nome: 'Novidades',
      icone: '🚀',
      chaves: [
        'epic', 'feature', 'novidade', 'nova funcionalidade',
        'story', 'technical story'
      ]
    },
    { nome: 'Melhorias', icone: '✨', chaves: ['improvement', 'melhoria', 'ux'] },
    { nome: 'Correções', icone: '🐛', chaves: ['bug', 'defect', 'correcao'] },
    { nome: 'Infraestrutura', icone: '⚙️', chaves: ['tech debt', 'debito tecnico', 'infra', 'refactor', 'infraestrutura'] },
    { nome: 'Outros', icone: '', chaves: [] }
  ];
}

function findReleaseCard(config, releaseName) {
  var wanted = releaseMatchKey(releaseName);
  if (!wanted) {
    throw new Error('O nome da release na planilha não pôde ser comparado.');
  }
  var rules = releaseNoteRules();
  var states = ['active', 'archived'];
  var stateIndex;
  for (stateIndex = 0; stateIndex < states.length; stateIndex++) {
    var page = 1;
    var allPages = 1;
    while (page <= allPages && page <= rules.pageCap) {
      var payload = businessmapGet(config, '/cards', [
        'board_ids=' + rules.releaseBoardId,
        'state=' + states[stateIndex],
        'per_page=1000',
        'page=' + page,
        'fields=' + encodeURIComponent('card_id,title,workflow_id')
      ].join('&'));
      var block = payload.data || {};
      allPages = block.pagination && block.pagination.all_pages ? block.pagination.all_pages : 1;
      var cards = businessmapRows(payload);
      var i;
      for (i = 0; i < cards.length; i++) {
        if (releaseMatchKey(cards[i].title) !== wanted) continue;
        if (cards[i].workflow_id && String(cards[i].workflow_id) !== String(rules.releaseWorkflowId)) continue;
        return cards[i];
      }
      page++;
    }
  }
  throw new Error('Não encontrei o card da ' + releaseName + ' em Programação de Releases.');
}

function relativeCardIds(config, releaseCard) {
  var ids = [];
  var releaseId = String(releaseCard.card_id);

  function collect(rows, onlyRelative) {
    rows.forEach(function(row) {
      if (onlyRelative && String(row.link_type || '').toLowerCase().indexOf('relative') !== 0) return;
      var id = row.card_id || row.linked_card_id || row.id;
      if (!id || String(id) === releaseId || ids.indexOf(String(id)) !== -1) return;
      ids.push(String(id));
    });
  }

  var detail = businessmapGet(config, '/cards/' + releaseId, '');
  var card = detail.data || {};
  if (Array.isArray(card.linked_cards)) {
    collect(card.linked_cards, true);
    return ids;
  }
  collect(businessmapRows(businessmapGet(config, '/cards/' + releaseId + '/relatives', '')), false);
  return ids;
}

function isExcludedReleaseType(typeId, typeName) {
  var rules = releaseNoteRules();
  if (typeName) return !!rules.excludedTypes[normalizePlace(typeName)];
  return !!rules.excludedTypeIds[String(typeId)];
}

function cardsByIds(config, ids) {
  var cards = [];
  var seen = {};
  var start = 0;
  while (start < ids.length) {
    var chunk = ids.slice(start, start + 50);
    ['active', 'archived'].forEach(function(state) {
      var payload = businessmapGet(config, '/cards', [
        'card_ids=' + chunk.join(','),
        'state=' + state,
        'per_page=1000',
        'fields=' + encodeURIComponent('card_id,title,type_id,board_id,column_id,last_column_id')
      ].join('&'));
      businessmapRows(payload).forEach(function(card) {
        var key = String(card.card_id);
        if (seen[key]) return;
        seen[key] = true;
        cards.push(card);
      });
    });
    start += 50;
  }
  return cards;
}

function boardTypeNameMap(config) {
  var map = {};
  var paths = ['/boards/335/cardTypes', '/cardTypes'];
  var i;
  for (i = 0; i < paths.length; i++) {
    try {
      businessmapRows(businessmapGet(config, paths[i], '')).forEach(function(row) {
        if (!row.type_id) return;
        map[String(row.type_id)] = String(row.name || row.type_name || '');
      });
      if (Object.keys(map).length) return map;
    } catch (e) {
      if (e.code !== 404) throw e;
    }
  }
  return map;
}

function tagLabelMap(config) {
  var map = {};
  try {
    businessmapRows(businessmapGet(config, '/tags', '')).forEach(function(row) {
      var id = row.tag_id || row.id;
      var label = row.label || row.name || row.title;
      if (id && label) map[String(id)] = String(label);
    });
  } catch (e) {
    Logger.log('[ReleaseNotes] tags ' + (e.message || e.toString()));
  }
  return map;
}

function cardTagNames(card, tagNames) {
  var names = [];
  var tags = card.tags || [];
  if (Array.isArray(tags)) {
    tags.forEach(function(tag) {
      var label = typeof tag === 'string' ? tag : (tag && (tag.name || tag.label || tag.title));
      if (label) names.push(String(label));
    });
  }
  var ids = card.tag_ids || [];
  if (Array.isArray(ids)) {
    ids.forEach(function(id) {
      var label = tagNames && tagNames[String(id)];
      if (label && names.indexOf(label) === -1) names.push(label);
    });
  }
  return names;
}

/**
 * type_id do board 335 → categoria interna do Release Notes.
 * Fonte principal de classificação (não usa tags).
 */
function releaseNoteCategoryByTypeId(typeId) {
  var map = {
    '1': 'Novidades',      // Story
    '2': 'Correções',      // Bug
    '3': 'Infraestrutura', // Technical Debt
    '4': 'Novidades',      // Epic
    '11': 'Novidades',     // Iniciativa
    '12': 'Novidades',     // Technical Story
    '13': 'Melhorias'      // Improvement
    // 5 Sprint, 21 Task, 22 Spike Técnico, 26 Rework, 30 Subtask,
    // 619 Kaizen, 639 Timeline Item → Outros
  };
  var id = String(typeId == null ? '' : typeId).trim();
  if (!id) return '';
  return map[id] || 'Outros';
}

/**
 * Classifica card para release notes pelo type_id.
 * Fallback: nome do tipo / título [BUG] se type_id ausente.
 */
function releaseNoteCategory(typeId, typeName, title) {
  var byId = releaseNoteCategoryByTypeId(typeId);
  if (byId) return byId;

  var typeKey = normalizePlace(typeName);
  if (typeKey === 'bug' || typeKey === 'defect') return 'Correções';
  if (
    typeKey === 'technical debt'
    || typeKey === 'tech debt'
    || typeKey === 'debito tecnico'
  ) {
    return 'Infraestrutura';
  }
  if (typeKey === 'improvement' || typeKey === 'melhoria') return 'Melhorias';
  if (
    typeKey === 'story'
    || typeKey === 'technical story'
    || typeKey === 'epic'
    || typeKey === 'feature'
    || typeKey === 'iniciativa'
  ) {
    return 'Novidades';
  }

  var titleKey = normalizePlace(title);
  if (titleKey.indexOf('[bug]') === 0 || titleKey.indexOf('bug ') === 0) {
    return 'Correções';
  }
  return 'Outros';
}

/** Campo dropdown País no board 335 (Businessmap). */
function releaseNoteCountryFieldId() {
  return 217;
}

/**
 * value_id do dropdown País → rótulo canônico.
 * A API v2 devolve values[] só com value_id/position (sem texto).
 */
function releaseNoteCountryValueIdMap() {
  return {
    '617': 'Portugal',
    '610': 'Colômbia',
    '618': 'Todos'
  };
}

/**
 * Normaliza payload pais → 'Portugal' | 'Colômbia' | ''.
 */
function normalizeReleaseNoteCountry(pais) {
  var key = normalizePlace(pais);
  if (key === 'portugal') return 'Portugal';
  if (key === 'colombia') return 'Colômbia';
  return '';
}

function pushUniquePaisLabel(labels, raw) {
  var mapped = releaseNoteCountryValueIdMap()[String(raw)];
  var label = mapped || String(raw || '').trim();
  if (!label) return;
  var key = normalizePlace(label);
  if (!key) return;
  var i;
  for (i = 0; i < labels.length; i++) {
    if (normalizePlace(labels[i]) === key) return;
  }
  labels.push(mapped || label);
}

/**
 * Lê valores do campo personalizado País no card (API v2 custom_fields).
 * Dropdown REST: values[{value_id, position}] + display_value opcional.
 */
function cardPaisLabels(card) {
  var labels = [];
  var fields = (card && (card.custom_fields || card.customFields)) || [];
  if (!Array.isArray(fields)) return labels;
  var wantedId = String(releaseNoteCountryFieldId());
  var idMap = releaseNoteCountryValueIdMap();
  fields.forEach(function(field) {
    var id = String(field.field_id || field.fieldId || '');
    var name = normalizePlace(field.field_name || field.name || '');
    if (id !== wantedId && name !== 'pais') return;

    if (field.display_value != null) pushUniquePaisLabel(labels, field.display_value);

    var valueIds = field.value_ids || field.valueIds;
    if (Array.isArray(valueIds)) {
      valueIds.forEach(function(vid) { pushUniquePaisLabel(labels, vid); });
    }

    var values = field.values;
    if (Array.isArray(values)) {
      values.forEach(function(v) {
        if (v == null) return;
        if (typeof v === 'string' || typeof v === 'number') {
          pushUniquePaisLabel(labels, v);
          return;
        }
        if (typeof v !== 'object') return;
        if (v.value_id != null && idMap[String(v.value_id)]) {
          pushUniquePaisLabel(labels, v.value_id);
        }
        var text = v.name || v.value || v.label || v.display_value;
        if (text != null) pushUniquePaisLabel(labels, text);
      });
    }

    if (field.value != null) pushUniquePaisLabel(labels, field.value);
    if (field.other_value != null) pushUniquePaisLabel(labels, field.other_value);
  });
  return labels;
}

/**
 * Card entra no note do país se o campo País tiver o valor correspondente
 * (ou "Todos"). Sem País preenchido → fora.
 */
function cardMatchesReleaseNoteCountry(paisLabels, countryCanonical) {
  var wanted = normalizeReleaseNoteCountry(countryCanonical);
  if (!wanted) return false;
  var wantedKey = normalizePlace(wanted);
  var labels = paisLabels || [];
  var i;
  for (i = 0; i < labels.length; i++) {
    var key = normalizePlace(labels[i]);
    if (key === wantedKey || key === 'todos') return true;
  }
  return false;
}

function pickDeployForCountry(linkedDeploys, countryCanonical) {
  var wanted = normalizeReleaseNoteCountry(countryCanonical);
  var preferred = null;
  (linkedDeploys || []).forEach(function(d) {
    var inst = normalizeReleaseNoteCountry(d.instancia);
    if (wanted && inst === wanted) preferred = d;
  });
  return preferred;
}

/**
 * Formato executivo enxuto:
 * Principais Entregas = Novidades + Melhorias + Outros (ex.: Story sem tag).
 * Correções = Correções. Infraestrutura não entra no texto.
 * countryLabel opcional: 'Portugal' | 'Colômbia' no título.
 */
function buildReleaseNotesText(releaseName, deployDate, grouped, countryLabel) {
  var principais = []
    .concat(grouped['Novidades'] || [])
    .concat(grouped['Melhorias'] || [])
    .concat(grouped['Outros'] || []);
  var correcoes = [].concat(grouped['Correções'] || []);
  principais.sort(function(a, b) { return a.localeCompare(b, 'pt-BR'); });
  correcoes.sort(function(a, b) { return a.localeCompare(b, 'pt-BR'); });

  var title = '# Atualização Plataforma VD+ — ' + releaseDisplayName(releaseName);
  var country = normalizeReleaseNoteCountry(countryLabel);
  if (country) title += ' (' + country + ')';

  var lines = [
    title,
    '**Data de Deploy:** ' + (deployDate ? releaseDisplayDate(deployDate) : '')
  ];

  if (principais.length) {
    lines.push('');
    lines.push('## 🚀 Principais Entregas (Impacto no Negócio)');
    principais.forEach(function(titleItem) {
      lines.push('### ' + titleItem);
    });
  }

  if (correcoes.length) {
    lines.push('');
    lines.push('## 🐛 Correções Importantes (Bugs Resolvidos)');
    correcoes.forEach(function(titleItem) {
      lines.push('### ' + titleItem);
    });
  }

  return lines.join('\n');
}

function releaseNotesPublishedCount(grouped) {
  return (grouped['Novidades'] || []).length
    + (grouped['Melhorias'] || []).length
    + (grouped['Outros'] || []).length
    + (grouped['Correções'] || []).length;
}

/**

 * Opções do seletor de Release Notes: releases mestres ativas (+ dataDeploy de deploy vinculado).

 */

function getReleaseNotesOptions() {

  try {

    var ss = getActiveDb();

    if (!ss) return JSON.stringify({ success: false, message: 'Planilha ativa não encontrada.' });



    var masters = loadControleReleaseRows(ss).rows.filter(function(r) {

      return String(r.status || '').toLowerCase() !== 'cancelado';

    });



    var listed = JSON.parse(getDeploysScheduled());

    var deploys = (listed && listed.success) ? (listed.data || []) : [];



    var options = masters.map(function(master) {

      var linked = deploys.filter(function(d) {

        return String(d.controleReleaseId || '').trim() === master.id

          || (!d.controleReleaseId && releaseMatchKey(d.releaseTribo) === releaseMatchKey(master.releaseTribo));

      });

      var preferred = null;

      linked.forEach(function(d) {

        if (!preferred) preferred = d;

        if (String(d.instancia || '').toLowerCase().indexOf('portugal') !== -1) preferred = d;

      });

      return {

        id: master.id,

        controleReleaseId: master.id,

        releaseTribo: master.releaseTribo,

        dataInicio: master.dataInicio,

        dataFim: master.dataFim,

        dataDeploy: preferred ? preferred.dataDeploy : '',

        instancia: preferred ? preferred.instancia : ''

      };

    });



    options.sort(function(a, b) {

      return String(a.releaseTribo || '').localeCompare(String(b.releaseTribo || ''), 'pt-BR');

    });



    return JSON.stringify({ success: true, data: options });

  } catch (e) {

    return JSON.stringify({ success: false, message: e.toString() });

  }

}



/**
 * payload preferido: { controleReleaseId: 'CR-xxx', pais: 'Portugal'|'Colômbia' }
 * legado: { id: 'REL-xxx', pais }
 * Cards sem campo País (Portugal/Colômbia/Todos) não entram.
 */
function getReleaseNotes(payload) {
  try {
    var controleReleaseId = String(payload && payload.controleReleaseId || '').trim();
    var deployId = String(payload && payload.id || '').trim();
    var country = normalizeReleaseNoteCountry(payload && payload.pais);
    if (!country) {
      return JSON.stringify({ success: false, message: 'Selecione o país (Portugal ou Colômbia).' });
    }

    var listed = JSON.parse(getDeploysScheduled());
    if (!listed.success) return JSON.stringify(listed);
    var deploys = listed.data || [];

    var releaseTribo = '';
    var dataDeploy = '';
    var instancia = country;
    var resultId = '';
    var linked = [];

    if (controleReleaseId) {
      var ss = getActiveDb();
      if (!ss) return JSON.stringify({ success: false, message: 'Planilha ativa não encontrada.' });
      var master = findMasterReleaseById(ss, controleReleaseId);
      if (!master) {
        return JSON.stringify({ success: false, message: 'Release mestre ' + controleReleaseId + ' não encontrada.' });
      }
      releaseTribo = master.releaseTribo;
      resultId = master.id;
      linked = deploys.filter(function(d) {
        return String(d.controleReleaseId || '').trim() === master.id
          || (!d.controleReleaseId && releaseMatchKey(d.releaseTribo) === releaseMatchKey(master.releaseTribo));
      });
    } else if (deployId) {
      var deploy = null;
      deploys.forEach(function(item) {
        if (item.id === deployId) deploy = item;
      });
      if (!deploy) {
        return JSON.stringify({ success: false, message: 'A release não está na planilha.' });
      }
      releaseTribo = deploy.releaseTribo;
      resultId = deploy.controleReleaseId || deploy.id;
      linked = deploys.filter(function(d) {
        return String(d.controleReleaseId || '').trim() === String(deploy.controleReleaseId || '').trim()
          || releaseMatchKey(d.releaseTribo) === releaseMatchKey(deploy.releaseTribo);
      });
      if (!linked.length) linked = [deploy];
    } else {
      return JSON.stringify({ success: false, message: 'Selecione uma release.' });
    }

    var preferred = pickDeployForCountry(linked, country);
    if (preferred) {
      dataDeploy = preferred.dataDeploy;
      instancia = preferred.instancia || country;
    }

    var config = businessmapConfig();
    if (!config) {
      return JSON.stringify({ success: false, message: 'Configure BUSINESSMAP_BASE_URL e BUSINESSMAP_API_KEY nas Script Properties.' });
    }

    var releaseCard = findReleaseCard(config, releaseTribo);
    var ids = relativeCardIds(config, releaseCard);
    var typeNames = boardTypeNameMap(config);
    var grouped = {};
    releaseNoteCategories().forEach(function(category) { grouped[category.nome] = []; });
    var squadBoard = String(releaseNoteRules().squadBoardId);
    var total = 0;
    var skippedNoCountry = 0;

    cardsByIds(config, ids).forEach(function(card) {
      if (String(card.board_id) !== squadBoard) return;
      if (isCancelledThroughputCard(card)) return;
      var typeName = typeNames[String(card.type_id)];
      if (isExcludedReleaseType(card.type_id, typeName)) return;
      var title = String(card.title || '').trim();
      if (!title) return;
      if (!Array.isArray(card.custom_fields)) {
        try {
          var detail;
          try {
            detail = businessmapGet(
              config,
              '/cards/' + card.card_id,
              'fields=' + encodeURIComponent('card_id,custom_fields')
            );
          } catch (fieldsErr) {
            detail = businessmapGet(config, '/cards/' + card.card_id, '');
          }
          var data = (detail && detail.data) || {};
          if (!Array.isArray(card.custom_fields)) card.custom_fields = data.custom_fields || [];
        } catch (e) {
          Logger.log('[ReleaseNotes] card ' + card.card_id + ' ' + (e.message || e.toString()));
          if (!Array.isArray(card.custom_fields)) card.custom_fields = [];
        }
      }
      var paisLabels = cardPaisLabels(card);
      if (!cardMatchesReleaseNoteCountry(paisLabels, country)) {
        skippedNoCountry++;
        return;
      }
      var category = releaseNoteCategory(card.type_id, typeName, title);
      grouped[category].push(title);
    });

    Object.keys(grouped).forEach(function(name) {
      grouped[name].sort(function(a, b) { return a.localeCompare(b, 'pt-BR'); });
    });
    total = releaseNotesPublishedCount(grouped);

    var aviso = '';
    if (!total) {
      aviso = 'Nenhum card com País "' + country + '" ou "Todos" (entrega/correção, fora Ticket, cancelado e infra) está ligado a esta release.';
    }

    return JSON.stringify({
      success: true,
      id: resultId,
      controleReleaseId: controleReleaseId || '',
      release: releaseTribo,
      dataDeploy: dataDeploy,
      instancia: instancia,
      pais: country,
      total: total,
      skippedNoCountry: skippedNoCountry,
      aviso: aviso,
      texto: buildReleaseNotesText(releaseTribo, dataDeploy, grouped, country)
    });
  } catch (e) {
    Logger.log('[ReleaseNotes] ' + e.toString());
    return JSON.stringify({ success: false, message: e.message || e.toString() });
  }
}

/**
 * ========== Controle de Releases ==========
 * Aba Controle_Releases; Batman na entidade (fase C) + espelho Escala_Sustentacao; import BM.
 */
var CONTROLE_RELEASES_CORE_HEADERS = [
  'ID', 'Release_Tribo_VD', 'Data_Inicio', 'Data_Fim',
  'Origem', 'Businessmap_Card_Id', 'Status', 'Observacao', 'Atualizado_Em'
];

var CONTROLE_RELEASES_HUB_HEADERS = [
  'Batman_Email',
  'Batman_Nome'
];

/**
 * Garante Controle_Releases; colunas hub Batman no fim (não altera índices 1–9).
 */
function ensureControleReleasesSheet(ss) {
  var sheet = ss.getSheetByName('Controle_Releases');
  if (!sheet) {
    sheet = ss.insertSheet('Controle_Releases');
    sheet.appendRow(CONTROLE_RELEASES_CORE_HEADERS.concat(CONTROLE_RELEASES_HUB_HEADERS));
    return {
      sheet: sheet,
      batmanEmailCol: 10,
      batmanNomeCol: 11
    };
  }

  var lastCol = Math.max(sheet.getLastColumn(), 1);
  var headers = sheet.getRange(1, 1, 1, lastCol).getDisplayValues()[0] || [];
  if (!String(headers[0] || '').trim()) {
    sheet.getRange(1, 1, 1, CONTROLE_RELEASES_CORE_HEADERS.length).setValues([CONTROLE_RELEASES_CORE_HEADERS]);
    headers = sheet.getRange(1, 1, 1, Math.max(sheet.getLastColumn(), 1)).getDisplayValues()[0] || [];
    lastCol = Math.max(sheet.getLastColumn(), 1);
  }

  var map = {};
  headers.forEach(function(h, idx) {
    var key = normalizeHeaderKey(h);
    if (key) map[key] = idx + 1;
  });

  var nextCol = lastCol + 1;
  CONTROLE_RELEASES_HUB_HEADERS.forEach(function(name) {
    var key = normalizeHeaderKey(name);
    if (map[key]) return;
    sheet.getRange(1, nextCol).setValue(name);
    map[key] = nextCol;
    nextCol += 1;
  });

  return {
    sheet: sheet,
    batmanEmailCol: map[normalizeHeaderKey('Batman_Email')] || 10,
    batmanNomeCol: map[normalizeHeaderKey('Batman_Nome')] || 11
  };
}

function nextControleReleaseId(sheet) {
  var data = sheet.getDataRange().getDisplayValues();
  var max = 0;
  for (var i = 1; i < data.length; i++) {
    var match = String(data[i][0] || '').trim().match(/^CR-(\d+)$/i);
    if (!match) continue;
    var n = parseInt(match[1], 10);
    if (n > max) max = n;
  }
  return 'CR-' + padIdNumber(max + 1);
}

function nowSheetDateTime() {
  var d = new Date();
  return formatSheetDate(d) + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
}

function loadControleReleaseRows(ss) {
  var colMap = ensureControleReleasesSheet(ss);
  var sheet = colMap.sheet;
  var range = sheet.getDataRange();
  var values = range.getValues();
  var displays = range.getDisplayValues();
  var emailIdx = colMap.batmanEmailCol - 1;
  var nomeIdx = colMap.batmanNomeCol - 1;
  var rows = [];
  for (var i = 1; i < values.length; i++) {
    var row = values[i];
    var disp = displays[i] || [];
    var id = String(disp[0] || row[0] || '').trim();
    if (!id) continue;
    rows.push({
      sheetRow: i + 1,
      id: id,
      releaseTribo: String(disp[1] || row[1] || '').trim(),
      dataInicio: cellToSheetDateString(row[2], disp[2]),
      dataFim: cellToSheetDateString(row[3], disp[3]),
      origem: String(disp[4] || row[4] || 'Manual').trim() || 'Manual',
      businessmapCardId: String(disp[5] || row[5] || '').trim(),
      status: String(disp[6] || row[6] || 'Ativo').trim() || 'Ativo',
      observacao: String(disp[7] || row[7] || '').trim(),
      atualizadoEm: String(disp[8] || row[8] || '').trim(),
      batmanEmail: String(disp[emailIdx] || row[emailIdx] || '').trim().toLowerCase(),
      batmanNome: String(disp[nomeIdx] || row[nomeIdx] || '').trim()
    });
  }
  return { sheet: sheet, rows: rows, colMap: colMap };
}

function resolveBatmanAssignment(ss, batmanEmail) {
  var email = String(batmanEmail || '').trim().toLowerCase();
  if (!email || email.indexOf('@') === -1) {
    return { ok: false, message: 'Informe o Batman (e-mail da squad).' };
  }
  var member = findSquadMemberByEmail(email);
  if (!member) {
    return { ok: false, message: 'Batman precisa estar em Integrantes_Squad.' };
  }
  var roster = loadEscalaRoster(ss);
  var onRoster = false;
  roster.forEach(function(r) {
    if (r.email === email) onRoster = true;
  });
  if (!onRoster) {
    return { ok: false, message: 'Batman precisa ter Ativo_Escala = Sim.' };
  }
  return { ok: true, email: email, nome: member.nome || email };
}

function writeReleaseBatmanColumns(loaded, releaseRow, email, nome) {
  var colMap = loaded.colMap || ensureControleReleasesSheet(getActiveDb());
  loaded.sheet.getRange(releaseRow.sheetRow, colMap.batmanEmailCol).setValue(email || '');
  loaded.sheet.getRange(releaseRow.sheetRow, colMap.batmanNomeCol).setValue(nome || '');
  loaded.sheet.getRange(releaseRow.sheetRow, 9).setValue(nowSheetDateTime());
}

/**
 * Invalida espelhos na escala para um Controle_Release_ID (Status = Cancelado).
 * Marca todos os turnos vinculados; preferência operacional: no máx. 1 ativo por CR.
 */
function clearBatmanMirrorInEscala(ss, controleReleaseId) {
  var cr = String(controleReleaseId || '').trim();
  if (!cr) return { ok: true, action: 'noop', count: 0 };
  var colMap = ensureEscalaSheet(ss);
  var sheet = colMap.sheet;
  var turns = loadEscalaTurnsForOverlay(ss);
  var count = 0;
  turns.forEach(function(t) {
    if (String(t.controleReleaseId || '').trim() !== cr) return;
    if (!t.sheetRow) return;
    sheet.getRange(t.sheetRow, 7).setValue('Cancelado');
    count += 1;
  });
  return { ok: true, action: count ? 'cancelled' : 'noop', count: count };
}

/**
 * Propaga nome/janela da mestre para deploys com o mesmo Controle_Release_ID.
 */
function propagateMasterWindowToDeploys(ss, master) {
  if (!master || !master.id) return { ok: true, count: 0 };
  var colMap = ensureDeploysSheet(ss);
  var sheet = colMap.sheet;
  var data = sheet.getDataRange().getDisplayValues();
  if (!data || data.length <= 1) return { ok: true, count: 0 };
  var crIdx = colMap.controleReleaseIdCol - 1;
  var count = 0;
  var startStr = master.dataInicio || '';
  var endStr = master.dataFim || '';
  var name = master.releaseTribo || '';
  for (var i = 1; i < data.length; i++) {
    var row = data[i];
    if (!row) continue;
    if (String(row[crIdx] || '').trim() !== String(master.id).trim()) continue;
    sheet.getRange(i + 1, 2).setValue(name);
    sheet.getRange(i + 1, 3).setValue(startStr);
    sheet.getRange(i + 1, 4).setValue(endStr);
    count += 1;
  }
  return { ok: true, count: count };
}

/**
 * Espelha Batman da release em Escala_Sustentacao (1 turno vinculado ao CR).
 * Atualiza o primeiro turno com Controle_Release_ID = release.id; senão cria.
 * Se houver vários vinculados, cancela órfãos extras após atualizar o primeiro.
 */
function syncBatmanMirrorToEscala(ss, release) {
  var email = String(release.batmanEmail || '').trim().toLowerCase();
  var nome = String(release.batmanNome || '').trim() || email;
  if (!email) return { ok: true, action: 'noop' };

  var start = parseSheetDate(release.dataInicio);
  var end = parseSheetDate(release.dataFim);
  if (!start || !end) {
    return { ok: false, message: 'Janela inválida para espelhar Batman na escala.' };
  }
  var weeks = Math.max(1, Math.ceil(overlapInclusiveDays(start, end, start, end) / 7));
  var colMap = ensureEscalaSheet(ss);
  var sheet = colMap.sheet;
  var turns = loadEscalaTurnsForOverlay(ss);
  var linked = null;
  var extras = [];
  turns.forEach(function(t) {
    if (String(t.controleReleaseId || '').trim() !== String(release.id).trim()) return;
    if (!linked) linked = t;
    else extras.push(t);
  });

  var startStr = formatSheetDate(start);
  var endStr = formatSheetDate(end);

  extras.forEach(function(t) {
    if (t.sheetRow) sheet.getRange(t.sheetRow, 7).setValue('Cancelado');
  });

  if (linked && linked.sheetRow) {
    sheet.getRange(linked.sheetRow, 2).setValue(email);
    sheet.getRange(linked.sheetRow, 3).setValue(nome);
    sheet.getRange(linked.sheetRow, 4).setValue(startStr);
    sheet.getRange(linked.sheetRow, 5).setValue(endStr);
    sheet.getRange(linked.sheetRow, 6).setValue(String(weeks));
    sheet.getRange(linked.sheetRow, 7).setValue('');
    sheet.getRange(linked.sheetRow, colMap.releaseTriboCol).setValue(release.releaseTribo || '');
    sheet.getRange(linked.sheetRow, colMap.controleReleaseIdCol).setValue(release.id);
    return { ok: true, action: 'updated', escalaId: linked.id || '' };
  }

  var nextId = nextEscalaId(sheet) + 1;
  var id = 'ESC-' + padIdNumber(nextId);
  var rowValues = [
    id,
    email,
    nome,
    startStr,
    endStr,
    String(weeks),
    '',
    ''
  ];
  var maxCol = Math.max(colMap.releaseTriboCol, colMap.controleReleaseIdCol, 8);
  while (rowValues.length < maxCol) rowValues.push('');
  rowValues[colMap.releaseTriboCol - 1] = release.releaseTribo || '';
  rowValues[colMap.controleReleaseIdCol - 1] = release.id;
  sheet.appendRow(rowValues);
  return { ok: true, action: 'created', escalaId: id };
}

/**
 * Batman preferencial da entidade; fallback escala (legado).
 */
function resolveReleaseBatmans(releaseItem, turns, start, end) {
  var email = String(releaseItem && releaseItem.batmanEmail || '').trim().toLowerCase();
  var nome = String(releaseItem && releaseItem.batmanNome || '').trim();
  if (email) {
    return [{
      email: email,
      nome: nome || email,
      escalaId: '',
      releaseTribo: releaseItem.releaseTribo || '',
      controleReleaseId: releaseItem.id || '',
      source: 'entidade'
    }];
  }
  var fromScale = batmansForWindow(turns, start, end, releaseItem && releaseItem.id);
  return fromScale.map(function(b) {
    b.source = 'escala';
    return b;
  });
}



function loadEscalaTurnsForOverlay(ss) {
  var colMap = ensureEscalaSheet(ss);
  var sheet = colMap.sheet;
  var data = sheet.getDataRange().getDisplayValues();
  var turns = [];
  if (!data || data.length <= 1) return turns;
  var releaseTriboIdx = colMap.releaseTriboCol - 1;
  var controleReleaseIdx = colMap.controleReleaseIdCol - 1;
  for (var i = 1; i < data.length; i++) {
    var row = data[i];
    if (!row || (!row[0] && !row[2])) continue;
    var start = parseSheetDate(row[3]);
    var end = parseSheetDate(row[4]);
    if (!start || !end) continue;
    turns.push({
      sheetRow: i + 1,
      id: String(row[0] || '').trim(),
      email: String(row[1] || '').trim(),
      nome: String(row[2] || '').trim() || String(row[1] || '').trim(),
      dataInicio: start,
      dataFim: end,
      releaseTribo: String(row[releaseTriboIdx] || '').trim(),
      controleReleaseId: String(row[controleReleaseIdx] || '').trim()
    });
  }
  return turns;
}

function rangesIntersect(aStart, aEnd, bStart, bEnd) {
  return aStart.getTime() <= bEnd.getTime() && bStart.getTime() <= aEnd.getTime();
}

function overlapInclusiveDays(aStart, aEnd, bStart, bEnd) {
  var from = Math.max(aStart.getTime(), bStart.getTime());
  var to = Math.min(aEnd.getTime(), bEnd.getTime());
  if (to < from) return 0;
  return Math.floor((to - from) / 86400000) + 1;
}

/**
 * Um Batman por release (regra unificada):
 * 1) Turnos com Controle_Release_ID = releaseId (preferência)
 * 2) Senão: maior overlap na janela; empate → cobre Data_Inicio; depois começa antes.
 */
function batmansForWindow(turns, start, end, releaseId) {
  var pool = turns || [];
  var rid = String(releaseId || '').trim();
  if (rid) {
    var linked = [];
    pool.forEach(function(t) {
      if (String(t.controleReleaseId || '').trim() === rid) linked.push(t);
    });
    if (linked.length) pool = linked;
  }

  var best = null;
  var bestDays = -1;
  pool.forEach(function(t) {
    if (!rangesIntersect(start, end, t.dataInicio, t.dataFim)) return;
    var days = overlapInclusiveDays(start, end, t.dataInicio, t.dataFim);
    if (days <= 0) return;
    var coversStart = t.dataInicio.getTime() <= start.getTime() && start.getTime() <= t.dataFim.getTime();
    var better = false;
    if (!best || days > bestDays) {
      better = true;
    } else if (days === bestDays) {
      var bestCoversStart = best.dataInicio.getTime() <= start.getTime() && start.getTime() <= best.dataFim.getTime();
      if (coversStart && !bestCoversStart) better = true;
      else if (coversStart === bestCoversStart && t.dataInicio.getTime() < best.dataInicio.getTime()) better = true;
    }
    if (better) {
      best = t;
      bestDays = days;
    }
  });
  if (!best) return [];
  return [{
    email: best.email,
    nome: best.nome,
    escalaId: best.id || '',
    releaseTribo: best.releaseTribo || '',
    controleReleaseId: best.controleReleaseId || ''
  }];
}

function serializeEscalaTurns(turns) {
  return turns.map(function(t) {
    return {
      id: t.id || '',
      email: t.email,
      nome: t.nome,
      dataInicio: formatSheetDate(t.dataInicio),
      dataFim: formatSheetDate(t.dataFim),
      releaseTribo: t.releaseTribo || '',
      controleReleaseId: t.controleReleaseId || ''
    };
  });
}

function loadPriority1HolidayMap(years) {
  var map = {};
  years.forEach(function(year) {
    try {
      var parsed = JSON.parse(getFeriados(year));
      if (!parsed || !parsed.success || !parsed.data) return;
      parsed.data.forEach(function(item) {
        if (!item.bloqueiaDeploy) return;
        var d = parseSheetDate(item.data);
        if (!d) return;
        // Sem atuação no fim de semana: não exibir feriado/recesso que cai em Sáb/Dom.
        if (isWeekendDate(d)) return;
        var key = d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
        map[key] = {
          data: formatSheetDate(d),
          nome: item.nome || 'Feriado',
          curto: shortHolidayName(item.nome || 'Feriado'),
          tipo: item.tipo || 'feriado'
        };
      });
    } catch (e) {
      Logger.log('[ControleReleases] feriados ' + year + ': ' + e.toString());
    }
  });
  return map;
}

function shortHolidayName(nome) {
  var n = String(nome || '').trim();
  if (n.length <= 22) return n;
  return n.slice(0, 20) + '…';
}

function ymdKey(dateObj) {
  return dateObj.getFullYear() + '-' + pad2(dateObj.getMonth() + 1) + '-' + pad2(dateObj.getDate());
}

function isWeekendDate(dateObj) {
  var day = dateObj.getDay();
  return day === 0 || day === 6;
}

function countBusinessDaysInWindow(start, end, holidayMap) {
  var n = 0;
  var cur = new Date(start.getFullYear(), start.getMonth(), start.getDate());
  var last = new Date(end.getFullYear(), end.getMonth(), end.getDate());
  while (cur.getTime() <= last.getTime()) {
    if (!isWeekendDate(cur) && !holidayMap[ymdKey(cur)]) n++;
    cur = addDays(cur, 1);
  }
  return n;
}

function holidaysInWindow(start, end, holidayMap) {
  var list = [];
  Object.keys(holidayMap).forEach(function(key) {
    var d = parseSheetDate(holidayMap[key].data);
    if (!d) return;
    if (d.getTime() >= start.getTime() && d.getTime() <= end.getTime()) {
      list.push(holidayMap[key]);
    }
  });
  list.sort(function(a, b) {
    return parseSheetDate(a.data).getTime() - parseSheetDate(b.data).getTime();
  });
  return list;
}

function loadSquadNameMap(ss) {
  var map = {};
  sheetRows(ss, 'Integrantes_Squad').forEach(function(row) {
    var email = String(row[2] || '').trim().toLowerCase();
    if (!email) return;
    map[email] = String(row[1] || '').trim();
  });
  return map;
}

/**
 * Ausências ativas (não canceladas) para overlay por janela de release.
 */
function loadActiveAbsenceOverlays(ss) {
  var list = [];
  sheetRows(ss, 'Ausencias_e_Eventos').forEach(function(row) {
    var item = readAbsenceRow(row);
    if (!item.email || item.status === 'Cancelado') return;
    var from = parseSheetDate(item.dataInicio);
    var to = parseSheetDate(item.dataFim);
    if (!from || !to) return;
    list.push({
      id: item.id || '',
      email: item.email,
      dataInicio: from,
      dataFim: to,
      tipo: item.tipo || '',
      modalidade: item.modalidade || '',
      horas: item.horas || ''
    });
  });
  return list;
}

function absencesInWindow(absences, start, end, nameMap) {
  var list = [];
  (absences || []).forEach(function(a) {
    if (!rangesIntersect(a.dataInicio, a.dataFim, start, end)) return;
    list.push({
      id: a.id || '',
      email: a.email,
      nome: (nameMap && nameMap[a.email]) || '',
      dataInicio: formatSheetDate(a.dataInicio),
      dataFim: formatSheetDate(a.dataFim),
      tipo: a.tipo || '',
      modalidade: a.modalidade || '',
      horas: a.horas || ''
    });
  });
  list.sort(function(a, b) {
    var da = parseSheetDate(a.dataInicio);
    var db = parseSheetDate(b.dataInicio);
    return (da ? da.getTime() : 0) - (db ? db.getTime() : 0);
  });
  return list;
}

/**
 * Resumo de capacidade na janela da mestre (reusa getCapacity).
 */
function capacityImpactForWindow(start, end) {
  try {
    var parsed = JSON.parse(getCapacity({
      inicio: formatSheetDate(start),
      fim: formatSheetDate(end)
    }));
    if (!parsed || !parsed.success) {
      return { ok: false, message: (parsed && parsed.message) || 'Falha ao calcular impacto.' };
    }
    var base = Number(parsed.descontos && parsed.descontos.base) || 0;
    var total = Number(parsed.total) || 0;
    var reducaoPct = base > 0 ? Math.round((1 - (total / base)) * 1000) / 10 : 0;
    return {
      ok: true,
      inicio: parsed.inicio,
      fim: parsed.fim,
      jornada: parsed.jornada,
      total: parsed.total,
      descontos: parsed.descontos,
      reducaoPct: reducaoPct
    };
  } catch (e) {
    return { ok: false, message: e.toString() };
  }
}

/**
 * Lista releases ativas + overlays (Batman, feriados, ausências, impacto).
 * yearMonth opcional: "YYYY-MM" (filtra detalhes; grade ainda recebe feriados do mês).
 * Fase B: ausenciasNaJanela em todas; impacto só nas que cruzam o mês (custo).
 */
function getReleaseControls(yearMonth) {
  try {
    var ss = getActiveDb();
    if (!ss) return JSON.stringify({ success: false, message: 'Planilha ativa não encontrada.' });

    var loaded = loadControleReleaseRows(ss);
    var turns = loadEscalaTurnsForOverlay(ss);
    var nameMap = loadSquadNameMap(ss);
    var absences = loadActiveAbsenceOverlays(ss);

    var viewYear = new Date().getFullYear();
    var viewMonth = new Date().getMonth();
    if (yearMonth && /^\d{4}-\d{2}$/.test(String(yearMonth))) {
      var parts = String(yearMonth).split('-');
      viewYear = parseInt(parts[0], 10);
      viewMonth = parseInt(parts[1], 10) - 1;
    }

    var holidayMap = loadPriority1HolidayMap([viewYear, viewYear - 1, viewYear + 1]);
    var monthStart = new Date(viewYear, viewMonth, 1);
    var monthEnd = new Date(viewYear, viewMonth + 1, 0);

    var monthHolidays = [];
    Object.keys(holidayMap).forEach(function(key) {
      var d = parseSheetDate(holidayMap[key].data);
      if (!d) return;
      if (d.getFullYear() === viewYear && d.getMonth() === viewMonth) {
        monthHolidays.push(holidayMap[key]);
      }
    });
    monthHolidays.sort(function(a, b) {
      return parseSheetDate(a.data).getTime() - parseSheetDate(b.data).getTime();
    });

    var releases = [];
    var skippedInvalid = 0;
    loaded.rows.forEach(function(item) {
      if (String(item.status).toLowerCase() === 'cancelado') return;
      var start = parseSheetDate(item.dataInicio);
      var end = parseSheetDate(item.dataFim);
      if (!start || !end) {
        skippedInvalid++;
        Logger.log('[ControleReleases] datas inválidas em ' + item.id + ': ' + item.dataInicio + ' / ' + item.dataFim);
        return;
      }

      var touchesMonth = rangesIntersect(start, end, monthStart, monthEnd);
      var entry = {
        id: item.id,
        releaseTribo: item.releaseTribo,
        dataInicio: formatSheetDate(start),
        dataFim: formatSheetDate(end),
        origem: item.origem,
        businessmapCardId: item.businessmapCardId,
        status: item.status,
        observacao: item.observacao,
        atualizadoEm: item.atualizadoEm,
        batmanEmail: item.batmanEmail || '',
        batmanNome: item.batmanNome || '',
        diasUteis: countBusinessDaysInWindow(start, end, holidayMap),
        batmans: resolveReleaseBatmans(item, turns, start, end),
        feriadosNaJanela: holidaysInWindow(start, end, holidayMap),
        ausenciasNaJanela: absencesInWindow(absences, start, end, nameMap),
        touchesMonth: !!touchesMonth
      };

      if (touchesMonth) {
        var impact = capacityImpactForWindow(start, end);
        if (impact.ok) {
          entry.impacto = {
            total: impact.total,
            jornada: impact.jornada,
            descontos: impact.descontos,
            reducaoPct: impact.reducaoPct
          };
        } else {
          entry.impacto = { erro: impact.message || 'Indisponível' };
        }
      }

      releases.push(entry);
    });

    releases.sort(function(a, b) {
      return parseSheetDate(a.dataInicio).getTime() - parseSheetDate(b.dataInicio).getTime();
    });

    return JSON.stringify({
      success: true,
      yearMonth: viewYear + '-' + pad2(viewMonth + 1),
      feriadosMes: monthHolidays,
      turnosEscala: serializeEscalaTurns(turns),
      totalAtivas: releases.length,
      skippedInvalid: skippedInvalid,
      data: releases
    });
  } catch (e) {
    return JSON.stringify({ success: false, message: 'Erro ao listar releases: ' + e.toString() });
  }
}

function validateReleaseWindowPayload(payload) {
  var nome = String(payload && payload.releaseTribo || '').trim();
  if (!nome) return { ok: false, message: 'Informe o nome da release (Release_Tribo_VD).' };
  var start = parseSheetDate(payload.dataInicio);
  var end = parseSheetDate(payload.dataFim);
  if (!start) return { ok: false, message: 'Data de início inválida.' };
  if (!end) return { ok: false, message: 'Data de fim inválida.' };
  if (end.getTime() < start.getTime()) {
    return { ok: false, message: 'Data de fim não pode ser anterior à de início.' };
  }
  return { ok: true, nome: nome, start: start, end: end };
}

function saveReleaseControl(payload) {
  try {
    if (!isUserAuthorized()) {
      return JSON.stringify({ success: false, message: 'Acesso negado: apenas membros da squad podem cadastrar releases.' });
    }
    var check = validateReleaseWindowPayload(payload);
    if (!check.ok) return JSON.stringify({ success: false, message: check.message });

    var ss = getActiveDb();
    if (!ss) return JSON.stringify({ success: false, message: 'Planilha ativa não encontrada.' });
    var colMap = ensureControleReleasesSheet(ss);
    var sheet = colMap.sheet;

    var batmanEmail = '';
    var batmanNome = '';
    var wantsBatman = String(payload && payload.batmanEmail || '').trim() !== '';
    if (wantsBatman) {
      var actor = getCurrentActor();
      if (!actor.isManager) {
        return JSON.stringify({ success: false, message: 'Apenas o Tech Manager pode atribuir Batman.' });
      }
      var batman = resolveBatmanAssignment(ss, payload.batmanEmail);
      if (!batman.ok) return JSON.stringify({ success: false, message: batman.message });
      batmanEmail = batman.email;
      batmanNome = batman.nome;
    }

    var id = nextControleReleaseId(sheet);
    var stamp = nowSheetDateTime();
    var rowValues = [
      id,
      check.nome,
      formatSheetDate(check.start),
      formatSheetDate(check.end),
      'Manual',
      '',
      'Ativo',
      String(payload.observacao || '').trim(),
      stamp
    ];
    var maxCol = Math.max(colMap.batmanEmailCol, colMap.batmanNomeCol, 9);
    while (rowValues.length < maxCol) rowValues.push('');
    rowValues[colMap.batmanEmailCol - 1] = batmanEmail;
    rowValues[colMap.batmanNomeCol - 1] = batmanNome;
    sheet.appendRow(rowValues);

    if (batmanEmail) {
      var mirror = syncBatmanMirrorToEscala(ss, {
        id: id,
        releaseTribo: check.nome,
        dataInicio: formatSheetDate(check.start),
        dataFim: formatSheetDate(check.end),
        batmanEmail: batmanEmail,
        batmanNome: batmanNome
      });
      if (!mirror.ok) {
        return JSON.stringify({ success: false, message: mirror.message || 'Release salva, mas falhou o espelho na escala.' });
      }
    }

    return JSON.stringify({ success: true, message: 'Release cadastrada.', id: id });
  } catch (e) {
    return JSON.stringify({ success: false, message: 'Erro ao salvar: ' + e.toString() });
  }
}

function updateReleaseControl(payload) {
  try {
    if (!isUserAuthorized()) {
      return JSON.stringify({ success: false, message: 'Acesso negado: apenas membros da squad podem editar releases.' });
    }
    if (!payload || !payload.id) {
      return JSON.stringify({ success: false, message: 'ID da release não informado.' });
    }
    var check = validateReleaseWindowPayload(payload);
    if (!check.ok) return JSON.stringify({ success: false, message: check.message });

    var ss = getActiveDb();
    if (!ss) return JSON.stringify({ success: false, message: 'Planilha ativa não encontrada.' });
    var loaded = loadControleReleaseRows(ss);
    var found = null;
    for (var i = 0; i < loaded.rows.length; i++) {
      if (loaded.rows[i].id === String(payload.id).trim()) {
        found = loaded.rows[i];
        break;
      }
    }
    if (!found) return JSON.stringify({ success: false, message: 'Release ' + payload.id + ' não encontrada.' });
    if (String(found.status).toLowerCase() === 'cancelado') {
      return JSON.stringify({ success: false, message: 'Release cancelada não pode ser editada.' });
    }

    var batmanEmail = found.batmanEmail || '';
    var batmanNome = found.batmanNome || '';
    if (payload.batmanEmail !== undefined && payload.batmanEmail !== null) {
      var actor = getCurrentActor();
      var nextEmail = String(payload.batmanEmail || '').trim().toLowerCase();
      if (nextEmail) {
        if (!actor.isManager) {
          return JSON.stringify({ success: false, message: 'Apenas o Tech Manager pode atribuir Batman.' });
        }
        var batman = resolveBatmanAssignment(ss, nextEmail);
        if (!batman.ok) return JSON.stringify({ success: false, message: batman.message });
        batmanEmail = batman.email;
        batmanNome = batman.nome;
      } else if (actor.isManager) {
        batmanEmail = '';
        batmanNome = '';
      }
    }

    var stamp = nowSheetDateTime();
    var colMap = loaded.colMap;
    var maxCol = Math.max(colMap.batmanEmailCol, colMap.batmanNomeCol, 9);
    var rowValues = [
      found.id,
      check.nome,
      formatSheetDate(check.start),
      formatSheetDate(check.end),
      found.origem || 'Manual',
      found.businessmapCardId || '',
      'Ativo',
      String(payload.observacao || '').trim(),
      stamp
    ];
    while (rowValues.length < maxCol) rowValues.push('');
    rowValues[colMap.batmanEmailCol - 1] = batmanEmail;
    rowValues[colMap.batmanNomeCol - 1] = batmanNome;
    loaded.sheet.getRange(found.sheetRow, 1, 1, maxCol).setValues([rowValues]);

    propagateMasterWindowToDeploys(ss, {
      id: found.id,
      releaseTribo: check.nome,
      dataInicio: formatSheetDate(check.start),
      dataFim: formatSheetDate(check.end)
    });

    if (batmanEmail) {
      var mirror = syncBatmanMirrorToEscala(ss, {
        id: found.id,
        releaseTribo: check.nome,
        dataInicio: formatSheetDate(check.start),
        dataFim: formatSheetDate(check.end),
        batmanEmail: batmanEmail,
        batmanNome: batmanNome
      });
      if (!mirror.ok) {
        return JSON.stringify({ success: false, message: mirror.message || 'Release atualizada, mas falhou o espelho na escala.' });
      }
    } else {
      clearBatmanMirrorInEscala(ss, found.id);
    }

    return JSON.stringify({ success: true, message: 'Release ' + found.id + ' atualizada.' });
  } catch (e) {
    return JSON.stringify({ success: false, message: 'Erro ao atualizar: ' + e.toString() });
  }
}

function cancelReleaseControl(id) {
  try {
    if (!isUserAuthorized()) {
      return JSON.stringify({ success: false, message: 'Acesso negado: apenas membros da squad podem cancelar releases.' });
    }
    if (!id) return JSON.stringify({ success: false, message: 'ID da release não informado.' });

    var ss = getActiveDb();
    if (!ss) return JSON.stringify({ success: false, message: 'Planilha ativa não encontrada.' });
    var loaded = loadControleReleaseRows(ss);
    var found = null;
    for (var i = 0; i < loaded.rows.length; i++) {
      if (loaded.rows[i].id === String(id).trim()) {
        found = loaded.rows[i];
        break;
      }
    }
    if (!found) return JSON.stringify({ success: false, message: 'Release ' + id + ' não encontrada.' });

    loaded.sheet.getRange(found.sheetRow, 7).setValue('Cancelado');
    loaded.sheet.getRange(found.sheetRow, 9).setValue(nowSheetDateTime());
    clearBatmanMirrorInEscala(ss, found.id);
    return JSON.stringify({ success: true, message: 'Release ' + id + ' cancelada.' });
  } catch (e) {
    return JSON.stringify({ success: false, message: 'Erro ao cancelar: ' + e.toString() });
  }
}

/**
 * Extrai intervalo DD/MM[/AAAA] a DD/MM[/AAAA] do título do card BM.
 */
function parseReleaseWindowFromTitle(title, fallbackYear) {
  var text = String(title || '');
  var match = text.match(/(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\s*(?:a|até|-|–|—)\s*(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?/i);
  if (!match) return null;
  var y1 = match[3] ? parseInt(match[3], 10) : fallbackYear;
  var y2 = match[6] ? parseInt(match[6], 10) : y1;
  if (y1 < 100) y1 += 2000;
  if (y2 < 100) y2 += 2000;
  var start = new Date(y1, parseInt(match[2], 10) - 1, parseInt(match[1], 10));
  var end = new Date(y2, parseInt(match[5], 10) - 1, parseInt(match[4], 10));
  if (isNaN(start.getTime()) || isNaN(end.getTime())) return null;
  if (end.getTime() < start.getTime()) {
    end = new Date(y1 + 1, parseInt(match[5], 10) - 1, parseInt(match[4], 10));
  }
  return { start: start, end: end };
}

function normalizeReleaseDisplayTitle(title) {
  var raw = String(title || '').trim();
  var cut = raw.replace(/\s*\(.*\)\s*$/, '').trim();
  var m = cut.match(/^(release\s*\d+(?:\s*\.\s*\d+)*)/i);
  if (m) {
    return m[1].replace(/\s+/g, ' ').replace(/\s*\.\s*/g, '.').replace(/^release\s+/i, 'Release ');
  }
  return cut || raw;
}

function listProgramacaoReleaseCards(config) {
  var rules = releaseNoteRules();
  var out = [];
  var seen = {};
  var states = ['active', 'archived'];
  var stateIndex;
  for (stateIndex = 0; stateIndex < states.length; stateIndex++) {
    var page = 1;
    var allPages = 1;
    while (page <= allPages && page <= rules.pageCap) {
      var payload = businessmapGet(config, '/cards', [
        'board_ids=' + rules.releaseBoardId,
        'state=' + states[stateIndex],
        'per_page=1000',
        'page=' + page,
        'fields=' + encodeURIComponent('card_id,title,workflow_id')
      ].join('&'));
      var block = payload.data || {};
      allPages = block.pagination && block.pagination.all_pages ? block.pagination.all_pages : 1;
      businessmapRows(payload).forEach(function(card) {
        if (card.workflow_id && String(card.workflow_id) !== String(rules.releaseWorkflowId)) return;
        var id = String(card.card_id || '');
        if (!id || seen[id]) return;
        seen[id] = true;
        out.push(card);
      });
      page++;
    }
  }
  return out;
}

function buildBusinessmapImportPlan(ss) {
  var config = businessmapConfig();
  var cards = listProgramacaoReleaseCards(config);
  var loaded = loadControleReleaseRows(ss);
  var byKey = {};
  loaded.rows.forEach(function(row) {
    var key = releaseMatchKey(row.releaseTribo);
    if (!key) return;
    if (!byKey[key]) byKey[key] = [];
    byKey[key].push(row);
  });

  var fallbackYear = new Date().getFullYear();
  var toCreate = [];
  var toUpdate = [];
  var ignored = [];

  cards.forEach(function(card) {
    var title = String(card.title || '').trim();
    var key = releaseMatchKey(title);
    if (!key) {
      ignored.push({ title: title, reason: 'Título sem chave Release N.N' });
      return;
    }
    var windowDates = parseReleaseWindowFromTitle(title, fallbackYear);
    if (!windowDates) {
      ignored.push({ title: title, reason: 'Sem intervalo de datas parseável no título' });
      return;
    }
    var displayName = normalizeReleaseDisplayTitle(title);
    var cardId = String(card.card_id);
    var candidates = byKey[key] || [];
    var active = null;
    var i;
    for (i = 0; i < candidates.length; i++) {
      if (String(candidates[i].status).toLowerCase() !== 'cancelado') {
        active = candidates[i];
        break;
      }
    }
    if (!active) {
      toCreate.push({
        releaseTribo: displayName,
        dataInicio: formatSheetDate(windowDates.start),
        dataFim: formatSheetDate(windowDates.end),
        businessmapCardId: cardId,
        titleBm: title
      });
      return;
    }
    var curStart = parseSheetDate(active.dataInicio);
    var curEnd = parseSheetDate(active.dataFim);
    var same =
      curStart && curEnd &&
      curStart.getTime() === windowDates.start.getTime() &&
      curEnd.getTime() === windowDates.end.getTime() &&
      String(active.businessmapCardId || '') === cardId;
    if (same) {
      ignored.push({ title: title, reason: 'Já sincronizada (' + active.id + ')' });
      return;
    }
    toUpdate.push({
      id: active.id,
      releaseTribo: displayName,
      dataInicio: formatSheetDate(windowDates.start),
      dataFim: formatSheetDate(windowDates.end),
      businessmapCardId: cardId,
      titleBm: title,
      dataInicioAnterior: active.dataInicio,
      dataFimAnterior: active.dataFim
    });
  });

  return { toCreate: toCreate, toUpdate: toUpdate, ignored: ignored };
}

function previewImportReleasesFromBusinessmap() {
  try {
    var ss = getActiveDb();
    if (!ss) return JSON.stringify({ success: false, message: 'Planilha ativa não encontrada.' });
    ensureControleReleasesSheet(ss);
    var plan = buildBusinessmapImportPlan(ss);
    return JSON.stringify({
      success: true,
      toCreate: plan.toCreate,
      toUpdate: plan.toUpdate,
      ignored: plan.ignored,
      message: 'Prévia: ' + plan.toCreate.length + ' criar, ' + plan.toUpdate.length + ' atualizar, ' + plan.ignored.length + ' ignorar.'
    });
  } catch (e) {
    Logger.log('[ControleReleases] preview ' + e.toString());
    return JSON.stringify({ success: false, message: e.message || e.toString() });
  }
}

function confirmImportReleasesFromBusinessmap(payload) {
  try {
    if (!isUserAuthorized()) {
      return JSON.stringify({ success: false, message: 'Acesso negado: apenas membros da squad podem importar releases.' });
    }
    var ss = getActiveDb();
    if (!ss) return JSON.stringify({ success: false, message: 'Planilha ativa não encontrada.' });

    var createWanted = {};
    var updateWanted = {};
    var i;
    var createList = payload && payload.createCardIds ? payload.createCardIds : [];
    var updateList = payload && payload.updateIds ? payload.updateIds : [];
    for (i = 0; i < createList.length; i++) {
      var cId = String(createList[i] || '').trim();
      if (cId) createWanted[cId] = true;
    }
    for (i = 0; i < updateList.length; i++) {
      var uId = String(updateList[i] || '').trim();
      if (uId) updateWanted[uId] = true;
    }
    if (!Object.keys(createWanted).length && !Object.keys(updateWanted).length) {
      return JSON.stringify({ success: false, message: 'Nenhuma release selecionada.' });
    }

    // Revalida no servidor e aplica só o que o usuário marcou (e ainda é elegível).
    var plan = buildBusinessmapImportPlan(ss);
    var colMap = ensureControleReleasesSheet(ss);
    var sheet = colMap.sheet;
    var stamp = nowSheetDateTime();
    var created = 0;
    var updated = 0;

    plan.toCreate.forEach(function(item) {
      if (!createWanted[String(item.businessmapCardId || '')]) return;
      var id = nextControleReleaseId(sheet);
      var rowValues = [
        id,
        item.releaseTribo,
        item.dataInicio,
        item.dataFim,
        'Businessmap',
        item.businessmapCardId,
        'Ativo',
        '',
        stamp
      ];
      var maxCol = Math.max(colMap.batmanEmailCol, colMap.batmanNomeCol, 9);
      while (rowValues.length < maxCol) rowValues.push('');
      sheet.appendRow(rowValues);
      created++;
    });

    var loaded = loadControleReleaseRows(ss);
    plan.toUpdate.forEach(function(item) {
      if (!updateWanted[String(item.id || '')]) return;
      var found = null;
      for (var j = 0; j < loaded.rows.length; j++) {
        if (loaded.rows[j].id === item.id) {
          found = loaded.rows[j];
          break;
        }
      }
      if (!found || String(found.status).toLowerCase() === 'cancelado') return;
      var updMax = Math.max(loaded.colMap.batmanEmailCol, loaded.colMap.batmanNomeCol, 9);
      var updRow = [
        found.id,
        item.releaseTribo || found.releaseTribo,
        item.dataInicio,
        item.dataFim,
        'Businessmap',
        item.businessmapCardId,
        'Ativo',
        found.observacao || '',
        stamp
      ];
      while (updRow.length < updMax) updRow.push('');
      updRow[loaded.colMap.batmanEmailCol - 1] = found.batmanEmail || '';
      updRow[loaded.colMap.batmanNomeCol - 1] = found.batmanNome || '';
      loaded.sheet.getRange(found.sheetRow, 1, 1, updMax).setValues([updRow]);
      updated++;
    });

    if (!created && !updated) {
      return JSON.stringify({
        success: false,
        message: 'Nenhuma das selecionadas pôde ser aplicada (já sincronizada ou inválida). Atualize a prévia.'
      });
    }

    return JSON.stringify({
      success: true,
      created: created,
      updated: updated,
      message: 'Importação concluída: ' + created + ' criada(s), ' + updated + ' atualizada(s).'
    });
  } catch (e) {
    Logger.log('[ControleReleases] confirm ' + e.toString());
    return JSON.stringify({ success: false, message: e.message || e.toString() });
  }
}
