-- F03 Receivables was split into F3B, F3C, F3D, F3E, F3G and F3H, which
-- hold rows rather than F03's fixed lines, so F03's amounts can't move over.
-- Stop rather than lose any: move them to the new forms by hand first.
DO $$
DECLARE
  affected text;
BEGIN
  SELECT string_agg("period", ', ' ORDER BY "period") INTO affected
  FROM "fiyes_returns"
  WHERE jsonb_path_exists("entries", 'lax $.lines.F03.*.* ? (@ != 0)');
  IF affected IS NOT NULL THEN
    RAISE EXCEPTION 'Fiyes returns % have F03 Receivables amounts. Clear them (and enter them on the new F3 forms) before deploying.', affected;
  END IF;
END $$;

-- The rest are nil F03s: drop them; those returns now file the six new forms.
UPDATE "fiyes_returns"
SET "entries" = jsonb_set("entries", '{lines}', ("entries" -> 'lines') - 'F03')
WHERE "entries" -> 'lines' ? 'F03';
