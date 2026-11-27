# Proyecto: Control de Horas Extra (overtime.raceclubhub.com)

Contexto resumido para retomar el trabajo. El detalle completo está en `HANDOFF.md`
(léelo primero si vas a tocar cálculos, base de datos o despliegue).

## Qué es
PWA en español para registrar horas extra y calcular el pago. Usuaria final: la hija de
Nancy. Frontend estático en `public/` (HTML/CSS/JS sin framework), Supabase para login
(email + contraseña) y datos, Cloudflare Worker con static assets para el hosting.

## Reglas de cálculo (no cambiar sin confirmar con Nancy)
- Hora base = salario mensual / 240.
- Día normal: solo extras (después de la hora de salida) a ×1.5.
- Día libre (no está en los días laborales): TODAS las horas a ×1.5.
- Feriado de Costa Rica (cualquier día): horas normales ×2, extras ×3.
- El tipo de día se sugiere solo con `getAutoDayType()` (feriados en `CR_HOLIDAYS`).
- Quincenas: días 1-15 se pagan el 30; días 16-fin se pagan el 15 del mes siguiente.
- Usar `day_type`, nunca `is_holiday`, para distinguir feriado de día libre.

## Despliegue (siempre verificar en producción)
```bash
source /root/.nvm/nvm.sh
mkdir -p /tmp/wrangler-config && export XDG_CONFIG_HOME=/tmp/wrangler-config
export CLOUDFLARE_API_TOKEN="<pedirlo a Nancy, no guardarlo>"
npx wrangler@4.120.1 deploy && git push origin main
```
- Al cambiar `public/`, subir `CACHE_NAME` en `public/sw.js` (hoy `v8`).
- Verificar con `curl` a `https://overtime.raceclubhub.com/app.js` que el cambio llegó.
- Si git dice `bad object HEAD`: clonar limpio y copiar `.git` (ver HANDOFF §6).
- Cambios de columnas en Supabase requieren que Nancy corra el `ALTER TABLE` en el SQL
  Editor; la app no migra sola.

## Preferencias
- Responder en español, directo y breve.
- Nancy no puede instalar software; todo por git push / CLI del sandbox.
- No guardar tokens ni contraseñas en el repo ni en la memoria.
