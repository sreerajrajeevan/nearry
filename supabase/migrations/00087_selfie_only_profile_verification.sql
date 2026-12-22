create or replace function public.is_personal_profile_verified(p_user uuid)
returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select auth.uid() is not null
    and account_active(auth.uid())
    and visible_author(p_user)
    and is_personal_selfie_checked(p_user);
$$;

-- Disable WhatsApp challenge issuance and redemption while preserving any existing records.
drop function public.start_profile_whatsapp_check();
drop function public.complete_profile_whatsapp_check(uuid, text);
drop function public.is_own_whatsapp_verified();

notify pgrst, 'reload schema';
