-- Devuelve el buscador del Mapa a como estaba el 28 dic 2026 (copiado con pg_get_functiondef ese día).
CREATE OR REPLACE FUNCTION public.mapa_buscar(q text, lim integer DEFAULT 12)
 RETURNS TABLE(slug text, name text, category text, subcategory text, municipality text, phone text, address text, google_rating numeric, is_featured boolean, lat double precision, lon double precision, alcance text)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
  v_t     text := lower(public.immutable_unaccent(trim(coalesce(q, ''))));
  v_lim   int  := GREATEST(1, LEAST(COALESCE(lim, 12), 50));
  v_tsq   tsquery;
  v_found int;
BEGIN
  IF length(v_t) < 2 THEN RETURN; END IF;

  v_tsq := NULLIF(plainto_tsquery('spanish', v_t), ''::tsquery);

  FOR i IN 1..2 LOOP
    RETURN QUERY
    SELECT p.slug, p.name, p.category, p.subcategory, p.municipality,
           COALESCE(NULLIF(p.phone,''), p.contact_info->>'phone'),
           p.address, p.google_rating,
           COALESCE(p.is_featured, false),
           p.lat, p.lon,
           CASE WHEN p.municipality = 'Cabo Rojo' THEN 'cabo_rojo'
                WHEN p.municipality IN ('Mayagüez','San Germán','Lajas','Hormigueros','Sabana Grande') THEN 'oeste'
                ELSE 'pr' END
    FROM public.places p
    WHERE p.visibility = 'published'
      AND p.status = 'open'
      AND p.slug IS NOT NULL
      AND (
           lower(public.immutable_unaccent(p.name)) LIKE '%' || v_t || '%'
        OR (v_tsq IS NOT NULL AND p.search_vector @@ v_tsq)
      )
    ORDER BY
      CASE WHEN p.municipality = 'Cabo Rojo' THEN 0
           WHEN p.municipality IN ('Mayagüez','San Germán','Lajas','Hormigueros','Sabana Grande') THEN 1
           ELSE 2 END,
      CASE WHEN lower(public.immutable_unaccent(p.name)) LIKE v_t || '%' THEN 0 ELSE 1 END,
      COALESCE(p.is_featured, false) DESC,
      COALESCE(p.sponsor_weight, 0) DESC,
      COALESCE(p.google_rating, 0) DESC,
      p.name
    LIMIT v_lim;

    GET DIAGNOSTICS v_found = ROW_COUNT;
    EXIT WHEN v_found > 0 OR i = 2;

    SELECT string_agg(tq::text, ' | ')::tsquery INTO v_tsq
    FROM (
      SELECT NULLIF(plainto_tsquery('spanish', w), ''::tsquery) AS tq
      FROM unnest(string_to_array(regexp_replace(v_t, '[^a-z0-9 ]', ' ', 'g'), ' ')) AS w
      WHERE length(w) >= 3
    ) s
    WHERE tq IS NOT NULL;

    EXIT WHEN v_tsq IS NULL;
  END LOOP;
END;
$function$;

DROP FUNCTION IF EXISTS public.registro_buscar_parecido(text[], integer);
