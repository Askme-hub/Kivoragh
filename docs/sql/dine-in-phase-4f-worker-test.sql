-- Phase 4F rollback: no provider calls. All fixture rows rolled back.
BEGIN;
DO $$
DECLARE sid uuid;DECLARE v uuid:=gen_random_uuid();DECLARE old_v uuid:=gen_random_uuid();
BEGIN
 IF EXISTS(SELECT 1 FROM public.dine_in_live_config WHERE ordering_enabled OR cash_enabled OR momo_enabled OR sms_enabled) OR EXISTS(SELECT 1 FROM public.dine_in_sms_jobs) OR EXISTS(SELECT 1 FROM public.dine_in_sms_contacts) THEN RAISE EXCEPTION 'Disable pilots and use empty ledgers before running this test'; END IF;
 SELECT id INTO sid FROM auth.users ORDER BY id LIMIT 1;
 IF sid IS NULL THEN RAISE EXCEPTION 'Test user required'; END IF;
 INSERT INTO public.dine_in_live_config(seller_id,sms_enabled) VALUES(sid,true) ON CONFLICT(seller_id) DO UPDATE SET sms_enabled=true;
 INSERT INTO public.dine_in_sms_contacts(visit_id,seller_id,phone,phone_digest,code_digest,created_at)
 VALUES(v,sid,'233200000001',repeat('a',64),repeat('b',64),now()-interval '25 hours'),
 (old_v,sid,'233200000002',repeat('c',64),repeat('d',64),now()-interval '8 days');
 INSERT INTO public.dine_in_sms_jobs(seller_id,visit_id,event,entity_id,table_label,state,created_at,claimed_at)
 VALUES(sid,v,'guest_order',gen_random_uuid(),'Test','claimed',now()-interval '20 minutes',now()-interval '20 minutes'),
 (sid,v,'guest_served',gen_random_uuid(),'Test','queued',now()-interval '25 hours',NULL),
 (sid,v,'guest_paid',gen_random_uuid(),'Test','queued',now(),NULL);
 PERFORM set_config('dining_worker_test.seller',sid::text,true);
 PERFORM set_config('dining_worker_test.visit',v::text,true);
 PERFORM set_config('dining_worker_test.old',old_v::text,true);
END $$;
SET LOCAL ROLE service_role;
DO $$
BEGIN
 IF public.dine_in_sms_worker_scopes() IS DISTINCT FROM ARRAY[current_setting('dining_worker_test.seller')::uuid] THEN RAISE EXCEPTION 'Worker scope selection failed'; END IF;
END $$;
RESET ROLE;
DO $$
BEGIN
 IF EXISTS(SELECT 1 FROM public.dine_in_sms_contacts WHERE visit_id=current_setting('dining_worker_test.visit')::uuid AND (phone IS NOT NULL OR code_digest IS NOT NULL)) THEN RAISE EXCEPTION 'Expired PII retained'; END IF;
 IF EXISTS(SELECT 1 FROM public.dine_in_sms_contacts WHERE visit_id=current_setting('dining_worker_test.old')::uuid) THEN RAISE EXCEPTION 'Expired digest retained'; END IF;
 IF (SELECT state FROM public.dine_in_sms_jobs WHERE event='guest_order') IS DISTINCT FROM 'review' THEN RAISE EXCEPTION 'Stale claim not held for review'; END IF;
 IF (SELECT state FROM public.dine_in_sms_jobs WHERE event='guest_served') IS DISTINCT FROM 'skipped' THEN RAISE EXCEPTION 'Expired notice not skipped'; END IF;
 IF (SELECT state FROM public.dine_in_sms_jobs WHERE event='guest_paid') IS DISTINCT FROM 'queued' THEN RAISE EXCEPTION 'Fresh notice changed'; END IF;
 UPDATE public.dine_in_live_config SET sms_enabled=false WHERE seller_id=current_setting('dining_worker_test.seller')::uuid;
END $$;
SET LOCAL ROLE service_role;
DO $$
BEGIN
 IF cardinality(public.dine_in_sms_worker_scopes())<>0 THEN RAISE EXCEPTION 'Disabled seller included'; END IF;
END $$;
RESET ROLE;
ROLLBACK;
SELECT true AS scopes_passed,true AS expired_phone_cleared,true AS expired_digest_removed,true AS stale_claim_reviewed,true AS expired_job_skipped,true AS fresh_job_preserved,true AS disabled_seller_blocked,
 NOT EXISTS(SELECT 1 FROM public.dine_in_sms_jobs) AND NOT EXISTS(SELECT 1 FROM public.dine_in_sms_contacts) AS rollback_clean,
 NOT EXISTS(SELECT 1 FROM public.dine_in_live_config WHERE ordering_enabled OR cash_enabled OR momo_enabled OR sms_enabled) AS pilots_disabled;
