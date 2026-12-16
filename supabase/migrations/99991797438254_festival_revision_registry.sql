-- Festival brands are editorial content; preserve the disabled-by-default rollout contract.
INSERT INTO public.content_versioned_tables (registry_key, table_name) VALUES
  ('festivals', 'festivals')
ON CONFLICT (registry_key) DO NOTHING;
