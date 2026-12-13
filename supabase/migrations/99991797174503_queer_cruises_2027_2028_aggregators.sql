-- Superseded, intentionally empty.
--
-- This version first held the aggregator cruise import. Its db push was cut
-- off after about two minutes (FATAL :timeout while creating the new port
-- cities in one statement), so it never applied. The import now lives in
-- 99991797180023 .. 99991797180036 (port cities in parts) and
-- 99991797180038 (the load). The file stays so the version keeps a repo
-- file and db push records it as a no-op.

select 1;
