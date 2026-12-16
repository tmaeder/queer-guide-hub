-- Enable capture only for the newly managed, low-volume Festival brands table.
SET LOCAL lock_timeout = '5s';
DROP TRIGGER IF EXISTS trg_content_revision ON public.festivals;
CREATE TRIGGER trg_content_revision
AFTER INSERT OR UPDATE OR DELETE ON public.festivals
FOR EACH ROW EXECUTE FUNCTION public.log_content_revision();
UPDATE public.content_versioned_tables SET enabled = true WHERE registry_key = 'festivals';

DO $verify$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.content_versioned_tables
    WHERE registry_key = 'festivals' AND table_name = 'festivals' AND enabled)
    OR NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.festivals'::regclass
      AND tgname = 'trg_content_revision' AND NOT tgisinternal) THEN
    RAISE EXCEPTION 'Festival brand revision capture not attached';
  END IF;
END $verify$;
