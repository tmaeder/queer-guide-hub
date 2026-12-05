-- PostgREST metadata refresh takes ~10.4s on this schema and repeatedly fails
-- under authenticator's 8s default, making every Data API endpoint return 503.
-- Keep service requests at their previous inherited limit before allowing
-- longer metadata queries; anon/authenticated retain their own 3s/8s limits.
alter role service_role set statement_timeout = '8s';
alter role authenticator set statement_timeout = '30s';
notify pgrst, 'reload config';
notify pgrst, 'reload schema';
