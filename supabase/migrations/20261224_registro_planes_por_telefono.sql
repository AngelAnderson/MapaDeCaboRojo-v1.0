-- APLICADA el 26 dic 2026 (plan aprobado por Angel). En cuántos planes sale un teléfono, contando solo la
-- edición más nueva de cada plan. Solo lectura; usa pds_phones_gin. Medido: 8 a 255 ms.
-- Revertir: drop function public.registro_planes_por_telefono(text[]);
create or replace function public.registro_planes_por_telefono(tels text[])
returns table (d10 text, planes int)
language sql stable security invoker set search_path = pg_catalog, public
as $$
  with h as materialized (
    select plan, edition_date, phones from public.plan_directory_snapshot where phones && tels
  ), v as materialized (
    select z.plan, (select max(x.edition_date) from public.plan_directory_snapshot x where x.plan = z.plan) e
    from (select distinct plan from h) z
  )
  select t, count(distinct h.plan)::int
  from h join v on v.plan = h.plan and v.e = h.edition_date
  cross join lateral unnest(h.phones) t
  where t = any(tels)
  group by t
$$;
revoke all on function public.registro_planes_por_telefono(text[]) from public, anon, authenticated;
grant execute on function public.registro_planes_por_telefono(text[]) to service_role;
