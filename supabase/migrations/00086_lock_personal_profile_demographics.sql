-- Keep existing eligibility details stable, including on older app builds.
-- Legacy profiles may still fill a missing value through profile completion.
create function public.lock_personal_profile_demographics()
returns trigger language plpgsql set search_path = public, pg_temp as $$
begin
  if old.account_type = 'personal' and old.onboarding_completed
    and auth.uid() = old.id
    and (
      not new.onboarding_completed
      or (old.age is not null and new.age is distinct from old.age)
      or (old.gender is not null and new.gender is distinct from old.gender)
    ) then
    raise exception 'Age and gender cannot be changed after completing your profile.';
  end if;
  return new;
end;
$$;

revoke all on function public.lock_personal_profile_demographics() from public, anon, authenticated;

create trigger lock_personal_profile_demographics
before update of age, gender, onboarding_completed on public.profiles
for each row execute function public.lock_personal_profile_demographics();
