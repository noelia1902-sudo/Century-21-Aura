-- =====================================================================
--  Century 21 Aura · Esquema Supabase
--  Ejecutar UNA vez en: Supabase → SQL Editor → New query → Run
-- =====================================================================

create table if not exists public.propiedades (
  c21_id            text primary key,          -- ID / código de la propiedad en 21Online
  codigo            text,                      -- código visible (ej. "C21-12345")
  titulo            text,
  tipo              text,                      -- Casa, Departamento, Terreno, Local...
  operacion         text,                      -- Venta / Alquiler
  estado            text,                      -- Activa, Reservada, Vendida...
  precio            numeric,
  moneda            text,                      -- USD / PEN
  direccion         text,
  distrito          text,
  provincia         text,
  departamento      text,
  area_total        numeric,
  area_construida   numeric,
  dormitorios       integer,
  banos             numeric,
  cocheras          integer,
  agente            text,
  captado_por       text,                      -- tu nombre (configurado en el script)
  url               text,
  imagen_url        text,
  fecha_publicacion date,
  origen            text,                      -- "api" | "tabla" | "detalle"
  raw               jsonb,                     -- datos originales completos
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

create index if not exists propiedades_distrito_idx  on public.propiedades (distrito);
create index if not exists propiedades_operacion_idx on public.propiedades (operacion);
create index if not exists propiedades_captado_idx   on public.propiedades (captado_por);

-- updated_at automático
create or replace function public.set_updated_at() returns trigger
language plpgsql as $$ begin new.updated_at = now(); return new; end $$;

drop trigger if exists propiedades_updated_at on public.propiedades;
create trigger propiedades_updated_at before update on public.propiedades
for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------
--  Seguridad (RLS). La clave anon puede leer e insertar/actualizar,
--  pero NO borrar. Ver README para restringir más si lo necesitas.
-- ---------------------------------------------------------------------
alter table public.propiedades enable row level security;

drop policy if exists "anon lee"        on public.propiedades;
drop policy if exists "anon inserta"    on public.propiedades;
drop policy if exists "anon actualiza"  on public.propiedades;

create policy "anon lee"       on public.propiedades for select to anon, authenticated using (true);
create policy "anon inserta"   on public.propiedades for insert to anon, authenticated with check (true);
create policy "anon actualiza" on public.propiedades for update to anon, authenticated using (true) with check (true);

grant select, insert, update on public.propiedades to anon, authenticated;
