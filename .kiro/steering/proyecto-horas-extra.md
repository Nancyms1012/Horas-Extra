# Proyecto: Control de Horas Extra (overtime.raceclubhub.com)

Contexto resumido para retomar el trabajo. El detalle completo está en `HANDOFF.md`
(léelo primero si vas a tocar cálculos, base de datos o despliegue).

## Qué es
PWA en español para registrar horas extra y calcular el pago. Usuaria final: la hija de
Nancy. Frontend estático en `public/` (HTML/CSS/JS sin framework), Supabase para login
(email + contraseña) y datos, Cloudflare Worker con static assets para el hosting.

## Reglas de cálculo (no cambiar sin confirmar con Nancy)
- Hora base = salario mensual / 240, **con el salario y horario vigentes en la fecha de cada registro**
  (`user_settings.salary_history`; subir el salario no cambia los días anteriores).
- Factores editables en Ajustes (`user_settings.pay_rules`), valores iniciales según el MTSS para pago
  mensual/quincenal: día normal extra ×1.5; feriado horas normales ×1 (un salario sencillo adicional) y
  extras ×3; día libre todas las horas ×1. Antes eran feriado ×2 y día libre ×1.5. Nancy está comparando
  contra su planilla para decidir los valores definitivos.
- El tipo de día se sugiere solo con `getAutoDayType()` (feriados en `CR_HOLIDAYS`, 2026 y 2027 verificados).
- Quincenas: días 1-15 se pagan el 30; días 16-fin se pagan el 15 del mes siguiente.
- Usar `day_type`, nunca `is_holiday`, para distinguir feriado de día libre.
- Pendientes detectados al auditar el cálculo (no corregidos aún): no se descuenta la hora de almuerzo;
  salidas pasada la medianoche dan 0; no se cuentan extras por entrada anticipada; precisión al minuto;
  montos brutos (sin CCSS); fecha de pago de febrero (día 30) cae en marzo.

## Despliegue (siempre verificar en producción)
```bash
source /root/.nvm/nvm.sh
mkdir -p /tmp/wrangler-config && export XDG_CONFIG_HOME=/tmp/wrangler-config
export CLOUDFLARE_API_TOKEN="<pedirlo a Nancy, no guardarlo>"
npx wrangler@4.120.1 deploy && git push origin main
```
- Al cambiar `public/`, subir `CACHE_NAME` en `public/sw.js` (hoy `v10`).
- Verificar con `curl` a `https://overtime.raceclubhub.com/app.js` que el cambio llegó.
- Si git dice `bad object HEAD`: clonar limpio y copiar `.git` (ver HANDOFF §6).
- Cambios de columnas en Supabase requieren que Nancy corra el `ALTER TABLE` en el SQL
  Editor; la app no migra sola.

## Preferencias
- Responder en español, directo y breve.
- Nancy no puede instalar software; todo por git push / CLI del sandbox.
- No guardar tokens ni contraseñas en el repo ni en la memoria.

## Estado pendiente (dic 2026)
- Historial de salario por fecha y factores de pago editables: programado y probado, en GitHub (62c145c) pero SIN publicar ni migrar. Espera que Nancy ejecute el SQL (`supabase-migracion-historial-salario.sql`) en la cuenta de Supabase de su hija y entregue un token de Cloudflare para desplegar. Ver HANDOFF.md, seccion "ESTADO PENDIENTE".
- La app publicada sigue con las reglas anteriores (feriado x2, dia libre x1.5).
