-- =====================================================================
--  Century 21 Aura · Limpieza (ejecutar UNA vez en Supabase → SQL Editor)
--  Deja SOLO las propiedades de Noelia Cuellar y quita datos personales.
--  Las versiones anteriores del extractor guardaron también clientes,
--  desarrollos y propiedades de otros asesores (con emails y teléfonos).
-- =====================================================================

-- 1) Ver qué se va a borrar (opcional: ejecuta solo este SELECT primero)
select count(*) as se_borraran
from public.propiedades
where url ilike '%/clientes/%' or url ilike '%/desarrollos/%' or url ilike '%/pipelines/%'
   or not (
     concat_ws(' ', agente, raw->>'nombreAsesor', raw->>'Asesor Exc.', raw->>'Agente Colocador', raw->>'nombreAsesorCierre') ilike '%noelia%'
     and concat_ws(' ', agente, raw->>'nombreAsesor', raw->>'Asesor Exc.', raw->>'Agente Colocador', raw->>'nombreAsesorCierre') ilike '%cuellar%'
   )
   or c21_id !~ '^[0-9]+$';   -- IDs con formato antiguo ("45079--66Id: 45079"): el extractor los vuelve a enviar bien

-- 2) Borrar
delete from public.propiedades
where url ilike '%/clientes/%' or url ilike '%/desarrollos/%' or url ilike '%/pipelines/%'
   or not (
     concat_ws(' ', agente, raw->>'nombreAsesor', raw->>'Asesor Exc.', raw->>'Agente Colocador', raw->>'nombreAsesorCierre') ilike '%noelia%'
     and concat_ws(' ', agente, raw->>'nombreAsesor', raw->>'Asesor Exc.', raw->>'Agente Colocador', raw->>'nombreAsesorCierre') ilike '%cuellar%'
   )
   or c21_id !~ '^[0-9]+$';

-- 3) Quitar datos personales de clientes (emails, teléfonos, compradores, vendedores) de lo que queda
update public.propiedades
set raw = (
  select coalesce(jsonb_object_agg(key, value), '{}'::jsonb)
  from jsonb_each(raw)
  where key !~* '(e-?mail|correo|celular|telefono|^tel|telcasa|telofna|whats|vendedor|comprador|cliente|propietario|dni|documento|nacimiento)'
)
where raw is not null;

-- 4) Completar el asesor donde faltaba
update public.propiedades
set agente = coalesce(agente, nullif(trim(regexp_replace(raw->>'nombreAsesor', '\s+', ' ', 'g')), ''), raw->>'Asesor Exc.')
where agente is null;

select c21_id, codigo, tipo, operacion, estado, precio, moneda, agente from public.propiedades order by c21_id;
