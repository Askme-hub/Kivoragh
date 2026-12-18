-- Phase 4F: private SMS worker maintenance. No collection or pilot is enabled.
BEGIN;
CREATE OR REPLACE FUNCTION public.dine_in_sms_worker_scopes()
RETURNS uuid[] LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE scopes uuid[];
BEGIN
 -- Independent of delivery flags: revoke expired contact data and discard stale work.
 PERFORM pg_advisory_xact_lock(44195,2);
 UPDATE public.dine_in_sms_contacts SET phone=NULL,code_digest=NULL WHERE created_at<now()-interval '24 hours' AND (phone IS NOT NULL OR code_digest IS NOT NULL);
 UPDATE public.dine_in_sms_contacts SET code_digest=NULL WHERE created_at<now()-interval '10 minutes' AND code_digest IS NOT NULL;
 UPDATE public.dine_in_sms_jobs SET state='skipped' WHERE state='queued' AND created_at<now()-interval '24 hours';
 UPDATE public.dine_in_sms_jobs SET state='review' WHERE state='claimed' AND claimed_at<now()-interval '10 minutes';
 -- Delete only expired contact digests, after the 24-hour OTP limits have expired.
 DELETE FROM public.dine_in_sms_contacts WHERE created_at<now()-interval '7 days';
 SELECT COALESCE(array_agg(q.seller_id),'{}'::uuid[]) INTO scopes FROM (
 SELECT j.seller_id,min(j.created_at) AS oldest FROM public.dine_in_sms_jobs j
 JOIN public.dine_in_live_config c ON c.seller_id=j.seller_id AND c.sms_enabled
 WHERE j.state='queued' AND j.created_at>now()-interval '24 hours'
 AND (SELECT count(*) FROM public.dine_in_sms_jobs x WHERE x.seller_id=j.seller_id AND x.claimed_at>now()-interval '24 hours')<60
 GROUP BY j.seller_id ORDER BY oldest,j.seller_id LIMIT 3
 ) q;
 RETURN scopes;
END $$;
REVOKE ALL ON FUNCTION public.dine_in_sms_worker_scopes() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.dine_in_sms_worker_scopes() TO service_role;
COMMIT;
SELECT NOT has_function_privilege('anon','public.dine_in_sms_worker_scopes()','EXECUTE') AND NOT has_function_privilege('authenticated','public.dine_in_sms_worker_scopes()','EXECUTE') AS worker_private,
 has_function_privilege('service_role','public.dine_in_sms_worker_scopes()','EXECUTE') AS trusted_worker_available,
 NOT EXISTS(SELECT 1 FROM public.dine_in_live_config WHERE ordering_enabled OR cash_enabled OR momo_enabled OR sms_enabled) AS pilots_disabled,
 NOT EXISTS(SELECT 1 FROM public.dine_in_sms_jobs) AS no_jobs;
