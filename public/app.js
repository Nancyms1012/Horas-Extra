// ============================================
// OVERTIME TRACKER - Main Application with Supabase
// ============================================

(function() {
    'use strict';

    // ---- Supabase Configuration ----
    const SUPABASE_URL = 'https://hcqykizneteracvmcddc.supabase.co';
    const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImhjcXlraXpuZXRlcmFjdm1jZGRjIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODY0NjQ2NTIsImV4cCI6MjEwMjA0MDY1Mn0.VpP2iUjnXydVf9vNsbht2yGlypiQhkg_W_DLCPxIiD8';
    
    const supabase = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

    // ---- State Management ----
    const DEFAULT_SETTINGS = {
        workStart: '06:00',
        workEnd: '15:00',
        workDays: [1, 2, 3, 4, 5],
        salary: 0,
        currency: '$'
    };

    let state = {
        user: null,
        settings: { ...DEFAULT_SETTINGS },
        todayEntry: null,
        entries: [],
        cuts: [],
        salaryHistory: [],
        historyColumnsOk: true,
        payRules: { normalOT: 1.5, holidayNormal: 1, holidayExtra: 3, dayOff: 1 },
        currentPeriodStart: getTodayLocal()
    };

    function getTodayLocal() {
        const d = new Date();
        const year = d.getFullYear();
        const month = String(d.getMonth() + 1).padStart(2, '0');
        const day = String(d.getDate()).padStart(2, '0');
        return `${year}-${month}-${day}`;
    }

    // ---- Feriados de Costa Rica ----
    // 2026: lista oficial (MTSS), cada feriado en su fecha natural (sin traslado a lunes).
    // 2027: fechas naturales; CONFIRMAR cuando se publique el calendario oficial por si
    //       se aprueba algún traslado. Para agregar/quitar un feriado, editar esta lista.
    const CR_HOLIDAYS = {
        '2026-01-01': 'Año Nuevo',
        '2026-04-02': 'Jueves Santo',
        '2026-04-03': 'Viernes Santo',
        '2026-04-11': 'Día de Juan Santamaría',
        '2026-05-01': 'Día Internacional del Trabajo',
        '2026-07-25': 'Anexión del Partido de Nicoya',
        '2026-08-02': 'Día de la Virgen de los Ángeles',
        '2026-08-15': 'Día de la Madre',
        '2026-08-31': 'Día de la Persona Negra y la Cultura Afrocostarricense',
        '2026-09-15': 'Día de la Independencia',
        '2026-12-01': 'Día de la Abolición del Ejército',
        '2026-12-25': 'Navidad',
        '2027-01-01': 'Año Nuevo',
        '2027-03-25': 'Jueves Santo',
        '2027-03-26': 'Viernes Santo',
        '2027-04-11': 'Día de Juan Santamaría',
        '2027-05-01': 'Día Internacional del Trabajo',
        '2027-07-25': 'Anexión del Partido de Nicoya',
        '2027-08-02': 'Día de la Virgen de los Ángeles',
        '2027-08-15': 'Día de la Madre',
        '2027-08-31': 'Día de la Persona Negra y la Cultura Afrocostarricense',
        '2027-09-15': 'Día de la Independencia',
        '2027-12-01': 'Día de la Abolición del Ejército',
        '2027-12-25': 'Navidad'
    };

    // Tipo de día según la fecha, el horario configurado y los feriados de CR:
    //  - Feriado de CR (cualquier día de la semana)  -> 'holiday-work'
    //  - Día que no está en los días laborales        -> 'off-day' (día libre)
    //  - Cualquier otro                              -> 'normal'
    function getAutoDayType(dateStr) {
        if (CR_HOLIDAYS[dateStr]) return 'holiday-work';
        const weekday = new Date(dateStr + 'T12:00:00').getDay(); // 0=Dom ... 6=Sáb
        const workDays = state.settings.workDays || [1, 2, 3, 4, 5];
        return workDays.includes(weekday) ? 'normal' : 'off-day';
    }

    // Inicio: sugerir automáticamente el tipo de día de hoy (a menos que ella lo cambie a mano)
    let homeDayTypeManual = false;

    function updateHomeCheckinVisibility() {
        const dayType = document.getElementById('day-type').value;
        document.getElementById('home-checkin-group').style.display = dayType !== 'normal' ? 'block' : 'none';
    }

    function applyHomeAutoDayType() {
        const today = getToday();
        if (!homeDayTypeManual) {
            document.getElementById('day-type').value = getAutoDayType(today);
        }
        document.getElementById('home-day-hint').textContent = describeAutoDayType(today);
        updateHomeCheckinVisibility();
    }

    // Texto explicativo de por qué se sugiere ese tipo de día
    function describeAutoDayType(dateStr) {
        const holiday = CR_HOLIDAYS[dateStr];
        if (holiday) return `Feriado: ${holiday}`;
        const dayNames = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
        const weekday = new Date(dateStr + 'T12:00:00').getDay();
        return getAutoDayType(dateStr) === 'off-day'
            ? `Día libre según tu horario (el ${dayNames[weekday]} no es día laboral)`
            : 'Día laboral normal según tu horario';
    }

    let editingDate = null; // track if we're editing an existing entry


    // ---- Utility Functions ----
    function formatDate(dateStr) {
        const date = new Date(dateStr + 'T12:00:00');
        return date.toLocaleDateString('es', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
    }

    function formatTime(timeStr) {
        if (!timeStr) return '--:--';
        const [h, m] = timeStr.split(':');
        const hour = parseInt(h);
        const ampm = hour >= 12 ? 'PM' : 'AM';
        const h12 = hour % 12 || 12;
        return `${h12}:${m} ${ampm}`;
    }

    function formatHours(minutes) {
        if (minutes <= 0) return '0h 0m';
        const h = Math.floor(minutes / 60);
        const m = minutes % 60;
        return `${h}h ${m}m`;
    }

    function formatMoney(amount) {
        const currency = state.settings.currency || '$';
        return `${currency}${parseFloat(amount || 0).toFixed(2)}`;
    }

    function getCurrentTime() {
        const now = new Date();
        return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    }

    function getToday() {
        return formatISODate(new Date());
    }

    function timeToMinutes(timeStr) {
        const [h, m] = timeStr.split(':').map(Number);
        return h * 60 + m;
    }

    function showToast(message) {
        const toast = document.getElementById('toast');
        toast.textContent = message;
        toast.classList.add('show');
        setTimeout(() => toast.classList.remove('show'), 3000);
    }

    function showLoading(show) {
        document.getElementById('loading-overlay').style.display = show ? 'flex' : 'none';
    }


    // ---- Overtime Calculation ----
    // Valor de la hora sencilla = salario mensual / 240.
    // El salario y el horario se toman del HISTORIAL vigente en la fecha de cada registro
    // (state.salaryHistory), de modo que cambiar el salario hoy NO modifica los dias anteriores.
    //
    // Factores de pago (state.payRules, editables en Ajustes). Valores iniciales segun el MTSS para
    // salario mensual/quincenal (el dia feriado o de descanso ya esta incluido en el salario, por eso
    // al trabajarlo solo se agrega un salario sencillo mas):
    //   normalOT       dia normal: horas extra .................. x1.5
    //   holidayNormal  feriado: horas dentro de la jornada ...... x1   (salario sencillo adicional)
    //   holidayExtra   feriado: horas extra ..................... x3
    //   dayOff         dia libre / descanso: todas las horas ..... x1
    const DEFAULT_PAY_RULES = { normalOT: 1.5, holidayNormal: 1, holidayExtra: 3, dayOff: 1 };

    // Salario y horario que regian en una fecha dada
    function settingsFor(dateStr) {
        const h = state.salaryHistory;
        if (!h || h.length === 0) {
            return { salary: state.settings.salary, workStart: state.settings.workStart, workEnd: state.settings.workEnd };
        }
        let sel = h[0];
        for (const x of h) { if (x.from <= dateStr) sel = x; else break; }
        return sel;
    }

    function getHourlyRate(dateStr) {
        const s = dateStr ? settingsFor(dateStr) : state.settings;
        return (parseFloat(s.salary) || 0) / 240;
    }

    function fmtFactor(f) {
        return String(Math.round(f * 100) / 100).replace('.', ',');
    }

    // dayType: 'normal' | 'holiday-work' | 'off-day'
    function getEntryBreakdown(dayType, checkIn, checkOut, dateStr) {
        const date = dateStr || getToday();
        const cfg = settingsFor(date);
        const rules = state.payRules;
        const baseRate = getHourlyRate(date);
        const checkInMin = timeToMinutes(checkIn);
        const checkOutMin = timeToMinutes(checkOut);
        const workEndMin = timeToMinutes(cfg.workEnd);
        const totalWorkedMinutes = Math.max(0, checkOutMin - checkInMin);
        const overtimeMinutes = Math.max(0, checkOutMin - workEndMin);

        if (dayType === 'off-day') {
            const rate = baseRate * rules.dayOff;
            const amount = (totalWorkedMinutes / 60) * rate;
            return {
                lines: [
                    `${formatHours(totalWorkedMinutes)} trabajadas × ${formatMoney(rate)}/h (×${fmtFactor(rules.dayOff)}) = ${formatMoney(amount)}`
                ],
                total: amount,
                overtimeMinutes: totalWorkedMinutes
            };
        } else if (dayType === 'holiday-work') {
            // Las horas posteriores a la hora de salida son extra; el resto, horas normales del feriado
            const extraMinutes = Math.min(totalWorkedMinutes, overtimeMinutes);
            const normalMinutes = totalWorkedMinutes - extraMinutes;
            const normalAmount = (normalMinutes / 60) * (baseRate * rules.holidayNormal);
            const extraAmount = (extraMinutes / 60) * (baseRate * rules.holidayExtra);
            return {
                lines: [
                    `${formatHours(normalMinutes)} normales × ${formatMoney(baseRate * rules.holidayNormal)}/h (×${fmtFactor(rules.holidayNormal)}) = ${formatMoney(normalAmount)}`,
                    extraMinutes > 0 ? `${formatHours(extraMinutes)} extra × ${formatMoney(baseRate * rules.holidayExtra)}/h (×${fmtFactor(rules.holidayExtra)}) = ${formatMoney(extraAmount)}` : null
                ].filter(Boolean),
                total: normalAmount + extraAmount,
                overtimeMinutes: totalWorkedMinutes
            };
        } else {
            const rate = baseRate * rules.normalOT;
            const amount = (overtimeMinutes / 60) * rate;
            return {
                lines: [
                    overtimeMinutes > 0 ? `${formatHours(overtimeMinutes)} × ${formatMoney(rate)}/h (×${fmtFactor(rules.normalOT)}) = ${formatMoney(amount)}` : 'Sin horas extra'
                ],
                total: amount,
                overtimeMinutes
            };
        }
    }

    // Historial de salario/horario: lista ordenada por fecha de inicio
    function normalizeHistory(raw) {
        if (!Array.isArray(raw)) return [];
        return raw
            .filter(x => x && /^\d{4}-\d{2}-\d{2}$/.test(x.from))
            .map(x => ({ from: x.from, salary: parseFloat(x.salary) || 0, workStart: x.workStart || '06:00', workEnd: x.workEnd || '15:00' }))
            .sort((a, b) => a.from.localeCompare(b.from));
    }

    function normalizeRules(raw) {
        const r = { ...DEFAULT_PAY_RULES };
        if (raw && typeof raw === 'object') {
            for (const k of Object.keys(DEFAULT_PAY_RULES)) {
                const v = parseFloat(raw[k]);
                if (isFinite(v) && v >= 0 && v <= 10) r[k] = v;
            }
        }
        return r;
    }


    // ---- Authentication ----
    function loadSavedCredentials() {
        const saved = localStorage.getItem('ot_remember_credentials');
        if (saved) {
            try {
                const { email, password } = JSON.parse(saved);
                document.getElementById('auth-email').value = email || '';
                document.getElementById('auth-password').value = password || '';
                document.getElementById('remember-me').checked = true;
            } catch(e) {}
        }
    }

    function saveCredentials(email, password) {
        if (document.getElementById('remember-me').checked) {
            localStorage.setItem('ot_remember_credentials', JSON.stringify({ email, password }));
        } else {
            localStorage.removeItem('ot_remember_credentials');
        }
    }

    async function handleLogin() {
        const email = document.getElementById('auth-email').value.trim();
        const password = document.getElementById('auth-password').value;
        if (!email || !password) { showAuthError('Ingresa correo y contraseña'); return; }
        showLoading(true);
        hideAuthMessages();
        const { data, error } = await supabase.auth.signInWithPassword({ email, password });
        showLoading(false);
        if (error) { showAuthError('Credenciales incorrectas. ¿Necesitas crear una cuenta?'); }
        else { saveCredentials(email, password); }
    }

    async function handleRegister() {
        const email = document.getElementById('auth-email').value.trim();
        const password = document.getElementById('auth-password').value;
        if (!email || !password) { showAuthError('Ingresa correo y contraseña'); return; }
        if (password.length < 6) { showAuthError('La contraseña debe tener al menos 6 caracteres'); return; }
        showLoading(true);
        hideAuthMessages();
        const { data, error } = await supabase.auth.signUp({ email, password });
        showLoading(false);
        if (error) { showAuthError(error.message); }
        else {
            saveCredentials(email, password);
            if (data.user && !data.session) {
                showAuthSuccess('Cuenta creada. Revisa tu correo para confirmar. Si no llega, intenta iniciar sesión directamente.');
            }
        }
    }

    async function handleLogout() {
        await supabase.auth.signOut();
        state.user = null; state.entries = []; state.cuts = [];
        state.todayEntry = null; state.settings = { ...DEFAULT_SETTINGS };
        showAuthScreen();
    }

    function showAuthError(msg) { const el = document.getElementById('auth-error'); el.textContent = msg; el.style.display = 'block'; }
    function showAuthSuccess(msg) { const el = document.getElementById('auth-success'); el.textContent = msg; el.style.display = 'block'; }
    function hideAuthMessages() { document.getElementById('auth-error').style.display = 'none'; document.getElementById('auth-success').style.display = 'none'; }
    function showAuthScreen() { document.getElementById('auth-screen').style.display = 'flex'; document.getElementById('app-main').style.display = 'none'; }
    function showAppScreen() { document.getElementById('auth-screen').style.display = 'none'; document.getElementById('app-main').style.display = 'block'; }


    // ---- Supabase Data Operations ----
    async function loadUserData() {
        if (!state.user) return;
        showLoading(true);

        const { data: settings } = await supabase
            .from('user_settings').select('*')
            .eq('user_id', state.user.id).single();

        let persistHistory = false;
        if (settings) {
            state.settings = {
                workStart: settings.work_start || '06:00',
                workEnd: settings.work_end || '15:00',
                workDays: settings.work_days || [1, 2, 3, 4, 5],
                salary: parseFloat(settings.salary) || 0,
                currency: settings.currency || '$'
            };
            state.historyColumnsOk = 'salary_history' in settings;
            state.payRules = normalizeRules(settings.pay_rules);
            state.salaryHistory = normalizeHistory(settings.salary_history);
            if (state.salaryHistory.length === 0) {
                // Primera vez con historial: todo lo anterior queda con el salario y horario actuales.
                // (Si antes hubo otro salario, se corrige en Ajustes > Historial de salario.)
                state.salaryHistory = [{ from: '2000-01-01', salary: state.settings.salary, workStart: state.settings.workStart, workEnd: state.settings.workEnd }];
                // Solo se guarda si la base ya tiene la columna (si no, la clave no viene en la fila)
                persistHistory = 'salary_history' in settings;
            } else {
                const vigente = settingsFor(getToday());
                state.settings.salary = vigente.salary;
                state.settings.workStart = vigente.workStart;
                state.settings.workEnd = vigente.workEnd;
            }
        }

        const { data: entries } = await supabase
            .from('overtime_entries').select('*')
            .eq('user_id', state.user.id)
            .order('date', { ascending: false });

        state.entries = (entries || []).map(e => ({
            date: e.date,
            checkIn: e.check_in,
            checkOut: e.check_out,
            isHoliday: e.is_holiday,
            dayType: inferDayType(e),
            overtimeMinutes: e.overtime_minutes,
            amount: parseFloat(e.amount)
        }));

        if (persistHistory) await saveSettings(true);

        // Recalculate each entry's amount with the current formulas and persist
        // any that changed (e.g. day-off entries saved under the old x2 rate)
        await recalcEntries();

        // Check today's entry
        const today = getToday();
        const todayEntry = state.entries.find(e => e.date === today);
        if (todayEntry) {
            state.todayEntry = todayEntry;
            state.entries = state.entries.filter(e => e.date !== today);
        } else {
            state.todayEntry = null;
        }

        const { data: cuts } = await supabase
            .from('period_cuts').select('*')
            .eq('user_id', state.user.id)
            .order('cut_date', { ascending: false });

        state.cuts = (cuts || []).map(c => ({
            id: c.id,
            date: c.cut_date, periodStart: c.period_start, periodEnd: c.period_end,
            payDate: c.pay_date, label: c.label,
            totalMinutes: c.total_minutes, totalAmount: parseFloat(c.total_amount),
            normalMinutes: c.normal_minutes || 0, normalAmount: parseFloat(c.normal_amount) || 0,
            holidayMinutes: c.holiday_minutes || 0, holidayAmount: parseFloat(c.holiday_amount) || 0,
            entriesCount: c.entries_count
        }));

        if (state.cuts.length > 0) {
            state.currentPeriodStart = state.cuts[0].periodEnd || state.cuts[0].date;
        }

        // Auto-close past periods
        await autoClosePastPeriods();

        // Recalculate closed periods from original entries (fills the split totals
        // on periods that were closed before the breakdown feature existed)
        await recalcClosedPeriods();

        showLoading(false);
        renderAll();
    }

    async function autoClosePastPeriods() {
        const today = getToday();
        const currentPeriod = getCurrentPayPeriod();

        // Get all past periods that might need closing
        // Check the previous period(s) - go back up to 3 periods to catch any missed
        const periodsToCheck = [];
        let checkDate = new Date(currentPeriod.start + 'T12:00:00');
        
        for (let i = 0; i < 3; i++) {
            // Go to previous period
            checkDate.setDate(checkDate.getDate() - 1);
            const prevPeriod = getPayPeriodForDate(formatISODate(checkDate));
            periodsToCheck.push(prevPeriod);
            checkDate = new Date(prevPeriod.start + 'T12:00:00');
        }

        for (const period of periodsToCheck) {
            // Skip if already closed
            const alreadyClosed = state.cuts.some(c => c.periodStart === period.start && c.periodEnd === period.end);
            if (alreadyClosed) continue;

            // Get entries for this period
            const periodEntries = state.entries.filter(e => e.date >= period.start && e.date <= period.end);
            if (periodEntries.length === 0) continue;

            // Auto-close this period
            const t = sumEntriesByType(periodEntries);

            const cut = {
                date: period.end,
                periodStart: period.start,
                periodEnd: period.end,
                payDate: period.payDate,
                label: period.label,
                totalMinutes: t.totalMinutes,
                totalAmount: t.totalAmount,
                normalMinutes: t.normalMinutes,
                normalAmount: t.normalAmount,
                holidayMinutes: t.holidayMinutes,
                holidayAmount: t.holidayAmount,
                entriesCount: periodEntries.length
            };

            await saveCut(cut);
            state.cuts.unshift(cut);
        }

        // Sort cuts by date descending
        state.cuts.sort((a, b) => (b.periodStart || '').localeCompare(a.periodStart || ''));
    }

    async function saveSettings(silent) {
        if (!state.user) return;
        const fila = {
            user_id: state.user.id,
            work_start: state.settings.workStart, work_end: state.settings.workEnd,
            work_days: state.settings.workDays, salary: state.settings.salary,
            currency: state.settings.currency, updated_at: new Date().toISOString(),
            salary_history: state.salaryHistory, pay_rules: state.payRules
        };
        let { error } = await supabase.from('user_settings').upsert(fila, { onConflict: 'user_id' });
        if (error && error.code === '42703') {
            // La base todavia no tiene las columnas nuevas: se guarda lo basico para no perder el cambio
            delete fila.salary_history; delete fila.pay_rules;
            ({ error } = await supabase.from('user_settings').upsert(fila, { onConflict: 'user_id' }));
            if (!error) { showToast('Guardado, pero falta actualizar la base de datos (historial de salario).'); return; }
        }
        if (error) { console.error('Error saving settings:', error); showToast('Error al guardar'); }
        else if (!silent) { showToast('Configuración guardada ☁'); }
    }

    // Recupera el tipo de día. Si day_type existe en la BD, se usa directamente.
    // Si falta (registros antiguos), se infiere comparando el monto guardado con las
    // fórmulas de cada tipo, para no confundir "día libre" con "feriado".
    function inferDayType(e) {
        if (e.day_type) return e.day_type; // valor confiable de la BD
        if (!e.is_holiday) return 'normal';

        // day_type vacío pero is_holiday=true: puede ser 'off-day' o 'holiday-work'.
        // Reproducimos ambos cálculos con los datos guardados y comparamos con el monto.
        const cfg = settingsFor(e.date);
        const ci = e.check_in || cfg.workStart;
        const co = e.check_out || cfg.workEnd;
        const offDayAmount = getEntryBreakdown('off-day', ci, co, e.date).total;
        const holidayAmount = getEntryBreakdown('holiday-work', ci, co, e.date).total;
        const saved = parseFloat(e.amount) || 0;
        // Elegimos el tipo cuyo monto se acerca más al guardado.
        return Math.abs(saved - offDayAmount) <= Math.abs(saved - holidayAmount)
            ? 'off-day' : 'holiday-work';
    }

    async function saveEntry(entry) {
        if (!state.user) return;
        const { error } = await supabase.from('overtime_entries').upsert({
            user_id: state.user.id, date: entry.date,
            check_in: entry.checkIn, check_out: entry.checkOut,
            is_holiday: entry.isHoliday, day_type: entry.dayType || 'normal',
            overtime_minutes: entry.overtimeMinutes, amount: entry.amount,
            updated_at: new Date().toISOString()
        }, { onConflict: 'user_id,date' });
        if (error) { console.error('Error saving entry:', error); showToast('Error al guardar registro'); }
    }

    async function deleteEntry(date) {
        if (!state.user) return;
        const { error } = await supabase.from('overtime_entries').delete()
            .eq('user_id', state.user.id).eq('date', date);
        if (error) { console.error('Error deleting:', error); showToast('Error al eliminar'); }
    }

    async function updateCut(cut) {
        if (!state.user || !cut.id) return;
        const { error } = await supabase.from('period_cuts').update({
            total_minutes: cut.totalMinutes, total_amount: cut.totalAmount,
            normal_minutes: cut.normalMinutes, normal_amount: cut.normalAmount,
            holiday_minutes: cut.holidayMinutes, holiday_amount: cut.holidayAmount,
            entries_count: cut.entriesCount
        }).eq('id', cut.id).eq('user_id', state.user.id);
        if (error) { console.error('Error updating cut:', error); }
    }

    // Recalcula el monto de cada registro con las fórmulas vigentes y actualiza en la
    // BD los que cambiaron (p. ej. días libres guardados con la tarifa antigua ×2).
    async function recalcEntries() {
        for (const e of state.entries) {
            const breakdown = getEntryBreakdown(e.dayType || 'normal', e.checkIn || settingsFor(e.date).workStart, e.checkOut, e.date);
            const newAmount = breakdown.total;
            const newMinutes = breakdown.overtimeMinutes;
            if (Math.abs((e.amount || 0) - newAmount) > 0.001 || (e.overtimeMinutes || 0) !== newMinutes) {
                e.amount = newAmount;
                e.overtimeMinutes = newMinutes;
                await saveEntry({
                    date: e.date, checkIn: e.checkIn, checkOut: e.checkOut,
                    isHoliday: (e.dayType || 'normal') !== 'normal',
                    dayType: e.dayType || 'normal',
                    overtimeMinutes: newMinutes, amount: newAmount
                });
            }
        }
    }

    // Recalcula todas las quincenas cerradas a partir de los registros originales,
    // que siguen guardados en overtime_entries. Actualiza en la BD las que cambien.
    async function recalcClosedPeriods() {
        if (!state.cuts.length) return;
        for (const cut of state.cuts) {
            const periodEntries = state.entries.filter(
                e => e.date >= cut.periodStart && e.date <= cut.periodEnd
            );
            const t = sumEntriesByType(periodEntries);

            // ¿Cambió algo respecto a lo guardado?
            const changed =
                Math.abs((cut.totalAmount || 0) - t.totalAmount) > 0.001 ||
                Math.abs((cut.normalAmount || 0) - t.normalAmount) > 0.001 ||
                Math.abs((cut.holidayAmount || 0) - t.holidayAmount) > 0.001 ||
                (cut.totalMinutes || 0) !== t.totalMinutes ||
                (cut.normalMinutes || 0) !== t.normalMinutes ||
                (cut.holidayMinutes || 0) !== t.holidayMinutes ||
                (cut.entriesCount || 0) !== periodEntries.length;

            if (changed) {
                cut.totalMinutes = t.totalMinutes;
                cut.totalAmount = t.totalAmount;
                cut.normalMinutes = t.normalMinutes;
                cut.normalAmount = t.normalAmount;
                cut.holidayMinutes = t.holidayMinutes;
                cut.holidayAmount = t.holidayAmount;
                cut.entriesCount = periodEntries.length;
                await updateCut(cut);
            }
        }
    }

    async function saveCut(cut) {
        if (!state.user) return;
        const { error } = await supabase.from('period_cuts').insert({
            user_id: state.user.id, cut_date: cut.date,
            period_start: cut.periodStart, period_end: cut.periodEnd,
            pay_date: cut.payDate, label: cut.label,
            total_minutes: cut.totalMinutes, total_amount: cut.totalAmount,
            normal_minutes: cut.normalMinutes, normal_amount: cut.normalAmount,
            holiday_minutes: cut.holidayMinutes, holiday_amount: cut.holidayAmount,
            entries_count: cut.entriesCount
        });
        if (error) { console.error('Error saving cut:', error); showToast('Error al guardar corte'); }
    }


    // ---- Rendering ----
    function renderAll() {
        renderHome();
        renderHistory();
        renderSettings();
    }

    function renderHome() {
        const today = getToday();
        document.getElementById('today-date').textContent = formatDate(today);
        document.getElementById('display-schedule').textContent = 
            `${formatTime(state.settings.workStart)} a ${formatTime(state.settings.workEnd)}`;

        const todayEntry = state.todayEntry;
        const statusText = document.getElementById('status-text');
        const checkoutRow = document.getElementById('checkout-row');
        const overtimeResult = document.getElementById('overtime-result');
        const btnCheckOut = document.getElementById('btn-check-out');
        const dayTypeSelector = document.getElementById('day-type-selector');

        if (!todayEntry || !todayEntry.checkOut) {
            // Not checked out yet today
            statusText.textContent = '🟢 Jornada en curso';
            checkoutRow.style.display = 'none';
            btnCheckOut.style.display = 'block';
            dayTypeSelector.style.display = 'block';
            applyHomeAutoDayType();
            overtimeResult.style.display = 'none';
            document.getElementById('btn-reset-today').style.display = 'none';
        } else {
            // Already checked out
            const dayTypeLabels = { 'normal': 'Día normal', 'holiday-work': '🎉 Feriado', 'off-day': '📅 Día libre' };
            const dayLabel = dayTypeLabels[todayEntry.dayType] || 'Día normal';
            statusText.textContent = `✅ ${dayLabel} - Completado`;
            document.getElementById('display-check-out').textContent = formatTime(todayEntry.checkOut);
            checkoutRow.style.display = 'flex';
            btnCheckOut.style.display = 'none';
            dayTypeSelector.style.display = 'none';

            if (todayEntry.amount > 0) {
                overtimeResult.style.display = 'block';
                document.getElementById('result-overtime').textContent = formatHours(todayEntry.overtimeMinutes);
                document.getElementById('result-money').textContent = formatMoney(todayEntry.amount);
                const breakdown = getEntryBreakdown(todayEntry.dayType || 'normal', todayEntry.checkIn, todayEntry.checkOut, todayEntry.date);
                document.getElementById('result-breakdown').innerHTML = breakdown.lines.map(l => `<p class="breakdown-line">${l}</p>`).join('');
            } else {
                overtimeResult.style.display = 'none';
            }

            // Show reset button
            document.getElementById('btn-reset-today').style.display = 'block';
        }

        renderPeriodSummary();
    }

    // ---- Period Helpers ----
    function getCurrentPayPeriod() {
        // 1-15 del mes se paga el 30 del mismo mes
        // 16-31 del mes se paga el 15 del mes siguiente
        const today = new Date();
        const day = today.getDate();
        const year = today.getFullYear();
        const month = today.getMonth(); // 0-based

        if (day <= 15) {
            // First half: 1-15 of current month
            const start = new Date(year, month, 1);
            const end = new Date(year, month, 15);
            const payDate = new Date(year, month, 30); // paid on 30th
            return { start: formatISODate(start), end: formatISODate(end), payDate: formatISODate(payDate), label: `1-15 ${getMonthName(month)}` };
        } else {
            // Second half: 16-end of current month
            const start = new Date(year, month, 16);
            const end = new Date(year, month + 1, 0); // last day of month
            const payDate = new Date(year, month + 1, 15); // paid on 15th next month
            return { start: formatISODate(start), end: formatISODate(end), payDate: formatISODate(payDate), label: `16-${end.getDate()} ${getMonthName(month)}` };
        }
    }

    function getPayPeriodForDate(dateStr) {
        const date = new Date(dateStr + 'T12:00:00');
        const day = date.getDate();
        const year = date.getFullYear();
        const month = date.getMonth();

        if (day <= 15) {
            const start = new Date(year, month, 1);
            const end = new Date(year, month, 15);
            const payDate = new Date(year, month, 30);
            return { start: formatISODate(start), end: formatISODate(end), payDate: formatISODate(payDate), label: `1-15 ${getMonthName(month)} ${year}` };
        } else {
            const start = new Date(year, month, 16);
            const end = new Date(year, month + 1, 0);
            const payDate = new Date(year, month + 1, 15);
            return { start: formatISODate(start), end: formatISODate(end), payDate: formatISODate(payDate), label: `16-${end.getDate()} ${getMonthName(month)} ${year}` };
        }
    }

    function getWeekRange(dateStr) {
        const date = new Date(dateStr + 'T12:00:00');
        const dayOfWeek = date.getDay(); // 0=Sun
        const monday = new Date(date);
        monday.setDate(date.getDate() - ((dayOfWeek + 6) % 7)); // go back to Monday
        const sunday = new Date(monday);
        sunday.setDate(monday.getDate() + 6);
        return { start: formatISODate(monday), end: formatISODate(sunday) };
    }

    function getMonthRange(dateStr) {
        const date = new Date(dateStr + 'T12:00:00');
        const start = new Date(date.getFullYear(), date.getMonth(), 1);
        const end = new Date(date.getFullYear(), date.getMonth() + 1, 0);
        return { start: formatISODate(start), end: formatISODate(end), label: `${getMonthName(date.getMonth())} ${date.getFullYear()}` };
    }

    function formatISODate(date) {
        // Use LOCAL date components (not UTC) to avoid timezone off-by-one issues
        const year = date.getFullYear();
        const month = String(date.getMonth() + 1).padStart(2, '0');
        const day = String(date.getDate()).padStart(2, '0');
        return `${year}-${month}-${day}`;
    }

    function getMonthName(monthIndex) {
        const months = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
        return months[monthIndex];
    }

    function renderPeriodSummary() {
        const period = getCurrentPayPeriod();
        let allEntries = [...state.entries];
        if (state.todayEntry && state.todayEntry.checkOut) {
            const alreadyIncluded = allEntries.some(e => e.date === state.todayEntry.date);
            if (!alreadyIncluded) { allEntries.push({ ...state.todayEntry }); }
        }
        const periodEntries = allEntries.filter(e => e.date >= period.start && e.date <= period.end);
        const t = sumEntriesByType(periodEntries);
        document.getElementById('period-hours').textContent = formatHours(t.totalMinutes);
        document.getElementById('period-amount').textContent = formatMoney(t.totalAmount);
        document.getElementById('period-normal-hours').textContent = formatHours(t.normalMinutes);
        document.getElementById('period-normal-amount').textContent = formatMoney(t.normalAmount);
        document.getElementById('period-holiday-hours').textContent = formatHours(t.holidayMinutes);
        document.getElementById('period-holiday-amount').textContent = formatMoney(t.holidayAmount);
        document.getElementById('period-label').textContent = `Quincena actual: ${period.label}`;
        document.getElementById('period-pay-date').textContent = `Se paga: ${formatDate(period.payDate)}`;
    }

    // Suma registros separando horas extra de día normal vs feriado/día libre
    function sumEntriesByType(entries) {
        let totalMinutes = 0, totalAmount = 0;
        let normalMinutes = 0, normalAmount = 0;
        let holidayMinutes = 0, holidayAmount = 0;
        entries.forEach(e => {
            const min = e.overtimeMinutes || 0;
            const amt = parseFloat(e.amount) || 0;
            totalMinutes += min;
            totalAmount += amt;
            if ((e.dayType || 'normal') === 'normal') {
                normalMinutes += min;
                normalAmount += amt;
            } else {
                holidayMinutes += min;
                holidayAmount += amt;
            }
        });
        return { totalMinutes, totalAmount, normalMinutes, normalAmount, holidayMinutes, holidayAmount };
    }


    // Quincenas que tienen registros, de la más reciente a la más antigua (para el selector "Otra quincena")
    function listPayPeriods(entries) {
        const map = new Map();
        entries.forEach(e => {
            if (!e.date) return;
            const p = getPayPeriodForDate(e.date);
            if (!map.has(p.start)) map.set(p.start, p);
        });
        return Array.from(map.values()).sort((a, b) => b.start.localeCompare(a.start));
    }

    function renderHistory() {
        const filter = document.getElementById('filter-period').value;
        let allEntries = [...state.entries];
        // Include today's entry in history if it has a checkout
        if (state.todayEntry && state.todayEntry.checkOut) {
            const alreadyIncluded = allEntries.some(e => e.date === state.todayEntry.date);
            if (!alreadyIncluded) { allEntries.push({ ...state.todayEntry }); }
        }

        let entries = [];
        let filterLabel = '';
        const today = getToday();

        if (filter === 'week') {
            const week = getWeekRange(today);
            entries = allEntries.filter(e => e.date >= week.start && e.date <= week.end);
            filterLabel = `Semana: ${formatDate(week.start)} - ${formatDate(week.end)}`;
        } else if (filter === 'biweekly') {
            const period = getCurrentPayPeriod();
            entries = allEntries.filter(e => e.date >= period.start && e.date <= period.end);
            filterLabel = `Quincena: ${period.label} (se paga ${formatDate(period.payDate)})`;
        } else if (filter === 'pastq') {
            // Elegir cualquier quincena con registros
            const periods = listPayPeriods(allEntries);
            const selQ = document.getElementById('filter-quincena');
            const previa = selQ.value;
            selQ.innerHTML = periods.map(p => `<option value="${p.start}">${p.label} · se paga ${formatDate(p.payDate)}</option>`).join('');
            if (periods.length === 0) {
                filterLabel = 'Todavía no hay quincenas con registros';
            } else {
                const actual = getCurrentPayPeriod();
                const porDefecto = (periods.find(p => p.start < actual.start) || periods[0]).start;
                selQ.value = periods.some(p => p.start === previa) ? previa : porDefecto;
                const sel = periods.find(p => p.start === selQ.value);
                entries = allEntries.filter(e => e.date >= sel.start && e.date <= sel.end);
                filterLabel = `Quincena: ${sel.label} (se paga ${formatDate(sel.payDate)})`;
            }
        } else if (filter === 'month') {
            const month = getMonthRange(today);
            entries = allEntries.filter(e => e.date >= month.start && e.date <= month.end);
            filterLabel = `Mes: ${month.label}`;
        } else {
            entries = [...allEntries];
            filterLabel = 'Todos los registros';
        }

        entries.sort((a, b) => b.date.localeCompare(a.date));
        document.getElementById('filter-quincena').style.display = filter === 'pastq' ? '' : 'none';

        // Show filter label
        document.getElementById('filter-label').textContent = filterLabel;

        const historyList = document.getElementById('history-list');
        if (entries.length === 0) {
            historyList.innerHTML = '<p class="empty-state">No hay registros en este período</p>';
        } else {
            historyList.innerHTML = entries.map(entry => {
                const typeLabel = entry.dayType === 'holiday-work' ? '🎉 Feriado' : (entry.dayType === 'off-day' ? '📅 Día libre' : `×${fmtFactor(state.payRules.normalOT)}`);
                return `
                <div class="history-entry ${entry.isHoliday ? 'holiday' : ''}">
                    <div>
                        <div class="entry-date">${formatDate(entry.date)} <span class="entry-type-badge">${typeLabel}</span></div>
                        <div class="entry-details">Salida: ${formatTime(entry.checkOut)}</div>
                    </div>
                    <div style="text-align: right;">
                        <div class="entry-hours">${formatHours(entry.overtimeMinutes)}</div>
                        <div class="entry-amount">${formatMoney(entry.amount)}</div>
                    </div>
                    <div class="entry-actions">
                        <button class="entry-edit" data-date="${entry.date}" title="Editar">✏️</button>
                        <button class="entry-delete" data-date="${entry.date}" title="Eliminar">🗑️</button>
                    </div>
                </div>`;
            }).join('');
        }

        let totalMinutes = 0, totalAmount = 0;
        entries.forEach(e => { totalMinutes += e.overtimeMinutes || 0; totalAmount += parseFloat(e.amount) || 0; });
        document.getElementById('total-hours').textContent = formatHours(totalMinutes);
        document.getElementById('total-amount').textContent = formatMoney(totalAmount);

        const closedSection = document.getElementById('closed-periods-section');
        const closedList = document.getElementById('closed-periods-list');
        if (state.cuts.length > 0) {
            closedSection.style.display = 'block';
            closedList.innerHTML = state.cuts.map(cut => `
                <div class="closed-period-item">
                    <div class="closed-period-header">
                        <h4>${cut.label || (cut.periodStart + ' - ' + cut.periodEnd)}</h4>
                        <span class="closed-period-pay-date">Pago: ${formatDate(cut.payDate || cut.date)}</span>
                    </div>
                    <div class="closed-period-summary">
                        <div class="closed-period-stat">
                            <span class="stat-value">${formatHours(cut.totalMinutes)}</span>
                            <span class="stat-label">Horas totales</span>
                        </div>
                        <div class="closed-period-stat">
                            <span class="stat-value stat-money">${formatMoney(cut.totalAmount)}</span>
                            <span class="stat-label">Total a pagar</span>
                        </div>
                        <div class="closed-period-stat">
                            <span class="stat-value">${cut.entriesCount}</span>
                            <span class="stat-label">Días</span>
                        </div>
                    </div>
                    <div class="closed-period-breakdown">
                        <div class="breakdown-row">
                            <span class="breakdown-name">Extra día normal (×${fmtFactor(state.payRules.normalOT)})</span>
                            <span class="breakdown-detail"><strong>${formatHours(cut.normalMinutes || 0)}</strong> · ${formatMoney(cut.normalAmount || 0)}</span>
                        </div>
                        <div class="breakdown-row">
                            <span class="breakdown-name">Feriado / día libre (×${fmtFactor(state.payRules.holidayNormal)}, ×${fmtFactor(state.payRules.holidayExtra)}, libre ×${fmtFactor(state.payRules.dayOff)})</span>
                            <span class="breakdown-detail"><strong>${formatHours(cut.holidayMinutes || 0)}</strong> · ${formatMoney(cut.holidayAmount || 0)}</span>
                        </div>
                    </div>
                </div>`).join('');
        } else { closedSection.style.display = 'none'; }
    }

    function updateRatePreview(salary, currency) {
        const salaryInfo = document.getElementById('salary-info');
        if (!(salary > 0)) { salaryInfo.style.display = 'none'; return; }
        salaryInfo.style.display = 'block';
        const base = salary / 240;
        const r = readRuleInputs() || state.payRules;
        const f = (x) => `${currency}${x.toFixed(2)}`;
        document.getElementById('rate-simple').textContent = f(base);
        document.getElementById('rate-150').textContent = f(base * r.normalOT);
        document.getElementById('rate-double').textContent = f(base * r.holidayNormal);
        document.getElementById('rate-triple').textContent = f(base * r.holidayExtra);
        document.getElementById('rate-dayoff').textContent = f(base * r.dayOff);
        document.getElementById('lbl-normal-ot').textContent = fmtFactor(r.normalOT);
        document.getElementById('lbl-holiday-normal').textContent = fmtFactor(r.holidayNormal);
        document.getElementById('lbl-holiday-extra').textContent = fmtFactor(r.holidayExtra);
        document.getElementById('lbl-day-off').textContent = fmtFactor(r.dayOff);
    }

    // Lee los factores escritos en pantalla; devuelve null si alguno no es valido
    function readRuleInputs() {
        const ids = { normalOT: 'rule-normal-ot', holidayNormal: 'rule-holiday-normal', holidayExtra: 'rule-holiday-extra', dayOff: 'rule-day-off' };
        const out = {};
        for (const k of Object.keys(ids)) {
            const v = parseFloat(document.getElementById(ids[k]).value);
            if (!isFinite(v) || v < 0 || v > 10) return null;
            out[k] = v;
        }
        return out;
    }

    function renderSalaryHistory() {
        const box = document.getElementById('salary-history-list');
        const h = state.salaryHistory;
        if (!h || h.length === 0) { box.innerHTML = '<p class="help-text">Todavía no hay historial.</p>'; return; }
        const cur = state.settings.currency || '$';
        box.innerHTML = h.map((x, i) => `
            <div class="history-entry" style="align-items:center;">
                <div>
                    <div class="entry-date">${x.from === '2000-01-01' ? 'Desde el inicio' : 'Desde ' + formatDate(x.from)}</div>
                    <div class="entry-details">${cur}${(x.salary || 0).toFixed(2)} · ${formatTime(x.workStart)} a ${formatTime(x.workEnd)}</div>
                </div>
                <div class="entry-actions">
                    ${i > 0 ? `<button class="entry-delete salary-history-del" data-from="${x.from}" title="Quitar este cambio">🗑</button>` : ''}
                </div>
            </div>`).join('');
    }

    function renderSettings() {
        document.getElementById('work-start').value = state.settings.workStart;
        document.getElementById('work-end').value = state.settings.workEnd;
        document.getElementById('salary').value = state.settings.salary || '';
        document.getElementById('currency').value = state.settings.currency || '$';
        const eff = document.getElementById('settings-effective-from');
        if (!eff.value) eff.value = getToday();

        const dayCheckboxes = document.querySelectorAll('.days-grid input[type="checkbox"]');
        dayCheckboxes.forEach(cb => { cb.checked = state.settings.workDays.includes(parseInt(cb.value)); });

        document.getElementById('rule-normal-ot').value = state.payRules.normalOT;
        document.getElementById('rule-holiday-normal').value = state.payRules.holidayNormal;
        document.getElementById('rule-holiday-extra').value = state.payRules.holidayExtra;
        document.getElementById('rule-day-off').value = state.payRules.dayOff;

        updateRatePreview(state.settings.salary, state.settings.currency || '$');
        renderSalaryHistory();

        if (state.user) {
            document.getElementById('user-email').textContent = state.user.email;
            document.getElementById('settings-email').textContent = state.user.email;
        }
    }

    // Tras cambiar historial o factores: sincroniza lo vigente, guarda y recalcula todo
    async function applyPayChanges() {
        const vigente = settingsFor(getToday());
        state.settings.salary = vigente.salary;
        state.settings.workStart = vigente.workStart;
        state.settings.workEnd = vigente.workEnd;
        await saveSettings();
        await recalcEntries();
        await recalcClosedPeriods();
        renderAll();
    }


    // ---- Modal for Add/Edit ----
    function openModal(entry) {
        const modal = document.getElementById('entry-modal');
        modal.style.display = 'flex';
        
        if (entry) {
            // Editing existing
            editingDate = entry.date;
            document.getElementById('modal-title').textContent = 'Editar Registro';
            document.getElementById('modal-date').value = entry.date;
            document.getElementById('modal-checkin').value = entry.checkIn || state.settings.workStart;
            document.getElementById('modal-checkout').value = entry.checkOut || '';
            document.getElementById('modal-day-type').value = entry.dayType || (entry.isHoliday ? 'holiday-work' : 'normal');
        } else {
            // Adding new
            editingDate = null;
            document.getElementById('modal-title').textContent = 'Agregar Registro';
            document.getElementById('modal-date').value = getToday();
            document.getElementById('modal-checkin').value = state.settings.workStart;
            document.getElementById('modal-checkout').value = '';
            document.getElementById('modal-day-type').value = getAutoDayType(getToday());
        }
        updateModalDayHint();
        updateModalPreview();
    }

    // Muestra por qué se sugiere ese tipo de día para la fecha elegida en el modal
    function updateModalDayHint() {
        const date = document.getElementById('modal-date').value;
        document.getElementById('modal-day-hint').textContent = date ? describeAutoDayType(date) : '';
    }

    // Al cambiar la fecha en el modal, se vuelve a sugerir el tipo de día según horario y feriados
    function onModalDateChange() {
        const date = document.getElementById('modal-date').value;
        if (date) document.getElementById('modal-day-type').value = getAutoDayType(date);
        updateModalDayHint();
        updateModalPreview();
    }

    function closeModal() {
        document.getElementById('entry-modal').style.display = 'none';
        editingDate = null;
    }

    function updateModalPreview() {
        const checkin = document.getElementById('modal-checkin').value;
        const checkout = document.getElementById('modal-checkout').value;
        const dayType = document.getElementById('modal-day-type').value;
        const preview = document.getElementById('modal-preview');

        if (!checkin || !checkout || getHourlyRate(document.getElementById('modal-date').value || getToday()) <= 0) {
            preview.innerHTML = '<p class="help-text">Ingresa horas de entrada y salida para ver el cálculo</p>';
            return;
        }

        const breakdown = getEntryBreakdown(dayType, checkin, checkout, document.getElementById('modal-date').value || getToday());

        let html = '<div class="modal-preview-content">';
        if (dayType === 'off-day') {
            html += `<p><strong>Día libre:</strong> Todas las horas a ×${fmtFactor(state.payRules.dayOff)}</p>`;
        } else if (dayType === 'holiday-work') {
            html += `<p><strong>Feriado:</strong> Horas normales a ×${fmtFactor(state.payRules.holidayNormal)} + extras a ×${fmtFactor(state.payRules.holidayExtra)}</p>`;
        }
        breakdown.lines.forEach(l => { html += `<p>${l}</p>`; });
        html += `<p class="preview-total">Total: <strong>${formatMoney(breakdown.total)}</strong></p>`;
        html += '</div>';
        preview.innerHTML = html;
    }

    async function saveModalEntry() {
        const date = document.getElementById('modal-date').value;
        const checkIn = document.getElementById('modal-checkin').value;
        const checkOut = document.getElementById('modal-checkout').value;
        const dayType = document.getElementById('modal-day-type').value;

        if (!date || !checkIn || !checkOut) { showToast('Completa todos los campos'); return; }

        const breakdown = getEntryBreakdown(dayType, checkIn, checkOut, date);

        const entry = {
            date, checkIn, checkOut, dayType,
            isHoliday: dayType !== 'normal',
            overtimeMinutes: breakdown.overtimeMinutes, amount: breakdown.total
        };

        await saveEntry(entry);

        // Update local state
        if (date === getToday()) {
            state.todayEntry = entry;
        } else {
            state.entries = state.entries.filter(e => e.date !== date);
            if (breakdown.total > 0) { state.entries.push(entry); }
        }

        closeModal();
        renderAll();
        showToast(editingDate ? 'Registro actualizado ☁️' : 'Registro agregado ☁️');
    }


    // ---- Event Handlers ----
    function initEventListeners() {
        // Auth
        document.getElementById('btn-login').addEventListener('click', handleLogin);
        document.getElementById('btn-register').addEventListener('click', handleRegister);
        document.getElementById('btn-logout').addEventListener('click', handleLogout);
        document.getElementById('btn-logout-settings').addEventListener('click', handleLogout);

        // Toggle password visibility
        document.getElementById('btn-toggle-password').addEventListener('click', () => {
            const pwField = document.getElementById('auth-password');
            const btn = document.getElementById('btn-toggle-password');
            if (pwField.type === 'password') {
                pwField.type = 'text';
                btn.textContent = '🙈';
                btn.title = 'Ocultar contraseña';
            } else {
                pwField.type = 'password';
                btn.textContent = '👁️';
                btn.title = 'Ver contraseña';
            }
        });
        document.getElementById('auth-password').addEventListener('keypress', (e) => { if (e.key === 'Enter') handleLogin(); });
        document.getElementById('auth-email').addEventListener('keypress', (e) => { if (e.key === 'Enter') document.getElementById('auth-password').focus(); });

        // Navigation
        document.querySelectorAll('.nav-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                const tab = btn.dataset.tab;
                document.querySelectorAll('.nav-btn').forEach(b => b.classList.remove('active'));
                document.querySelectorAll('.tab-content').forEach(t => t.classList.remove('active'));
                btn.classList.add('active');
                document.getElementById(`tab-${tab}`).classList.add('active');
            });
        });

        // Show/hide check-in field based on day type
        document.getElementById('day-type').addEventListener('change', () => {
            homeDayTypeManual = true; // ella lo cambió a mano: no volver a pisarlo
            updateHomeCheckinVisibility();
        });

        // Check Out (today) - uses current time
        document.getElementById('btn-check-out').addEventListener('click', async () => {
            const checkOutTime = getCurrentTime();
            const dayType = document.getElementById('day-type').value;
            const checkIn = (dayType !== 'normal' && document.getElementById('home-checkin').value) 
                ? document.getElementById('home-checkin').value 
                : state.settings.workStart;
            const breakdown = getEntryBreakdown(dayType, checkIn, checkOutTime, getToday());

            const entry = {
                date: getToday(), checkIn, checkOut: checkOutTime,
                dayType, isHoliday: dayType !== 'normal',
                overtimeMinutes: breakdown.overtimeMinutes, amount: breakdown.total
            };

            state.todayEntry = entry;
            await saveEntry(entry);

            // Also add to entries list for history
            state.entries = state.entries.filter(e => e.date !== entry.date);
            if (breakdown.total > 0) { state.entries.push(entry); }

            renderAll();
            if (breakdown.total > 0) {
                showToast(`Check out! ${formatMoney(breakdown.total)}`);
            } else {
                showToast('Check out registrado. No hubo horas extra.');
            }
        });

        // Save Settings
        document.getElementById('btn-save-settings').addEventListener('click', async () => {
            const workStart = document.getElementById('work-start').value || '06:00';
            const workEnd = document.getElementById('work-end').value || '15:00';
            const salary = parseFloat(document.getElementById('salary').value) || 0;
            const desde = document.getElementById('settings-effective-from').value || getToday();
            const rules = readRuleInputs();
            if (!rules) { showToast('Revisa los factores de pago: deben ser números entre 0 y 10'); return; }

            // ¿Cambió el salario o el horario respecto a lo vigente en la fecha indicada?
            const vigenteEnDesde = settingsFor(desde);
            const hayHistorial = state.salaryHistory.length > 0;
            const cambio = !hayHistorial || Math.abs((vigenteEnDesde.salary || 0) - salary) > 0.0001
                || vigenteEnDesde.workStart !== workStart || vigenteEnDesde.workEnd !== workEnd;
            if (cambio && !state.historyColumnsOk) {
                showToast('Primero falta ejecutar el SQL de historial de salario en Supabase. No se cambió nada.');
                return;
            }
            if (cambio) {
                const from = hayHistorial ? desde : '2000-01-01';
                const nuevo = { from, salary, workStart, workEnd };
                state.salaryHistory = state.salaryHistory.filter(x => x.from !== from);
                state.salaryHistory.push(nuevo);
                state.salaryHistory.sort((a, b) => a.from.localeCompare(b.from));
                // Lo anterior a la primera fecha usa el primer valor del historial
                state.salaryHistory[0].from = '2000-01-01';
            }

            state.payRules = rules;
            state.settings.currency = document.getElementById('currency').value || '$';
            const workDays = [];
            document.querySelectorAll('.days-grid input[type="checkbox"]:checked').forEach(cb => { workDays.push(parseInt(cb.value)); });
            state.settings.workDays = workDays;
            await applyPayChanges();
        });

        // Salary live preview
        const refreshPreview = () => updateRatePreview(parseFloat(document.getElementById('salary').value) || 0, document.getElementById('currency').value || '$');
        document.getElementById('salary').addEventListener('input', refreshPreview);
        document.getElementById('currency').addEventListener('input', refreshPreview);
        ['rule-normal-ot', 'rule-holiday-normal', 'rule-holiday-extra', 'rule-day-off'].forEach(id => {
            document.getElementById(id).addEventListener('input', refreshPreview);
        });
        document.getElementById('btn-reset-rules').addEventListener('click', () => {
            document.getElementById('rule-normal-ot').value = DEFAULT_PAY_RULES.normalOT;
            document.getElementById('rule-holiday-normal').value = DEFAULT_PAY_RULES.holidayNormal;
            document.getElementById('rule-holiday-extra').value = DEFAULT_PAY_RULES.holidayExtra;
            document.getElementById('rule-day-off').value = DEFAULT_PAY_RULES.dayOff;
            refreshPreview();
        });
        document.getElementById('salary-history-list').addEventListener('click', async (ev) => {
            const btn = ev.target.closest('.salary-history-del');
            if (!btn) return;
            const from = btn.dataset.from;
            if (!confirm('¿Quitar este cambio de salario/horario? Los registros de ese período se recalcularán con el salario anterior.')) return;
            state.salaryHistory = state.salaryHistory.filter(x => x.from !== from);
            if (state.salaryHistory.length > 0) state.salaryHistory[0].from = '2000-01-01';
            await applyPayChanges();
        });

        // Add entry button
        document.getElementById('btn-add-entry').addEventListener('click', () => { openModal(null); });

        // Edit/Delete entry from history
        document.getElementById('history-list').addEventListener('click', async (e) => {
            const editBtn = e.target.closest('.entry-edit');
            const deleteBtn = e.target.closest('.entry-delete');
            if (editBtn) {
                const date = editBtn.dataset.date;
                let entry = state.entries.find(en => en.date === date);
                // Also check todayEntry
                if (!entry && state.todayEntry && state.todayEntry.date === date) {
                    entry = state.todayEntry;
                }
                if (entry) openModal(entry);
            }
            if (deleteBtn) {
                const date = deleteBtn.dataset.date;
                if (confirm('¿Eliminar este registro?')) {
                    await deleteEntry(date);
                    state.entries = state.entries.filter(en => en.date !== date);
                    if (state.todayEntry && state.todayEntry.date === date) {
                        state.todayEntry = null;
                    }
                    renderAll();
                    showToast('Registro eliminado');
                }
            }
        });

        // Close biweekly period
        document.getElementById('btn-close-period').addEventListener('click', async () => {
            const period = getCurrentPayPeriod();
            let allEntries = [...state.entries];
            if (state.todayEntry && state.todayEntry.checkOut) {
                const alreadyIncluded = allEntries.some(e => e.date === state.todayEntry.date);
                if (!alreadyIncluded) { allEntries.push({ ...state.todayEntry }); }
            }
            const periodEntries = allEntries.filter(e => e.date >= period.start && e.date <= period.end);

            if (periodEntries.length === 0) {
                showToast('No hay registros en esta quincena para cerrar');
                return;
            }

            // Check if this period is already closed
            const alreadyClosed = state.cuts.some(c => c.periodStart === period.start && c.periodEnd === period.end);
            if (alreadyClosed) {
                showToast('Esta quincena ya fue cerrada');
                return;
            }

            const t = sumEntriesByType(periodEntries);

            if (!confirm(`¿Cerrar quincena ${period.label}?\n\nExtra día normal: ${formatHours(t.normalMinutes)} = ${formatMoney(t.normalAmount)}\nFeriado/día libre: ${formatHours(t.holidayMinutes)} = ${formatMoney(t.holidayAmount)}\n\nTotal: ${formatHours(t.totalMinutes)} = ${formatMoney(t.totalAmount)}\nDías con extras: ${periodEntries.length}`)) {
                return;
            }

            const cut = {
                date: getToday(),
                periodStart: period.start,
                periodEnd: period.end,
                payDate: period.payDate,
                label: period.label,
                totalMinutes: t.totalMinutes,
                totalAmount: t.totalAmount,
                normalMinutes: t.normalMinutes,
                normalAmount: t.normalAmount,
                holidayMinutes: t.holidayMinutes,
                holidayAmount: t.holidayAmount,
                entriesCount: periodEntries.length
            };

            await saveCut(cut);
            state.cuts.unshift(cut);
            renderAll();
            showToast(`Quincena cerrada: ${formatMoney(t.totalAmount)}`);
        });

        // Filter
        document.getElementById('filter-period').addEventListener('change', () => { renderHistory(); });
        document.getElementById('filter-quincena').addEventListener('change', () => { renderHistory(); });

        // Reset today's entry
        document.getElementById('btn-reset-today').addEventListener('click', async () => {
            if (confirm('¿Borrar el registro de hoy?')) {
                await deleteEntry(getToday());
                state.todayEntry = null;
                state.entries = state.entries.filter(e => e.date !== getToday());
                renderAll();
                showToast('Registro de hoy borrado');
            }
        });

        // Modal events
        document.getElementById('btn-modal-cancel').addEventListener('click', closeModal);
        document.getElementById('btn-modal-save').addEventListener('click', saveModalEntry);
        document.querySelector('.modal-backdrop').addEventListener('click', closeModal);
        document.getElementById('modal-date').addEventListener('change', onModalDateChange);
        document.getElementById('modal-checkin').addEventListener('input', updateModalPreview);
        document.getElementById('modal-checkout').addEventListener('input', updateModalPreview);
        document.getElementById('modal-day-type').addEventListener('change', updateModalPreview);
    }


    // ---- PWA Service Worker ----
    if ('serviceWorker' in navigator) {
        window.addEventListener('load', () => {
            navigator.serviceWorker.register('sw.js')
                .then(reg => console.log('SW registered:', reg.scope))
                .catch(err => console.log('SW registration failed:', err));
        });
    }

    // ---- Auth State Listener ----
    supabase.auth.onAuthStateChange(async (event, session) => {
        if (session && session.user) {
            state.user = session.user;
            showAppScreen();
            await loadUserData();
        } else {
            state.user = null;
            showAuthScreen();
        }
        showLoading(false);
    });

    // ---- Initialize ----
    function init() {
        showLoading(true);
        initEventListeners();
        loadSavedCredentials();
        supabase.auth.getSession().then(({ data: { session } }) => {
            if (session && session.user) {
                state.user = session.user;
                showAppScreen();
                loadUserData();
            } else {
                showLoading(false);
                showAuthScreen();
            }
        });
    }

    document.addEventListener('DOMContentLoaded', init);
})();
