# HANDOFF — Control de Horas Extra (XTERRA Costa Rica)

Documento de contexto para retomar el proyecto en cualquier momento.

---

## 1. Resumen del proyecto

Aplicación web progresiva (PWA) para que el personal de XTERRA Costa Rica registre y
calcule las horas extra trabajadas. Funciona en navegador y se puede instalar en el
celular como app. Los datos se guardan en la nube (Supabase) con inicio de sesión por
correo, de modo que se sincronizan entre dispositivos y no se pierden si se daña el celular.

- **URL en producción:** https://overtime.raceclubhub.com
- **Repositorio GitHub:** https://github.com/Nancyms1012/Horas-Extra
- **Idioma de la interfaz:** Español

---

## 2. Infraestructura y despliegue

### Hosting
- **Cloudflare Worker con static assets** (NO es Cloudflare Pages).
- La integración Git del dashboard NO funcionó de forma confiable (se desconectaba de
  la cuenta de GitHub), por eso el método que SÍ funciona es desplegar directamente por CLI.

### Cómo desplegar
```bash
cd overtime-tracker
export CLOUDFLARE_API_TOKEN="<token>"
npx wrangler@4.120.1 deploy
git push origin main
```
> El token de API se crea en Cloudflare → My Profile → API Tokens → plantilla
> "Edit Cloudflare Workers". Es un valor sensible: no debe quedar guardado en el repo.

### Datos de Cloudflare
- **Account ID:** `410d32a609504b9993528287b839af0d`
- **Zona `raceclubhub.com` ID:** `1554a1aca6f759dbb844407f4f8b33b9`
- **Nombre del worker:** `overtime-app`
- El dominio personalizado `overtime.raceclubhub.com` se agregó vía la API de
  Workers domains (requirió borrar antes un registro DNS existente para ese subdominio).

### Estructura de archivos
```
overtime-tracker/
├── public/              # Archivos estáticos servidos por el worker
│   ├── index.html
│   ├── app.js           # Toda la lógica de la app
│   ├── styles.css
│   ├── sw.js            # Service Worker (estrategia network-first)
│   ├── manifest.json    # Config PWA (instalable)
│   ├── _headers         # Headers de seguridad
│   └── icons/
├── worker.js            # Stub del worker (los assets los sirve Cloudflare)
├── wrangler.toml        # [assets] directory = ./public
├── supabase-setup.sql   # Script de creación de tablas
└── HANDOFF.md           # Este documento
```

---

## 3. Base de datos y autenticación (Supabase)

- **URL:** https://hcqykizneteracvmcddc.supabase.co
- **Auth:** email + contraseña (Supabase Auth). La pantalla de login tiene "recordar
  contraseña" y botón para ver/ocultar la contraseña.
- **Seguridad:** todas las tablas usan Row Level Security (RLS) filtrando por `user_id`,
  cada usuario solo ve sus propios datos.

### Tablas
| Tabla | Columnas clave |
|---|---|
| `user_settings` | work_start, work_end, work_days[], salary, currency |
| `overtime_entries` | date, check_in, check_out, is_holiday, **day_type**, overtime_minutes, amount |
| `period_cuts` | cut_date, period_start, period_end, **pay_date**, **label**, total_minutes, total_amount, entries_count |

> El script completo está en `supabase-setup.sql`. Si se agregan columnas nuevas,
> recordar ejecutar el `ALTER TABLE ... ADD COLUMN IF NOT EXISTS ...` en el SQL Editor
> de Supabase (la app no migra la base de datos automáticamente).

---

## 4. Reglas de cálculo de horas extra

Tarifa base por hora = **salario mensual / 240**.

**Desde dic 2026** el cálculo usa (a) el **historial de salario y horario** vigente en la fecha de cada
registro y (b) **factores de pago editables** en Ajustes (`state.payRules`, guardados en
`user_settings.pay_rules`). Valores iniciales, según el MTSS para pago mensual/quincenal (el feriado y el
descanso ya están incluidos en el salario, por eso al trabajarlos se agrega solo un salario sencillo):

| Tipo de día (`day_type`) | Factor inicial | Cálculo |
|---|---|---|
| `normal` | `normalOT` = **×1.5** | Solo las horas después de la hora de salida |
| `holiday-work` (feriado) | `holidayNormal` = **×1** y `holidayExtra` = **×3** | Horas hasta la hora de salida a ×1 + horas después a ×3 |
| `off-day` (día libre) | `dayOff` = **×1** | Todas las horas trabajadas |

> **Historial de la regla:** feriado normal estuvo en ×2 y día libre en ×2 y luego ×1.5. En dic 2026
> se cambiaron a ×1 y ×1 siguiendo los comunicados del MTSS
> (https://www.mtss.go.cr/prensa/comunicados/2026/noviembre/cp_023_2026.html: con pago mensual o
> quincenal se agrega un salario sencillo para completar el pago doble; la hora extra en feriado vale
> triple). Quedó editable por si la planilla de Nancy usa otros valores: Ajustes > Factores de pago.

### Historial de salario y horario (`user_settings.salary_history`)
- Lista `[{from:'AAAA-MM-DD', salary, workStart, workEnd}]` ordenada; la primera fila es `2000-01-01`
  ("Desde el inicio"). `settingsFor(fecha)` devuelve la fila vigente. Todos los montos usan el salario y la
  hora de salida de **la fecha del registro**, así que subir el salario NO cambia los días anteriores.
- En Ajustes, el campo "Si cambias el salario o el horario, aplica desde" define la fecha del cambio.
- Al abrir la app se siguen recalculando registros y quincenas, pero con el salario de su fecha.
- Primera vez: todo lo anterior queda con el salario actual. Si antes hubo otro salario, corregirlo
  guardando ese salario "desde 2000-01-01" (reemplaza la primera fila) y luego el actual con su fecha.
- Si la base no tiene las columnas (`42703`), la app bloquea cambios de salario/horario con un aviso.
  SQL: `supabase-migracion-historial-salario.sql` (solo agrega columnas).

### Tipo de día automático
El tipo de día se **sugiere solo** según la fecha, el horario configurado y los feriados
de Costa Rica (`getAutoDayType()` en `app.js`):
1. Si la fecha está en `CR_HOLIDAYS` → `holiday-work`.
2. Si no, y el día de la semana NO está en los días laborales configurados → `off-day`.
3. Si no → `normal`.

Ejemplo con horario martes a sábado: el lunes es día libre (×1.5), salvo que ese lunes sea
feriado (ej. lunes 31 ago 2026), que entonces es feriado (×2 / ×3). Ella puede cambiar el
tipo a mano; en el modal se vuelve a sugerir al cambiar la fecha. Los registros viejos NO
se reclasifican solos.

### Feriados de Costa Rica (`CR_HOLIDAYS`, al inicio de `app.js`)
- **2026:** lista oficial MTSS, cada feriado en su fecha natural (sin traslado a lunes):
  1 ene, 2 y 3 abr (Jueves/Viernes Santo), 11 abr, 1 may, 25 jul, 2 ago, 15 ago, 31 ago,
  15 sep, 1 dic, 25 dic.
- **2027:** fechas naturales, **sin verificar con fuente oficial**. Confirmar cuando se
  publique el calendario por si se traslada algún feriado a lunes.
- Según el MTSS, 3 feriados de 2026 son de *pago no obligatorio* (2 ago, 31 ago, 1 dic).
  La app los trata igual que el resto (decisión de la usuaria para el 31 ago). Si el 1 dic
  debe pagarse como día normal, hay que sacarlo de la lista.

Notas:
- La hora de entrada normalmente es la del horario configurado. En Inicio, al elegir un
  tipo de día distinto de "normal", aparece un campo para indicar una hora de entrada
  diferente (ej. un feriado que se trabajó con otro horario). El modal de agregar/editar
  también permite fijar hora de entrada.
- El check out en Inicio usa la hora actual del dispositivo.
- Al abrir la app se **recalculan** el monto de cada registro (`recalcEntries`) y los
  totales de cada quincena cerrada (`recalcClosedPeriods`) con las fórmulas vigentes, y se
  guardan en la BD los que cambien. Por eso un cambio de fórmula corrige el historial.

---

## 5. Períodos de pago (quincenas)

- Días trabajados del **1 al 15** → se pagan el **30 del mismo mes**.
- Días trabajados del **16 al fin de mes** → se pagan el **15 del mes siguiente**.
- **Cierre automático:** al abrir la app, si hay una quincena pasada con registros sin
  cerrar, se cierra sola (revisa hasta 3 períodos atrás).
- **Cierre manual:** botón "Cerrar Quincena" en la pestaña Historial.
- Las quincenas cerradas quedan en un historial con total de horas, monto y días, y la
  fecha de pago, para comparar contra el pago recibido.
- **Desglose separado:** el resumen de la quincena y cada quincena cerrada muestran por
  separado las horas/monto de *extra día normal* y de *feriado / día libre*
  (`sumEntriesByType()`). Columnas en `period_cuts`: `normal_minutes`, `normal_amount`,
  `holiday_minutes`, `holiday_amount`.

### Vistas del historial
Filtros disponibles: quincena actual, esta semana, este mes, todos.

---

## 6. Notas importantes / lecciones aprendidas

- **Zona horaria (bug corregido):** Costa Rica es UTC-6. Se usaba `toISOString()` (UTC),
  lo que hacía que después de las 6 PM las fechas saltaran al día siguiente. Se corrigió
  usando componentes de fecha LOCAL (`getFullYear/getMonth/getDate`). Ver `getToday()`,
  `getTodayLocal()` y `formatISODate()` en `app.js`.
- **Caché del Service Worker:** el SW usa estrategia *network-first*. Cuando se hace un
  cambio importante, subir la versión de `CACHE_NAME` en `sw.js` (va por `v10`) para forzar
  que los dispositivos descarguen la versión nueva. Si un usuario ve una versión vieja,
  debe cerrar del todo la app y volver a abrirla.
- **Deploy:** siempre por `npx wrangler@4.120.1 deploy` + `git push`. No depender de la
  build de Git del dashboard de Cloudflare.
- **Problemas conocidos del sandbox al desplegar:**
  - `npx: command not found` → anteponer `source /root/.nvm/nvm.sh &&`.
  - Wrangler falla al escribir su log (`/root/.config/.wrangler` es de solo lectura) →
    usar `mkdir -p /tmp/wrangler-config && export XDG_CONFIG_HOME=/tmp/wrangler-config`.
  - Si la salida del deploy sale vacía, **verificar en producción** con `curl` al
    `sw.js` / `app.js` (revisar `CACHE_NAME` y una función nueva) antes de darlo por hecho.
  - A veces el repo local da `fatal: bad object HEAD` (el workspace se reinicia). Se
    repara clonando limpio y copiando el `.git`:
    `git clone https://github.com/Nancyms1012/Horas-Extra.git /tmp/x && rm -rf .git && cp -r /tmp/x/.git .`
    Los archivos de trabajo no se pierden.
- **Seguridad:** el token de API de Cloudflare NO se guarda en el repo ni en la memoria.
  Se pegó en un chat durante la configuración inicial; conviene **revocarlo y crear uno
  nuevo** (Cloudflare → My Profile → API Tokens) y pasarlo solo al momento de desplegar.
- **Tipo de día vs `is_holiday`:** `is_holiday` es `true` tanto para feriado como para día
  libre, así que NO sirve para distinguirlos. Usar siempre `day_type`. (Un bug anterior
  reclasificaba días libres como feriados por usar `is_holiday` de respaldo;
  `inferDayType()` lo evita.)
- Los registros guardados con datos incorrectos (p. ej. fechas viejas por el bug de zona
  horaria) se corrigen editándolos (✏️) o borrándolos en el Historial; la app no los
  reajusta retroactivamente.

---

## 7. Ideas / pendientes

- ~~Ícono propio de la app~~ **Hecho (SW v9):** reloj con insignia "OT", redibujado como SVG
  a partir de la imagen que envió Nancy. Fuente: `public/icons/icon.svg`. Los PNG
  (`icon-192`, `icon-512`, `icon-maskable-512`, `apple-touch-icon`, `favicon-32`) se
  generan desde ese SVG con `sharp` (instalarlo en una carpeta temporal; no está en el
  repo). Aparece en el login, el encabezado, el favicon y al instalar la app.
  Si el ícono salió de Flaticon, su licencia gratuita pide atribución al autor.
- Ajustes de colores/branding (pendiente de decisión de la usuaria).
- Se probó cambiar el título a "XTERRA COSTA RICA" sin íconos y con los botones debajo, y
  la usuaria pidió **revertirlo** (fue un error de ella). Hoy sigue "⏱️ Horas Extra".
- Verificar los feriados de 2027 cuando se publique el calendario oficial.
- Decidir si el 1 dic (feriado de pago no obligatorio) se paga como feriado.
- Opcional: reclasificar el historial viejo con la regla automática de tipo de día.
- Opcional: botón "¿Olvidaste tu contraseña?" (hoy se resetea desde Supabase →
  Authentication → Users).

## 8. Preferencias de la usuaria

- Interfaz y respuestas en **español**.
- Quien usa la app es la hija de Nancy; Nancy pide y valida los cambios.
- No puede instalar software en su equipo de trabajo: todo se despliega por git push /
  paneles web / CLI desde el sandbox.
- Cuando algo se ve viejo, casi siempre es caché del Service Worker.

## ESTADO (dic 2026): historial de salario y factores de pago PUBLICADOS
- SQL `supabase-migracion-historial-salario.sql` corrido por Nancy en el Supabase de la hija (columnas `salary_history` y `pay_rules` en `user_settings`, verificadas).
- Publicado con wrangler (Service Worker `overtime-tracker-v10`, `settingsFor` y `pay_rules` presentes en producción).
- El token de Cloudflare usado era temporal (7 días) y debe revocarse; no se guarda en el repo.
- Pendiente: que Nancy y su hija revisen con un día de prueba el historial de salario y los factores de pago editables. Si el celular sigue mostrando la versión vieja: cerrar la app por completo y reabrir.

## Selector de quincenas anteriores (dic 2026, SW v11)
- Historial -> filtro "Otra quincena..." muestra un segundo selector (`#filter-quincena`) con las quincenas que tienen registros (función `listPayPeriods`), por defecto la anterior a la actual. Solo lee `state.entries`; no toca datos.
- Estado: código en GitHub; pendiente de publicar con wrangler (necesita token de Cloudflare de Nancy en el momento).
