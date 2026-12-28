-- SIN APLICAR (28 dic 2026). El buscador de la portada del Mapa, y el "¿quisiste decir?" del Registro.
-- Probado como SELECT con 216 búsquedas reales antes de escribirse como función.
--
-- Qué arregla en mapa_buscar (misma firma, mismas columnas: api/public.ts no cambia):
--   1. El pueblo no se buscaba: "farmacia amiga cabo rojo" enseñaba la Marina de Puerto Real y un técnico de aire.
--   2. Si no salía exacto, enseñaba CUALQUIER ficha que tuviera una de las palabras.
--   3. 1,347 hogares de ancianos no salían nunca, porque no tienen slug (su página abre por id).
--   4. Errores de dedo, palabras pegadas ("cmart", "sandwichhouse") y teléfonos daban cero.
--   5. "refrigeración" no encontraba "Refrigeración y AC": el acento cambia la raíz de la palabra.
--   6. Un negocio que solo menciona la palabra ("mecánico marino") ya no sale antes que los mecánicos.
--      OJO: esto mueve a los auspiciadores. Siguen primero, pero entre los que sí hacen ese trabajo.
--
-- Revertir: supabase/revertir/20261228_buscador_revertir.sql

create or replace function public.mapa_buscar(q text, lim integer default 12)
returns table(slug text, name text, category text, subcategory text, municipality text, phone text, address text,
              google_rating numeric, is_featured boolean, lat double precision, lon double precision, alcance text)
language sql
stable
set search_path to 'public', 'extensions'
as $function$
WITH prep AS MATERIALIZED (
  SELECT trim(regexp_replace(regexp_replace(
           replace(replace(lower(public.immutable_unaccent(left(coalesce(q, ''), 120))), '''', ''), '’', ''),
           '[^a-z0-9]+', ' ', 'g'), '\ycaborojo\y', 'cabo rojo', 'g')) AS t,
         regexp_replace(coalesce(q, ''), '\D', '', 'g') AS dig
),
-- 1. El pueblo se separa: es un sitio, no parte del nombre del negocio.
pueblo AS MATERIALIZED (
  SELECT m.muni, m.n
  FROM prep, LATERAL (
    SELECT x AS muni, lower(public.immutable_unaccent(x)) AS n FROM unnest(ARRAY[
      'Adjuntas','Aguada','Aguadilla','Aguas Buenas','Aibonito','Añasco','Arecibo','Arroyo','Barceloneta','Barranquitas','Bayamón','Cabo Rojo','Caguas','Camuy','Canóvanas','Carolina','Cataño','Cayey','Ceiba','Ciales','Cidra','Coamo','Comerío','Corozal','Culebra','Dorado','Fajardo','Florida','Guánica','Guayama','Guayanilla','Guaynabo','Gurabo','Hatillo','Hormigueros','Humacao','Isabela','Jayuya','Juana Díaz','Juncos','Lajas','Lares','Las Marías','Las Piedras','Loíza','Luquillo','Manatí','Maricao','Maunabo','Mayagüez','Moca','Morovis','Naguabo','Naranjito','Orocovis','Patillas','Peñuelas','Ponce','Quebradillas','Rincón','Río Grande','Sabana Grande','Salinas','San Germán','San Juan','San Lorenzo','San Sebastián','Santa Isabel','Toa Alta','Toa Baja','Trujillo Alto','Utuado','Vega Alta','Vega Baja','Vieques','Villalba','Yabucoa','Yauco']) x
  ) m
  WHERE ' ' || prep.t || ' ' LIKE '% ' || m.n || ' %' AND prep.t <> m.n
  ORDER BY length(m.n) DESC LIMIT 1
),
-- 2. Las palabras que dicen algo (sin "teléfono", "horario", "dra", "de"...).
base AS MATERIALIZED (
  SELECT trim(regexp_replace(
           CASE WHEN pu.n IS NULL THEN pr.t ELSE regexp_replace(pr.t, '\y' || pu.n || '\y', ' ') END,
           '\y(puerto rico|cerca de mi|near me|numero de telefono|horario de hoy)\y', ' ', 'g')) AS c,
         pr.t, pr.dig, pu.muni, pu.n AS pn
  FROM prep pr LEFT JOIN pueblo pu ON true
),
sueltas AS MATERIALIZED (
  SELECT DISTINCT w, w = ANY (ARRAY['de','la','el','los','las','en','y','e','del','para','por','con','a','al','un','una','o','mi','me','que','es','se','su','the','of','and','in','dr','dra','doctor','doctora','telefono','telefonos','tel','numero','horario','horarios','direccion','donde','esta','ubicado','ubicada','queda','abierto','hoy','ahora','fotos','pr','inc','llc','corto','plazo','mejor','mejores','tecnico','tecnicos','servicio','servicios']) AS vacia
  FROM base, regexp_split_to_table(base.c, '\s+') w WHERE length(w) >= 1
),
pal AS MATERIALIZED (
  -- Hay fichas con la categoría en inglés ("mechanic"): la palabra en español las busca también.
  -- Y el buscador quita los acentos, pero la raíz de "refrigeración" y la de "refrigeracion" no es la misma: van las 2.
  SELECT w, NULLIF(plainto_tsquery('spanish', w)
           || plainto_tsquery('spanish', regexp_replace(regexp_replace(w, '([cs])ion$', '\1ión'), '(er|log|graf|om)ia(s?)$', '\1ía\2')) || coalesce((
           SELECT string_agg(plainto_tsquery('spanish', en)::text, ' | ')::tsquery
           FROM (VALUES ('mecanic','mechanic'),('ferreteri','hardware'),('abogad','lawyer'),('abogad','legal'),('belleza','beauty'),
                        ('supermercad','supermarket'),('panaderi','bakery'),('gimnasi','gym'),('escuela','school'),('iglesia','church'),
                        ('muebl','furniture'),('banco','bank'),('contador','accounting'),('contab','accounting'),
                        ('restaurant','restaurant'),('restaurant','restaurante'),('florist','florist'),
                        ('shop','store'),('envejecient','ancianos'),('cuido','ancianos')) k(es, en)
           WHERE w LIKE k.es || '%'), ''::tsquery), ''::tsquery) AS tq
  FROM (
    SELECT w FROM sueltas WHERE NOT vacia AND (length(w) >= 2 OR w ~ '[0-9]')
    UNION
    SELECT w FROM sueltas WHERE length(w) >= 2 AND NOT EXISTS (SELECT 1 FROM sueltas WHERE NOT vacia AND (length(w) >= 2 OR w ~ '[0-9]'))
  ) z
  LIMIT 8
),
conf AS MATERIALIZED (
  SELECT b.*, (SELECT count(*) FROM pal) AS n FROM base b
),
vivos AS (
  SELECT p.id, p.name, p.municipality, p.subcategory, p.search_vector, p.phone_digits
  FROM public.places p
  WHERE p.visibility = 'published' AND p.status = 'open' AND (p.slug IS NOT NULL OR p.subcategory = 'hogar de ancianos') -- 1,347 hogares no tienen slug: abren por id
),
-- 0. Escribieron un teléfono.
tel AS MATERIALIZED (
  SELECT v.id FROM vivos v, conf
  WHERE length(conf.dig) IN (7, 10, 11) AND conf.t ~ '^[0-9 ]+$'
    AND v.phone_digits LIKE '%' || right(conf.dig, 10)
  LIMIT 12
),
-- 3. Qué ficha tiene cada palabra, en el nombre o en lo que hace.
toca AS MATERIALIZED (
  SELECT v.id, pal.w, v.subcategory,
         (' ' || regexp_replace(replace(lower(public.immutable_unaccent(v.name)), '''', ''), '[^a-z0-9]+', ' ', 'g')) AS nm,
         pal.tq IS NOT NULL AND v.search_vector @@ pal.tq AS vec
  FROM pal, LATERAL ( -- en 2 mitades, para que cada una use su índice (juntas con OR leían la tabla entera: 130 ms por palabra)
    SELECT p.id, p.name, p.subcategory, p.search_vector FROM public.places p
    WHERE lower(public.immutable_unaccent(p.name)) LIKE '%' || pal.w || '%'
      AND p.visibility = 'published' AND p.status = 'open' AND (p.slug IS NOT NULL OR p.subcategory = 'hogar de ancianos')
    UNION ALL
    SELECT p.id, p.name, p.subcategory, p.search_vector FROM public.places p
    WHERE p.search_vector @@ pal.tq AND lower(public.immutable_unaccent(p.name)) NOT LIKE '%' || pal.w || '%'
      AND p.visibility = 'published' AND p.status = 'open' AND (p.slug IS NOT NULL OR p.subcategory = 'hogar de ancianos')
  ) v
  WHERE NOT EXISTS (SELECT 1 FROM tel)
),
toca2 AS MATERIALIZED (
  SELECT id, w, vec, subcategory,
         CASE WHEN nm || ' ' LIKE '% ' || w || ' %' THEN 3
              WHEN nm LIKE '% ' || w || '%' THEN 2
              WHEN length(w) >= 4 AND nm LIKE '%' || w || '%' THEN 1 ELSE 0 END AS en_nombre
  FROM toca
),
buenas AS MATERIALIZED (SELECT * FROM toca2 WHERE vec OR en_nombre > 0),
todas AS MATERIALIZED (
  SELECT b.id, bool_and(b.en_nombre >= 1) AS nombre, sum(b.en_nombre) AS pts
  FROM buenas b, conf GROUP BY b.id, conf.n HAVING count(DISTINCT b.w) = conf.n
),
-- 4. Lo escribieron pegado o con guion ("cmart", "sandwichhouse").
pegado AS MATERIALIZED (
  SELECT v.id, true AS nombre, 9 AS pts FROM vivos v, conf
  WHERE NOT EXISTS (SELECT 1 FROM tel) AND NOT EXISTS (SELECT 1 FROM todas)
    AND length(replace(conf.c, ' ', '')) >= 5
    AND translate(lower(public.immutable_unaccent(v.name)), ' -.,&/''’', '') LIKE '%' || replace(conf.c, ' ', '') || '%'
    AND regexp_replace(lower(public.immutable_unaccent(v.name)), '[^a-z0-9]+', ' ', 'g')
        ~ ('\m' || regexp_replace(replace(conf.c, ' ', ''), '(.)', '\1 ?', 'g') || '\M')
  LIMIT 40
),
-- 5. Error de dedo: solo para las palabras que no existen en ninguna ficha.
huerfanas AS MATERIALIZED (
  SELECT pal.w FROM pal
  WHERE length(pal.w) >= 4 AND pal.w !~ '[0-9]'
    AND NOT EXISTS (SELECT 1 FROM todas) AND NOT EXISTS (SELECT 1 FROM pegado) AND NOT EXISTS (SELECT 1 FROM tel)
    AND NOT EXISTS (SELECT 1 FROM buenas b WHERE b.w = pal.w)
),
dedo AS MATERIALIZED (
  SELECT DISTINCT v.id, h.w, false AS vec, v.subcategory, 2 AS en_nombre
  FROM huerfanas h JOIN vivos v
    ON word_similarity(h.w, lower(public.immutable_unaccent(v.name))) >= 0.36
  WHERE EXISTS (
    SELECT 1 FROM regexp_split_to_table(regexp_replace(lower(public.immutable_unaccent(v.name)), '[-'']', '', 'g'), '[^a-z0-9]+') tk
    WHERE left(tk, 1) = left(h.w, 1) AND abs(length(tk) - length(h.w)) <= 2
      AND levenshtein_less_equal(tk, h.w, CASE WHEN length(h.w) >= 7 THEN 2 ELSE 1 END) <= CASE WHEN length(h.w) >= 7 THEN 2 ELSE 1 END)
),
amplio AS MATERIALIZED (
  SELECT * FROM buenas WHERE NOT EXISTS (SELECT 1 FROM todas) AND NOT EXISTS (SELECT 1 FROM pegado)
  UNION ALL SELECT * FROM dedo
),
-- "farmacia", "hogar", "fisiatra": la palabra que dice QUÉ busca. Si no está, no es lo que pidió.
peso AS MATERIALIZED (
  SELECT pal.w, ln(34000.0 / (1 + count(a.id))) AS k, count(a.id) AS veces,
         count(*) FILTER (WHERE pal.tq IS NOT NULL AND to_tsvector('spanish', coalesce(a.subcategory, '')) @@ pal.tq) >= 5 AS tipo
  FROM pal LEFT JOIN amplio a ON a.w = pal.w GROUP BY pal.w, pal.tq
),
parcial AS MATERIALIZED (
  SELECT a.id, count(DISTINCT a.w) AS c, bool_and(a.en_nombre >= 1) AS nombre, sum(a.en_nombre) AS pts,
         sum(pe.k) / NULLIF((SELECT sum(k) FROM peso), 0) AS parte,
         count(*) FILTER (WHERE a.en_nombre >= 2 AND length(a.w) >= 4) AS en_nom,
         count(*) FILTER (WHERE pe.tipo) AS tipos,
         bool_or(a.en_nombre = 3 AND pe.veces <= 8) AS raro,
         bool_and(NOT a.vec AND NOT EXISTS (SELECT 1 FROM buenas b WHERE b.w = a.w)) AS solo_dedo
  FROM amplio a JOIN peso pe USING (w) GROUP BY a.id
),
parcial_ok AS MATERIALIZED (
  SELECT x.* FROM parcial x, conf, (SELECT count(*) FILTER (WHERE tipo) AS t FROM peso) ti
  WHERE x.c = conf.n
     OR (NOT x.solo_dedo AND ((ti.t > 0 AND x.tipos = ti.t) OR (x.en_nom >= 2 AND x.c * 2 >= conf.n) OR x.raro
                              OR (ti.t = 0 AND x.parte >= 0.5 AND x.nombre)))
),
juntos AS MATERIALIZED (
  SELECT id, false AS nombre, 0 AS pts, 1.0 AS parte FROM tel
  UNION ALL SELECT id, nombre, pts, 1.0 FROM todas
  UNION ALL SELECT id, nombre, pts, 1.0 FROM pegado
  UNION ALL SELECT id, nombre, pts, round(parte::numeric, 2) FROM parcial_ok
            WHERE parte >= (SELECT max(parte) FROM parcial_ok) - 0.05
),
-- ¿Buscan un servicio ("aire acondicionado") o un negocio con nombre?
serv AS MATERIALIZED (SELECT count(*) FILTER (WHERE NOT nombre) >= 3 AS es FROM juntos),
orden AS (
  SELECT coalesce(p.slug, p.id::text) AS slug, p.name, p.category, p.subcategory, p.municipality, p.phone, p.contact_info, p.address,
         p.google_rating, p.is_featured, p.sponsor_weight, p.lat, p.lon,
         j.nombre, j.pts, j.parte, serv.es,
         -- ¿Es a lo que se dedica, o solo lo menciona? ("mecánico marino" no es un mecánico)
         j.nombre OR conf.c = ANY (SELECT lower(public.immutable_unaccent(tg)) FROM unnest(p.tags) tg)
           OR NOT EXISTS (SELECT 1 FROM pal WHERE pal.tq IS NULL
                          OR NOT to_tsvector('spanish', coalesce(p.subcategory, '') || ' ' || p.name) @@ pal.tq) AS oficio,
         conf.muni IS NULL OR p.municipality = conf.muni
           OR lower(public.immutable_unaccent(p.name)) LIKE '%' || conf.pn || '%' AS en_pueblo,
         regexp_replace(replace(lower(public.immutable_unaccent(p.name)), '''', ''), '[^a-z0-9]+', ' ', 'g') AS nn,
         conf.c, conf.n, conf.muni
  FROM juntos j JOIN public.places p ON p.id = j.id, serv, conf
),
fin AS (
  SELECT o.*, count(*) FILTER (WHERE en_pueblo) OVER () AS cuantos_pueblo FROM orden o
)
SELECT f.slug, f.name, f.category, f.subcategory, f.municipality,
       COALESCE(NULLIF(f.phone, ''), f.contact_info->>'phone') AS phone,
       f.address, f.google_rating, COALESCE(f.is_featured, false) AS is_featured, f.lat, f.lon,
       CASE WHEN f.municipality = 'Cabo Rojo' THEN 'cabo_rojo'
            WHEN f.municipality IN ('Mayagüez','San Germán','Lajas','Hormigueros','Sabana Grande') THEN 'oeste'
            ELSE 'pr' END AS alcance
FROM fin f
WHERE f.en_pueblo OR f.cuantos_pueblo < 3
ORDER BY
  CASE WHEN f.en_pueblo THEN 0 ELSE 1 END,
  CASE WHEN f.muni IS NOT NULL AND f.municipality = f.muni THEN 0 ELSE 1 END,
  CASE WHEN trim(f.nn) = f.c THEN 0
       WHEN NOT f.es AND f.n >= 2 AND f.nombre AND f.nn LIKE '%' || f.c || '%' THEN 1
       WHEN NOT f.es AND f.n >= 2 AND f.nombre THEN 2
       ELSE 3 END,
  f.parte DESC,
  CASE WHEN f.municipality = 'Cabo Rojo' THEN 0
       WHEN f.municipality IN ('Mayagüez','San Germán','Lajas','Hormigueros','Sabana Grande') THEN 1 ELSE 4 END
    + CASE WHEN f.oficio THEN 0 ELSE 2 END,
  CASE WHEN f.nn LIKE f.c || '%' THEN 0 ELSE 1 END,
  CASE WHEN f.n >= 2 THEN -f.pts ELSE 0 END,
  COALESCE(f.is_featured, false) DESC, COALESCE(f.sponsor_weight, 0) DESC,
  COALESCE(f.google_rating, 0) DESC, f.name
LIMIT GREATEST(1, LEAST(COALESCE(lim, 12), 50))
$function$;

-- Registro: lo mismo que registro_search_fuzzy, pero también mira los hogares licenciados por Familia y trae el id.
-- La vieja se queda como está; el código usa la vieja si esta no existe.
create or replace function public.registro_buscar_parecido(terms text[], cap integer default 40)
returns table(id uuid, name text, subcategory text, municipality text, phone text, region text, slug text)
language sql
stable
set search_path to 'public', 'extensions'
as $function$
  select p.id, p.name, p.subcategory, p.municipality, p.phone, p.region, p.slug
  from public.places p
  cross join lateral (select regexp_split_to_array(lower(public.immutable_unaccent(p.name)), '[^a-z0-9]+') ws) n
  where p.category = 'HEALTH' and p.visibility = 'published' and p.status = 'open'
    and ((p.npi is not null and p.slug is not null) or p.verification_source = 'SULME_Familia_PR')
    and coalesce(p.fuera_de_pr, false) = false
    and array_length(terms, 1) between 1 and 5
    and not exists (
      select 1 from unnest(terms) t
      where length(t) >= 2 and not exists (
        select 1 from unnest(n.ws) w
        where w = t or (length(t) >= 4 and left(w, 1) = left(t, 1) and abs(length(w) - length(t)) <= 2
          and levenshtein_less_equal(w, t, case when length(t) >= 7 then 2 else 1 end) <= case when length(t) >= 7 then 2 else 1 end)))
  order by p.name
  limit least(cap, 60)
$function$;

grant execute on function public.registro_buscar_parecido(text[], integer) to anon, authenticated, service_role;
