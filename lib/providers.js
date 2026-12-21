import nodemailer from 'nodemailer';

/**
 * Crea el proveedor de correo según la configuración.
 * Cada proveedor expone send(mail) y devuelve { provider, messageId, accepted, rejected }.
 *
 * mail = { fromName, to, cc, bcc, replyTo, subject, text, html, attachments }
 */

function need(value, name) {
  if (!value) throw new Error(`Falta la variable de entorno ${name}`);
  return value;
}

function cleanFromName(name) {
  const clean = String(name || '')
    .replace(/[\r\n"<>]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
  return clean || undefined;
}

function formatFrom(name, email) {
  const clean = cleanFromName(name);
  return clean ? `${clean} <${email}>` : email;
}

function providerError(provider, status, data) {
  const detail =
    (data && (data.message || data.error || data.error_description)) ||
    `HTTP ${status}`;
  const err = new Error(`${provider}: ${detail}`);
  err.code = 'EPROVIDER';
  err.provider = provider;
  err.status = status;
  return err;
}

export function parseFrom(value) {
  const raw = String(value || '').trim();
  const match = raw.match(/^\s*(?:"?([^"<]*)"?\s*)?<([^>]+)>\s*$/);
  if (match) {
    return { name: match[1].trim() || undefined, email: match[2].trim() };
  }
  return { email: raw };
}

function stripHtml(html) {
  return String(html || '')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|tr|h[1-6]|li)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/* ------------------------------- SMTP ---------------------------------- */

function smtpProvider(cfg) {
  const user = need(cfg.smtp.user, 'SMTP_USER');
  const pass = need(cfg.smtp.pass, 'SMTP_PASS');

  const transporter = nodemailer.createTransport({
    host: cfg.smtp.host,
    port: cfg.smtp.port,
    secure: cfg.smtp.secure,
    auth: { user, pass },
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 25_000,
  });

  transporter
    .verify()
    .then(() => console.log('[mailer] SMTP verificado correctamente'))
    .catch((err) => {
      const code = err && err.code ? ` (${err.code})` : '';
      console.error(`[mailer] No se pudo verificar SMTP${code}: ${err && err.message}`);
      if (process.env.RENDER) {
        console.error(
          '[mailer] Si el error es ETIMEDOUT en Render, recuerda que el plan Free bloquea los puertos SMTP 25/465/587.'
        );
      }
    });

  const from = cfg.from || user;
  const baseFrom = parseFrom(from);
  const fromAddress = baseFrom.email || user;

  return {
    name: 'smtp',
    from,
    async send(mail) {
      const name = cleanFromName(mail.fromName) || baseFrom.name;
      const sender = name ? { name, address: fromAddress } : fromAddress;

      const info = await transporter.sendMail({
        from: sender,
        to: mail.to,
        cc: mail.cc && mail.cc.length ? mail.cc : undefined,
        bcc: mail.bcc && mail.bcc.length ? mail.bcc : undefined,
        replyTo: mail.replyTo || undefined,
        subject: mail.subject,
        text: mail.text || (mail.html ? stripHtml(mail.html) : undefined),
        html: mail.html || undefined,
        attachments: mail.attachments && mail.attachments.length ? mail.attachments : undefined,
      });

      return {
        provider: 'smtp',
        messageId: info.messageId || null,
        accepted: info.accepted || [],
        rejected: info.rejected || [],
      };
    },
  };
}

/* ------------------------------- Brevo --------------------------------- */

function brevoProvider(cfg) {
  const apiKey = need(cfg.brevo.apiKey, 'BREVO_API_KEY');
  const sender = parseFrom(cfg.from);
  if (!sender.email) throw new Error('Falta MAIL_FROM (remitente verificado en Brevo)');

  return {
    name: 'brevo',
    from: cfg.from,
    async send(mail) {
      const name = cleanFromName(mail.fromName) || sender.name;
      const payload = {
        sender: name ? { email: sender.email, name } : { email: sender.email },
        to: mail.to.map((email) => ({ email })),
        subject: mail.subject,
        htmlContent: mail.html || undefined,
        textContent: mail.text || (mail.html ? stripHtml(mail.html) : undefined),
      };

      if (mail.cc && mail.cc.length) payload.cc = mail.cc.map((email) => ({ email }));
      if (mail.bcc && mail.bcc.length) payload.bcc = mail.bcc.map((email) => ({ email }));
      if (mail.replyTo) payload.replyTo = { email: mail.replyTo };
      if (mail.attachments && mail.attachments.length) {
        payload.attachment = mail.attachments.map((a) => ({
          name: a.filename,
          content: a.content,
        }));
      }

      const res = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: {
          accept: 'application/json',
          'content-type': 'application/json',
          'api-key': apiKey,
        },
        body: JSON.stringify(payload),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw providerError('brevo', res.status, data);

      return {
        provider: 'brevo',
        messageId: data.messageId || null,
        accepted: mail.to,
        rejected: [],
      };
    },
  };
}

/* ------------------------------- Resend -------------------------------- */

function resendProvider(cfg) {
  const apiKey = need(cfg.resend.apiKey, 'RESEND_API_KEY');
  const from = need(cfg.from, 'MAIL_FROM');
  const baseFrom = parseFrom(from);

  return {
    name: 'resend',
    from,
    async send(mail) {
      const payload = {
        from: mail.fromName && baseFrom.email
          ? formatFrom(mail.fromName, baseFrom.email)
          : from,
        to: mail.to,
        subject: mail.subject,
        html: mail.html || undefined,
        text: mail.text || (mail.html ? stripHtml(mail.html) : undefined),
      };

      if (mail.cc && mail.cc.length) payload.cc = mail.cc;
      if (mail.bcc && mail.bcc.length) payload.bcc = mail.bcc;
      if (mail.replyTo) payload.reply_to = mail.replyTo;
      if (mail.attachments && mail.attachments.length) {
        payload.attachments = mail.attachments.map((a) => ({
          filename: a.filename,
          content: a.content,
        }));
      }

      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          accept: 'application/json',
          'content-type': 'application/json',
          authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify(payload),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw providerError('resend', res.status, data);

      return {
        provider: 'resend',
        messageId: data.id || null,
        accepted: mail.to,
        rejected: [],
      };
    },
  };
}

/* --------------------------- Apps Script ------------------------------- */

function appsScriptProvider(cfg) {
  const url = need(cfg.appsScript.url, 'APPS_SCRIPT_URL');
  const secret = need(cfg.appsScript.secret, 'APPS_SCRIPT_SECRET');
  const fromName = parseFrom(cfg.from).name || undefined;

  return {
    name: 'apps-script',
    from: cfg.from,
    async send(mail) {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          secret,
          fromName: cleanFromName(mail.fromName) || fromName,
          to: mail.to,
          cc: mail.cc,
          bcc: mail.bcc,
          replyTo: mail.replyTo,
          subject: mail.subject,
          text: mail.text || (mail.html ? stripHtml(mail.html) : ''),
          html: mail.html,
          attachments: mail.attachments,
        }),
      });

      const raw = await res.text();
      let data;
      try {
        data = JSON.parse(raw);
      } catch {
        throw providerError('apps-script', res.status, { message: raw.slice(0, 200) });
      }

      if (!res.ok || data.ok === false) {
        throw providerError('apps-script', res.status, data);
      }

      return {
        provider: 'apps-script',
        messageId: data.messageId || null,
        accepted: mail.to,
        rejected: [],
        remainingQuota: data.remainingQuota ?? undefined,
      };
    },
  };
}

/* ------------------------------- Console ------------------------------- */

function consoleProvider() {
  return {
    name: 'console',
    from: 'console@localhost',
    async send(mail) {
      const size = Buffer.byteLength(mail.html || mail.text || '', 'utf8');
      console.log(
        '[mail:console]',
        JSON.stringify({
          fromName: mail.fromName || undefined,
          to: mail.to,
          subject: mail.subject,
          bytes: size,
          attachments: (mail.attachments || []).map((a) => a.filename),
        })
      );
      return {
        provider: 'console',
        messageId: `console-${Date.now()}`,
        accepted: mail.to,
        rejected: [],
      };
    },
  };
}

/* ------------------------------ Factory -------------------------------- */

export function createProvider(config) {
  switch (config.provider) {
    case 'smtp':
      return smtpProvider(config);
    case 'brevo':
      return brevoProvider(config);
    case 'resend':
      return resendProvider(config);
    case 'apps-script':
      return appsScriptProvider(config);
    case 'console':
      return consoleProvider();
    default:
      throw new Error(
        `MAIL_PROVIDER desconocido: "${config.provider}". Usa smtp, brevo, resend, apps-script o console.`
      );
  }
}
