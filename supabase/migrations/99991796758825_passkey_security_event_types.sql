-- secure-passkey-operations logs four event types that valid_security_event_types
-- never allowed, and log_enhanced_security_event swallows the CHECK violation,
-- so no passkey enrollment, sign-in, failure or removal was ever recorded.
-- (The function also passed p_metadata instead of p_details, fixed in the same
-- change; either defect alone was enough to record nothing.)
--
-- The list below is the live constraint (read from pg_constraint) plus the four
-- passkey types.

ALTER TABLE public.security_events DROP CONSTRAINT valid_security_event_types;
ALTER TABLE public.security_events ADD CONSTRAINT valid_security_event_types CHECK (
  event_type = ANY (ARRAY[
    'ACCOUNT_LOCKED','ADMIN_DATA_ACCESS','DATA_DELETE','DATA_EXPORT','DELETE_user_roles',
    'EMAIL_CHANGE','INSERT_user_roles','LOGIN_FAILED','LOGIN_SUCCESS','LOGOUT',
    'MFA_RECOVERY_CODE_USED','MFA_RECOVERY_RATE_LIMITED','PASSKEY_DATA_ACCESS',
    'PASSKEY_RATE_LIMIT_EXCEEDED','PASSWORD_CHANGE','PHONE_CHANGE',
    'PRIVACY_SETTINGS_UPDATED','PROFILE_SENSITIVE_UPDATE','PROFILE_UPDATE',
    'RATE_LIMIT_EXCEEDED','ROLE_ASSIGNED','ROLE_REMOVED','SUSPICIOUS_ACTIVITY',
    'UPDATE_profiles','UPDATE_user_roles',
    'PASSKEY_ENROLLED_SECURE','PASSKEY_SIGNIN_SUCCESS','PASSKEY_OPERATION_FAILED',
    'PASSKEY_REVOKED'
  ]::text[])
);

DO $verify$
DECLARE
  v_def text;
BEGIN
  SELECT pg_get_constraintdef(oid) INTO v_def
  FROM pg_constraint
  WHERE conrelid = 'public.security_events'::regclass
    AND conname = 'valid_security_event_types';
  IF v_def IS NULL OR position('PASSKEY_REVOKED' IN v_def) = 0
     OR position('PASSKEY_ENROLLED_SECURE' IN v_def) = 0 THEN
    RAISE EXCEPTION 'valid_security_event_types does not allow the passkey event types';
  END IF;
END
$verify$;
