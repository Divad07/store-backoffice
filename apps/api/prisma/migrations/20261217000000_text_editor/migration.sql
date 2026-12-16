-- Pages and posts are written in a text editor now: the body is HTML instead of a list of blocks.
-- "blocks" stays as it was, as a copy of the text from before the change. Nothing reads it any more.
ALTER TABLE "page" ADD COLUMN "body" TEXT NOT NULL DEFAULT '';
ALTER TABLE "blog_post" ADD COLUMN "body" TEXT NOT NULL DEFAULT '';

CREATE FUNCTION pg_temp.esc(t TEXT) RETURNS TEXT LANGUAGE sql IMMUTABLE AS $$
  SELECT replace(replace(replace(replace(coalesce(t, ''), '&', '&amp;'), '<', '&lt;'), '>', '&gt;'), '"', '&quot;')
$$;

-- An empty line starts a new paragraph, a single line break stays one.
CREATE FUNCTION pg_temp.paragraphs(t TEXT) RETURNS TEXT LANGUAGE sql IMMUTABLE AS $$
  SELECT coalesce(string_agg('<p>' || replace(pg_temp.esc(btrim(p, E' \t\n')), E'\n', '<br />') || '</p>', '' ORDER BY n), '')
  FROM regexp_split_to_table(coalesce(t, ''), '\n\s*\n') WITH ORDINALITY AS s(p, n)
  WHERE btrim(p, E' \t\n') <> ''
$$;

CREATE FUNCTION pg_temp.to_body(blocks JSONB) RETURNS TEXT LANGUAGE sql IMMUTABLE AS $$
  SELECT coalesce(string_agg(
    CASE b->>'type'
      WHEN 'heading' THEN '<h2>' || pg_temp.esc(b->>'text') || '</h2>'
      WHEN 'text' THEN pg_temp.paragraphs(b->>'text')
      WHEN 'list' THEN '<ul>' || (SELECT coalesce(string_agg('<li><p>' || pg_temp.esc(i) || '</p></li>', '' ORDER BY k), '') FROM jsonb_array_elements_text(b->'items') WITH ORDINALITY AS l(i, k)) || '</ul>'
      WHEN 'question' THEN '<h3>' || pg_temp.esc(b->>'question') || '</h3>' || pg_temp.paragraphs(b->>'answer')
      WHEN 'button' THEN '<a class="button" href="' || pg_temp.esc(b->>'link') || '">' || pg_temp.esc(b->>'label') || '</a>'
      WHEN 'image' THEN '<figure><img src="media:' || pg_temp.esc(b->>'mediaId') || '" />'
        || CASE WHEN coalesce(b->>'caption', '') <> '' THEN '<figcaption>' || pg_temp.esc(b->>'caption') || '</figcaption>' ELSE '' END || '</figure>'
    END, '' ORDER BY n), '')
  FROM jsonb_array_elements(blocks) WITH ORDINALITY AS t(b, n)
$$;

UPDATE "page" SET "body" = pg_temp.to_body("blocks") WHERE jsonb_array_length("blocks") > 0;
UPDATE "blog_post" SET "body" = pg_temp.to_body("blocks") WHERE jsonb_array_length("blocks") > 0;
