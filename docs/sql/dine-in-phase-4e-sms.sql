-- Phase 4E: optional verified dining SMS; disabled by default. No provider calls in SQL.
BEGIN;
ALTER TABLE public.dine_in_live_config ADD COLUMN IF NOT EXISTS sms_enabled boolean NOT NULL DEFAULT false;
CREATE TABLE IF NOT EXISTS public.dine_in_sms_contacts(
 visit_id uuid PRIMARY KEY,seller_id uuid NOT NULL,phone text CHECK(phone ~ '^233[0-9]{9}$'),
 phone_digest text NOT NULL CHECK(phone_digest ~ '^[0-9a-f]{64}$'),
 code_digest text CHECK(code_digest ~ '^[0-9a-f]{64}$'),attempts int NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND 5),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),verified_at timestamptz,revoked boolean NOT NULL DEFAULT false
);
CREATE TABLE IF NOT EXISTS public.dine_in_sms_jobs(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),seller_id uuid NOT NULL,visit_id uuid NOT NULL,
 event text NOT NULL CHECK(event IN ('seller_order','guest_order','guest_served','guest_paid')),
 entity_id uuid NOT NULL,table_label text NOT NULL,amount numeric(12,2),
 state text NOT NULL DEFAULT 'queued' CHECK(state IN ('queued','claimed','sent','review','skipped')),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),claimed_at timestamptz,
 UNIQUE(event,entity_id)
);
ALTER TABLE public.dine_in_sms_contacts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dine_in_sms_jobs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.dine_in_sms_contacts,public.dine_in_sms_jobs FROM PUBLIC,anon,authenticated,service_role;
CREATE INDEX IF NOT EXISTS dine_in_sms_jobs_scope ON public.dine_in_sms_jobs(seller_id,visit_id,state,created_at);
CREATE INDEX IF NOT EXISTS dine_in_sms_contacts_digest ON public.dine_in_sms_contacts(phone_digest,created_at);

CREATE OR REPLACE FUNCTION public.dine_in_sms_start(_token uuid,_slug text,_secret uuid,_phone text,_phone_digest text,_code_digest text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE v record;
BEGIN
 SELECT * INTO v FROM public.dine_in_kitchen_guest(_token,_slug,_secret);
 IF NOT FOUND OR NOT public.dine_in_live_enabled(v.seller_id) OR NOT EXISTS(SELECT 1 FROM public.dine_in_live_config WHERE seller_id=v.seller_id AND sms_enabled) THEN RETURN false; END IF;
 IF _phone IS NULL OR _phone !~ '^233[0-9]{9}$' OR _phone_digest IS NULL OR _phone_digest !~ '^[0-9a-f]{64}$' OR _code_digest IS NULL OR _code_digest !~ '^[0-9a-f]{64}$' THEN RETURN false; END IF;
 PERFORM pg_advisory_xact_lock(44195,1);
 UPDATE public.dine_in_sms_contacts SET phone=NULL,code_digest=NULL WHERE created_at<now()-interval '24 hours' AND phone IS NOT NULL;
 IF EXISTS(SELECT 1 FROM public.dine_in_sms_contacts WHERE visit_id=v.visit_id) OR
 (SELECT count(*) FROM public.dine_in_sms_contacts WHERE created_at>now()-interval '24 hours')>=100 OR
 (SELECT count(*) FROM public.dine_in_sms_contacts WHERE seller_id=v.seller_id AND created_at>now()-interval '24 hours')>=20 OR
 (SELECT count(*) FROM public.dine_in_sms_contacts WHERE phone_digest=_phone_digest AND created_at>now()-interval '24 hours')>=3 THEN RETURN false; END IF;
 INSERT INTO public.dine_in_sms_contacts(visit_id,seller_id,phone,phone_digest,code_digest) VALUES(v.visit_id,v.seller_id,_phone,_phone_digest,_code_digest);
 RETURN true;
END $$;
CREATE OR REPLACE FUNCTION public.dine_in_sms_verify(_token uuid,_slug text,_secret uuid,_digest text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE v record;DECLARE c public.dine_in_sms_contacts%ROWTYPE;
BEGIN
 SELECT * INTO v FROM public.dine_in_kitchen_guest(_token,_slug,_secret);
 IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM public.dine_in_live_config WHERE seller_id=v.seller_id AND sms_enabled) THEN RETURN false; END IF;
 SELECT * INTO c FROM public.dine_in_sms_contacts WHERE visit_id=v.visit_id AND seller_id=v.seller_id FOR UPDATE;
 IF NOT FOUND OR c.revoked OR c.phone IS NULL THEN RETURN false; END IF;
 IF c.verified_at IS NOT NULL THEN RETURN true; END IF;
 IF c.attempts>=5 OR c.created_at<now()-interval '10 minutes' OR c.code_digest IS NULL THEN RETURN false; END IF;
 IF c.code_digest IS DISTINCT FROM _digest THEN UPDATE public.dine_in_sms_contacts SET attempts=attempts+1 WHERE visit_id=c.visit_id;RETURN false;END IF;
 UPDATE public.dine_in_sms_contacts SET verified_at=clock_timestamp(),code_digest=NULL WHERE visit_id=c.visit_id;
 RETURN true;
END $$;
CREATE OR REPLACE FUNCTION public.dine_in_sms_guest_scope(_token uuid,_slug text,_secret uuid,_revoke boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE v record;DECLARE c public.dine_in_sms_contacts%ROWTYPE;
BEGIN
 SELECT * INTO v FROM public.dine_in_kitchen_guest(_token,_slug,_secret);
 IF NOT FOUND THEN RETURN NULL; END IF;
 IF _revoke THEN UPDATE public.dine_in_sms_contacts SET revoked=true,phone=NULL,code_digest=NULL WHERE visit_id=v.visit_id; END IF;
 SELECT * INTO c FROM public.dine_in_sms_contacts WHERE visit_id=v.visit_id AND seller_id=v.seller_id;
 RETURN jsonb_build_object('seller_id',v.seller_id,'visit_id',v.visit_id,'enabled',EXISTS(SELECT 1 FROM public.dine_in_live_config WHERE seller_id=v.seller_id AND sms_enabled),'status',CASE WHEN c.revoked THEN 'off' WHEN c.verified_at IS NOT NULL AND c.phone IS NOT NULL AND c.created_at>now()-interval '24 hours' THEN 'verified' WHEN c.visit_id IS NOT NULL AND c.attempts<5 AND c.created_at>now()-interval '10 minutes' THEN 'code' WHEN c.visit_id IS NOT NULL THEN 'unavailable' ELSE 'new' END);
END $$;
CREATE OR REPLACE FUNCTION public.dine_in_sms_enqueue()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE kind text;DECLARE ent uuid;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.dine_in_live_config WHERE seller_id=NEW.seller_id AND sms_enabled) THEN RETURN NEW; END IF;
 IF TG_TABLE_NAME='dine_in_live_orders' THEN
  ent:=NEW.id;
  IF TG_OP='INSERT' THEN
   INSERT INTO public.dine_in_sms_jobs(seller_id,visit_id,event,entity_id,table_label,amount) VALUES(NEW.seller_id,NEW.visit_id,'seller_order',ent,NEW.table_label,NEW.total) ON CONFLICT(event,entity_id) DO NOTHING;
   kind:='guest_order';
  ELSIF NEW.state='served' AND OLD.state IS DISTINCT FROM NEW.state THEN kind:='guest_served'; END IF;
 ELSE
  IF NEW.state IN ('cash_received','momo_received') AND OLD.state='requested' THEN kind:='guest_paid';ent:=NEW.visit_id;END IF;
 END IF;
 IF kind IS NOT NULL AND EXISTS(SELECT 1 FROM public.dine_in_sms_contacts WHERE visit_id=NEW.visit_id AND seller_id=NEW.seller_id AND verified_at IS NOT NULL AND NOT revoked AND phone IS NOT NULL AND created_at>now()-interval '24 hours') THEN
  INSERT INTO public.dine_in_sms_jobs(seller_id,visit_id,event,entity_id,table_label,amount) VALUES(NEW.seller_id,NEW.visit_id,kind,ent,NEW.table_label,CASE WHEN TG_TABLE_NAME='dine_in_live_orders' THEN (to_jsonb(NEW)->>'total')::numeric ELSE (to_jsonb(NEW)->>'amount')::numeric END) ON CONFLICT(event,entity_id) DO NOTHING;
 END IF;
 RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS dine_in_sms_order_event ON public.dine_in_live_orders;
CREATE TRIGGER dine_in_sms_order_event AFTER INSERT OR UPDATE OF state ON public.dine_in_live_orders FOR EACH ROW EXECUTE FUNCTION public.dine_in_sms_enqueue();
DROP TRIGGER IF EXISTS dine_in_sms_bill_event ON public.dine_in_live_bills;
CREATE TRIGGER dine_in_sms_bill_event AFTER UPDATE OF state ON public.dine_in_live_bills FOR EACH ROW EXECUTE FUNCTION public.dine_in_sms_enqueue();

-- The caller is the trusted server. One claim per job, no automatic retry on a lost reply.
CREATE OR REPLACE FUNCTION public.dine_in_sms_claim(_seller uuid,_visit uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE j public.dine_in_sms_jobs%ROWTYPE;DECLARE recipient text;DECLARE raw_phone text;
BEGIN
 PERFORM pg_advisory_xact_lock(44195,2);
 UPDATE public.dine_in_sms_contacts SET phone=NULL,code_digest=NULL WHERE created_at<now()-interval '24 hours' AND phone IS NOT NULL;
 IF NOT EXISTS(SELECT 1 FROM public.dine_in_live_config WHERE seller_id=_seller AND sms_enabled) THEN RETURN NULL; END IF;
 IF (SELECT count(*) FROM public.dine_in_sms_jobs WHERE claimed_at>now()-interval '24 hours')>=300 OR
 (SELECT count(*) FROM public.dine_in_sms_jobs WHERE seller_id=_seller AND claimed_at>now()-interval '24 hours')>=60 THEN RETURN NULL; END IF;
 SELECT * INTO j FROM public.dine_in_sms_jobs WHERE seller_id=_seller AND (_visit IS NULL OR visit_id=_visit) AND state='queued' AND created_at>now()-interval '24 hours' ORDER BY created_at,id LIMIT 1 FOR UPDATE;
 IF NOT FOUND THEN RETURN NULL; END IF;
 IF j.event='seller_order' THEN
  SELECT regexp_replace(p.phone,'[^0-9]','','g') INTO raw_phone FROM public.profiles p WHERE p.id=j.seller_id AND p.phone_verified_at IS NOT NULL;
  recipient:=CASE WHEN raw_phone ~ '^0[0-9]{9}$' THEN '233'||substr(raw_phone,2) WHEN raw_phone ~ '^233[0-9]{9}$' THEN raw_phone ELSE NULL END;
 ELSE
  SELECT c.phone INTO recipient FROM public.dine_in_sms_contacts c WHERE c.visit_id=j.visit_id AND c.seller_id=j.seller_id AND c.verified_at IS NOT NULL AND NOT c.revoked AND c.created_at>now()-interval '24 hours';
 END IF;
 UPDATE public.dine_in_sms_jobs SET state=CASE WHEN recipient IS NULL THEN 'skipped' ELSE 'claimed' END,claimed_at=clock_timestamp() WHERE id=j.id;
 RETURN jsonb_build_object('id',j.id,'phone',recipient,'event',j.event,'entity_id',j.entity_id,'table_label',j.table_label,'amount',j.amount);
END $$;
CREATE OR REPLACE FUNCTION public.dine_in_sms_finish(_id uuid,_success boolean)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 UPDATE public.dine_in_sms_jobs SET state=CASE WHEN _success THEN 'sent' ELSE 'review' END WHERE id=_id AND state='claimed';
 RETURN FOUND;
END $$;
REVOKE ALL ON FUNCTION public.dine_in_sms_start(uuid,text,uuid,text,text,text),public.dine_in_sms_verify(uuid,text,uuid,text),public.dine_in_sms_guest_scope(uuid,text,uuid,boolean),public.dine_in_sms_enqueue(),public.dine_in_sms_claim(uuid,uuid),public.dine_in_sms_finish(uuid,boolean) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.dine_in_sms_start(uuid,text,uuid,text,text,text),public.dine_in_sms_verify(uuid,text,uuid,text),public.dine_in_sms_guest_scope(uuid,text,uuid,boolean),public.dine_in_sms_claim(uuid,uuid),public.dine_in_sms_finish(uuid,boolean) TO service_role;
COMMIT;
SELECT NOT EXISTS(SELECT 1 FROM public.dine_in_live_config WHERE sms_enabled OR ordering_enabled OR cash_enabled OR momo_enabled) AS all_pilots_disabled,
 NOT has_table_privilege('authenticated','public.dine_in_sms_contacts','SELECT') AND NOT has_table_privilege('anon','public.dine_in_sms_jobs','SELECT') AS sms_private,
 NOT has_function_privilege('anon','public.dine_in_sms_start(uuid,text,uuid,text,text,text)','EXECUTE') AND NOT has_function_privilege('authenticated','public.dine_in_sms_claim(uuid,uuid)','EXECUTE') AS direct_calls_blocked,
 has_function_privilege('service_role','public.dine_in_sms_claim(uuid,uuid)','EXECUTE') AS trusted_dispatch_available,
 (SELECT bool_and(relrowsecurity) FROM pg_class WHERE oid IN ('public.dine_in_sms_contacts'::regclass,'public.dine_in_sms_jobs'::regclass)) AS rls_enabled,
 NOT EXISTS(SELECT 1 FROM public.dine_in_sms_jobs) AND NOT EXISTS(SELECT 1 FROM public.dine_in_sms_contacts) AS no_messages_persisted;
