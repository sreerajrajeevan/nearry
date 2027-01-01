-- The urgent-plan alert is worded for the plan's category, not always
-- "Players needed". Keep in step with src/utils/urgentLabel.ts.
create or replace function alert_nearby_players() returns trigger as $$
declare pt record; v_place text; v_time text; v_min int; v_max int;
begin
 if not new.urgent then return new; end if;
 select * into pt from plan_coordinates(new.id);
 if pt.lat is null or pt.lng is null then return new; end if;
 v_place := coalesce(nullif(btrim(new.venue_name), ''), (select name from venues where id = new.venue_id), 'the meeting place');
 v_time := to_char(new.starts_at at time zone 'Asia/Kolkata', 'FMHH12:MI AM');
 v_min := coalesce((new.plan_details->>'ageMin')::int, 18);
 v_max := coalesce((new.plan_details->>'ageMax')::int, 100);
 insert into notifications(user_id, kind, title, body, ref_id)
 select c.id, 'nearby_plan', case new.plan_details->>'activity'
     when 'football' then 'Players needed nearby'
     when 'cricket' then 'Players needed nearby'
     when 'badminton' then 'Players needed nearby'
     when 'tennis' then 'Players needed nearby'
     when 'gym' then 'Gym partner needed nearby'
     when 'running' then 'Running partner needed nearby'
     when 'cycling' then 'Riders needed nearby'
     when 'ride' then 'Co-riders needed nearby'
     when 'coffee' then 'Coffee company needed nearby'
     when 'food' then 'Food company needed nearby'
     when 'movies' then 'Movie company needed nearby'
     when 'walk' then 'Walking company needed nearby'
     else 'People needed nearby' end,
   '"' || new.title || '" at ' || v_place || ' · ' || v_time || ' · ' || new.vacancies
   || case when new.vacancies = 1 then ' spot' else ' spots' end || ' · ' || to_char(c.km, 'FM990.0') || ' km',
   new.id
 from (
  select pr.id,
   km_between(pt.lat, pt.lng, (pr.onboarding_preferences#>>'{area,latitude}')::double precision,
              (pr.onboarding_preferences#>>'{area,longitude}')::double precision) as km,
   coalesce((pr.onboarding_preferences->>'radiusKm')::int, 5) as radius
  from profiles pr
  where pr.id <> new.author_id and pr.account_type = 'personal'
   and jsonb_typeof(pr.onboarding_preferences#>'{area,latitude}') = 'number'
   and jsonb_typeof(pr.onboarding_preferences#>'{area,longitude}') = 'number'
   and coalesce(pr.notification_settings->>'nearby', 'true') <> 'false'
   and (new.gender_preference is null or new.gender_preference = 'any' or pr.gender = new.gender_preference)
   and pr.age between v_min and v_max
 ) c
 where c.km <= c.radius
   and personal_profile_ready(c.id)
   and not users_blocked(new.author_id, c.id)
   and (select count(*) from notifications n where n.user_id = c.id and n.kind = 'nearby_plan'
        and (n.created_at at time zone 'Asia/Kolkata')::date = (now() at time zone 'Asia/Kolkata')::date) < 3
 order by c.km
 limit 200;
 return new;
end;
$$ language plpgsql security definer set search_path=public,pg_temp;
