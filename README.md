# p_mailer

Servicio HTTP de envío de correo pensado para desplegarse gratis en Render. Expone una API con autenticación, límites de uso, plantilla de factura y formulario de contacto.

```
p_mailer/
├── server.js                  API Express
├── lib/providers.js           SMTP, Brevo, Resend, Apps Script, consola
├── lib/templates.js           Plantillas de factura y contacto
├── public/index.html          Consola de prueba
├── google-apps-script/
│   ├── Code.gs                Puente Gmail por HTTPS (gratis)
│   └── DEPLOY.md              Despliegue paso a paso en punctoapp@gmail.com
├── examples/fstofac-mailer.js Cliente para fstofac
├── render.yaml                Blueprint de Render
└── .env.example
```

---

## ⚠️ Lee esto antes de desplegar: Render Free bloquea SMTP

Desde el **26 de septiembre de 2025**, los servicios web **Free** de Render no pueden abrir conexiones salientes a los puertos **25, 465 ni 587**. La contraseña de aplicación de Gmail solo funciona por SMTP, así que **en Render gratis no se puede enviar por Gmail SMTP**: la conexión termina en `ETIMEDOUT` aunque la clave sea correcta.

Fuente: [Render Changelog](https://render.com/changelog/free-web-services-will-no-longer-allow-outbound-traffic-to-smtp-ports) · [Render Docs](https://render.com/docs/free#other-limitations)

| Opción | Coste | ¿Usa tu clave de Gmail? | ¿Funciona en Render Free? | Límite orientativo |
| --- | --- | --- | --- | --- |
| **Brevo (HTTPS)** | Gratis | No, usa una API key de Brevo | ✅ Sí | 300 correos/día |
| **Google Apps Script (HTTPS)** | Gratis | No, usa tu propia cuenta de Gmail | ✅ Sí | ~100/día (Gmail normal) |
| **Gmail SMTP** | Render pago (~7 $/mes) | ✅ Sí | ❌ No | ~500/día |
| **Resend (HTTPS)** | Gratis | No, usa una API key | ✅ Sí | 100/día (requiere dominio verificado) |

El blueprint incluido viene configurado para **Apps Script con la cuenta de Pilar (`punctoapp@gmail.com`)**, que es la vía gratis con Gmail. Si prefieres Brevo, Resend o SMTP, cambia `MAIL_PROVIDER` y añade sus variables (secciones siguientes).

---

## 1. Desplegar en Render (Blueprint)

1. El código ya está en el repositorio `pereirart0207/p_mailer` (rama `main`), con `render.yaml` en la raíz. Si haces cambios: `git add . && git commit -m "..." && git push`.
2. En [dashboard.render.com](https://dashboard.render.com) pulsa **New + → Blueprint**.
3. Conecta el repositorio `pereirart0207/p_mailer` y selecciona la rama `main`. Deja **Blueprint Path** vacío (`render.yaml` está en la raíz).
4. Render detecta `render.yaml` (ya apunta a `MAIL_PROVIDER=apps-script` y remitente `Pilar - PUNCTO <punctoapp@gmail.com>`). Pulsa **Deploy Blueprint**.
5. Rellena las variables marcadas con `sync: false`:
   - `APPS_SCRIPT_URL` y `APPS_SCRIPT_SECRET` (ver [google-apps-script/DEPLOY.md](google-apps-script/DEPLOY.md))
   - `CONTACT_TO` (bandeja del formulario web, admite varias separadas por coma)
6. Espera el deploy y abre `https://TU-SERVICIO.onrender.com/health`.
7. Entra a `https://TU-SERVICIO.onrender.com/` para probar un envío desde el navegador. La clave `MAIL_API_KEY` la genera Render: cópiala desde **Environment**.

### Alternativa manual

**New + → Web Service** → repositorio → configuración:

| Campo | Valor |
| --- | --- |
| Root Directory | *(vacío, el repo es solo este proyecto)* |
| Runtime | Node |
| Build Command | `npm install` |
| Start Command | `npm start` |
| Instance Type | Free |
| Health Check Path | `/health` |

Luego añade las variables de entorno de la tabla siguiente.

> **Plan Free:** el servicio se duerme tras 15 minutos sin tráfico. La primera petición puede tardar 30–60 s en despertar. Tiene 512 MB de RAM y 750 h/mes.

---

## 2. Elegir proveedor

### Opción A · Brevo (recomendada para Render gratis)

1. Crea una cuenta gratis en [brevo.com](https://www.brevo.com).
2. Verifica tu remitente en **Senders, Domains & IPs → Senders → Add a sender** (te llega un código por correo; no hace falta dominio propio).
3. Crea una clave en **SMTP & API → API Keys → Create a new API key**.
4. En Render → **Environment**, ajusta:

```env
MAIL_PROVIDER=brevo
BREVO_API_KEY=xkeysib-...
MAIL_FROM="PUNCTO <tu-correo-verificado@gmail.com>"
```

> Formato de `MAIL_FROM`: entrecomilla **todo** el valor si lo escribes en un `.env` local (`MAIL_FROM="PUNCTO <correo>"`). En el panel de Render escríbelo sin comillas: `PUNCTO <correo>`. No pongas comillas solo alrededor del nombre dentro del `.env`, porque el lector de `.env` de Node corta el valor.

5. Guarda: Render redepliega solo. El plan gratis permite **300 correos/día**.

### Opción B · Gmail SMTP (solo local o Render pago)

1. Activa la verificación en 2 pasos en tu cuenta de Google.
2. Entra a [myaccount.google.com/apppasswords](https://myaccount.google.com/apppasswords).
3. Crea una contraseña de aplicación (por ejemplo `Render Mailer`) y copia los **16 caracteres sin espacios**.
4. En Render → **Environment**:

```env
MAIL_PROVIDER=smtp
SMTP_HOST=smtp.gmail.com
SMTP_PORT=465
SMTP_SECURE=true
SMTP_USER=tu-correo@gmail.com
SMTP_PASS=abcdefghijklmnop
MAIL_FROM="PUNCTO <tu-correo@gmail.com>"
```

5. **Sube el servicio a un plan de pago** (Starter, ~7 $/mes). En Free seguirá dando `ETIMEDOUT` por el bloqueo de puertos.

> Nunca escribas la contraseña de aplicación en el código ni en Git. Solo en las variables de entorno de Render (o en tu `.env` local, que está ignorado).

### Opción C · Google Apps Script con la cuenta de Pilar (gratis, sin contraseña de aplicación)

Render llama por HTTPS a un script de Google que envía con `GmailApp` usando la cuenta **`punctoapp@gmail.com`**, la misma de Pilar. No usa la contraseña de aplicación de Pilar ni hay que tocar su `.env` o su `MODO`: Pilar sigue enviando en local como hasta ahora.

Guía completa paso a paso: **[google-apps-script/DEPLOY.md](google-apps-script/DEPLOY.md)**.

Resumen:

1. Con la sesión de `punctoapp@gmail.com`, abre [script.new](https://script.new) y pega `google-apps-script/Code.gs`.
2. Cambia `SECRET` por una cadena larga y aleatoria.
3. **Implementar → Nueva implementación → Aplicación web**:
   - Ejecutar como: **Yo (`punctoapp@gmail.com`)**
   - Quién tiene acceso: **Cualquier persona**
4. Copia la URL `/exec` y compruébala en el navegador con `?secret=TU_SECRETO` (debe devolver `authorized: true`).
5. En Render → **Environment**:

```env
MAIL_PROVIDER=apps-script
APPS_SCRIPT_URL=https://script.google.com/macros/s/.../exec
APPS_SCRIPT_SECRET=la-misma-cadena-del-script
MAIL_FROM=Pilar - PUNCTO <punctoapp@gmail.com>
CONTACT_TO=antonio@punctoapp.com,yerlin@punctoapp.com
```

> Límite: ~100 destinatarios/día en cuentas gratuitas y ~1.500 en Workspace. El mailer comparte cuenta y cupo con Pilar; por eso el blueprint limita los envíos a 80/día y conviene no subirlo sin revisar el uso de Pilar. Los correos del mailer aparecen en **Enviados** de `punctoapp@gmail.com`. El secreto evita que terceros usen el script, pero la URL es pública: no la compartas. Si quieres que las facturas salgan como `PUNCTO`, cambia solo el nombre en `MAIL_FROM`; la dirección seguirá siendo `punctoapp@gmail.com`.

### Opción D · Resend

Requiere verificar un dominio propio para enviar a terceros. Con el remitente de pruebas `onboarding@resend.dev` solo puedes enviarte a ti mismo.

```env
MAIL_PROVIDER=resend
RESEND_API_KEY=re_...
MAIL_FROM="PUNCTO <no-reply@tudominio.com>"
```

### Modo local sin enviar nada

```env
MAIL_PROVIDER=console
```

Los correos se imprimen en la consola del servidor. Perfecto para probar la API.

---

## 3. Variables de entorno

| Variable | Por defecto | Descripción |
| --- | --- | --- |
| `MAIL_PROVIDER` | `smtp` | `smtp`, `brevo`, `resend`, `apps-script` o `console` |
| `MAIL_FROM` | — | Remitente visible, formato `Nombre <correo>` (ver nota de comillas arriba) |
| `MAIL_REPLY_TO` | — | Reply-To global opcional |
| `SMTP_HOST` | `smtp.gmail.com` | Servidor SMTP |
| `SMTP_PORT` | `465` | Puerto SMTP |
| `SMTP_SECURE` | `true` | TLS implícito (465). Para 587 usa `false` |
| `SMTP_USER` | — | Cuenta SMTP completa |
| `SMTP_PASS` | — | Contraseña de aplicación (sin espacios) |
| `BREVO_API_KEY` | — | API key de Brevo |
| `RESEND_API_KEY` | — | API key de Resend |
| `APPS_SCRIPT_URL` | — | URL `/exec` del script |
| `APPS_SCRIPT_SECRET` | — | Secreto compartido con el script |
| `MAIL_API_KEY` | — | Clave para `/api/send` y `/api/invoice` |
| `CONTACT_TO` | — | Bandeja que recibe `/api/contact` |
| `ALLOWED_ORIGINS` | — (bloquea todo) | Orígenes CORS permitidos, separados por coma. Sin `*`: si está vacío se rechazan todas las peticiones a la API. El blueprint deja solo `https://libreriaibrm.web.app`. |
| `FIREBASE_PROJECT_ID` | `library-e411e` | Proyecto de Firestore del que se leen los destinatarios autorizados (`config/notifications.ownerEmails`) |
| `NOTIFY_FALLBACK` | `glezalej2@gmail.com` | Destinatario(s) permitido(s) si todavía no hay `ownerEmails` en Firestore |
| `ALLOWED_RECIPIENTS` | — | Destinatarios adicionales permitidos, separados por coma (opcional) |
| `SEND_RATE_LIMIT` | `60` | Peticiones/minuto a `/api/send` y `/api/invoice` |
| `CONTACT_RATE_LIMIT` | `10` | Peticiones/10 min a `/api/contact` |
| `DAILY_SEND_LIMIT` | `0` | Correos/día (0 = sin límite). Útil para no pasarte del plan gratis |
| `PORT` | `3000` | Render lo inyecta automáticamente |

---

## 4. API

Todas las respuestas son JSON. Los endpoints privados aceptan la clave en `X-API-Key` o `Authorization: Bearer`.

### `GET /health`

Estado público del servicio: proveedor, si hay credenciales, cuota usada y avisos.

### `POST /api/send` · requiere clave

```bash
curl -X POST https://TU-SERVICIO.onrender.com/api/send \
  -H "Content-Type: application/json" \
  -H "X-API-Key: TU_MAIL_API_KEY" \
  -d '{
    "to": "cliente@correo.com",
    "subject": "Prueba desde Render",
    "text": "Hola, esto es una prueba."
  }'
```

Acepta `to`, `cc`, `bcc` (texto separado por comas o arreglo), `subject`, `text`, `html`, `replyTo`, `fromName` y `attachments` (`[{ "filename": "f.pdf", "content": "<base64>" }]`, máx. 5 archivos / 10 MB).

`fromName` (opcional, máx. 80 caracteres, sin `<>` ni comillas) cambia solo el **nombre visible** del remitente en ese envío; la dirección sigue siendo la de `MAIL_FROM` (`punctoapp@gmail.com`). Si se omite, se usa el nombre de `MAIL_FROM`. Ejemplo: `"fromName": "Librería I.B.R Miami"`.

PowerShell:

```powershell
Invoke-RestMethod -Method Post `
  -Uri "https://TU-SERVICIO.onrender.com/api/send" `
  -Headers @{ "X-API-Key" = "TU_MAIL_API_KEY" } `
  -ContentType "application/json" `
  -Body (@{ to = "cliente@correo.com"; subject = "Prueba"; text = "Hola" } | ConvertTo-Json)
```

### `POST /api/contact` · público

Formulario de contacto. Envía a `CONTACT_TO` con `Reply-To` del visitante. Tiene honeypot, validación y límite por IP.

```bash
curl -X POST https://TU-SERVICIO.onrender.com/api/contact \
  -H "Content-Type: application/json" \
  -d '{
    "nombre": "Ana",
    "correo": "ana@correo.com",
    "mensaje": "Quiero información sobre PUNCTO."
  }'
```

Acepta `nombre/name`, `correo/email`, `telefono/phone`, `empresa/company`, `asunto/subject` y `mensaje/message`.

### `POST /api/invoice` · requiere clave

Genera y envía una factura HTML. Acepta el mismo objeto que ya usa fstofac:

```bash
curl -X POST https://TU-SERVICIO.onrender.com/api/invoice \
  -H "Content-Type: application/json" \
  -H "X-API-Key: TU_MAIL_API_KEY" \
  -d '{
    "orderId": "F-2026-001",
    "type": "Factura",
    "clientName": "Cliente SL",
    "clientEmail": "cliente@correo.com",
    "clientAddress": "Calle Mayor 1, Madrid",
    "clientCIF": "B12345678",
    "sellerName": "PUNCTO",
    "sellerEmail": "hola@puncto.es",
    "currency": "EUR",
    "items": [
      { "description": "Instalación", "quantity": 1, "unitPrice": 150 },
      { "description": "Soporte", "quantity": 2, "unitPrice": 40 }
    ],
    "cost": { "subtotal": 230, "shipping": 0, "tax": 48.3, "total": 278.3 }
  }'
```

También acepta el formato `snake_case` (`client_email`, `orders`, `grand_total`, …). Si no envías totales, se calculan a partir de las líneas.

---

## 5. Integrar con fstofac

Copia `examples/fstofac-mailer.js` a `fstofac/src/mailer/mailer.js`, ajusta `MAILER_URL` y `MAILER_API_KEY`, y cambia el import en `fstofac/src/modules/documents.js`:

```diff
- import { sendInvoiceByEmail } from '../emailjs/emailjs.js';
+ import { sendInvoiceByEmail } from '../mailer/mailer.js';
```

La función mantiene la misma firma, así que el resto del código no cambia.

> fstofac es una app de navegador: la clave quedará visible en el bundle. Configura `ALLOWED_ORIGINS` con tu dominio, usa una clave exclusiva para el frontend y rótala si la ves comprometida. Para producción seria, mueve el envío a una Cloud Function.

---

## 6. Probar en local

```powershell
cd C:\Users\TONY\source\p_mailer
Copy-Item .env.example .env
npm install
npm run dev
```

Edita `.env` con `MAIL_PROVIDER=console` y abre `http://localhost:3000`.

También puedes verificar el código sin arrancar el servidor:

```powershell
node --check server.js
node --check lib/providers.js
node --check lib/templates.js
```

---

## 7. Seguridad y límites

- La contraseña de aplicación y las API keys viven **solo** en variables de entorno. `.env` está en `.gitignore`.
- `MAIL_API_KEY` protege `/api/send` y `/api/invoice`. Si se deja vacía, quedan abiertos: úsalo solo en pruebas.
- `CONTACT_TO` debe estar configurado para habilitar el formulario público; si no, responde `503`.
- `ALLOWED_ORIGINS` se aplica de forma estricta: la petición debe traer `Origin` permitido, y si trae `Referer` o cabeceras `Sec-Fetch-*` también deben ser de la app. Se rechaza con `403` cualquier petición sin `Origin` (como `curl`), con otro origen o con `Origin` falso no permitido.
- Además, `/api/send` y `/api/invoice` solo pueden enviar como destinatario principal (`to`) a los autorizados: los `ownerEmails` configurados en el panel de la Librería (Firestore `config/notifications`) más `ALLOWED_RECIPIENTS`. Cualquier otro `to` responde `403`. En `/api/send` el campo `cc` sí se permite para enviar la copia de la reserva al cliente. Si la API key queda expuesta, el uso queda limitado por el filtro de origen, el límite por IP y el cupo diario.
- `DAILY_SEND_LIMIT` evita pasarte del cupo gratuito del proveedor (por ejemplo 100 o 300).
- El contador de cuota y los límites de tasa son en memoria: se reinician al reiniciar el servicio.
- No se guardan correos ni datos personales; solo se registran metadatos mínimos.

---

## 8. Solución de problemas

| Síntoma | Causa probable | Solución |
| --- | --- | --- |
| `ETIMEDOUT` / `Connection timeout` en Render | Render Free bloquea 25/465/587 | Cambia a `MAIL_PROVIDER=brevo` o `apps-script`, o sube a plan pago |
| `EAUTH` / `535 Username and Password not accepted` | Contraseña de aplicación incorrecta o con espacios | Genera una nueva y pégala sin espacios; verifica que la cuenta tenga 2FA |
| `401 Clave de API inválida` | `MAIL_API_KEY` distinta | Copia la clave exacta desde Render → Environment |
| `503 El proveedor no está configurado` | Faltan credenciales | Revisa `/health`; completa las variables del proveedor |
| `429` | Límite de tasa o cuota diaria | Espera o sube `DAILY_SEND_LIMIT` / `SEND_RATE_LIMIT` |
| Brevo `401` | API key inválida | Crea otra en Brevo → SMTP & API |
| Brevo `400 sender not valid` | Remitente sin verificar | Verifica el correo en Brevo → Senders |
| Apps Script `unauthorized` | `APPS_SCRIPT_SECRET` no coincide | Copia el mismo `SECRET` del script |
| Apps Script devuelve HTML de login | Acceso de la implementación mal configurado | Vuelve a implementar con acceso **Cualquier persona** |
| Primera petición lenta | Servicio Free dormido | Es normal: 30–60 s de arranque |
| Los correos llegan a spam | Remitente sin reputación | Verifica dominio/SPF/DKIM o usa Brevo con dominio propio |
