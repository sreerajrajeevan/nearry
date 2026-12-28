-- Older live installs can have ticket tables before the text-filter migration.
-- Reattach their filters without changing existing tickets or request records.
do $$
begin
  if to_regprocedure('public.reject_blocked_terms()') is null then
    raise exception 'Apply 00072_blocked_terms.sql before the ticket text-filter repair';
  end if;
  if to_regclass('public.ticket_listings') is not null then
    execute 'create or replace trigger reject_blocked_terms before insert or update of title, venue_name, note
      on public.ticket_listings for each row execute function public.reject_blocked_terms(''title'', ''venue_name'', ''note'')';
  end if;
  if to_regclass('public.ticket_requests') is not null then
    execute 'create or replace trigger reject_blocked_terms before insert or update of note
      on public.ticket_requests for each row execute function public.reject_blocked_terms(''note'')';
  end if;
end $$;
