const ESCAPES = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

export function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => ESCAPES[ch]);
}

function formatMoney(amount, currency) {
  const code = /^[A-Z]{3}$/.test(String(currency || '')) ? currency : 'EUR';
  try {
    return new Intl.NumberFormat('es-ES', {
      style: 'currency',
      currency: code,
      minimumFractionDigits: 2,
    }).format(Number(amount) || 0);
  } catch {
    return `${(Number(amount) || 0).toFixed(2)} ${code}`;
  }
}

/* ------------------------------- Contacto ------------------------------- */

export function renderContactEmail({ name, email, phone, company, subject, message }) {
  const rows = [
    ['Nombre', name],
    ['Correo', email],
    ['Teléfono', phone],
    ['Empresa', company],
  ].filter(([, value]) => value);

  const html = `<!doctype html>
<html lang="es">
  <body style="margin:0;padding:24px;background:#f3f4f6;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
    <div style="max-width:600px;margin:0 auto;background:#ffffff;border-radius:12px;overflow:hidden;border:1px solid #e5e7eb;">
      <div style="background:#111827;color:#ffffff;padding:22px 28px;">
        <div style="font-size:12px;letter-spacing:2px;text-transform:uppercase;color:#9ca3af;">Nuevo mensaje</div>
        <div style="font-size:20px;font-weight:600;margin-top:6px;">${esc(subject || 'Formulario de contacto')}</div>
      </div>
      <div style="padding:28px;">
        <table role="presentation" style="width:100%;border-collapse:collapse;margin-bottom:20px;">
          ${rows
            .map(
              ([label, value]) => `
          <tr>
            <td style="padding:8px 0;width:110px;color:#6b7280;font-size:13px;">${esc(label)}</td>
            <td style="padding:8px 0;color:#111827;font-size:14px;">${esc(value)}</td>
          </tr>`
            )
            .join('')}
        </table>
        <div style="border-top:1px solid #e5e7eb;padding-top:20px;">
          <div style="color:#6b7280;font-size:13px;margin-bottom:8px;">Mensaje</div>
          <div style="white-space:pre-wrap;color:#111827;font-size:14px;line-height:1.6;background:#f9fafb;border:1px solid #e5e7eb;border-radius:8px;padding:16px;">${esc(message)}</div>
        </div>
      </div>
      <div style="padding:16px 28px;background:#f9fafb;color:#9ca3af;font-size:12px;">
        Enviado desde el formulario web. Responde a este correo para contactar con ${esc(name)}.
      </div>
    </div>
  </body>
</html>`;

  const text = [
    subject || 'Formulario de contacto',
    '',
    ...rows.map(([label, value]) => `${label}: ${value}`),
    '',
    'Mensaje:',
    message,
  ].join('\n');

  return { html, text };
}

/* -------------------------------- Factura ------------------------------- */

export function renderInvoiceEmail(invoice) {
  const money = (value) => formatMoney(value, invoice.currency);
  const itemRows = invoice.items
    .map(
      (item) => `
      <tr>
        <td style="padding:11px 14px;border-bottom:1px solid #eef0f3;font-size:14px;color:#111827;">${esc(item.name)}</td>
        <td style="padding:11px 14px;border-bottom:1px solid #eef0f3;font-size:14px;color:#4b5563;text-align:center;">${esc(item.units)}</td>
        <td style="padding:11px 14px;border-bottom:1px solid #eef0f3;font-size:14px;color:#4b5563;text-align:right;">${money(item.price)}</td>
        <td style="padding:11px 14px;border-bottom:1px solid #eef0f3;font-size:14px;color:#111827;text-align:right;font-weight:600;">${money(item.total)}</td>
      </tr>`
    )
    .join('');

  const totals = [
    ['Subtotal', invoice.subtotal, false],
    invoice.shipping ? ['Envío', invoice.shipping, false] : null,
    invoice.tax ? ['Impuestos', invoice.tax, false] : null,
    ['Total', invoice.total, true],
  ]
    .filter(Boolean)
    .map(
      ([label, value, strong]) => `
      <tr>
        <td style="padding:6px 0;color:${strong ? '#111827' : '#6b7280'};font-size:${strong ? '15px' : '13px'};font-weight:${strong ? '700' : '400'};">${esc(label)}</td>
        <td style="padding:6px 0;text-align:right;color:#111827;font-size:${strong ? '16px' : '13px'};font-weight:${strong ? '700' : '400'};">${money(value)}</td>
      </tr>`
    )
    .join('');

  const clientLines = [
    invoice.client.name,
    invoice.client.address,
    invoice.client.phone,
    invoice.client.cif ? `CIF/NIF: ${invoice.client.cif}` : '',
    invoice.client.email,
  ].filter(Boolean);

  const sellerLines = [
    invoice.seller.name,
    invoice.seller.address,
    invoice.seller.phone,
    invoice.seller.cif ? `CIF/NIF: ${invoice.seller.cif}` : '',
    invoice.seller.email,
  ].filter(Boolean);

  const html = `<!doctype html>
<html lang="es">
  <body style="margin:0;padding:24px;background:#f3f4f6;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
    <div style="max-width:660px;margin:0 auto;background:#ffffff;border-radius:12px;overflow:hidden;border:1px solid #e5e7eb;">
      <div style="background:#111827;color:#ffffff;padding:26px 30px;">
        <table role="presentation" style="width:100%;border-collapse:collapse;">
          <tr>
            <td style="vertical-align:top;">
              <div style="font-size:18px;font-weight:700;">${esc(invoice.seller.name || 'PUNCTO')}</div>
              <div style="font-size:12px;color:#9ca3af;margin-top:4px;">${esc(invoice.seller.email || '')}</div>
            </td>
            <td style="vertical-align:top;text-align:right;">
              <div style="font-size:12px;letter-spacing:2px;text-transform:uppercase;color:#9ca3af;">${esc(invoice.type)}</div>
              <div style="font-size:15px;font-weight:600;margin-top:4px;">${esc(invoice.orderId || '—')}</div>
              <div style="font-size:12px;color:#9ca3af;margin-top:4px;">${esc(invoice.date)}</div>
            </td>
          </tr>
        </table>
      </div>

      <div style="padding:28px 30px;">
        <div style="margin-bottom:24px;">
          <div style="font-size:11px;letter-spacing:1.5px;text-transform:uppercase;color:#9ca3af;margin-bottom:6px;">Facturado a</div>
          <div style="font-size:14px;color:#111827;line-height:1.6;">
            ${clientLines.map((line) => `<div>${esc(line)}</div>`).join('')}
          </div>
        </div>

        <table role="presentation" style="width:100%;border-collapse:collapse;border:1px solid #eef0f3;border-radius:8px;overflow:hidden;">
          <thead>
            <tr style="background:#f9fafb;">
              <th style="padding:10px 14px;text-align:left;font-size:11px;letter-spacing:1px;text-transform:uppercase;color:#6b7280;font-weight:600;">Descripción</th>
              <th style="padding:10px 14px;text-align:center;font-size:11px;letter-spacing:1px;text-transform:uppercase;color:#6b7280;font-weight:600;">Cant.</th>
              <th style="padding:10px 14px;text-align:right;font-size:11px;letter-spacing:1px;text-transform:uppercase;color:#6b7280;font-weight:600;">Precio</th>
              <th style="padding:10px 14px;text-align:right;font-size:11px;letter-spacing:1px;text-transform:uppercase;color:#6b7280;font-weight:600;">Total</th>
            </tr>
          </thead>
          <tbody>${itemRows}</tbody>
        </table>

        <table role="presentation" style="width:100%;border-collapse:collapse;margin-top:18px;">
          <tr>
            <td style="width:55%;"></td>
            <td style="width:45%;">
              <table role="presentation" style="width:100%;border-collapse:collapse;">${totals}</table>
            </td>
          </tr>
        </table>

        ${
          invoice.notes
            ? `<div style="margin-top:24px;padding:14px 16px;background:#f9fafb;border-radius:8px;color:#4b5563;font-size:13px;line-height:1.6;white-space:pre-wrap;">${esc(invoice.notes)}</div>`
            : ''
        }
      </div>

      <div style="padding:18px 30px;background:#f9fafb;border-top:1px solid #e5e7eb;color:#9ca3af;font-size:12px;line-height:1.6;">
        ${sellerLines.map((line) => `<span>${esc(line)}</span>`).join(' · ')}
      </div>
    </div>
  </body>
</html>`;

  const text = [
    `${invoice.seller.name || 'PUNCTO'} — ${invoice.type} ${invoice.orderId || ''}`.trim(),
    invoice.date,
    '',
    `Cliente: ${invoice.client.name || ''}`,
    invoice.client.email,
    '',
    ...invoice.items.map(
      (item) => `${item.name} x${item.units} — ${money(item.price)} = ${money(item.total)}`
    ),
    '',
    `Subtotal: ${money(invoice.subtotal)}`,
    invoice.shipping ? `Envío: ${money(invoice.shipping)}` : '',
    invoice.tax ? `Impuestos: ${money(invoice.tax)}` : '',
    `TOTAL: ${money(invoice.total)}`,
    '',
    invoice.notes || '',
  ]
    .filter((line) => line !== '')
    .join('\n');

  return { html, text };
}
