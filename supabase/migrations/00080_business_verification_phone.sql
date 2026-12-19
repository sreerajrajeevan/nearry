-- Store the phone number only in the private verification snapshot.
create or replace function public.submit_business_verification(p_path text,p_venue jsonb) returns void
language plpgsql security definer set search_path=public,pg_temp as $$
declare p profiles; v jsonb; phone text;
begin
 if auth.uid() is null then raise exception 'not authenticated'; end if;
 select * into p from profiles where id=auth.uid() for update;
 if not found or p.account_type<>'business' or not public.account_active(p.id)
   or not p.onboarding_completed then raise exception 'Complete your business profile first.'; end if;
 -- A verified legacy business without a venue, or an old proof-only pending
 -- request, may submit the missing location. Existing reviewed venues are locked.
 if p.verification_status='verified' and exists(select 1 from venues where business_id=p.id) then
   raise exception 'Your venue is already linked. Contact support to change its location.';
 end if;
 if p.verification_status='pending' and exists(select 1 from verification_review_jobs
   where user_id=p.id and reviewed_at is null and venue_submission is not null) then
   raise exception 'Your business and location are already under review.';
 end if;
 if not public.valid_business_venue(p_venue) then raise exception 'Enter the venue name, category, area, full address and exact location.'; end if;
 -- Existing app builds can still submit without a phone number.
 if p_venue ? 'phone' then
   phone := btrim(p_venue->>'phone');
   if jsonb_typeof(p_venue->'phone') <> 'string' or phone is null or phone !~ '^\+?[0-9]{7,15}$'
     then raise exception 'Enter a valid business phone number.'; end if;
 end if;
 if p_path is null or split_part(p_path,'/',1)<>p.id::text or not exists(
   select 1 from storage.objects where bucket_id='verification_docs' and name=p_path
 ) then raise exception 'Upload your business proof document first.'; end if;
 v:=jsonb_build_object('name',btrim(p_venue->>'name'),'category',btrim(p_venue->>'category'),
   'area',btrim(p_venue->>'area'),'address',btrim(p_venue->>'address'),
   'latitude',(p_venue->>'latitude')::double precision,'longitude',(p_venue->>'longitude')::double precision,
   'source',p_venue->>'source');
 if phone is not null then v := v || jsonb_build_object('phone', phone); end if;
 -- Force a fresh review job even when replacing an old pending request and
 -- reusing its document. Both transitions and the snapshot commit atomically.
 update profiles set verification_status='unverified' where id=p.id;
 update profiles set verification_status='pending',verification_doc_path=p_path where id=p.id;
 update verification_review_jobs set venue_submission=v where user_id=p.id and reviewed_at is null;
end;
$$;
