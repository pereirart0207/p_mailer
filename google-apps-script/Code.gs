/**
 * Google Apps Script: puente HTTPS -> Gmail para el mailer de Render.
 *
 * Cuenta: punctoapp@gmail.com (la misma que usa Pilar). No usa la contraseña
 * de aplicación de Pilar ni toca su .env: Apps Script se ejecuta con la sesión
 * de Google de esa cuenta.
 *
 * Pasos detallados en DEPLOY.md (misma carpeta).
 *
 * Límites de Gmail: ~100 destinatarios/día en cuentas gratuitas y ~1.500 en
 * Google Workspace. Pilar comparte esta cuenta y su cupo de envío.
 */

const SECRET = 'CAMBIA_ESTE_SECRETO_LARGO_Y_ALEATORIO';
const DEFAULT_FROM_NAME = 'Pilar - PUNCTO';

function doPost(e) {
  try {
    const body = JSON.parse((e && e.postData && e.postData.contents) || '{}');

    if (!body.secret || body.secret !== SECRET) {
      return json({ ok: false, error: 'unauthorized' });
    }

    const to = joinAddresses(body.to);
    if (!to) return json({ ok: false, error: 'missing to' });

    const subject = body.subject || '(sin asunto)';
    const text = body.text || stripHtml(body.html || '');

    const options = {
      htmlBody: body.html || undefined,
      name: body.fromName || DEFAULT_FROM_NAME,
      replyTo: body.replyTo || undefined,
      cc: joinAddresses(body.cc) || undefined,
      bcc: joinAddresses(body.bcc) || undefined,
      attachments: (body.attachments || [])
        .filter(function (a) {
          return a && a.content;
        })
        .map(function (a) {
          return Utilities.newBlob(
            Utilities.base64Decode(a.content),
            a.contentType || 'application/octet-stream',
            a.filename || 'adjunto'
          );
        }),
    };

    GmailApp.sendEmail(to, subject, text, options);

    return json({
      ok: true,
      messageId: 'apps-script-' + Date.now(),
      remainingQuota: remainingQuota(),
    });
  } catch (err) {
    return json({ ok: false, error: String((err && err.message) || err) });
  }
}

/**
 * GET para comprobar la implementación desde el navegador:
 *   URL/exec?secret=TU_SECRETO
 * -> {"ok":true,"authorized":true,"remainingQuota":...}
 */
function doGet(e) {
  const secret = (e && e.parameter && e.parameter.secret) || '';
  return json({
    ok: true,
    service: 'pilar-mailer-apps-script',
    authorized: Boolean(secret) && secret === SECRET,
    remainingQuota: remainingQuota(),
  });
}

function remainingQuota() {
  try {
    return GmailApp.getRemainingDailyQuota();
  } catch (err) {
    return null;
  }
}

function joinAddresses(value) {
  if (Array.isArray(value)) return value.join(',');
  return value || '';
}

function json(object) {
  return ContentService.createTextOutput(JSON.stringify(object)).setMimeType(
    ContentService.MimeType.JSON
  );
}

function stripHtml(html) {
  return String(html)
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}
