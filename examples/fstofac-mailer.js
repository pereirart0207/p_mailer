// Reemplazo directo de fstofac/src/emailjs/emailjs.js usando el mailer de Render.
//
// 1. Copia este archivo a fstofac/src/mailer/mailer.js
// 2. En fstofac/src/modules/documents.js cambia el import:
//      - import { sendInvoiceByEmail } from '../emailjs/emailjs.js';
//      + import { sendInvoiceByEmail } from '../mailer/mailer.js';
// 3. Ajusta MAILER_URL y MAILER_API_KEY.
//
// ⚠️ Esta app es 100 % navegador: la clave quedará visible para quien inspeccione
// el bundle. Configura ALLOWED_ORIGINS en Render, usa una clave distinta a la
// de servidor y rótala si la ves comprometida. Para producción, mueve el envío
// a una Cloud Function que guarde la clave en el servidor.

const MAILER_URL = 'https://TU-SERVICIO.onrender.com';
const MAILER_API_KEY = 'TU_MAIL_API_KEY';

/**
 * Envía la factura a través de /api/invoice.
 * Acepta el mismo objeto que ya usa fstofac (clientEmail, items, cost, ...).
 */
export async function sendInvoiceByEmail(invoiceData) {
  if (!invoiceData?.clientEmail || !invoiceData?.items?.length) {
    throw new Error('Faltan datos esenciales: cliente o productos.');
  }

  const res = await fetch(`${MAILER_URL}/api/invoice`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-API-Key': MAILER_API_KEY,
    },
    body: JSON.stringify(invoiceData),
  });

  const text = await res.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    data = { ok: false, error: text };
  }

  if (!res.ok || data.ok === false) {
    throw new Error(data.error || `HTTP ${res.status}`);
  }

  console.log('✅ Correo enviado:', data.messageId);
  return data;
}
