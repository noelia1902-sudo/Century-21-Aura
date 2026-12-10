-- =====================================================================
--  Century 21 Aura · Tabla del INVENTARIO (buscador de requerimientos)
--  Ejecutar UNA vez en Supabase → SQL Editor → Run
--  Guarda las propiedades de otros asesores / inventario compartido que
--  ves en 21Online (sin datos personales), separadas de tus propiedades.
-- =====================================================================

create table if not exists public.inventario (like public.propiedades including defaults including constraints);
alter table public.inventario add primary key (c21_id);

create index if not exists inventario_distrito_idx  on public.inventario (distrito);
create index if not exists inventario_operacion_idx on public.inventario (operacion);

drop trigger if exists inventario_updated_at on public.inventario;
create trigger inventario_updated_at before update on public.inventario
for each row execute function public.set_updated_at();

alter table public.inventario enable row level security;
drop policy if exists "anon lee"       on public.inventario;
drop policy if exists "anon inserta"   on public.inventario;
drop policy if exists "anon actualiza" on public.inventario;
create policy "anon lee"       on public.inventario for select to anon, authenticated using (true);
create policy "anon inserta"   on public.inventario for insert to anon, authenticated with check (true);
create policy "anon actualiza" on public.inventario for update to anon, authenticated using (true) with check (true);
grant select, insert, update on public.inventario to anon, authenticated;

-- (Opcional) Pasar al inventario las propiedades de otros asesores que ya estaban guardadas,
-- antes de ejecutar limpieza.sql. Se quitan los datos personales.
insert into public.inventario (c21_id, codigo, titulo, tipo, operacion, estado, precio, moneda, direccion, distrito, provincia, departamento,
  area_total, area_construida, dormitorios, banos, cocheras, agente, url, imagen_url, fecha_publicacion, origen, raw)
select regexp_replace(c21_id, '^.*Id:\s*', ''), regexp_replace(codigo, '\s*Id:.*$', ''), null, tipo, operacion, estado, precio, moneda, direccion, distrito, provincia, departamento,
  area_total, area_construida, dormitorios, banos, cocheras, coalesce(agente, trim(regexp_replace(raw->>'nombreAsesor', '\s+', ' ', 'g')), raw->>'Asesor Exc.'), url, imagen_url, fecha_publicacion, origen,
  (select coalesce(jsonb_object_agg(key, value), '{}'::jsonb) from jsonb_each(raw)
    where key !~* '(e-?mail|correo|celular|telefono|^tel|telcasa|telofna|whats|vendedor|comprador|cliente|propietario|dni|documento|nacimiento)')
from public.propiedades
where c21_id ~ '\d{3,}' and operacion is not null and direccion is not null
  and coalesce(url, '') !~* '/(clientes|desarrollos|pipelines)/'
  and c21_id !~ '^900[1-5]$'   -- registros de prueba
on conflict (c21_id) do nothing;
