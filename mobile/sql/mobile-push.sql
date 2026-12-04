-- Android FCM registrations and durable delivery queue; apply manually after review.
BEGIN;
CREATE TABLE IF NOT EXISTS public.mobile_push_devices (
 id uuid PRIMARY KEY,
 user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 token text NOT NULL UNIQUE CHECK(length(token) BETWEEN 20 AND 4096),
 expires_at timestamptz NOT NULL
);
ALTER TABLE public.mobile_push_devices ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.mobile_push_devices FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE,DELETE ON public.mobile_push_devices TO service_role;
CREATE TABLE IF NOT EXISTS public.mobile_push_jobs (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 notification_id uuid NOT NULL REFERENCES public.notifications(id) ON DELETE CASCADE,
 device_id uuid NOT NULL REFERENCES public.mobile_push_devices(id) ON DELETE CASCADE,
 user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 created_at timestamptz NOT NULL DEFAULT now(),
 available_at timestamptz NOT NULL DEFAULT now(),
 lease_id uuid,
 attempts integer NOT NULL DEFAULT 0,
 UNIQUE(notification_id,device_id)
);
CREATE INDEX IF NOT EXISTS mobile_push_jobs_ready ON public.mobile_push_jobs(available_at);
ALTER TABLE public.mobile_push_jobs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.mobile_push_jobs FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE,DELETE ON public.mobile_push_jobs TO service_role;

CREATE OR REPLACE FUNCTION public.register_mobile_push(p_device uuid,p_token text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE u uuid:=auth.uid();
BEGIN
 IF u IS NULL OR p_device IS NULL OR p_token IS NULL OR length(p_token) NOT BETWEEN 20 AND 4096 OR p_token !~ '^[A-Za-z0-9_:.+-]+$' THEN RAISE EXCEPTION 'Invalid registration'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(p_token,813));
 -- Same FCM token must never be routed to two accounts. A new login replaces its old registration.
 DELETE FROM public.mobile_push_devices WHERE token=p_token AND id<>p_device;
 INSERT INTO public.mobile_push_devices(id,user_id,token,expires_at)
 VALUES(p_device,u,p_token,now()+interval '7 days')
 ON CONFLICT(id) DO UPDATE SET user_id=excluded.user_id,token=excluded.token,expires_at=excluded.expires_at
 WHERE mobile_push_devices.user_id=u OR mobile_push_devices.token=p_token;
 IF NOT FOUND THEN RETURN false; END IF;
 DELETE FROM public.mobile_push_jobs WHERE device_id=p_device AND user_id<>u;
 RETURN true;
END; $$;
REVOKE ALL ON FUNCTION public.register_mobile_push(uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.register_mobile_push(uuid,text) TO authenticated;
CREATE OR REPLACE FUNCTION public.unregister_mobile_push(p_device uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not authorized'; END IF;
 DELETE FROM public.mobile_push_devices WHERE id=p_device AND user_id=auth.uid();
 RETURN true;
END; $$;
REVOKE ALL ON FUNCTION public.unregister_mobile_push(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.unregister_mobile_push(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.enqueue_mobile_push()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 INSERT INTO public.mobile_push_jobs(notification_id,device_id,user_id)
 SELECT NEW.id,d.id,NEW.user_id FROM public.mobile_push_devices d WHERE d.user_id=NEW.user_id AND d.expires_at>now()
 ON CONFLICT(notification_id,device_id) DO NOTHING;
 RETURN NEW;
END; $$;
REVOKE ALL ON FUNCTION public.enqueue_mobile_push() FROM PUBLIC,anon,authenticated;
DROP TRIGGER IF EXISTS trg_enqueue_mobile_push ON public.notifications;
CREATE TRIGGER trg_enqueue_mobile_push AFTER INSERT ON public.notifications FOR EACH ROW EXECUTE FUNCTION public.enqueue_mobile_push();

CREATE OR REPLACE FUNCTION public.claim_mobile_push_jobs()
RETURNS TABLE(job_id uuid,device_id uuid,token text,lease_id uuid,attempts integer)
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
BEGIN
 DELETE FROM public.mobile_push_jobs j WHERE j.created_at<now()-interval '1 day' OR j.attempts>=5;
 DELETE FROM public.mobile_push_devices d WHERE d.expires_at<=now();
 RETURN QUERY
 WITH selected AS (
 SELECT j.id FROM public.mobile_push_jobs j JOIN public.mobile_push_devices d ON d.id=j.device_id AND d.user_id=j.user_id
 WHERE j.available_at<=now() AND d.expires_at>now()
 ORDER BY j.available_at LIMIT 20 FOR UPDATE OF j SKIP LOCKED
 ), claimed AS (
 UPDATE public.mobile_push_jobs j SET available_at=now()+interval '3 minutes',lease_id=gen_random_uuid(),attempts=j.attempts+1
 FROM selected s WHERE j.id=s.id RETURNING j.*
 )
 SELECT j.id,j.device_id,d.token,j.lease_id,j.attempts FROM claimed j JOIN public.mobile_push_devices d ON d.id=j.device_id AND d.user_id=j.user_id;
END; $$;
REVOKE ALL ON FUNCTION public.claim_mobile_push_jobs() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.claim_mobile_push_jobs() TO service_role;
CREATE OR REPLACE FUNCTION public.finish_mobile_push_job(p_job uuid,p_lease uuid,p_outcome text,p_token text)
RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE j public.mobile_push_jobs%ROWTYPE;
BEGIN
 SELECT * INTO j FROM public.mobile_push_jobs WHERE id=p_job AND lease_id=p_lease FOR UPDATE;
 IF NOT FOUND THEN RETURN; END IF;
 IF p_outcome='unregistered' THEN
  DELETE FROM public.mobile_push_devices WHERE id=j.device_id AND user_id=j.user_id AND token=p_token;
 END IF;
 IF p_outcome IN ('sent','unregistered','permanent') OR j.attempts>=5 THEN
  DELETE FROM public.mobile_push_jobs WHERE id=p_job;
 ELSE
  UPDATE public.mobile_push_jobs SET available_at=now()+make_interval(secs=>least(1800,60*(2^attempts)::integer)),lease_id=NULL WHERE id=p_job;
 END IF;
END; $$;
REVOKE ALL ON FUNCTION public.finish_mobile_push_job(uuid,uuid,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.finish_mobile_push_job(uuid,uuid,text,text) TO service_role;
COMMIT;
