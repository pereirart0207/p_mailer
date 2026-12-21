import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import cors from 'cors';
import express from 'express';
import { createProvider } from './lib/providers.js';
import { renderContactEmail, renderInvoiceEmail } from './lib/templates.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const STARTED_AT = Date.now();

/* --------------------------------- Config -------------------------------- */

const int = (value, fallback) => {
  const parsed = Number.parseInt(value ?? '', 10);
  return Number.isFinite(parsed) ? parsed : fallback;
};

const flag = (value, fallback = false) => {
  if (value == null || value === '') return fallback;
  return /^(1|true|yes|on|si|sí)$/i.test(String(value).trim());
};

const splitList = (value) =>
  String(value ?? '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);

const config = {
  port: int(process.env.PORT, 3000),
  provider: String(process.env.MAIL_PROVIDER || 'smtp').trim().toLowerCase(),
  from: (process.env.MAIL_FROM || '').trim(),
  replyTo: (process.env.MAIL_REPLY_TO || '').trim(),
  apiKey: (process.env.MAIL_API_KEY || '').trim(),
  contactTo: (process.env.CONTACT_TO || '').trim(),
  origins: splitList(process.env.ALLOWED_ORIGINS),
  firebaseProjectId: (process.env.FIREBASE_PROJECT_ID || 'library-e411e').trim(),
  allowedRecipients: splitList(process.env.ALLOWED_RECIPIENTS),
  notifyFallback: splitList(process.env.NOTIFY_FALLBACK || 'glezalej2@gmail.com'),
  contactLimit: int(process.env.CONTACT_RATE_LIMIT, 10),
  sendLimit: int(process.env.SEND_RATE_LIMIT, 60),
  dailyLimit: int(process.env.DAILY_SEND_LIMIT, 0),
  smtp: {
    host: process.env.SMTP_HOST || 'smtp.gmail.com',
    port: int(process.env.SMTP_PORT, 465),
    secure: flag(process.env.SMTP_SECURE, int(process.env.SMTP_PORT, 465) === 465),
    user: (process.env.SMTP_USER || '').trim(),
    pass: String(process.env.SMTP_PASS || '').replace(/\s+/g, ''),
  },
  brevo: {
    apiKey: (process.env.BREVO_API_KEY || '').trim(),
  },
  resend: {
    apiKey: (process.env.RESEND_API_KEY || '').trim(),
  },
  appsScript: {
    url: (process.env.APPS_SCRIPT_URL || '').trim(),
    secret: (process.env.APPS_SCRIPT_SECRET || '').trim(),
  },
};

// Fail closed: si no hay orígenes configurados, no se acepta ninguno.
// El comodín "*" se ignora a propósito para no abrir el servicio a cualquiera.
const allowedOrigins = new Set(
  config.origins.filter((origin) => origin && origin !== '*')
);

/* --------------------------------- Mailer -------------------------------- */

let mailer = null;
let mailerError = null;

try {
  mailer = createProvider(config);
} catch (err) {
  mailerError = err.message;
  console.error(`[mailer] Proveedor no disponible: ${err.message}`);
}

function ensureMailer() {
  if (!mailer) {
    throw new HttpError(503, mailerError || 'El proveedor de correo no está configurado.');
  }
  return mailer;
}

/* -------------------------------- Helpers -------------------------------- */

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const badRequest = (message) => new HttpError(400, message);

const EMAIL_RE = /^[^\s@<>(),;:"]+@[^\s@<>(),;:"]+\.[^\s@<>(),;:"]{2,}$/;

function headerValue(value, maxLength = 300) {
  return String(value ?? '')
    .replace(/[\r\n]+/g, ' ')
    .trim()
    .slice(0, maxLength);
}

function sanitizeFromName(value) {
  return (
    headerValue(value, 80)
      .replace(/[<>"]/g, '')
      .replace(/\s+/g, ' ')
      .trim() || undefined
  );
}

function bareAddress(value) {
  const match = String(value).match(/<([^>]+)>/);
  return (match ? match[1] : String(value)).trim();
}

function parseAddresses(input) {
  const raw = Array.isArray(input) ? input : String(input ?? '').split(/[,;]/);
  const seen = new Set();
  const result = [];

  for (const item of raw) {
    const address = bareAddress(item);
    if (!address) continue;
    const key = address.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(address);
  }

  return result;
}

function assertAddresses(addresses, field) {
  if (addresses.length > 20) throw badRequest(`Demasiados destinatarios en "${field}" (máximo 20).`);
  for (const address of addresses) {
    if (!EMAIL_RE.test(address)) throw badRequest(`Dirección inválida en "${field}": ${address}`);
  }
}

function parseAttachments(input) {
  if (input == null) return [];
  if (!Array.isArray(input)) throw badRequest('"attachments" debe ser un arreglo.');
  if (input.length > 5) throw badRequest('Máximo 5 adjuntos por correo.');

  let totalBytes = 0;
  const attachments = input.map((item, index) => {
    const filename = headerValue(item?.filename, 180) || `adjunto-${index + 1}`;
    let content = String(item?.content ?? '').replace(/^data:[^;]+;base64,/, '');
    if (!content) throw badRequest(`El adjunto "${filename}" no tiene contenido.`);

    const bytes = Buffer.byteLength(content, 'base64');
    if (bytes > 5 * 1024 * 1024) {
      throw badRequest(`El adjunto "${filename}" supera los 5 MB.`);
    }
    totalBytes += bytes;

    return {
      filename,
      content,
      contentType: headerValue(item?.contentType, 120) || undefined,
    };
  });

  if (totalBytes > 10 * 1024 * 1024) throw badRequest('Los adjuntos superan los 10 MB en total.');
  return attachments;
}

function buildMessage(body) {
  const to = parseAddresses(body.to);
  const cc = parseAddresses(body.cc);
  const bcc = parseAddresses(body.bcc);

  if (!to.length) throw badRequest('Falta el destinatario ("to").');
  assertAddresses(to, 'to');
  assertAddresses(cc, 'cc');
  assertAddresses(bcc, 'bcc');

  const subject = headerValue(body.subject, 200);
  if (!subject) throw badRequest('Falta el asunto ("subject").');

  const text = typeof body.text === 'string' ? body.text : '';
  const html = typeof body.html === 'string' ? body.html : '';
  if (!text.trim() && !html.trim()) throw badRequest('Falta el contenido ("text" o "html").');
  if (text.length > 200_000 || html.length > 400_000) {
    throw badRequest('El contenido del correo es demasiado grande.');
  }

  const replyTo = headerValue(body.replyTo || config.replyTo, 320);
  if (replyTo && !EMAIL_RE.test(bareAddress(replyTo))) {
    throw badRequest('El "replyTo" no es una dirección válida.');
  }

  return {
    fromName: sanitizeFromName(body.fromName ?? body.from_name),
    to,
    cc,
    bcc,
    subject,
    text: text || undefined,
    html: html || undefined,
    replyTo: replyTo ? bareAddress(replyTo) : undefined,
    attachments: parseAttachments(body.attachments),
  };
}

function toNumber(value, fallback = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function normalizeInvoice(input) {
  const src = input ?? {};
  const rawItems = Array.isArray(src.orders) ? src.orders : Array.isArray(src.items) ? src.items : [];

  const items = rawItems.map((item) => {
    const units = toNumber(item?.units ?? item?.quantity);
    const price = toNumber(item?.price ?? item?.unitPrice);
    return {
      name: headerValue(item?.name || item?.description || 'Artículo', 200),
      units,
      price,
      total: units * price,
    };
  });

  if (!items.length) throw badRequest('La factura no tiene líneas ("orders" o "items").');

  const clientEmail = bareAddress(src.client_email || src.clientEmail || src.email || src.to || '');
  if (!EMAIL_RE.test(clientEmail)) throw badRequest('El correo del cliente no es válido.');

  const cost = src.cost ?? {};
  const computedSubtotal = items.reduce((sum, item) => sum + item.total, 0);
  const subtotal = toNumber(src.subtotal ?? cost.subtotal, computedSubtotal);
  const shipping = toNumber(src.shipping ?? cost.shipping, 0);
  const tax = toNumber(src.tax ?? cost.tax, 0);
  const total = toNumber(src.grand_total ?? src.total ?? cost.total, subtotal + shipping + tax);

  const type = headerValue(src.type, 60) || 'Factura';
  const orderId = headerValue(src.order_id || src.orderId, 60);

  const sellerName = headerValue(src.seller_name || src.sellerName, 160);
  const sellerEmail = bareAddress(src.seller_email || src.sellerEmail || '');
  const subject =
    headerValue(src.subject, 200) ||
    `${type}${orderId ? ` ${orderId}` : ''} — ${sellerName || 'PUNCTO'}`;

  return {
    fromName: sanitizeFromName(src.fromName ?? src.from_name),
    type,
    orderId,
    date: headerValue(src.invoice_date || src.invoiceDate, 60) || new Date().toLocaleDateString('es-ES'),
    subject,
    currency: headerValue(src.currency, 3).toUpperCase() || 'EUR',
    client: {
      name: headerValue(src.to_name || src.clientName, 160),
      email: clientEmail,
      address: headerValue(src.client_address || src.clientAddress, 300),
      phone: headerValue(src.client_phone || src.clientPhone, 60),
      cif: headerValue(src.client_cif || src.clientCIF, 40),
    },
    seller: {
      name: sellerName,
      email: EMAIL_RE.test(sellerEmail) ? sellerEmail : '',
      address: headerValue(src.seller_address || src.sellerAddress, 300),
      phone: headerValue(src.seller_phone || src.sellerPhone, 60),
      cif: headerValue(src.seller_cif || src.sellerCIF, 40),
    },
    items,
    subtotal,
    shipping,
    tax,
    total,
    notes: String(src.notes || '').slice(0, 2000),
  };
}

/* ------------------------------- Rate limit ------------------------------ */

function rateLimit(name, max, windowMs) {
  const buckets = new Map();

  const cleanup = setInterval(() => {
    const now = Date.now();
    for (const [key, bucket] of buckets) {
      if (now >= bucket.resetAt) buckets.delete(key);
    }
  }, 60_000);
  cleanup.unref();

  return function limiter(req, res, next) {
    const now = Date.now();
    const key = `${name}:${req.ip}`;
    let bucket = buckets.get(key);

    if (!bucket || now >= bucket.resetAt) {
      bucket = { count: 0, resetAt: now + windowMs };
      buckets.set(key, bucket);
    }

    bucket.count += 1;

    if (bucket.count > max) {
      const retryAfter = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
      res.set('Retry-After', String(retryAfter));
      return res.status(429).json({
        ok: false,
        error: 'Demasiadas solicitudes. Inténtalo de nuevo más tarde.',
      });
    }

    next();
  };
}

/* -------------------------------- Quota ---------------------------------- */

const quota = {
  day: new Date().toISOString().slice(0, 10),
  used: 0,
};

function consumeQuota() {
  const today = new Date().toISOString().slice(0, 10);
  if (quota.day !== today) {
    quota.day = today;
    quota.used = 0;
  }

  if (config.dailyLimit > 0 && quota.used >= config.dailyLimit) {
    throw new HttpError(429, `Límite diario de ${config.dailyLimit} correos alcanzado.`);
  }

  quota.used += 1;
}

async function sendWithQuota(message) {
  const provider = ensureMailer();
  consumeQuota();
  try {
    return await provider.send(message);
  } catch (err) {
    quota.used = Math.max(0, quota.used - 1);
    throw err;
  }
}

/* --------------------------------- Auth ---------------------------------- */

function safeEqual(a, b) {
  const bufferA = Buffer.from(String(a));
  const bufferB = Buffer.from(String(b));
  return bufferA.length === bufferB.length && crypto.timingSafeEqual(bufferA, bufferB);
}

/* --------------------------- Allowed recipients -------------------------- */

const recipientCache = {
  list: null,
  at: 0,
  ttlMs: 30_000,
};

async function readOwnerEmailsFromFirestore() {
  const projectId = config.firebaseProjectId;
  if (!projectId) return [];

  const url =
    `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}` +
    '/databases/(default)/documents/config/notifications';

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4000);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return [];

    const data = await res.json();
    const values = data?.fields?.ownerEmails?.arrayValue?.values;
    if (!Array.isArray(values)) return [];

    return values
      .map((item) => String(item?.stringValue || '').trim())
      .filter((email) => EMAIL_RE.test(email));
  } catch (err) {
    console.warn('[mailer] No se pudo leer config/notifications:', err?.message || err);
    return [];
  } finally {
    clearTimeout(timer);
  }
}

async function getAllowedRecipients() {
  const now = Date.now();
  if (recipientCache.list && now - recipientCache.at < recipientCache.ttlMs) {
    return recipientCache.list;
  }

  const fromFirestore = await readOwnerEmailsFromFirestore();
  const base = fromFirestore.length ? fromFirestore : config.notifyFallback;
  const list = Array.from(
    new Set([...base, ...config.allowedRecipients].map((email) => email.toLowerCase()))
  );

  recipientCache.list = list;
  recipientCache.at = now;
  return list;
}

async function assertAllowedRecipients(addresses) {
  if (!addresses.length) return;
  const allowed = new Set(await getAllowedRecipients());
  const blocked = addresses.filter(
    (address) => !allowed.has(String(address).trim().toLowerCase())
  );
  if (blocked.length) {
    throw new HttpError(403, `Destinatario no permitido: ${blocked.join(', ')}`);
  }
}

function requireApiKey(req, res, next) {
  if (!config.apiKey) return next();

  const authorization = req.get('authorization') || '';
  const bearer = authorization.replace(/^Bearer\s+/i, '').trim();
  const token = req.get('x-api-key') || bearer;

  if (!safeEqual(token, config.apiKey)) {
    return res.status(401).json({ ok: false, error: 'Clave de API inválida o ausente.' });
  }

  next();
}

/* -------------------------------- Express -------------------------------- */

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);

app.use(
  cors({
    origin(origin, callback) {
      if (origin && allowedOrigins.has(origin)) return callback(null, true);
      return callback(null, false);
    },
    methods: ['GET', 'POST', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-API-Key'],
    maxAge: 86_400,
  })
);

app.use(express.json({ limit: '12mb' }));

function enforceOrigin(req, res, next) {
  const forbidden = () => res.status(403).json({ ok: false, error: 'Origen no permitido.' });

  // Las llamadas legítimas salen del navegador de la app y siempre mandan
  // Origin. Sin Origin (curl, scripts, servidores) no se acepta nada.
  const origin = (req.get('origin') || '').trim();
  if (!origin || !allowedOrigins.has(origin)) return forbidden();

  // Si viene Referer, también tiene que pertenecer a un origen permitido.
  const referer = (req.get('referer') || '').trim();
  if (referer) {
    let refererOrigin = '';
    try {
      refererOrigin = new URL(referer).origin;
    } catch {
      refererOrigin = '';
    }
    if (!allowedOrigins.has(refererOrigin)) return forbidden();
  }

  // Cabeceras Fetch Metadata que ponen los navegadores: si están presentes,
  // exigimos que sea un fetch/XHR de la app (no una navegación ni no-cors).
  const site = (req.get('sec-fetch-site') || '').toLowerCase();
  if (site === 'none') return forbidden();
  const mode = (req.get('sec-fetch-mode') || '').toLowerCase();
  if (mode && mode !== 'cors' && mode !== 'same-origin') return forbidden();

  return next();
}

const route = (handler) => (req, res, next) =>
  Promise.resolve(handler(req, res, next)).catch(next);

/* --------------------------------- Health -------------------------------- */

app.get('/health', (req, res) => {
  const warning =
    config.provider === 'smtp' && process.env.RENDER
      ? 'Render Free bloquea los puertos SMTP 25/465/587. Usa MAIL_PROVIDER=brevo, resend o apps-script, o sube el servicio a un plan de pago.'
      : undefined;

  res.json({
    ok: Boolean(mailer),
    service: 'p_mailer',
    provider: config.provider,
    from: config.from || null,
    authRequired: Boolean(config.apiKey),
    contactEnabled: Boolean(config.contactTo),
    quota: {
      dailyLimit: config.dailyLimit || null,
      usedToday: quota.used,
    },
    uptimeSeconds: Math.round((Date.now() - STARTED_AT) / 1000),
    error: mailerError || undefined,
    warning,
  });
});

/* ---------------------------------- Send --------------------------------- */

app.post(
  '/api/send',
  enforceOrigin,
  rateLimit('send', config.sendLimit, 60_000),
  requireApiKey,
  route(async (req, res) => {
    const message = buildMessage(req.body ?? {});
    // El destinatario principal debe ser uno de los autorizados (el
    // propietario configurado en el panel). El CC se permite para enviar la
    // copia de la reserva al cliente.
    await assertAllowedRecipients(message.to);
    const result = await sendWithQuota(message);
    res.json({ ok: true, ...result });
  })
);

/* --------------------------------- Contact ------------------------------- */

app.post(
  '/api/contact',
  enforceOrigin,
  rateLimit('contact', config.contactLimit, 10 * 60_000),
  route(async (req, res) => {
    const body = req.body ?? {};

    // Honeypot: los bots rellenan este campo.
    if (body._gotcha || body.website) return res.json({ ok: true });

    if (!config.contactTo) {
      throw new HttpError(503, 'CONTACT_TO no está configurado en el servidor.');
    }

    const name = headerValue(body.name || body.nombre, 160) || 'Sin nombre';
    const email = bareAddress(body.email || body.correo || '');
    const phone = headerValue(body.phone || body.telefono, 60);
    const company = headerValue(body.company || body.empresa, 160);
    const subject = headerValue(body.subject || body.asunto, 160);
    const message = String(body.message || body.mensaje || '').trim();

    if (!EMAIL_RE.test(email)) throw badRequest('El correo de contacto no es válido.');
    if (message.length < 5) throw badRequest('El mensaje es demasiado corto.');
    if (message.length > 5000) throw badRequest('El mensaje es demasiado largo.');

    const recipients = parseAddresses(config.contactTo);
    assertAddresses(recipients, 'CONTACT_TO');

    const rendered = renderContactEmail({ name, email, phone, company, subject, message });

    const result = await sendWithQuota({
      to: recipients,
      replyTo: email,
      subject: `[Web] ${subject || 'Nuevo mensaje de contacto'} — ${name}`,
      html: rendered.html,
      text: rendered.text,
    });

    res.json({ ok: true, ...result });
  })
);

/* --------------------------------- Invoice ------------------------------- */

app.post(
  '/api/invoice',
  enforceOrigin,
  rateLimit('invoice', config.sendLimit, 60_000),
  requireApiKey,
  route(async (req, res) => {
    const invoice = normalizeInvoice(req.body ?? {});
    await assertAllowedRecipients([invoice.client.email]);
    const rendered = renderInvoiceEmail(invoice);

    const result = await sendWithQuota({
      fromName: invoice.fromName,
      to: [invoice.client.email],
      replyTo: invoice.seller.email || config.replyTo || undefined,
      subject: invoice.subject,
      html: rendered.html,
      text: rendered.text,
    });

    res.json({ ok: true, ...result });
  })
);

/* -------------------------------- Estáticos ------------------------------ */

app.use(express.static(path.join(__dirname, 'public'), { maxAge: 0 }));

app.use('/api', (req, res) => {
  res.status(404).json({ ok: false, error: 'Endpoint no encontrado.' });
});

/* ------------------------------ Error handler ---------------------------- */

// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  if (err instanceof HttpError) {
    return res.status(err.status).json({ ok: false, error: err.message });
  }

  if (err?.type === 'entity.too.large') {
    return res.status(413).json({ ok: false, error: 'El cuerpo de la petición es demasiado grande.' });
  }

  if (err instanceof SyntaxError && 'body' in err) {
    return res.status(400).json({ ok: false, error: 'JSON inválido.' });
  }

  const code = err?.code || '';

  if (code === 'EAUTH') {
    return res.status(502).json({
      ok: false,
      error: 'El proveedor rechazó las credenciales. Revisa SMTP_USER y la contraseña de aplicación.',
    });
  }

  if (['ETIMEDOUT', 'ESOCKET', 'ECONNECTION', 'ECONNREFUSED', 'EDNS'].includes(code)) {
    const hint = process.env.RENDER
      ? ' Si usas Render Free, los puertos SMTP están bloqueados: cambia a MAIL_PROVIDER=brevo, resend o apps-script.'
      : '';
    return res.status(504).json({
      ok: false,
      error: `No se pudo conectar con el servidor de correo (${code}).${hint}`,
    });
  }

  if (code === 'EPROVIDER') {
    return res.status(502).json({
      ok: false,
      error: `El proveedor de correo devolvió un error: ${err.message}`,
    });
  }

  console.error('[error]', code || err?.name || 'Error', err?.message || err);
  return res.status(500).json({ ok: false, error: 'Error interno del servidor.' });
});

/* --------------------------------- Start --------------------------------- */

const server = app.listen(config.port, '0.0.0.0', () => {
  const ready = mailer ? 'listo' : 'NO configurado';
  console.log(
    `[mailer] escuchando en :${config.port} · proveedor=${config.provider} (${ready}) · auth=${config.apiKey ? 'sí' : 'NO'} · contacto=${config.contactTo ? 'sí' : 'no'}`
  );

  if (!config.apiKey) {
    console.warn('[mailer] MAIL_API_KEY está vacía: /api/send y /api/invoice están abiertos.');
  }
  if (config.provider === 'smtp' && process.env.RENDER) {
    console.warn(
      '[mailer] Render Free bloquea los puertos SMTP 25/465/587. Si los envíos dan ETIMEDOUT, cambia de proveedor o sube el plan.'
    );
  }
});

function shutdown(signal) {
  console.log(`[mailer] ${signal} recibido, cerrando...`);
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 5000).unref();
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
