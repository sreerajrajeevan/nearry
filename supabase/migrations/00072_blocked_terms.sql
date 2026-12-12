-- Objectionable content filter (App Review guideline 1.2).
-- Public text and chat messages are checked against a server-side list before
-- they save. Admins can extend the list with the service role; signed-in users
-- can neither read nor change it. Matching is whole-word after lower-casing and
-- common character swaps, so ordinary words that merely contain a term save.

create table if not exists blocked_terms (
  term text primary key check (length(btrim(term)) between 2 and 60),
  created_at timestamptz not null default now()
);
alter table blocked_terms enable row level security;
revoke all on blocked_terms from public, anon, authenticated;

insert into blocked_terms(term) values
  -- English slurs and hate terms
  ('nigger'), ('niggers'), ('nigga'), ('niggas'), ('faggot'), ('faggots'),
  ('kike'), ('kikes'), ('chink'), ('chinks'), ('wetback'), ('raghead'),
  ('tranny'), ('trannies'), ('retard'), ('retards'), ('paki'), ('pakis'),
  -- explicit sexual and severe abuse
  ('cunt'), ('cunts'), ('motherfucker'), ('motherfuckers'), ('child porn'),
  ('cp links'), ('nudes for sale'),
  -- Hindi / Urdu abuse
  ('madarchod'), ('maderchod'), ('madarchodd'), ('behenchod'), ('bhenchod'),
  ('behanchod'), ('bhosdike'), ('bhosadike'), ('bhosdiwale'), ('bhosdi'),
  ('chutiya'), ('chutiye'), ('chutiyapa'), ('gandu'), ('lavde'), ('lawde'),
  ('lodu'), ('jhaatu'), ('jhatu'), ('harami'), ('haramkhor'), ('randibaaz'),
  -- Malayalam abuse
  ('thayoli'), ('thayolee'), ('poorimone'), ('poorimon'), ('pooranddi'),
  ('myran'), ('myre'), ('myru'), ('kunna'), ('kunne'), ('pundachi'),
  ('pundachimone'), ('koothichi'), ('thevidichi'), ('thevidiya'), ('kazhuveri'),
  ('ooki'), ('ookki')
on conflict do nothing;

create or replace function filter_text(p text) returns text as $$
  select btrim(regexp_replace(
    translate(lower(coalesce(p, '')), '0134578@$', 'oieastbas'),
    '[^[:alnum:]]+', ' ', 'g'))
$$ language sql immutable set search_path = public, pg_temp;

create or replace function has_blocked_term(p text) returns boolean as $$
declare
  v_text text := filter_text(p);
  v_pattern text;
begin
  if v_text = '' then return false; end if;
  select string_agg(filter_text(term), '|') into v_pattern
    from blocked_terms where filter_text(term) <> '';
  if v_pattern is null then return false; end if;
  return v_text ~ ('\m(' || v_pattern || ')\M');
end;
$$ language plpgsql stable security definer set search_path = public, pg_temp;

revoke all on function has_blocked_term(text) from public, anon;
grant execute on function has_blocked_term(text) to authenticated;

create or replace function reject_blocked_terms() returns trigger as $$
declare
  v_new jsonb := to_jsonb(new);
  v_old jsonb := case when tg_op = 'UPDATE' then to_jsonb(old) end;
  v_col text;
begin
  foreach v_col in array tg_argv loop
    if v_new ->> v_col is not null
       and (v_old is null or (v_old ->> v_col) is distinct from (v_new ->> v_col))
       and has_blocked_term(v_new ->> v_col) then
      raise exception 'Please remove offensive words.' using errcode = 'P0001';
    end if;
  end loop;
  return new;
end;
$$ language plpgsql set search_path = public, pg_temp;

revoke all on function reject_blocked_terms() from public, anon, authenticated;

create or replace trigger reject_blocked_terms before insert or update of title, description, venue_name
  on posts for each row execute function reject_blocked_terms('title', 'description', 'venue_name');
create or replace trigger reject_blocked_terms before insert or update of title, description
  on offers for each row execute function reject_blocked_terms('title', 'description');
create or replace trigger reject_blocked_terms before insert or update of display_name, bio, business_name
  on profiles for each row execute function reject_blocked_terms('display_name', 'bio', 'business_name');
create or replace trigger reject_blocked_terms before insert or update of name
  on venues for each row execute function reject_blocked_terms('name');
create or replace trigger reject_blocked_terms before insert or update of name
  on plan_groups for each row execute function reject_blocked_terms('name');
create or replace trigger reject_blocked_terms before insert or update of note
  on join_requests for each row execute function reject_blocked_terms('note');
create or replace trigger reject_blocked_terms before insert or update of body
  on messages for each row execute function reject_blocked_terms('body');
create or replace trigger reject_blocked_terms before insert or update of body
  on plan_group_messages for each row execute function reject_blocked_terms('body');
