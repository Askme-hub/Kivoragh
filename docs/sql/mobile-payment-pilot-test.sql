-- Rollback-only pilot claim test. No real customers, orders or payment calls.
-- Run after mobile-payment-pilot.sql. Temporary configuration never commits.
BEGIN;
DO $$
DECLARE
  pilot uuid:=gen_random_uuid();
  other_user uuid:=gen_random_uuid();
  window_start timestamptz:=clock_timestamp()-interval '1 minute';
  first_id uuid;
  refused boolean;
BEGIN
  IF (SELECT enabled FROM public.mobile_payment_config WHERE id=1) IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'Disable the live pilot before running this test';
  END IF;
  UPDATE public.mobile_payment_config SET enabled=true,pilot_user_id=pilot,pilot_max_total=20,
    pilot_started_at=window_start,pilot_expires_at=window_start+interval '1 hour' WHERE id=1;
  refused:=false;
  BEGIN
    INSERT INTO public.mobile_payment_attempts(user_id,request_key,amount,channel,payer)
    VALUES(other_user,gen_random_uuid(),1,'MTN','233200000000');
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM<>'Native live pilot unavailable' THEN RAISE; END IF;
    refused:=true;
  END;
  IF NOT refused THEN RAISE EXCEPTION 'Wrong account was accepted'; END IF;

  refused:=false;
  BEGIN
    INSERT INTO public.mobile_payment_attempts(user_id,request_key,amount,channel,payer)
    VALUES(pilot,gen_random_uuid(),20.01,'MTN','233200000000');
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM<>'Native live pilot unavailable' THEN RAISE; END IF;
    refused:=true;
  END;
  IF NOT refused THEN RAISE EXCEPTION 'Above-cap claim accepted'; END IF;

  INSERT INTO public.mobile_payment_attempts(user_id,request_key,amount,channel,payer)
  VALUES(pilot,gen_random_uuid(),20,'MTN','233200000000') RETURNING id INTO first_id;
  UPDATE public.mobile_payment_attempts SET state='aborted',acknowledged_at=clock_timestamp() WHERE id=first_id;

  refused:=false;
  BEGIN
    INSERT INTO public.mobile_payment_attempts(user_id,request_key,amount,channel,payer)
    VALUES(pilot,gen_random_uuid(),1,'MTN','233200000000');
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM<>'Native live pilot allowance already used' THEN RAISE; END IF;
    refused:=true;
  END;
  IF NOT refused THEN RAISE EXCEPTION 'Acknowledged claim reopened allowance'; END IF;

  UPDATE public.mobile_payment_config SET pilot_started_at=clock_timestamp()-interval '2 hours',
    pilot_expires_at=clock_timestamp()-interval '1 minute' WHERE id=1;
  refused:=false;
  BEGIN
    INSERT INTO public.mobile_payment_attempts(user_id,request_key,amount,channel,payer)
    VALUES(pilot,gen_random_uuid(),1,'MTN','233200000000');
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM<>'Native live pilot unavailable' THEN RAISE; END IF;
    refused:=true;
  END;
  IF NOT refused THEN RAISE EXCEPTION 'Expired pilot accepted'; END IF;
  UPDATE public.mobile_payment_config SET enabled=false WHERE id=1;
  refused:=false;
  BEGIN
    INSERT INTO public.mobile_payment_attempts(user_id,request_key,amount,channel,payer)
    VALUES(pilot,gen_random_uuid(),1,'MTN','233200000000');
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM<>'Native live pilot unavailable' THEN RAISE; END IF;
    refused:=true;
  END;
  IF NOT refused THEN RAISE EXCEPTION 'Disabled pilot accepted'; END IF;
END $$;
ROLLBACK;
SELECT NOT enabled AS pilot_still_disabled FROM public.mobile_payment_config WHERE id=1;
