const PROJECT_ID = 'emprestimo-2026';
const SENDER_NAME = 'ESTEAMULAB';
const WEBSITE_URL = 'https://emprestimo-2026.web.app/';
const MAX_EMAILS_PER_REQUEST = 50;
const CLAIM_TIMEOUT_MS = 15 * 60 * 1000;

function doPost(event) {
  try {
    const request = JSON.parse(event.postData.contents || '{}');
    const identity = verifyFirebaseIdentity(request.idToken);
    const profile = getFirestoreDocument(`users/${identity.uid}`, request.idToken);
    if (!profile || !['user', 'admin'].includes(profile.role)) {
      throw new Error('Perfil ESTEAMULAB não encontrado ou sem papel válido.');
    }

    if (request.action === 'notify-user') {
      return jsonOutput(sendMessagesForProfile(identity.uid, profile, request.idToken));
    }
    if (request.action === 'send-pending-campaign') {
      if (profile.role !== 'admin') {
        throw new Error('Somente administradores podem iniciar a campanha.');
      }
      return jsonOutput(sendPendingCampaign(request.idToken));
    }
    throw new Error('Ação de e-mail inválida.');
  } catch (error) {
    console.error(`Falha no mailer do Apps Script: ${error.message}`);
    return jsonOutput({success: false, error: error.message});
  }
}

function sendMessagesForProfile(userId, profile, idToken) {
  ensureUpdateNotification(userId, idToken);
  const updateSent = sendOneTimeEmail(
    userId,
    profile,
    idToken,
    'platformUpdateEmailDeliveries',
    buildUpdateEmail(profile),
  );
  const profileReminderSent = profile.role === 'user' &&
    !isProfileComplete(profile) &&
    sendOneTimeEmail(
      userId,
      profile,
      idToken,
      'profileCompletionEmailDeliveries',
      buildProfileReminderEmail(profile),
    );
  return {success: true, updateSent, profileReminderSent: Boolean(profileReminderSent)};
}

function sendPendingCampaign(adminIdToken) {
  const users = listFirestoreDocuments('users', adminIdToken)
    .map(document => ({
      id: document.id,
      profile: document.data,
    }))
    .filter(entry =>
      ['user', 'admin'].includes(entry.profile.role) &&
      isValidEmail(entry.profile.email),
    );

  const sentUpdates = listFirestoreDocuments(
    'platformUpdateEmailDeliveries',
    adminIdToken,
  );
  const sentProfileReminders = listFirestoreDocuments(
    'profileCompletionEmailDeliveries',
    adminIdToken,
  );
  const updateMarkers = sentMarkerIds(sentUpdates);
  const profileMarkers = sentMarkerIds(sentProfileReminders);
  let sentCount = 0;
  let failedCount = 0;
  let processedCount = 0;

  for (const entry of users) {
    if (sentCount >= MAX_EMAILS_PER_REQUEST) break;
    if (MailApp.getRemainingDailyQuota() < 1) break;
    processedCount += 1;
    ensureUpdateNotification(entry.id, adminIdToken);

    try {
      if (!updateMarkers.has(entry.id) && sentCount < MAX_EMAILS_PER_REQUEST) {
        if (sendOneTimeEmail(
          entry.id,
          entry.profile,
          adminIdToken,
          'platformUpdateEmailDeliveries',
          buildUpdateEmail(entry.profile),
          updateMarkers,
        )) sentCount += 1;
      }

      if (
        entry.profile.role === 'user' &&
        !isProfileComplete(entry.profile) &&
        !profileMarkers.has(entry.id) &&
        sentCount < MAX_EMAILS_PER_REQUEST &&
        MailApp.getRemainingDailyQuota() > 0
      ) {
        if (sendOneTimeEmail(
          entry.id,
          entry.profile,
          adminIdToken,
          'profileCompletionEmailDeliveries',
          buildProfileReminderEmail(entry.profile),
          profileMarkers,
        )) sentCount += 1;
      }
    } catch (error) {
      failedCount += 1;
      console.error(`Falha ao enviar mensagem para o perfil ${entry.id}: ${error.message}`);
    }
  }

  const result = {
    success: true,
    sentCount,
    failedCount,
    processedCount,
    remainingQuota: MailApp.getRemainingDailyQuota(),
    limitPerRequest: MAX_EMAILS_PER_REQUEST,
    moreAccountsMayRemain: sentCount >= MAX_EMAILS_PER_REQUEST ||
      processedCount < users.length,
  };
  console.log(JSON.stringify(result));
  return result;
}

function sendOneTimeEmail(userId, profile, idToken, markerCollection, email, sentMarkers) {
  const recipient = String(profile.email || '').trim();
  if (!isValidEmail(recipient)) return false;

  if (sentMarkers?.has(userId)) return false;
  if (!sentMarkers) {
    const oldMarker = getFirestoreDocument(
      `${markerCollection}/${userId}`,
      idToken,
    );
    if (oldMarker && oldMarker.status === 'sent') return false;
  }

  const properties = PropertiesService.getScriptProperties();
  const key = `mailer:${markerCollection}:${userId}`;
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) throw new Error('Mailer ocupado; tente novamente.');

  let previous;
  try {
    previous = parseProperty(properties.getProperty(key));
    if (previous?.status === 'sent') return false;
    if (
      previous?.status === 'sending' &&
      Date.now() - previous.startedAt < CLAIM_TIMEOUT_MS
    ) return false;
    properties.setProperty(key, JSON.stringify({
      status: 'sending',
      startedAt: Date.now(),
    }));
  } finally {
    lock.releaseLock();
  }

  try {
    if (MailApp.getRemainingDailyQuota() < 1) {
      throw new Error('A cota diária de envio do Google foi atingida.');
    }
    MailApp.sendEmail(recipient, email.subject, email.body, {
      name: SENDER_NAME,
    });
    properties.setProperty(key, JSON.stringify({
      status: 'sent',
      sentAt: new Date().toISOString(),
    }));
    return true;
  } catch (error) {
    properties.setProperty(key, JSON.stringify({
      status: 'failed',
      failedAt: new Date().toISOString(),
    }));
    throw error;
  }
}

function ensureUpdateNotification(userId, idToken) {
  const notificationId = `${userId}_platform-update-2026-12`;
  const url = `${firestoreDocumentsUrl()}/userNotifications` +
    `?documentId=${encodeURIComponent(notificationId)}`;
  const payload = {
    fields: {
      userId: {stringValue: userId},
      type: {stringValue: 'announcement'},
      title: {stringValue: 'Novidades no ESTEAMULAB'},
      message: {stringValue: updateNotificationText()},
      read: {booleanValue: false},
      createdAt: {timestampValue: new Date().toISOString()},
    },
  };
  try {
    const response = UrlFetchApp.fetch(url, {
      method: 'post',
      contentType: 'application/json',
      payload: JSON.stringify(payload),
      headers: {Authorization: `Bearer ${idToken}`},
      muteHttpExceptions: true,
    });
    const status = response.getResponseCode();
    if (status !== 200 && status !== 201 && status !== 409) {
      console.error(`Não foi possível criar a notificação no site (HTTP ${status}).`);
    }
  } catch (error) {
    console.error(`Falha ao criar a notificação no site: ${error.message}`);
  }
}

function verifyFirebaseIdentity(idToken) {
  if (typeof idToken !== 'string' || idToken.split('.').length !== 3) {
    throw new Error('Sessão Firebase inválida; entre novamente.');
  }
  const payload = JSON.parse(
    Utilities.newBlob(Utilities.base64DecodeWebSafe(idToken.split('.')[1]))
      .getDataAsString(),
  );
  if (
    payload.aud !== PROJECT_ID ||
    payload.iss !== `https://securetoken.google.com/${PROJECT_ID}` ||
    !payload.sub ||
    payload.exp * 1000 <= Date.now()
  ) {
    throw new Error('Sessão Firebase expirada ou pertencente a outro projeto.');
  }
  return {uid: payload.sub};
}

function getFirestoreDocument(path, idToken) {
  const url = `${firestoreDocumentsUrl()}/${encodePath(path)}`;
  const response = UrlFetchApp.fetch(url, {
    headers: {Authorization: `Bearer ${idToken}`},
    muteHttpExceptions: true,
  });
  const status = response.getResponseCode();
  if (status === 404) return null;
  if (status !== 200) {
    throw new Error(`Leitura do Firestore negada ou indisponível (HTTP ${status}).`);
  }
  return decodeFirestoreDocument(JSON.parse(response.getContentText())).data;
}

function listFirestoreDocuments(collection, idToken) {
  const documents = [];
  let pageToken = '';
  do {
    const query = `pageSize=300${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ''}`;
    const url = `${firestoreDocumentsUrl()}/${encodeURIComponent(collection)}?${query}`;
    const response = UrlFetchApp.fetch(url, {
      headers: {Authorization: `Bearer ${idToken}`},
      muteHttpExceptions: true,
    });
    if (response.getResponseCode() !== 200) {
      throw new Error(`Não foi possível listar ${collection} no Firestore (HTTP ${response.getResponseCode()}).`);
    }
    const page = JSON.parse(response.getContentText());
    for (const document of page.documents || []) {
      documents.push(decodeFirestoreDocument(document));
    }
    pageToken = page.nextPageToken || '';
  } while (pageToken);
  return documents;
}

function decodeFirestoreDocument(document) {
  const fields = document.fields || {};
  const data = {};
  for (const [key, value] of Object.entries(fields)) {
    data[key] = decodeFirestoreValue(value);
  }
  return {
    id: document.name.split('/').pop(),
    data,
  };
}

function decodeFirestoreValue(value) {
  if ('stringValue' in value) return value.stringValue;
  if ('booleanValue' in value) return value.booleanValue;
  if ('integerValue' in value) return Number(value.integerValue);
  if ('doubleValue' in value) return Number(value.doubleValue);
  if ('timestampValue' in value) return value.timestampValue;
  if ('mapValue' in value) {
    const result = {};
    for (const [key, entry] of Object.entries(value.mapValue.fields || {})) {
      result[key] = decodeFirestoreValue(entry);
    }
    return result;
  }
  if ('arrayValue' in value) {
    return (value.arrayValue.values || []).map(decodeFirestoreValue);
  }
  return null;
}

function sentMarkerIds(documents) {
  return new Set(documents
    .filter(document => document.data.status === 'sent')
    .map(document => document.id));
}

function parseProperty(value) {
  if (!value) return null;
  try {
    return JSON.parse(value);
  } catch (error) {
    console.error(`Estado de envio inválido: ${error.message}`);
    return null;
  }
}

function isProfileComplete(profile) {
  const name = String(profile.name || '').trim();
  const phone = String(profile.phone || '').replace(/\D/g, '');
  return name.split(/\s+/).filter(Boolean).length >= 2 &&
    phone.length >= 10 &&
    phone.length <= 15;
}

function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email || '').trim());
}

function buildUpdateEmail(profile) {
  const name = String(profile.name || '').trim() || 'tudo bem';
  return {
    subject: 'Novidades no ESTEAMULAB',
    body: [
      `Olá, ${name}!`,
      '',
      'O ESTEAMULAB recebeu novidades para facilitar seu acesso e o uso dos serviços:',
      '',
      '• Meu perfil: atualize nome e celular e adicione uma foto.',
      '• Login Google: agora solicita nome completo e número de celular; a foto Google aparece automaticamente.',
      '• Agendamento: oficinas têm duração mínima de 2 horas; a apresentação do espaço pode durar de 1 a 2 horas.',
      '• Oficinas: cada solicitação aceita até 40 participantes.',
      '• Tela de acesso: navegue pelas frases com as setas; elas também continuam passando automaticamente.',
      '',
      `Acesse o ESTEAMULAB: ${WEBSITE_URL}`,
      'Entre na sua conta para conferir as novidades.',
      '',
      'Atenciosamente,',
      'Equipe ESTEAMULAB',
    ].join('\n'),
  };
}

function buildProfileReminderEmail(profile) {
  const name = String(profile.name || '').trim() || 'tudo bem';
  return {
    subject: 'Complete seu cadastro no ESTEAMULAB',
    body: [
      `Olá, ${name}!`,
      '',
      'Para manter seu cadastro atualizado, informe seu nome completo e número de celular.',
      'Acesse o ESTEAMULAB e escolha “Meu perfil” no menu para completar esses dados.',
      '',
      `Acessar o ESTEAMULAB: ${WEBSITE_URL}`,
      '',
      'Atenciosamente,',
      'Equipe ESTEAMULAB',
    ].join('\n'),
  };
}

function updateNotificationText() {
  return [
    'Atualizamos o perfil, o login com Google e o agendamento de oficinas.',
    'Agora é possível adicionar foto ao perfil; o login Google usa sua foto automaticamente.',
    'Oficinas têm duração mínima de 2 horas, a apresentação do espaço dura de 1 a 2 horas e cada pedido aceita até 40 pessoas.',
    'As frases da tela de acesso agora podem ser navegadas pelas setas.',
  ].join(' ');
}

function firestoreDocumentsUrl() {
  return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(PROJECT_ID)}` +
    '/databases/(default)/documents';
}

function encodePath(path) {
  return path.split('/').map(encodeURIComponent).join('/');
}

function jsonOutput(value) {
  return ContentService.createTextOutput(JSON.stringify(value))
    .setMimeType(ContentService.MimeType.JSON);
}
