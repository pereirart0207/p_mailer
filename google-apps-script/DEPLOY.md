# Desplegar el Apps Script de Pilar en Google

Este puente hace que Render (plan gratis) pueda enviar correo con Gmail por HTTPS, ya que Render Free bloquea los puertos SMTP.

- **Cuenta de Google:** `punctoapp@gmail.com` (la misma de Pilar).
- **No usa** la contraseña de aplicación de Pilar ni hay que tocar su `.env`.
- **No cambies** `MODO` ni nada de `pilar-puncto/`: Pilar sigue enviando en local como hasta ahora.

## Antes de empezar: comparte cuenta con Pilar

El mailer enviará desde la misma cuenta que Pilar. Ten en cuenta:

- Los correos enviados con Apps Script **salen de `punctoapp@gmail.com`** y quedan en **Enviados**. Pilar lee esa carpeta (`gmail_tool.py enviados`) para comparar borradores con lo enviado; si ves ruido en sus revisiones, tenlo en cuenta.
- Apps Script en Gmail gratuito permite **~100 destinatarios/día**. El blueprint deja `DAILY_SEND_LIMIT=80` como margen. Ese cupo es aparte del de prospección, pero la cuenta es la misma y los límites de Gmail se comparten.
- Remitente visible por defecto: **`Pilar - PUNCTO`**. Si prefieres que las facturas salgan como `PUNCTO`, cambia `MAIL_FROM` en Render (la dirección seguirá siendo `punctoapp@gmail.com`).
- `CC_SIEMPRE` de Pilar **no** se aplica a los envíos del mailer. Para el formulario web, pon en `CONTACT_TO` la bandeja que quieras (puede ser `antonio@punctoapp.com,yerlin@punctoapp.com`).

## 1. Crear el script

1. Inicia sesión en Google con **`punctoapp@gmail.com`** (si tienes varias cuentas abiertas, usa una ventana privada).
2. Abre <https://script.new>.
3. Ponle nombre al proyecto: `Pilar Mailer Render`.
4. Borra el contenido de `Código.gs` y pega el archivo [`Code.gs`](./Code.gs) de esta carpeta.

## 2. Poner un secreto

En la primera línea del script cambia:

```js
const SECRET = 'CAMBIA_ESTE_SECRETO_LARGO_Y_ALEATORIO';
```

Por una cadena larga y aleatoria. Puedes generarla en PowerShell:

```powershell
-join ((48..57) + (65..90) + (97..122) | Get-Random -Count 40 | ForEach-Object { [char]$_ })
```

Guárdala: la necesitarás en Render como `APPS_SCRIPT_SECRET`. No la compartas.

## 3. Implementar como aplicación web

1. **Implementar → Nueva implementación**.
2. Tipo: **Aplicación web**.
3. Configuración:
   - **Ejecutar como:** `Yo (punctoapp@gmail.com)`
   - **Quién tiene acceso:** `Cualquier persona`
4. **Implementar** → **Autorizar acceso** → elige `punctoapp@gmail.com`.
5. Google avisará de que la app no está verificada: **Configuración avanzada → Ir a Pilar Mailer Render (no seguro) → Permitir**.
6. Copia la **URL de la aplicación web**. Termina en `/exec`.

> Si eliges otro acceso que no sea «Cualquier persona», Render recibirá una página de login de Google y el envío fallará.

## 4. Comprobar que responde

Abre en el navegador:

```
https://script.google.com/macros/s/TU_ID/exec?secret=TU_SECRETO
```

Debe devolver algo como:

```json
{"ok":true,"service":"pilar-mailer-apps-script","authorized":true,"remainingQuota":99}
```

- `authorized: true` → el secreto coincide.
- Si ves HTML de inicio de sesión → la implementación no tiene acceso «Cualquier persona».
- `remainingQuota` es el cupo de destinatarios que le queda a la cuenta hoy.

Si editas `Code.gs` más adelante: **Implementar → Gestionar implementaciones → lápiz → Versión: Nueva versión → Implementar**. La URL `/exec` no cambia.

## 5. Configurar Render

En Render → tu servicio → **Environment**:

| Variable | Valor |
| --- | --- |
| `MAIL_PROVIDER` | `apps-script` |
| `APPS_SCRIPT_URL` | La URL `/exec` que copiaste |
| `APPS_SCRIPT_SECRET` | El mismo `SECRET` del script |
| `MAIL_FROM` | `Pilar - PUNCTO <punctoapp@gmail.com>` |
| `CONTACT_TO` | `antonio@punctoapp.com,yerlin@punctoapp.com` (o lo que prefieras) |

Si usas el Blueprint (`render.yaml`), estos dos primeros ya vienen puestos y solo te pedirá `APPS_SCRIPT_URL`, `APPS_SCRIPT_SECRET` y `CONTACT_TO`. `MAIL_API_KEY` la genera Render.

## 6. Probar el envío real

Desde la consola web del servicio (`https://TU-SERVICIO.onrender.com/`), con la `MAIL_API_KEY`, o por `curl`:

```bash
curl -X POST https://TU-SERVICIO.onrender.com/api/send \
  -H "Content-Type: application/json" \
  -H "X-API-Key: TU_MAIL_API_KEY" \
  -d '{"to":"tu-correo@gmail.com","subject":"Prueba Pilar Mailer","text":"Hola desde Render + Apps Script."}'
```

La respuesta debe incluir `"ok": true`, `"provider": "apps-script"` y `remainingQuota`.

## Problemas frecuentes

| Síntoma | Causa | Solución |
| --- | --- | --- |
| Respuesta HTML de login | Acceso de la app web no es «Cualquier persona» | Nueva implementación con ese acceso |
| `{"ok":false,"error":"unauthorized"}` | `APPS_SCRIPT_SECRET` no coincide con `SECRET` | Copia el mismo valor en Render y vuelve a implementar |
| `El proveedor de correo devolvió un error: apps-script: ...` | Error de Gmail/Apps Script | Mira el texto: suele ser cupo agotado o destinatario inválido |
| `remainingQuota: 0` | Cupo diario de Apps Script agotado | Espera a la medianoche de California o usa Brevo |
| Primera petición lenta | Render Free dormido | Normal: 30–60 s de arranque |
| `ETIMEDOUT` | Estás usando `MAIL_PROVIDER=smtp` en Render Free | Cambia a `apps-script` o `brevo` |
| El secreto se ha filtrado | Cualquiera con URL + secreto puede enviar | Cambia `SECRET`, implementa nueva versión y actualiza Render |
