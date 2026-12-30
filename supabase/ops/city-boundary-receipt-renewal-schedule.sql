-- Manual operator step: activate only after explicit rollout approval,
-- default-JWT gateway + strict internal secret smoke, and exact current source proof.
-- Existing vault provisioning only. No key value in code/logs, no service-role bearer.
SELECT cron.schedule('city-boundary-receipt-renewal','0 2 * * *',$job$
 WITH gateways AS MATERIALIZED (
   SELECT decrypted_secret token FROM vault.decrypted_secrets
   WHERE name='legacy_anon_key' AND length(decrypted_secret)<=8192
     AND decrypted_secret ~ '^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$'
 ), claims AS MATERIALIZED (
   SELECT token,convert_from(decode(translate(split_part(token,'.',2),'-_','+/') ||
      repeat('=',(4-length(split_part(token,'.',2))%4)%4),'base64'),'UTF8')::jsonb payload
   FROM gateways
 ), internal AS MATERIALIZED (
   SELECT decrypted_secret secret FROM vault.decrypted_secrets
   WHERE name='internal_invoke_secret' AND nullif(decrypted_secret,'') IS NOT NULL
 )
 SELECT net.http_post(
    url:='https://xqeacpakadqfxjxjcewc.supabase.co/functions/v1/city-boundary-receipt-renewal',
    headers:=jsonb_build_object('Content-Type','application/json','Authorization','Bearer '||claims.token,'x-internal-secret',internal.secret),
    body:='{}'::jsonb,timeout_milliseconds:=120000)
 FROM claims CROSS JOIN internal
 WHERE payload->>'role'='anon' AND payload->>'iss'='supabase' AND payload->>'ref'='xqeacpakadqfxjxjcewc'
 AND CASE WHEN jsonb_typeof(payload->'exp')='number' THEN (payload->>'exp')::numeric>extract(epoch from statement_timestamp()) ELSE false END
$job$);
