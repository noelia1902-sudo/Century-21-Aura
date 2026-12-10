-- Borra registros que no son propiedades (datos de clientes/propietarios y formularios vacíos)
-- que versiones anteriores del script (hasta 1.9.0) guardaron por error.
-- Ejecutar una vez en Supabase → SQL Editor.

delete from public.propiedades
where c21_id in ('182176', 'h1qd7sck')
   or raw ? 'nombrePersonaMoral'
   or (raw ? 'apellidoP' and not (raw ? 'clave' or raw ? 'Clave' or raw ? 'precioVenta'))
   or url ilike '%/propiedades/agregar%';

do $$ begin
  if to_regclass('public.inventario') is not null then
    delete from public.inventario
    where raw ? 'nombrePersonaMoral'
       or (raw ? 'apellidoP' and not (raw ? 'clave' or raw ? 'Clave' or raw ? 'precioVenta'))
       or url ilike '%/propiedades/agregar%';
  end if;
end $$;

-- Quita del borrador datos personales del propietario que quedaron en raw
update public.propiedades
set raw = raw - 'Estado Civil' - 'Representado por' - 'estadoCivil' - 'representadoPor'
where raw ?| array['Estado Civil', 'Representado por', 'estadoCivil', 'representadoPor'];
