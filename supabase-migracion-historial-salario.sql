-- ============================================
-- Control de Horas Extra: historial de salario/horario y factores de pago
-- Ejecutar UNA vez en Supabase > SQL Editor. Solo AGREGA columnas: no borra ni cambia datos.
-- Es seguro repetirlo.
-- ============================================

-- Historial de salario y horario con su fecha de inicio (para que subir el salario no cambie los dias anteriores)
ALTER TABLE user_settings ADD COLUMN IF NOT EXISTS salary_history jsonb;

-- Factores de pago editables (extra dia normal, feriado normal, feriado extra, dia libre)
ALTER TABLE user_settings ADD COLUMN IF NOT EXISTS pay_rules jsonb;

-- Para que la API reconozca las columnas nuevas de inmediato
NOTIFY pgrst, 'reload schema';
