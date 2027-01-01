import { test, before, after } from "node:test";
import { PLAN_ACTIVITIES } from "../src/utils/planComposer";
import { urgentLabel } from "../src/utils/urgentLabel";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
const submittedVenue = {
  name: "Reviewed Salon",
  category: "Salon",
  area: "Kakkanad",
  address: "12 Park Road, Kakkanad, Kochi 682030",
  latitude: 10.01,
  longitude: 76.35,
  source: "manual",
};
let db: any;
let external = false;
let legacyGroupNotice: any;
const host = "00000000-0000-0000-0000-000000000001",
  b = "00000000-0000-0000-0000-000000000002",
  c = "00000000-0000-0000-0000-000000000003",
  outsider = "00000000-0000-0000-0000-000000000004",
  biz = "00000000-0000-0000-0000-000000000005";
async function asUser<T>(
  id: string | null,
  work: (tx: any) => Promise<T>,
  role = "authenticated",
) {
  return db.transaction(async (tx) => {
    await tx.exec(`set local role ${role}`);
    await tx.query("select set_config('request.jwt.claims',$1,true)", [
      JSON.stringify({ iss: "https://photos.test/auth/v1" }),
    ]);
    await tx.query("select set_config('request.jwt.claim.sub',$1,true)", [
      id ?? "",
    ]);
    return work(tx);
  });
}
async function post(capacity = 2) {
  return (
    await db.query(
      `insert into posts(author_id,title,description,starts_at,expires_at,vacancies,venue_id) values($1,'Football tonight','Friendly football game',now()+interval '4 hours',now()+interval '3 hours',$2,'10000000-0000-0000-0000-000000000032') returning id`,
      [host, capacity],
    )
  ).rows[0].id;
}
async function request(id: string, pid: string) {
  return asUser(
    id,
    async (tx) =>
      (await tx.query("select request_join($1) as r", [pid])).rows[0].r.id,
  );
}
before(async () => {
  const url = process.env.TEST_DATABASE_URL;
  if (url) {
    if (new URL(url).pathname !== "/nearry_test")
      throw new Error("Tests require a disposable database named nearry_test.");
    const { Pool } = await import("pg");
    const pool = new Pool({ connectionString: url });
    external = true;
    db = {
      exec: (sql: string) => pool.query(sql),
      query: (sql: string, params?: unknown[]) => pool.query(sql, params),
      close: () => pool.end(),
      transaction: async (work: any) => {
        const client = await pool.connect();
        try {
          await client.query("begin");
          const result = await work({
            exec: (s: string) => client.query(s),
            query: (s: string, p?: unknown[]) => client.query(s, p),
          });
          await client.query("commit");
          return result;
        } catch (e) {
          await client.query("rollback");
          throw e;
        } finally {
          client.release();
        }
      },
    };
  } else db = new PGlite();
  await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;
 create schema auth;create table auth.users(id uuid primary key,email text,raw_user_meta_data jsonb default '{}');
 create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
 create schema storage;create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text,name text,created_at timestamptz default now());
 alter table storage.objects enable row level security;
 create function storage.foldername(text) returns text[] language sql immutable as $$select string_to_array($1,'/')$$;
 grant usage on schema public,auth,storage to anon,authenticated,service_role;
 grant all on storage.objects to anon,authenticated,service_role;
 alter default privileges in schema public grant all on tables to anon,authenticated,service_role;`);
  const files = (await readdir("supabase/migrations"))
    .filter((f) => f.endsWith(".sql"))
    .sort();
  for (const file of files) {
    if (
      !external &&
      (file === "00052_discovery_pagination.sql" ||
        file === "00067_plans_anywhere.sql")
    )
      continue; // Spatial migrations are exercised unchanged by PostGIS CI.
    let sql = await readFile(`supabase/migrations/${file}`, "utf8");
    // Only PostGIS is stubbed; all production authorization/functions/triggers run unchanged.
    if (!external) {
      sql = sql
        .replace(/create extension if not exists "postgis";/g, "")
        .replace(/geography\(point, 4326\)/g, "text")
        .replace(/create index venues_location_idx[^;]+;/g, "");
      sql = sql.replace(
        /create or replace function nearby_venues\([\s\S]*?\$\$ language sql stable;/g,
        "",
      );
      if (file === "00031_post_meeting_locations.sql")
        sql = sql.replace(
          /create function public.nearby_post_cards[\s\S]*?grant execute on function public.nearby_post_cards[^;]+;/,
          "",
        );
      if (file === "00014_location.sql")
        sql = sql.replace(
          /create or replace function nearby_venues_with_distance[\s\S]*?grant execute on function nearby_venues_with_distance[^;]+;/,
          "",
        );
      sql = sql.replace(
        /st_setsrid\(st_makepoint\([^)]*\),\s*4326\)::geography/gi,
        "null",
      );
    }
    try {
      if (file === "00028_post_audience_readmodel.sql") {
        // Reproduce the upgrade path: a restriction already saved before the
        // read-model correction must become visible without rewriting the post.
        await db.exec(`insert into posts(id,author_id,title,description,starts_at,vacancies,gender_preference)
          values('10000000-0000-0000-0000-000000000028','00000000-0000-0000-0000-000000000009','Existing women’s plan','Preserve the existing saved audience',now()+interval '4 hours',4,'female');`);
      }
      if (file === "00036_plan_groups_and_editor.sql") {
        // Real upgrade fixture: these approved members exist before groups do.
        await db.exec(`
          insert into auth.users(id,email,raw_user_meta_data) values
          ('00000000-0000-0000-0000-000000003601','upgrade-host@test.example','{"account_type":"personal"}'),
          ('00000000-0000-0000-0000-000000003602','upgrade-member@test.example','{"account_type":"personal"}');
          update profiles set display_name='Existing member',role_selected=true,onboarding_completed=true,gender='female',age=25,terms_version='2026-10-19' where id in ('00000000-0000-0000-0000-000000003601','00000000-0000-0000-0000-000000003602');
          insert into posts(id,author_id,title,description,starts_at,vacancies,venue_name,location_lat,location_lng,location_source) values ('10000000-0000-0000-0000-000000003601','00000000-0000-0000-0000-000000003601','Before groups existed','Preserve approved participants during upgrade',now()+interval '10 hours',2,'Existing meeting spot',-30,-140,'manual');
          insert into join_requests(post_id,requester_id,status) values ('10000000-0000-0000-0000-000000003601','00000000-0000-0000-0000-000000003602','approved');
        `);
      }
      if (file === "00038_plan_groups_after_first_join.sql") {
        await db.exec(`
          insert into posts(id,author_id,title,description,starts_at,vacancies,venue_name,location_lat,location_lng,location_source) values ('10000000-0000-0000-0000-000000003801','00000000-0000-0000-0000-000000003601','Previously host-only chat','Keep this existing history private',now()+interval '12 hours',2,'Meeting spot',-30,-140,'manual');
          update plan_groups set name='Original custom name',custom_name=true where post_id='10000000-0000-0000-0000-000000003801';
          insert into plan_group_messages(group_id,sender_id,body,client_key) select id,'00000000-0000-0000-0000-000000003601','Preserve this old message','before-first-join-migration' from plan_groups where post_id='10000000-0000-0000-0000-000000003801';
        `);
      }
      if (file === "00042_plan_message_notification_sender.sql") {
        await db.exec(`
          insert into plan_group_messages(group_id,sender_id,body,client_key)
          select id,'00000000-0000-0000-0000-000000003601','Legacy hello','legacy-notice-sender-00042'
          from plan_groups where post_id='10000000-0000-0000-0000-000000003601';
          update notifications set read_at='2026-01-01 00:00:00+00'
          where kind='plan_group_message' and ref_id in
          (select id from plan_group_messages where client_key='legacy-notice-sender-00042');
        `);
        legacyGroupNotice = (
          await db.query(`select n.id,n.title,n.created_at::text,n.read_at::text,
            (select count(*)::int from push_jobs where notification_id=n.id) push_jobs
            from notifications n join plan_group_messages m on m.id=n.ref_id
            where n.kind='plan_group_message' and m.client_key='legacy-notice-sender-00042'`)
        ).rows[0];
      }
      await db.exec(sql);
      if (file === "00009_offers_bookings.sql") {
        await db.exec(`insert into auth.users(id,email,raw_user_meta_data)values('00000000-0000-0000-0000-000000000009','legacy@test.example','{"account_type":"business"}');
        update profiles set verification_status='verified',onboarding_completed=true where id='00000000-0000-0000-0000-000000000009';
        insert into offers(id,business_id,title,description,starts_at,ends_at,status)values('10000000-0000-0000-0000-000000000009','00000000-0000-0000-0000-000000000009','Legacy offer','A legacy offer description',now()+interval '2 hours',now()+interval '4 hours','draft');
        insert into bookings(id,offer_id,customer_id,slot)values('20000000-0000-0000-0000-000000000009','10000000-0000-0000-0000-000000000009','00000000-0000-0000-0000-000000000009',now()+interval '2 hours');
        insert into threads(id,booking_id)values('30000000-0000-0000-0000-000000000009','20000000-0000-0000-0000-000000000009');
        insert into messages(thread_id,sender_id,body)values('30000000-0000-0000-0000-000000000009','00000000-0000-0000-0000-000000000009','Preserve this message');
        insert into notifications(user_id,title,body)values('00000000-0000-0000-0000-000000000009','Legacy notification','Preserve this notification');`);
      }
    } catch (e) {
      throw new Error(
        `Migration ${file}: ${e instanceof Error ? e.message + " " + JSON.stringify({ position: (e as any).position, where: (e as any).where, internalQuery: (e as any).internalQuery }) : e}`,
      );
    }
  }
  await db.exec(
    "insert into venues(id,name,category,area) values('10000000-0000-0000-0000-000000000032','Test meeting venue','Café','Kakkanad')",
  );
  for (const [id, role] of [
    [host, "personal"],
    [b, "personal"],
    [c, "personal"],
    [outsider, "personal"],
    [biz, "business"],
  ]) {
    await db.query(
      "insert into auth.users(id,email,raw_user_meta_data) values($1,$2,$3)",
      [
        id,
        `${id}@test.example`,
        JSON.stringify({ account_type: role, display_name: "Test User" }),
      ],
    );
    await db.query(
      "update profiles set age=25,gender='male',terms_version='2026-10-19',onboarding_completed=true,business_name='Test Salon',business_details='{}',verification_status=$2 where id=$1",
      [id, role === "business" ? "verified" : "unverified"],
    );
  }
  await db.query(
    "insert into venues(business_id,name,category,area,verified_at) values($1,'Test Salon','Salon','Kakkanad',now())",
    [biz],
  );
});
after(async () => {
  await db?.close();
});
// This reset is exercised in a rolled-back transaction, so later fixtures survive.
test("operator testing reset clears the actual schema without removing admin access or global cost limits", async () => {
  const { clearDataSql, CLEAR_TABLES, PROJECT } =
    await import("../scripts/reset-test-data.mjs");
  const owner = "00000000-0000-0000-0000-00000000ff01";
  const existingOwner = (
    await db.query(
      "select id from auth.users where lower(email)='cocsreeraj@gmail.com'",
    )
  ).rows;
  assert.equal(existingOwner.length, 0);
  const rolledBack = new Error("expected reset test rollback");
  try {
    await db.transaction(async (tx: any) => {
      await tx.query(
        "insert into auth.users(id,email,raw_user_meta_data) values($1,'cocsreeraj@gmail.com','{}')",
        [owner],
      );
      await tx.query(
        "insert into admin_console_members(user_id,role) values($1,'owner')",
        [owner],
      );
      await tx.query(
        "update profiles set avatar_url=$2,verification_doc_path='old-proof' where id=$1",
        [
          owner,
          `https://${PROJECT}.supabase.co/storage/v1/object/public/avatars/${owner}/avatar.jpg`,
        ],
      );
      await tx.exec("delete from storage.objects");
      await tx.exec(
        "insert into place_search_usage(scope,subject,window_start,requests) values('global_day','all',date_trunc('day',now()),7),('user_day','old-account',date_trunc('day',now()),3) on conflict(scope,subject,window_start) do update set requests=excluded.requests",
      );
      const tables = (
        await tx.query(
          "select table_name from information_schema.tables where table_schema='public' and table_type='BASE TABLE' order by table_name",
        )
      ).rows.map((r: any) => r.table_name);
      const userIds = (
        await tx.query("select id::text from auth.users order by id::text")
      ).rows.map((r: any) => r.id);
      const adminIds = (
        await tx.query(
          "select user_id::text from admin_console_members order by user_id::text",
        )
      ).rows.map((r: any) => r.user_id);
      const sql = clearDataSql({
        project: PROJECT,
        ownerPresent: true,
        tables,
        userIds,
        adminIds,
        files: [],
        counts: {},
      });
      // Keep the helper's guards/locks/statements but use this test's rollback boundary.
      await tx.exec(sql.replace(/^begin;/, "").replace(/commit;$/, ""));
      for (const table of CLEAR_TABLES.filter((t: string) =>
        tables.includes(t),
      ))
        assert.equal(
          (await tx.query(`select count(*)::int n from public.${table}`))
            .rows[0].n,
          0,
          table,
        );
      assert.equal(
        (await tx.query("select count(*)::int n from admin_console_members"))
          .rows[0].n,
        adminIds.length,
      );
      assert.equal(
        (
          await tx.query(
            "select avatar_url,verification_doc_path from profiles where id=$1",
            [owner],
          )
        ).rows[0].avatar_url,
        null,
      );
      assert.equal(
        (
          await tx.query(
            "select requests from place_search_usage where scope='global_day' and subject='all' and window_start=date_trunc('day',now())",
          )
        ).rows[0].requests,
        7,
      );
      assert.equal(
        (
          await tx.query(
            "select count(*)::int n from place_search_usage where scope='user_day'",
          )
        ).rows[0].n,
        0,
      );
      // Simulate only the final Auth cascade in this disposable database.
      await tx.query("delete from auth.users where not(id=any($1::uuid[]))", [
        adminIds,
      ]);
      assert.equal(
        (await tx.query("select count(*)::int n from auth.users")).rows[0].n,
        adminIds.length,
      );
      assert.equal(
        (await tx.query("select count(*)::int n from profiles")).rows[0].n,
        adminIds.length,
      );
      throw rolledBack;
    });
    assert.fail("Reset test must roll back");
  } catch (error) {
    if (error !== rolledBack) throw error;
  }
});
test("all migrations preserve legacy data tables", async () => {
  for (const table of [
    "legacy_messages",
    "legacy_threads",
    "legacy_notifications",
  ])
    assert.equal(
      (await db.query("select to_regclass($1) as t", [table])).rows[0].t,
      table,
    );
});
test("post photo ownership permits host attachments and rejects another user's writes", async () => {
  const pid = await post();
  await db.query(
    "insert into storage.objects(bucket_id,name) values('photos',$1)",
    [host + "/posts/plan.png"],
  );
  const photo = (
    await asUser(host, (tx) =>
      tx.query(
        "insert into post_photos(post_id,photo_url,sort_order) values($1,$2,0) returning id",
        [
          pid,
          "https://photos.test/storage/v1/object/public/photos/" +
            host +
            "/posts/plan.png",
        ],
      ),
    )
  ).rows[0];
  const gallery = await asUser(b, (tx) =>
    tx.query("select photo_url from post_photos where post_id=$1", [pid]),
  );
  assert.equal(
    gallery.rows[0].photo_url,
    "https://photos.test/storage/v1/object/public/photos/" +
      host +
      "/posts/plan.png",
  );
  await assert.rejects(
    asUser(b, (tx) =>
      tx.query(
        "insert into post_photos(post_id,photo_url) values($1,'https://photos.test/forged.png')",
        [pid],
      ),
    ),
    /row-level security|active owner/,
  );
  await asUser(b, (tx) =>
    tx.query("delete from post_photos where id=$1", [photo.id]),
  );
  assert.equal(
    (
      await db.query("select count(*)::int as n from post_photos where id=$1", [
        photo.id,
      ])
    ).rows[0].n,
    1,
  );
  await asUser(host, (tx) =>
    tx.query("delete from post_photos where id=$1", [photo.id]),
  );
  assert.equal(
    (
      await db.query("select count(*)::int as n from post_photos where id=$1", [
        photo.id,
      ])
    ).rows[0].n,
    0,
  );
});
test("legacy messages, notifications and bookings survive the upgrade", async () => {
  assert.equal(
    (await db.query("select body from legacy_messages")).rows[0].body,
    "Preserve this message",
  );
  assert.equal(
    (await db.query("select body from legacy_notifications")).rows[0].body,
    "Preserve this notification",
  );
  const old = (
    await db.query(
      "select slot_id,hold_expires_at from bookings where id='20000000-0000-0000-0000-000000000009'",
    )
  ).rows[0];
  assert.ok(old.slot_id);
  assert.equal(old.hold_expires_at, null);
});
test("raw request insert/approval and anonymous RPC are rejected", async () => {
  const p = await post();
  await assert.rejects(
    asUser(b, (tx) =>
      tx.query(
        "insert into join_requests(post_id,requester_id,status) values($1,$2,'approved')",
        [p, b],
      ),
    ),
    /permission denied/,
  );
  const r = await request(b, p);
  await assert.rejects(
    asUser(b, (tx) =>
      tx.query("update join_requests set status='approved' where id=$1", [r]),
    ),
    /permission denied/,
  );
  await assert.rejects(
    asUser(
      null,
      (tx) => tx.query("select approve_join_request($1)", [r]),
      "anon",
    ),
    /permission denied/,
  );
  await assert.rejects(
    asUser(b, (tx) => tx.query("select approve_join_request($1)", [r])),
    /host/,
  );
});
test("capacity, consistent counts, withdrawal and closure", async () => {
  const p = await post(1),
    r = await request(b, p),
    r2 = await request(c, p);
  await asUser(host, (tx) => tx.query("select approve_join_request($1)", [r]));
  await assert.rejects(
    asUser(host, (tx) => tx.query("select approve_join_request($1)", [r2])),
    /closed|full/,
  );
  for (const id of [host, b, c, outsider]) {
    const result = await asUser(id, (tx) =>
      tx.query("select approved_count,status from post_cards where id=$1", [p]),
    );
    assert.equal(result.rows[0].approved_count, 1);
    assert.equal(result.rows[0].status, "closed");
  }
  const privateRows = await asUser(outsider, (tx) =>
    tx.query("select * from join_requests where post_id=$1", [p]),
  );
  assert.equal(privateRows.rows.length, 0);
  await assert.rejects(
    asUser(c, (tx) => tx.query("select withdraw_join_request($1)", [r])),
    /participant/,
  );
  await asUser(b, (tx) => tx.query("select withdraw_join_request($1)", [r]));
  assert.equal(
    (await db.query("select status from posts where id=$1", [p])).rows[0]
      .status,
    "open",
  );
  await asUser(host, (tx) => tx.query("select approve_join_request($1)", [r2]));
  await asUser(host, (tx) => tx.query("select cancel_post($1)", [p]));
  await asUser(c, (tx) => tx.query("select withdraw_join_request($1)", [r2]));
  assert.equal(
    (await db.query("select status from posts where id=$1", [p])).rows[0]
      .status,
    "cancelled",
  );
});
test("join requests carry an optional note only the host and requester can read", async () => {
  const p = await post();
  const note = (id: string) =>
    asUser(id, (tx) =>
      tx.query("select note from join_requests where post_id=$1", [p]),
    );
  await assert.rejects(
    asUser(b, (tx) =>
      tx.query("select request_join($1,$2)", [p, "x".repeat(281)]),
    ),
    /280/,
  );
  await asUser(b, (tx) =>
    tx.query("select request_join($1,$2)", [p, "  I’ll bring the football  "]),
  );
  assert.equal((await note(host)).rows[0].note, "I’ll bring the football");
  assert.equal((await note(b)).rows[0].note, "I’ll bring the football");
  assert.equal((await note(outsider)).rows.length, 0);
  // A blank note is stored as no note.
  await asUser(c, (tx) => tx.query("select request_join($1,$2)", [p, "   "]));
  const rows = (
    await db.query("select note from join_requests where requester_id=$1", [c])
  ).rows;
  assert.equal(rows[0].note, null);
});
test("no self-joining, duplicates, expired joins or direct post status edits", async () => {
  const p = await post();
  await assert.rejects(request(host, p), /own post/);
  await request(b, p);
  await assert.rejects(request(b, p), /already/);
  await assert.rejects(
    asUser(host, (tx) =>
      tx.query("update posts set status='open' where id=$1", [p]),
    ),
    /permission denied/,
  );
  await db.query(
    "update posts set expires_at=now()+interval '1 minute' where id=$1",
    [p],
  );
  // Time-based expiry is enforced using server time, not a client field.
  await db.query("alter table posts disable trigger trg_guard_post_edit");
  await db.query(
    "update posts set expires_at=now()-interval '1 minute' where id=$1",
    [p],
  );
  await db.query("alter table posts enable trigger trg_guard_post_edit");
  await assert.rejects(request(c, p), /expired/);
});
test("private profile fields and protected role cannot be read/changed by other users", async () => {
  await assert.rejects(
    asUser(outsider, (tx) =>
      tx.query(
        "select business_details,verification_doc_path from profiles where id=$1",
        [biz],
      ),
    ),
    /permission denied/,
  );
  const own = await asUser(b, (tx) => tx.query("select get_my_profile() as p"));
  assert.equal(own.rows[0].p.id, b);
  await assert.rejects(
    asUser(b, (tx) =>
      tx.query("update profiles set account_type='business' where id=$1", [b]),
    ),
    /permission denied/,
  );
  await assert.rejects(
    asUser(b, (tx) =>
      tx.query(
        "update profiles set verification_status='verified' where id=$1",
        [b],
      ),
    ),
    /permission denied/,
  );
  await assert.rejects(
    asUser(b, (tx) => tx.query("select select_account_type('business')")),
    /already/,
  );
});
test("new Google user chooses Business once without changing returning roles", async () => {
  const id = "00000000-0000-0000-0000-000000000006";
  await db.query(
    "insert into auth.users(id,email,raw_user_meta_data)values($1,'google@test.example','{}')",
    [id],
  );
  assert.equal(
    (await db.query("select role_selected from profiles where id=$1", [id]))
      .rows[0].role_selected,
    false,
  );
  await asUser(id, (tx) => tx.query("select select_account_type('business')"));
  // Picking a lane before login is not adult/terms consent or completed setup.
  const selected = (
    await asUser(id, (tx) => tx.query("select get_my_profile() p"))
  ).rows[0].p;
  assert.equal(selected.role_selected, true);
  assert.equal(selected.onboarding_completed, false);
  assert.equal(selected.terms_version, null);
  // Duplicate OAuth callbacks may repeat this RPC safely.
  await asUser(id, (tx) => tx.query("select select_account_type('business')"));
  assert.equal(
    (await db.query("select account_type from profiles where id=$1", [id]))
      .rows[0].account_type,
    "business",
  );
  await assert.rejects(
    asUser(id, (tx) => tx.query("select select_account_type('personal')")),
    /already/,
  );
});
test("unverified publishing and self-service venue claims fail", async () => {
  const venue = (await db.query("select id from venues limit 1")).rows[0].id;
  await assert.rejects(
    asUser(b, (tx) => tx.query("select claim_venue($1)", [venue])),
    /review/,
  );
  await assert.rejects(
    asUser(b, (tx) =>
      tx.query(
        `insert into offers(business_id,title,description,starts_at,ends_at,status)values($1,'Sale offer','Example description',now()+interval '2 hours',now()+interval '4 hours','live')`,
        [b],
      ),
    ),
    /business onboarding/,
  );
});
let oid: string, sid: string, bkid: string;
test("stable slots enforce capacity and block direct booking bypasses", async () => {
  oid = (
    await db.query(
      `insert into offers(business_id,title,description,starts_at,ends_at,slot_capacity,status)values($1,'Haircut offer','A test haircut offer',date_trunc('minute',now())+interval '2 hours',date_trunc('minute',now())+interval '4 hours',1,'live')returning id`,
      [biz],
    )
  ).rows[0].id;
  sid = (
    await db.query(
      "select id from offer_slots where offer_id=$1 order by starts_at",
      [oid],
    )
  ).rows[0].id;
  await assert.rejects(
    asUser(b, (tx) =>
      tx.query(
        "insert into bookings(offer_id,customer_id,slot,party_size)values($1,$2,now()+interval '2 hours',999)",
        [oid, b],
      ),
    ),
    /permission denied/,
  );
  const result = await asUser(b, (tx) =>
    tx.query("select book_offer_slot($1,1) as r", [sid]),
  );
  bkid = result.rows[0].r.booking_id;
  await assert.rejects(
    asUser(c, (tx) => tx.query("select book_offer_slot($1,1)", [sid])),
    /seats/,
  );
  await assert.rejects(
    asUser(b, (tx) =>
      tx.query("update bookings set status='confirmed' where id=$1", [bkid]),
    ),
    /permission denied/,
  );
  await assert.rejects(
    asUser(b, (tx) =>
      tx.query("select change_booking_status($1,'confirmed')", [bkid]),
    ),
    /business/,
  );
  await assert.rejects(
    asUser(c, (tx) =>
      tx.query("select change_booking_status($1,'cancelled')", [bkid]),
    ),
    /not your/,
  );
  await assert.rejects(
    asUser(c, (tx) =>
      tx.query(
        "select create_booking($1,now()+interval '2 hours 1 minute',1)",
        [oid],
      ),
    ),
    /business-defined/,
  );
});
test("cancellation releases capacity and cannot be reconfirmed", async () => {
  await asUser(b, (tx) =>
    tx.query("select change_booking_status($1,'cancelled')", [bkid]),
  );
  await asUser(c, (tx) => tx.query("select book_offer_slot($1,1)", [sid]));
  await assert.rejects(
    asUser(biz, (tx) =>
      tx.query("select change_booking_status($1,'confirmed')", [bkid]),
    ),
    /cannot be confirmed/,
  );
});
test("expired pending holds release seats and cannot be confirmed", async () => {
  const id = (
    await db.query(
      "select id from bookings where slot_id=$1 and customer_id=$2",
      [sid, c],
    )
  ).rows[0].id;
  await db.query(
    "update bookings set hold_expires_at=now()-interval '1 minute' where id=$1",
    [id],
  );
  await assert.rejects(
    asUser(biz, (tx) =>
      tx.query("select change_booking_status($1,'confirmed')", [id]),
    ),
    /cannot be confirmed/,
  );
  await asUser(b, (tx) => tx.query("select book_offer_slot($1,1)", [sid]));
});
test("server outbox and notification text are inaccessible to clients", async () => {
  await assert.rejects(
    asUser(b, (tx) => tx.query("select claim_push_jobs()")),
    /permission denied/,
  );
  await assert.rejects(
    asUser(b, (tx) => tx.query("select * from push_jobs")),
    /permission denied/,
  );
  await assert.rejects(
    asUser(b, (tx) => tx.query("update notifications set title='forged'")),
    /permission denied/,
  );
  const count = (await db.query("select count(*) as n from push_jobs")).rows[0]
    .n;
  assert.ok(Number(count) > 0);
});
test("a push token moves to current account only", async () => {
  await asUser(b, (tx) =>
    tx.query(
      "select register_push_token('ExponentPushToken[test123]','android')",
    ),
  );
  await asUser(c, (tx) =>
    tx.query(
      "select register_push_token('ExponentPushToken[test123]','android')",
    ),
  );
  const rows = (
    await db.query(
      "select user_id from push_tokens where token='ExponentPushToken[test123]' ",
    )
  ).rows;
  assert.equal(rows.length, 1);
  assert.equal(rows[0].user_id, c);
});

test(
  "simultaneous last-spot approvals and bookings serialize across connections",
  { skip: !process.env.TEST_DATABASE_URL },
  async () => {
    const p = await post(1),
      rb = await request(b, p),
      rc = await request(c, p);
    const approvals = await Promise.allSettled([
      asUser(host, (tx) => tx.query("select approve_join_request($1)", [rb])),
      asUser(host, (tx) => tx.query("select approve_join_request($1)", [rc])),
    ]);
    assert.equal(approvals.filter((r) => r.status === "fulfilled").length, 1);
    const slots = (
      await db.query(
        "select id from offer_slots where offer_id=$1 order by starts_at desc",
        [oid],
      )
    ).rows;
    const bookings = await Promise.allSettled([
      asUser(b, (tx) =>
        tx.query("select book_offer_slot($1,1)", [slots[0].id]),
      ),
      asUser(c, (tx) =>
        tx.query("select book_offer_slot($1,1)", [slots[0].id]),
      ),
    ]);
    assert.equal(bookings.filter((r) => r.status === "fulfilled").length, 1);
  },
);

async function auditBusiness(verified = true) {
  const id = (await db.query("select gen_random_uuid() as id")).rows[0].id;
  await db.query(
    "insert into auth.users(id,email,raw_user_meta_data) values($1,$2,$3)",
    [
      id,
      `${id}@test.example`,
      JSON.stringify({ account_type: "business", display_name: "Audit Salon" }),
    ],
  );
  await db.query(
    'update profiles set role_selected=true,onboarding_completed=true,business_name=\'Audit Salon\',business_details=\'{"category":"Salon","area":"Kakkanad"}\',verification_status=$2 where id=$1',
    [id, verified ? "verified" : "unverified"],
  );
  if (verified)
    await db.query(
      "insert into venues(business_id,name,category,area,verified_at) values($1,'Audit Salon','Salon','Kakkanad',now())",
      [id],
    );
  return id;
}
async function auditOffer(owner: string) {
  const id = (
    await db.query(
      "insert into offers(business_id,title,description,starts_at,ends_at,slot_capacity,slot_minutes,resource_key,status) values($1,'Audit haircut','A friendly haircut service',date_trunc('minute',now())+interval '2 hours',date_trunc('minute',now())+interval '4 hours',1,30,gen_random_uuid()::text,'live') returning id",
      [owner],
    )
  ).rows[0].id;
  const slot = (
    await db.query(
      "select id from offer_slots where offer_id=$1 order by starts_at limit 1",
      [id],
    )
  ).rows[0].id;
  return { id, slot };
}

test("audit: proof submission works without pg_net and queues a private review job", async () => {
  const owner = await auditBusiness(false);
  const path = `${owner}/proof.jpg`;
  await asUser(owner, (tx) =>
    tx.query(
      "insert into storage.objects(bucket_id,name) values('verification_docs',$1)",
      [path],
    ),
  );
  await asUser(owner, (tx) =>
    tx.query("select submit_business_verification($1,$2)", [
      path,
      JSON.stringify(submittedVenue),
    ]),
  );
  assert.equal(
    (
      await db.query("select verification_status from profiles where id=$1", [
        owner,
      ])
    ).rows[0].verification_status,
    "pending",
  );
  assert.equal(
    (
      await db.query(
        "select count(*)::int n from verification_review_jobs where user_id=$1 and document_path=$2",
        [owner, path],
      )
    ).rows[0].n,
    1,
  );
});

test("audit: an offer cannot have a window shorter than one bookable slot", async () => {
  const owner = await auditBusiness();
  await assert.rejects(
    asUser(owner, (tx) =>
      tx.query(
        "insert into offers(business_id,title,description,starts_at,ends_at,slot_minutes,status) values($1,'Short offer','A test offer description',now()+interval '2 hours',now()+interval '2 hours 5 minutes',60,'live')",
        [owner],
      ),
    ),
    /slot|window|invalid/,
  );
});

test("audit: customer retains offer context after an offer is cancelled; outsider cannot read drafts", async () => {
  const owner = await auditBusiness();
  const offer = await auditOffer(owner);
  await asUser(b, (tx) =>
    tx.query("select book_offer_slot($1,1)", [offer.slot]),
  );
  await db.query("update offers set status='cancelled' where id=$1", [
    offer.id,
  ]);
  const visible = await asUser(b, (tx) =>
    tx.query("select title,business_id from offers where id=$1", [offer.id]),
  );
  assert.equal(visible.rows.length, 1);
  assert.equal(visible.rows[0].business_id, owner);
  assert.equal(
    (
      await asUser(outsider, (tx) =>
        tx.query("select id from offers where id=$1", [offer.id]),
      )
    ).rows.length,
    0,
  );
});

test("audit: chat members cannot forge message timestamps or direct read watermarks", async () => {
  const p = await post();
  const r = await request(b, p);
  await asUser(host, (tx) => tx.query("select approve_join_request($1)", [r]));
  const conversation = (
    await asUser(b, (tx) =>
      tx.query("select get_or_create_conversation($1,$2,null) id", [host, p]),
    )
  ).rows[0].id;
  await assert.rejects(
    asUser(b, (tx) =>
      tx.query(
        "insert into messages(conversation_id,sender_id,body,created_at) values($1,$2,'Forged future message',now()+interval '1 year')",
        [conversation, b],
      ),
    ),
    /permission denied/,
  );
  await assert.rejects(
    asUser(b, (tx) =>
      tx.query(
        "insert into conversation_reads(conversation_id,user_id,last_read_at) values($1,$2,now()+interval '1 year')",
        [conversation, b],
      ),
    ),
    /permission denied/,
  );
});

test("audit: resubmitting a declined request notifies the host again", async () => {
  const p = await post();
  const r = await request(b, p);
  await asUser(host, (tx) => tx.query("select decline_join_request($1)", [r]));
  await request(b, p);
  const count = (
    await db.query(
      "select count(*)::int n from notifications where user_id=$1 and ref_id=$2 and kind='join_request'",
      [host, p],
    )
  ).rows[0].n;
  assert.equal(count, 2);
});

test("audit: owner offer RPC publishes and cancels reservations atomically; foreign and raw writes fail", async () => {
  const owner = await auditBusiness();
  const offer = await auditOffer(owner);
  const booking = (
    await asUser(b, (tx) =>
      tx.query("select book_offer_slot($1,1) result", [offer.slot]),
    )
  ).rows[0].result.booking_id;
  await assert.rejects(
    asUser(owner, (tx) =>
      tx.query("update offers set title='Raw edit' where id=$1", [offer.id]),
    ),
    /permission denied/,
  );
  await assert.rejects(
    asUser(outsider, (tx) =>
      tx.query("select update_offer($1,$2)", [
        offer.id,
        JSON.stringify({ status: "cancelled" }),
      ]),
    ),
    /not yours/,
  );
  await assert.rejects(
    asUser(owner, (tx) =>
      tx.query("select update_offer($1,$2)", [
        offer.id,
        JSON.stringify({ business_id: outsider }),
      ]),
    ),
    /protected/,
  );
  await asUser(owner, (tx) =>
    tx.query("select update_offer($1,$2)", [
      offer.id,
      JSON.stringify({ title: "Updated haircut" }),
    ]),
  );
  await asUser(owner, (tx) =>
    tx.query("select change_booking_status($1,'confirmed')", [booking]),
  );
  await asUser(owner, (tx) =>
    tx.query("select update_offer($1,$2)", [
      offer.id,
      JSON.stringify({ status: "cancelled" }),
    ]),
  );
  assert.equal(
    (await db.query("select status from bookings where id=$1", [booking]))
      .rows[0].status,
    "cancelled",
  );
  assert.equal(
    (
      await db.query(
        "select count(*)::int n from notifications where user_id=$1 and kind='booking_cancelled' and ref_id=$2",
        [b, offer.id],
      )
    ).rows[0].n,
    1,
  );
  assert.deepEqual(
    (
      await asUser(b, (tx) =>
        tx.query("select available_offer_slots($1) slots", [offer.id]),
      )
    ).rows[0].slots,
    [],
  );
  await assert.rejects(
    asUser(owner, (tx) =>
      tx.query("select update_offer($1,$2)", [
        offer.id,
        JSON.stringify({ status: "live" }),
      ]),
    ),
    /reopen/,
  );
});

test("audit: read cursors acknowledge only displayed messages and reject another conversation", async () => {
  const p = await post();
  const r = await request(b, p);
  await asUser(host, (tx) => tx.query("select approve_join_request($1)", [r]));
  const conversation = (
    await asUser(b, (tx) =>
      tx.query("select get_or_create_conversation($1,$2,null) id", [host, p]),
    )
  ).rows[0].id;
  const first = (
    await asUser(host, (tx) =>
      tx.query(
        "insert into messages(conversation_id,sender_id,body) values($1,$2,'First message') returning id",
        [conversation, host],
      ),
    )
  ).rows[0].id;
  const second = (
    await asUser(host, (tx) =>
      tx.query(
        "insert into messages(conversation_id,sender_id,body) values($1,$2,'Arrived after snapshot') returning id",
        [conversation, host],
      ),
    )
  ).rows[0].id;
  await asUser(b, (tx) =>
    tx.query("select mark_conversation_read($1,$2)", [conversation, first]),
  );
  const list = (
    await asUser(b, (tx) => tx.query("select list_my_conversations() result"))
  ).rows[0].result;
  assert.equal(
    list.find((row: any) => row.id === conversation)?.unread_count,
    1,
  );
  await assert.rejects(
    asUser(outsider, (tx) =>
      tx.query("select mark_conversation_read($1,$2)", [conversation, second]),
    ),
    /not a conversation member/,
  );
  await assert.rejects(
    asUser(b, (tx) =>
      tx.query("select mark_conversation_read($1,$2)", [
        conversation,
        "00000000-0000-0000-0000-000000000099",
      ]),
    ),
    /does not belong/,
  );
  await assert.rejects(
    asUser(b, (tx) =>
      tx.query(
        "insert into messages(conversation_id,sender_id,body) values($1,$2,'   ')",
        [conversation, b],
      ),
    ),
    /messages_nonblank/,
  );
  await asUser(b, (tx) =>
    tx.query("select mark_conversation_read($1,$2)", [conversation, second]),
  );
  await asUser(b, (tx) =>
    tx.query("select mark_conversation_read($1,$2)", [conversation, first]),
  );
  assert.equal(
    (
      await db.query(
        "select count(*)::int n from messages m join conversation_reads r on r.conversation_id=m.conversation_id and r.user_id=$2 where m.conversation_id=$1 and m.created_at>r.last_read_at",
        [conversation, b],
      )
    ).rows[0].n,
    0,
  );
});

test("audit: review jobs are private and reviews are atomic, single-use, and bound to the proof", async () => {
  const owner = await auditBusiness(false);
  async function submit(filename: string) {
    const path = `${owner}/${filename}`;
    await asUser(owner, (tx) =>
      tx.query(
        "insert into storage.objects(bucket_id,name) values('verification_docs',$1)",
        [path],
      ),
    );
    await asUser(owner, (tx) =>
      tx.query("select submit_business_verification($1,$2)", [
        path,
        JSON.stringify(submittedVenue),
      ]),
    );
    return (
      await db.query(
        "select id from verification_review_jobs where user_id=$1 and document_path=$2",
        [owner, path],
      )
    ).rows[0].id;
  }
  const old = await submit("first.png");
  await assert.rejects(
    asUser(owner, (tx) => tx.query("select * from verification_review_jobs")),
    /permission denied/,
  );
  await assert.rejects(
    asUser(owner, (tx) => tx.query("select claim_verification_jobs()")),
    /permission denied/,
  );
  await assert.rejects(
    asUser(owner, (tx) =>
      tx.query("select review_verification($1,'approved',null,true)", [old]),
    ),
    /permission denied/,
  );
  await db.query(
    "select review_verification($1,'rejected','Need a clearer photo')",
    [old],
  );
  assert.equal(
    (
      await db.query("select verification_note from profiles where id=$1", [
        owner,
      ])
    ).rows[0].verification_note,
    "Need a clearer photo",
  );
  await assert.rejects(
    db.query("select review_verification($1,'approved',null,true)", [old]),
    /stale|completed/,
  );
  const current = await submit("new.png");
  assert.equal(
    (
      await db.query("select verification_note from profiles where id=$1", [
        owner,
      ])
    ).rows[0].verification_note,
    null,
  );
  await assert.rejects(
    db.query("select review_verification($1,'approved',null,true)", [old]),
    /stale|completed/,
  );
  await assert.rejects(
    db.query("select review_verification($1,'bogus',null)", [current]),
    /invalid decision/,
  );
  await db.query("select review_verification($1,'approved',null,true)", [
    current,
  ]);
  assert.equal(
    (
      await db.query("select verification_status from profiles where id=$1", [
        owner,
      ])
    ).rows[0].verification_status,
    "verified",
  );
  await assert.rejects(
    db.query("select review_verification($1,'rejected','Changed mind')", [
      current,
    ]),
    /stale|completed/,
  );
  assert.equal(
    (
      await db.query(
        "select count(*)::int n from notifications where user_id=$1 and kind='verification_approved'",
        [owner],
      )
    ).rows[0].n,
    1,
  );
});

test(
  "audit: concurrent offer cancellation and reservation cannot leave active seats",
  { skip: !process.env.TEST_DATABASE_URL },
  async () => {
    const owner = await auditBusiness(),
      offer = await auditOffer(owner);
    await Promise.allSettled([
      asUser(b, (tx) => tx.query("select book_offer_slot($1,1)", [offer.slot])),
      asUser(owner, (tx) =>
        tx.query("select update_offer($1,$2)", [
          offer.id,
          JSON.stringify({ status: "cancelled" }),
        ]),
      ),
    ]);
    assert.equal(
      (await db.query("select status from offers where id=$1", [offer.id]))
        .rows[0].status,
      "cancelled",
    );
    assert.equal(
      (
        await db.query(
          "select count(*)::int n from bookings where offer_id=$1 and status in ('pending','confirmed')",
          [offer.id],
        )
      ).rows[0].n,
      0,
    );
  },
);

test(
  "audit: concurrent reviewers save one decision and workers lease distinct review jobs",
  { skip: !process.env.TEST_DATABASE_URL },
  async () => {
    const owner = await auditBusiness(false),
      path = `${owner}/proof.png`;
    await asUser(owner, (tx) =>
      tx.query(
        "insert into storage.objects(bucket_id,name) values('verification_docs',$1)",
        [path],
      ),
    );
    await asUser(owner, (tx) =>
      tx.query("select submit_business_verification($1,$2)", [
        path,
        JSON.stringify(submittedVenue),
      ]),
    );
    const job = (
      await db.query(
        "select id from verification_review_jobs where user_id=$1",
        [owner],
      )
    ).rows[0].id;
    const leases = await Promise.all([
      asUser(
        null,
        (tx) => tx.query("select * from claim_verification_jobs()"),
        "service_role",
      ),
      asUser(
        null,
        (tx) => tx.query("select * from claim_verification_jobs()"),
        "service_role",
      ),
    ]);
    const ids = leases.flatMap((result) =>
      result.rows.map((row: any) => row.id),
    );
    assert.equal(new Set(ids).size, ids.length);
    assert.ok(ids.includes(job));
    const decisions = await Promise.allSettled([
      asUser(
        null,
        (tx) =>
          tx.query("select review_verification($1,'approved',null,true)", [
            job,
          ]),
        "service_role",
      ),
      asUser(
        null,
        (tx) =>
          tx.query(
            "select review_verification($1,'rejected','Unclear proof')",
            [job],
          ),
        "service_role",
      ),
    ]);
    assert.equal(
      decisions.filter((result) => result.status === "fulfilled").length,
      1,
    );
    assert.equal(
      (
        await db.query(
          "select count(*)::int n from notifications where user_id=$1 and kind in ('verification_approved','verification_rejected')",
          [owner],
        )
      ).rows[0].n,
      1,
    );
  },
);

test("audit: offers inherit reviewed venue ownership, and unverified drafts cannot publish through RPC", async () => {
  const owner = await auditBusiness(false);
  const venue = (
    await db.query(
      "insert into venues(business_id,name,category,area) values($1,'Audit Salon','Salon','Kakkanad') returning id",
      [owner],
    )
  ).rows[0].id;
  const offer = (
    await asUser(owner, (tx) =>
      tx.query(
        "insert into offers(business_id,title,description,starts_at,ends_at,status) values($1,'Draft haircut','Friendly salon haircut',now()+interval '2 hours',now()+interval '4 hours','draft') returning id,venue_id",
        [owner],
      ),
    )
  ).rows[0];
  assert.equal(offer.venue_id, venue);
  await assert.rejects(
    asUser(owner, (tx) =>
      tx.query("select update_offer($1,$2)", [
        offer.id,
        JSON.stringify({ status: "live" }),
      ]),
    ),
    /verified/,
  );
  await db.query(
    "update profiles set verification_status='verified' where id=$1",
    [owner],
  );
  await asUser(owner, (tx) =>
    tx.query("select update_offer($1,$2)", [
      offer.id,
      JSON.stringify({ status: "live" }),
    ]),
  );
  assert.equal(
    (
      await asUser(outsider, (tx) =>
        tx.query("select id from offers where id=$1", [offer.id]),
      )
    ).rows.length,
    1,
  );
  await db.query(
    "update profiles set verification_status='rejected' where id=$1",
    [owner],
  );
  assert.equal(
    (
      await asUser(outsider, (tx) =>
        tx.query("select id from offers where id=$1", [offer.id]),
      )
    ).rows.length,
    0,
  );
  assert.deepEqual(
    (
      await asUser(b, (tx) =>
        tx.query("select available_offer_slots($1) slots", [offer.id]),
      )
    ).rows[0].slots,
    [],
  );
  const other = await auditBusiness();
  await assert.rejects(
    asUser(other, (tx) =>
      tx.query(
        "insert into offers(business_id,venue_id,title,description,starts_at,ends_at,status) values($1,$2,'Foreign venue','Friendly salon haircut',now()+interval '2 hours',now()+interval '4 hours','draft')",
        [other, venue],
      ),
    ),
    /associated with your business/,
  );
});

test("audit: search metacharacters match literal text rather than broad patterns", async () => {
  const { searchLiteral } = await import("../src/utils/searchFilter");
  for (const term of [
    "50%",
    "a_b",
    "*",
    "(coffee)",
    "a.b",
    "back\\slash",
    "a|b",
    "[x]",
  ]) {
    const pattern = JSON.parse(searchLiteral(term));
    assert.equal(
      (
        await db.query("select $1::text ~* $2::text as matches", [
          `before ${term} after`,
          pattern,
        ])
      ).rows[0].matches,
      true,
    );
    assert.equal(
      (
        await db.query("select $1::text ~* $2::text as matches", [
          "unrelated text",
          pattern,
        ])
      ).rows[0].matches,
      false,
    );
  }
});

test("place search quotas are private, service-only, and enforce a shared daily ceiling", async () => {
  await assert.rejects(
    asUser(b, (tx) => tx.query("select reserve_place_search($1)", [b])),
    /permission denied/,
  );
  await assert.rejects(
    asUser(b, (tx) => tx.query("select * from place_search_usage")),
    /permission denied/,
  );
  await db.query("delete from place_search_usage");
  assert.equal(
    (
      await asUser(
        null,
        (tx) => tx.query("select reserve_place_search($1) allowed", [b]),
        "service_role",
      )
    ).rows[0].allowed,
    true,
  );
  await db.query(
    "update place_search_usage set requests=2800 where scope='global_day'",
  );
  assert.equal(
    (
      await asUser(
        null,
        (tx) => tx.query("select reserve_place_search($1) allowed", [c]),
        "service_role",
      )
    ).rows[0].allowed,
    false,
  );
  assert.equal(
    (
      await db.query(
        "select count(*)::int n from place_search_usage where scope='user_day' and subject=$1",
        [c],
      )
    ).rows[0].n,
    0,
  );
});

test(
  "place search concurrent reservations cannot exceed the global daily ceiling",
  { skip: !process.env.TEST_DATABASE_URL },
  async () => {
    await db.query("delete from place_search_usage");
    await db.query(
      "insert into place_search_usage(scope,subject,window_start,requests) values('global_day','all',date_trunc('day',now() at time zone 'UTC') at time zone 'UTC',2799)",
    );
    const attempts = await Promise.all(
      [b, c].map((user) =>
        asUser(
          null,
          (tx) => tx.query("select reserve_place_search($1) allowed", [user]),
          "service_role",
        ),
      ),
    );
    assert.equal(attempts.filter((result) => result.rows[0].allowed).length, 1);
    assert.equal(
      (
        await db.query(
          "select requests from place_search_usage where scope='global_day'",
        )
      ).rows[0].requests,
      2800,
    );
  },
);

test(
  "selected place coordinates return only Nearry venues within the chosen radius",
  { skip: !process.env.TEST_DATABASE_URL },
  async () => {
    const near = (
      await db.query(
        "insert into venues(name,category,area,location) values('Place search nearby fixture','Café','Kakkanad',st_setsrid(st_makepoint(76.363,10.007),4326)::geography) returning id",
      )
    ).rows[0].id;
    const far = (
      await db.query(
        "insert into venues(name,category,area,location) values('Place search distant fixture','Café','Elsewhere',st_setsrid(st_makepoint(77.363,11.007),4326)::geography) returning id",
      )
    ).rows[0].id;
    const results = (
      await asUser(b, (tx) =>
        tx.query(
          "select nearby_venues_with_distance(10.007,76.363,5000) places",
        ),
      )
    ).rows[0].places;
    assert.ok(results.some((venue: any) => venue.id === near));
    assert.ok(!results.some((venue: any) => venue.id === far));
    assert.ok(results.every((venue: any) => venue.distance_m <= 5000));
  },
);

async function corePersonal() {
  const id = (await db.query("select gen_random_uuid() id")).rows[0].id;
  await db.query(
    'insert into auth.users(id,email,raw_user_meta_data) values($1,$2,\'{"account_type":"personal","display_name":"Neighbour"}\')',
    [id, `${id}@test.example`],
  );
  await db.query(
    "update profiles set age=25,gender='male',terms_version='2026-10-19',onboarding_completed=true where id=$1",
    [id],
  );
  return id;
}

test("core journey: create, request, approve, chat, read and cancel preserve permissions and notify participants", async () => {
  const owner = await corePersonal(),
    participant = await corePersonal(),
    waiting = await corePersonal();
  const p = (
    await asUser(owner, (tx) =>
      tx.query(
        "insert into posts(author_id,title,description,starts_at,vacancies,venue_id) values($1,'Chaya and a walk','A friendly evening by the waterfront',now()+interval '4 hours',2,'10000000-0000-0000-0000-000000000032') returning id",
        [owner],
      ),
    )
  ).rows[0].id;
  const r = await request(participant, p);
  await request(waiting, p);
  await assert.rejects(
    asUser(waiting, (tx) =>
      tx.query("select get_or_create_conversation($1,$2,null)", [owner, p]),
    ),
    /not allowed/,
  );
  await asUser(owner, (tx) => tx.query("select approve_join_request($1)", [r]));
  const conv = (
    await asUser(participant, (tx) =>
      tx.query("select get_or_create_conversation($1,$2,null) id", [owner, p]),
    )
  ).rows[0].id;
  const msg = (
    await asUser(owner, (tx) =>
      tx.query(
        "insert into messages(conversation_id,sender_id,body) values($1,$2,'See you there!') returning id",
        [conv, owner],
      ),
    )
  ).rows[0].id;
  assert.equal(
    (
      await asUser(waiting, (tx) =>
        tx.query("select * from messages where conversation_id=$1", [conv]),
      )
    ).rows.length,
    0,
  );
  await assert.rejects(
    asUser(waiting, (tx) =>
      tx.query(
        "insert into messages(conversation_id,sender_id,body) values($1,$2,'Outsider')",
        [conv, waiting],
      ),
    ),
    /row-level security/,
  );
  const before = (
    await asUser(participant, (tx) => tx.query("select unread_counts() counts"))
  ).rows[0].counts;
  assert.equal(Number(before.messages), 1);
  assert.equal(
    Number(before.notifications) - Number(before.other_notifications),
    1,
  );
  await asUser(participant, (tx) =>
    tx.query("select mark_conversation_read($1,$2)", [conv, msg]),
  );
  const after = (
    await asUser(participant, (tx) => tx.query("select unread_counts() counts"))
  ).rows[0].counts;
  assert.equal(Number(after.messages), 0);
  assert.equal(
    Number(after.notifications) - Number(after.other_notifications),
    0,
  );
  await asUser(owner, (tx) => tx.query("select cancel_post($1)", [p]));
  for (const user of [participant, waiting]) {
    assert.equal(
      (
        await asUser(user, (tx) =>
          tx.query(
            "select id from notifications where kind='post_cancelled' and ref_id=$1",
            [p],
          ),
        )
      ).rows.length,
      1,
    );
  }
  await assert.rejects(
    asUser(owner, (tx) => tx.query("select cancel_post($1)", [p])),
    /already cancelled|not found/,
  );
  await assert.rejects(request(waiting, p), /closed|expired/);
});

test("core journey: reading one message never acknowledges a newer message from the same transaction", async () => {
  const owner = await corePersonal(),
    participant = await corePersonal();
  const own = (
    await db.query(
      "insert into posts(author_id,title,description,starts_at,vacancies,venue_id) values($1,'Read cursor test','A friendly read cursor regression',now()+interval '4 hours',2,'10000000-0000-0000-0000-000000000032') returning id",
      [owner],
    )
  ).rows[0].id;
  const r = await request(participant, own);
  await asUser(owner, (tx) => tx.query("select approve_join_request($1)", [r]));
  const conv = (
    await asUser(participant, (tx) =>
      tx.query("select get_or_create_conversation($1,$2,null) id", [
        owner,
        own,
      ]),
    )
  ).rows[0].id;
  const ids = (
    await asUser(owner, (tx) =>
      tx.query(
        "insert into messages(conversation_id,sender_id,body) values($1,$2,'First'),($1,$2,'Later') returning id",
        [conv, owner],
      ),
    )
  ).rows;
  // Notifications share transaction time, while messages have separate server chronology.
  await db.query(
    "update messages set created_at=now()+interval '1 second' where id=$1",
    [ids[0].id],
  );
  await db.query(
    "update messages set created_at=now()+interval '2 seconds' where id=$1",
    [ids[1].id],
  );
  await asUser(participant, (tx) =>
    tx.query("select mark_conversation_read($1,$2)", [conv, ids[0].id]),
  );
  const rows = (
    await asUser(participant, (tx) =>
      tx.query(
        "select message_id,read_at from notifications where ref_id=$1 and kind='message' order by message_id",
        [conv],
      ),
    )
  ).rows;
  assert.ok(rows.find((n: any) => n.message_id === ids[0].id).read_at);
  assert.equal(rows.find((n: any) => n.message_id === ids[1].id).read_at, null);
  assert.equal(
    Number(
      (
        await asUser(participant, (tx) =>
          tx.query("select unread_counts() counts"),
        )
      ).rows[0].counts.messages,
    ),
    1,
  );
  await assert.rejects(
    asUser(null, (tx) => tx.query("select unread_counts()"), "anon"),
    /permission denied/,
  );
});

test("core journey: a booking retry returns its active reservation, and business cancellation releases confirmed seats", async () => {
  const business = await auditBusiness(),
    customer = await corePersonal(),
    other = await corePersonal();
  const offer = await auditOffer(business);
  const first = (
    await asUser(customer, (tx) =>
      tx.query("select book_offer_slot($1,1) result", [offer.slot]),
    )
  ).rows[0].result;
  const retry = (
    await asUser(customer, (tx) =>
      tx.query("select book_offer_slot($1,1) result", [offer.slot]),
    )
  ).rows[0].result;
  assert.equal(retry.booking_id, first.booking_id);
  assert.equal(
    (
      await db.query(
        "select count(*)::int n from bookings where slot_id=$1 and customer_id=$2",
        [offer.slot, customer],
      )
    ).rows[0].n,
    1,
  );
  await assert.rejects(
    asUser(customer, (tx) =>
      tx.query("select book_offer_slot($1,2)", [offer.slot]),
    ),
    /already requested/,
  );
  await assert.rejects(
    asUser(other, (tx) =>
      tx.query("select change_booking_status($1,'cancelled')", [
        first.booking_id,
      ]),
    ),
    /not your booking/,
  );
  await asUser(business, (tx) =>
    tx.query("select change_booking_status($1,'confirmed')", [
      first.booking_id,
    ]),
  );
  await asUser(business, (tx) =>
    tx.query("select change_booking_status($1,'cancelled')", [
      first.booking_id,
    ]),
  );
  assert.equal(
    (
      await asUser(customer, (tx) =>
        tx.query("select status from bookings where id=$1", [first.booking_id]),
      )
    ).rows[0].status,
    "cancelled",
  );
  await assert.rejects(
    asUser(business, (tx) =>
      tx.query("select change_booking_status($1,'confirmed')", [
        first.booking_id,
      ]),
    ),
    /cannot be confirmed/,
  );
  const next = (
    await asUser(customer, (tx) =>
      tx.query("select book_offer_slot($1,1) result", [offer.slot]),
    )
  ).rows[0].result;
  assert.notEqual(next.booking_id, first.booking_id);
});

test("core journey: deletion works only for owned empty posts and draft offers without history", async () => {
  const owner = await corePersonal(),
    other = await corePersonal();
  const make = async () =>
    (
      await asUser(owner, (tx) =>
        tx.query(
          "insert into posts(author_id,title,description,starts_at,vacancies,venue_id) values($1,'Empty plan','A friendly plan without any requests',now()+interval '4 hours',2,'10000000-0000-0000-0000-000000000032') returning id",
          [owner],
        ),
      )
    ).rows[0].id;
  const empty = await make();
  await assert.rejects(
    asUser(other, (tx) => tx.query("select delete_post($1)", [empty])),
    /not yours|not found/,
  );
  await assert.rejects(
    asUser(owner, (tx) => tx.query("delete from posts where id=$1", [empty])),
    /permission denied/,
  );
  await asUser(owner, (tx) => tx.query("select delete_post($1)", [empty]));
  assert.equal(
    (await db.query("select id from posts where id=$1", [empty])).rows.length,
    0,
  );
  const withHistory = await make();
  await request(other, withHistory);
  await assert.rejects(
    asUser(owner, (tx) => tx.query("select delete_post($1)", [withHistory])),
    /has requests/,
  );
  const business = await auditBusiness();
  const draft = (
    await asUser(business, (tx) =>
      tx.query(
        "insert into offers(business_id,title,description,starts_at,ends_at,status) values($1,'Draft deletion','A friendly draft without bookings',now()+interval '4 hours',now()+interval '6 hours','draft') returning id",
        [business],
      ),
    )
  ).rows[0].id;
  await assert.rejects(
    asUser(other, (tx) => tx.query("select delete_offer($1)", [draft])),
    /not yours|not found/,
  );
  await asUser(business, (tx) => tx.query("select delete_offer($1)", [draft]));
  assert.equal(
    (await db.query("select id from offers where id=$1", [draft])).rows.length,
    0,
  );
});

test("safety: reports are private, deduplicated and only service operators can moderate", async () => {
  const pid = await post();
  const report = await asUser(
    b,
    async (tx) =>
      (
        await tx.query(
          "select submit_content_report('post',$1,'spam','Unwanted advertising') as id",
          [pid],
        )
      ).rows[0].id,
  );
  const again = await asUser(
    b,
    async (tx) =>
      (
        await tx.query(
          "select submit_content_report('post',$1,'scam','Repeated report') as id",
          [pid],
        )
      ).rows[0].id,
  );
  assert.equal(report, again);
  assert.equal(
    (
      await asUser(c, (tx) =>
        tx.query("select id from content_reports where id=$1", [report]),
      )
    ).rows.length,
    0,
  );
  await assert.rejects(
    asUser(b, (tx) =>
      tx.query("select snapshot from content_reports where id=$1", [report]),
    ),
    /permission denied/,
  );
  await assert.rejects(
    asUser(b, (tx) =>
      tx.query("select review_content_report($1,'remove','')", [report]),
    ),
    /permission denied/,
  );
  await assert.rejects(
    asUser(host, (tx) =>
      tx.query("select submit_content_report('post',$1,'spam','')", [pid]),
    ),
    /own content/,
  );
  await asUser(
    null,
    (tx) =>
      tx.query("select review_content_report($1,'remove','Spam removed')", [
        report,
      ]),
    "service_role",
  );
  assert.equal(
    (
      await asUser(c, (tx) =>
        tx.query("select id from posts where id=$1", [pid]),
      )
    ).rows.length,
    0,
  );
  assert.equal(
    (
      await asUser(b, (tx) =>
        tx.query("select status from content_reports where id=$1", [report]),
      )
    ).rows[0].status,
    "resolved",
  );
});
test("safety: blocking is mutual for new joins, chat creation and raw message sends", async () => {
  const pid = await post(),
    rid = await request(b, pid);
  await asUser(host, (tx) => tx.query("select set_user_block($1,true)", [b]));
  await assert.rejects(
    asUser(host, (tx) => tx.query("select approve_join_request($1)", [rid])),
    /blocked or inactive/,
  );
  assert.equal(
    (
      await asUser(b, (tx) =>
        tx.query("select id from posts where id=$1", [pid]),
      )
    ).rows.length,
    0,
  );
  const nextPost = await post();
  await assert.rejects(
    asUser(b, (tx) => tx.query("select request_join($1)", [nextPost])),
    /blocked or inactive/,
  );
  await asUser(host, (tx) => tx.query("select set_user_block($1,false)", [b]));
  await asUser(host, (tx) =>
    tx.query("select approve_join_request($1)", [rid]),
  );
  const conv = (
    await asUser(b, (tx) =>
      tx.query("select get_or_create_conversation($1,$2,null) as id", [
        host,
        pid,
      ]),
    )
  ).rows[0].id;
  await asUser(b, (tx) => tx.query("select set_user_block($1,true)", [host]));
  await assert.rejects(
    asUser(host, (tx) =>
      tx.query("select get_or_create_conversation($1,$2,null)", [b, pid]),
    ),
    /blocked or inactive/,
  );
  await assert.rejects(
    asUser(host, (tx) =>
      tx.query(
        "insert into messages(conversation_id,sender_id,body) values($1,$2,'Unwanted message')",
        [conv, host],
      ),
    ),
    /blocked or inactive/,
  );
  assert.equal(
    (
      await asUser(b, (tx) =>
        tx.query("select conversation_safety($1) as s", [conv]),
      )
    ).rows[0].s.canMessage,
    false,
  );
  const blockList = (
    await asUser(b, (tx) => tx.query("select list_blocked_users() as items"))
  ).rows[0].items;
  assert.ok(blockList.some((u: any) => u.id === host));
  await asUser(b, (tx) => tx.query("select set_user_block($1,false)", [host]));
});
test("safety: blocking stops new bookings but retains manageable booking history", async () => {
  const owner = await auditBusiness(),
    offer = await auditOffer(owner);
  const booking = (
    await asUser(b, (tx) =>
      tx.query("select book_offer_slot($1,1) as item", [offer.slot]),
    )
  ).rows[0].item;
  await asUser(b, (tx) => tx.query("select set_user_block($1,true)", [owner]));
  assert.equal(
    (
      await asUser(b, (tx) =>
        tx.query("select id from offers where id=$1", [offer.id]),
      )
    ).rows.length,
    1,
  );
  assert.equal(
    (
      await asUser(b, (tx) =>
        tx.query("select id from discovery_offers where id=$1", [offer.id]),
      )
    ).rows.length,
    0,
  );
  await assert.rejects(
    asUser(owner, (tx) =>
      tx.query("select change_booking_status($1,'confirmed')", [
        booking.booking_id,
      ]),
    ),
    /blocked or inactive/,
  );
  await asUser(b, (tx) =>
    tx.query("select change_booking_status($1,'cancelled')", [
      booking.booking_id,
    ]),
  );
  await asUser(b, (tx) => tx.query("select set_user_block($1,false)", [owner]));
});
test("safety: private message reports require membership; block storage cannot be forged", async () => {
  const pid = await post(),
    rid = await request(c, pid);
  await asUser(host, (tx) =>
    tx.query("select approve_join_request($1)", [rid]),
  );
  const conv = (
    await asUser(c, (tx) =>
      tx.query("select get_or_create_conversation($1,$2,null) as id", [
        host,
        pid,
      ]),
    )
  ).rows[0].id;
  const message = (
    await asUser(host, (tx) =>
      tx.query(
        "insert into messages(conversation_id,sender_id,body) values($1,$2,'A reportable message') returning id",
        [conv, host],
      ),
    )
  ).rows[0].id;
  await assert.rejects(
    asUser(outsider, (tx) =>
      tx.query("select submit_content_report('message',$1,'harassment','')", [
        message,
      ]),
    ),
    /not found or not accessible/,
  );
  await asUser(c, (tx) =>
    tx.query("select submit_content_report('message',$1,'harassment','')", [
      message,
    ]),
  );
  await assert.rejects(
    asUser(b, (tx) =>
      tx.query("insert into user_blocks(blocker_id,blocked_id) values($1,$2)", [
        host,
        c,
      ]),
    ),
    /permission denied/,
  );
});
test("deletion: deactivation is immediate, files must be removed first, and Auth deletion cascades", async () => {
  const owner = await auditBusiness();
  await db.query(
    "insert into venues(business_id,name,category,area) values($1,'Deletion test','Sports','Kochi')",
    [owner],
  );
  const offer = await auditOffer(owner);
  await asUser(b, (tx) =>
    tx.query("select book_offer_slot($1,1)", [offer.slot]),
  );
  const path = `${owner}/posts/test.png`;
  await asUser(owner, (tx) =>
    tx.query(
      "insert into storage.objects(bucket_id,name) values('photos',$1)",
      [path],
    ),
  );
  await assert.rejects(
    asUser(owner, (tx) => tx.query("select request_account_deletion('yes')")),
    /Type DELETE/,
  );
  await asUser(owner, (tx) =>
    tx.query("select request_account_deletion('DELETE')"),
  );
  await asUser(owner, (tx) =>
    tx.query("select request_account_deletion('DELETE')"),
  );
  assert.equal(
    (
      await db.query(
        "select count(*)::int n from account_deletion_jobs where user_id=$1",
        [owner],
      )
    ).rows[0].n,
    1,
  );
  assert.equal(
    (await db.query("select account_active($1) as active", [owner])).rows[0]
      .active,
    false,
  );
  assert.equal(
    (await db.query("select status from offers where id=$1", [offer.id]))
      .rows[0].status,
    "ended",
  );
  await assert.rejects(
    asUser(owner, (tx) =>
      tx.query(
        "insert into storage.objects(bucket_id,name) values('photos',$1)",
        [`${owner}/new.png`],
      ),
    ),
    /row-level security/,
  );
  await assert.rejects(
    asUser(owner, (tx) =>
      tx.query(
        "select register_push_token('ExponentPushToken[deleting]','android')",
      ),
    ),
    /Account unavailable/,
  );
  await assert.rejects(
    asUser(owner, (tx) =>
      tx.query("select prepare_auth_deletion($1)", [owner]),
    ),
    /permission denied/,
  );
  await assert.rejects(
    asUser(
      null,
      (tx) => tx.query("select prepare_auth_deletion($1)", [owner]),
      "service_role",
    ),
    /Remove stored files first/,
  );
  await db.query("delete from storage.objects where name=$1", [path]);
  await asUser(
    null,
    (tx) => tx.query("select prepare_auth_deletion($1)", [owner]),
    "service_role",
  );
  const safeNoticesBefore = (
    await db.query(
      "select count(*)::int n from notifications where user_id=$1 and kind='booking_cancelled' and ref_id is null",
      [b],
    )
  ).rows[0].n;
  await asUser(
    null,
    (tx) => tx.query("select prepare_auth_deletion($1)", [owner]),
    "service_role",
  );
  assert.equal(
    (
      await db.query(
        "select count(*)::int n from notifications where user_id=$1 and kind='booking_cancelled' and ref_id is null",
        [b],
      )
    ).rows[0].n,
    safeNoticesBefore,
  );
  assert.ok(safeNoticesBefore > 0);
  await db.query("delete from auth.users where id=$1", [owner]);
  assert.equal(
    (await db.query("select id from profiles where id=$1", [owner])).rows
      .length,
    0,
  );
  assert.equal(
    (await db.query("select id from offers where business_id=$1", [owner])).rows
      .length,
    0,
  );
  assert.equal(
    (
      await db.query(
        "select business_id from venues where name='Deletion test'",
      )
    ).rows[0].business_id,
    null,
  );
  await db.query("delete from account_deletion_jobs where user_id=$1", [owner]);
});
test("notifications: disabling push keeps in-app events while suppressing push jobs", async () => {
  await asUser(c, (tx) => tx.query("select set_push_enabled(false)"));
  const notice = (
    await db.query(
      "insert into notifications(user_id,kind,title,body) values($1,'booking','An update','Open Nearry') returning id",
      [c],
    )
  ).rows[0].id;
  assert.equal(
    (
      await db.query("select id from push_jobs where notification_id=$1", [
        notice,
      ])
    ).rows.length,
    0,
  );
  assert.equal(
    (
      await asUser(c, (tx) =>
        tx.query("select id from notifications where id=$1", [notice]),
      )
    ).rows.length,
    1,
  );
  await assert.rejects(
    asUser(c, (tx) => tx.query("select * from push_deliveries")),
    /permission denied/,
  );
  await assert.rejects(
    asUser(c, (tx) => tx.query("select claim_push_receipts()")),
    /permission denied/,
  );
  await asUser(c, (tx) => tx.query("select set_push_enabled(true)"));
  const consent = await asUser(c, (tx) =>
    tx.query("select accept_community_terms('2026-10-19',true)"),
  );
  assert.ok(consent);
  const acceptedProfile = (
    await asUser(c, (tx) => tx.query("select get_my_profile() as profile"))
  ).rows[0].profile;
  assert.equal(acceptedProfile.terms_version, "2026-10-19");
  assert.ok(Number.isFinite(Date.parse(acceptedProfile.terms_accepted_at)));
  await assert.rejects(
    asUser(c, (tx) =>
      tx.query("select accept_community_terms('2026-10-19',false)"),
    ),
    /confirm your age/,
  );
  await assert.rejects(
    asUser(c, (tx) => tx.query("select accept_community_terms('old',true)")),
    /current terms/,
  );
});

test("moderation: removing a reported photo hides metadata and queues its owned storage object", async () => {
  const pid = await post();
  const path = `${host}/posts/reported.png`;
  await db.query(
    "insert into storage.objects(bucket_id,name) values('photos',$1)",
    [path],
  );
  const photo = (
    await asUser(host, (tx) =>
      tx.query(
        "insert into post_photos(post_id,photo_url) values($1,$2) returning id",
        [pid, `https://photos.test/storage/v1/object/public/photos/${path}`],
      ),
    )
  ).rows[0];
  const report = (
    await asUser(b, (tx) =>
      tx.query(
        "select submit_content_report('photo',$1,'inappropriate','') as id",
        [photo.id],
      ),
    )
  ).rows[0].id;
  await asUser(
    null,
    (tx) =>
      tx.query("select review_content_report($1,'remove','Photo removed')", [
        report,
      ]),
    "service_role",
  );
  assert.equal(
    (await db.query("select id from post_photos where id=$1", [photo.id])).rows
      .length,
    0,
  );
  assert.equal(
    (
      await db.query("select path from media_cleanup_jobs where path=$1", [
        path,
      ])
    ).rows[0].path,
    path,
  );
});

async function chatFixture() {
  const owner = await corePersonal(),
    member = await corePersonal();
  const pid = (
    await db.query(
      "insert into posts(author_id,title,description,starts_at,vacancies,venue_id) values($1,'Chat test','A private chat for regression tests',now()+interval '4 hours',2,'10000000-0000-0000-0000-000000000032') returning id",
      [owner],
    )
  ).rows[0].id;
  const rid = await request(member, pid);
  await asUser(owner, (tx) =>
    tx.query("select approve_join_request($1)", [rid]),
  );
  const conv = (
    await asUser(member, (tx) =>
      tx.query("select get_or_create_conversation($1,$2,null) id", [
        owner,
        pid,
      ]),
    )
  ).rows[0].id;
  const send = (sender: string, body: string) =>
    asUser(sender, (tx) =>
      tx.query(
        "insert into messages(conversation_id,sender_id,body) values($1,$2,$3) returning id",
        [conv, sender, body],
      ),
    );
  const inbox = async (user: string) =>
    (
      await asUser(user, (tx) =>
        tx.query("select list_my_conversations() result"),
      )
    ).rows[0].result.find((row: any) => row.id === conv);
  const history = async (user: string) =>
    (
      await asUser(user, (tx) =>
        tx.query(
          "select body from messages where conversation_id=$1 order by created_at,id",
          [conv],
        ),
      )
    ).rows.map((m: any) => m.body);
  return { owner, member, conv, send, inbox, history };
}

test("chat deletion clears only the member's inbox/history and new messages revive a clean chat", async () => {
  const f = await chatFixture();
  await f.send(f.owner, "Old incoming message");
  await f.send(f.member, "Old reply");
  const before = Number(
    (await asUser(f.member, (tx) => tx.query("select unread_counts() counts")))
      .rows[0].counts.messages,
  );
  await asUser(f.member, (tx) =>
    tx.query("select delete_my_conversation($1)", [f.conv]),
  );
  assert.equal(await f.inbox(f.member), undefined);
  assert.ok(await f.inbox(f.owner));
  assert.deepEqual(await f.history(f.member), []);
  assert.deepEqual(await f.history(f.owner), [
    "Old incoming message",
    "Old reply",
  ]);
  assert.equal(
    Number(
      (
        await asUser(f.member, (tx) =>
          tx.query("select unread_counts() counts"),
        )
      ).rows[0].counts.messages,
    ),
    before - 1,
  );
  assert.equal(
    Number(
      (
        await db.query(
          "select count(*)::int n from notifications where user_id=$1 and ref_id=$2 and kind='message' and read_at is null",
          [f.member, f.conv],
        )
      ).rows[0].n,
    ),
    0,
  );
  await f.send(f.owner, "New incoming message");
  assert.deepEqual(await f.history(f.member), ["New incoming message"]);
  assert.equal((await f.inbox(f.member)).last_body, "New incoming message");
  assert.equal(Number((await f.inbox(f.member)).unread_count), 1);
  assert.equal((await f.history(f.owner)).length, 3);
  await asUser(f.owner, (tx) =>
    tx.query("select delete_my_conversation($1)", [f.conv]),
  );
  assert.deepEqual(await f.history(f.owner), []);
  assert.deepEqual(await f.history(f.member), ["New incoming message"]);
  await f.send(f.member, "New outgoing message");
  assert.deepEqual(await f.history(f.owner), ["New outgoing message"]);
  assert.deepEqual(await f.history(f.member), [
    "New incoming message",
    "New outgoing message",
  ]);
});

test("chat deletion validates membership and rejects forged clear boundaries", async () => {
  const f = await chatFixture();
  await assert.rejects(
    asUser(outsider, (tx) =>
      tx.query("select delete_my_conversation($1)", [f.conv]),
    ),
    /not a conversation member/,
  );
  await assert.rejects(
    asUser(
      null,
      (tx) => tx.query("select delete_my_conversation($1)", [f.conv]),
      "anon",
    ),
    /permission denied/,
  );
  await assert.rejects(
    asUser(f.member, (tx) =>
      tx.query(
        "insert into conversation_clears(conversation_id,user_id,cleared_at) values($1,$2,now()+interval '1 year')",
        [f.conv, f.member],
      ),
    ),
    /permission denied/,
  );
  await asUser(f.member, (tx) =>
    tx.query("select delete_my_conversation($1)", [f.conv]),
  );
  assert.equal(await f.inbox(f.member), undefined); // empty chats can also be deleted
  assert.equal(
    (
      await asUser(f.owner, (tx) =>
        tx.query("select * from conversation_clears where conversation_id=$1", [
          f.conv,
        ]),
      )
    ).rows.length,
    0,
  );
  await asUser(f.member, (tx) =>
    tx.query("delete from conversation_clears where conversation_id=$1", [
      f.conv,
    ]),
  ).then(
    () => assert.fail("raw delete allowed"),
    (e) => assert.match(e.message, /permission denied/),
  );
  await asUser(f.member, (tx) =>
    tx.query("select delete_my_conversation($1)", [f.conv]),
  ); // safe repeat
  await db.query("delete from conversations where id=$1", [f.conv]);
  assert.equal(
    (
      await db.query(
        "select * from conversation_clears where conversation_id=$1",
        [f.conv],
      )
    ).rows.length,
    0,
  );
});

test("conversation reports protect private history and retain a deduplicated moderation snapshot", async () => {
  const f = await chatFixture();
  await f.send(f.owner, "Message that needs review");
  await f.send(f.member, "My context");
  await assert.rejects(
    asUser(outsider, (tx) =>
      tx.query(
        "select submit_content_report('conversation',$1,'harassment','')",
        [f.conv],
      ),
    ),
    /not found or not accessible/,
  );
  const report = (
    await asUser(f.member, (tx) =>
      tx.query(
        "select submit_content_report('conversation',$1,'harassment','Concern in this chat') id",
        [f.conv],
      ),
    )
  ).rows[0].id;
  const repeated = (
    await asUser(f.member, (tx) =>
      tx.query(
        "select submit_content_report('conversation',$1,'spam','Retry') id",
        [f.conv],
      ),
    )
  ).rows[0].id;
  assert.equal(report, repeated);
  const row = (
    await db.query("select * from content_reports where id=$1", [report])
  ).rows[0];
  assert.equal(row.subject_user_id, f.owner);
  assert.match(row.snapshot, /Message that needs review/);
  assert.match(row.snapshot, /My context/);
  assert.equal(
    (
      await asUser(f.owner, (tx) =>
        tx.query("select id from content_reports where id=$1", [report]),
      )
    ).rows.length,
    0,
  );
  await asUser(f.member, (tx) =>
    tx.query("select delete_my_conversation($1)", [f.conv]),
  );
  assert.match(
    (
      await db.query("select snapshot from content_reports where id=$1", [
        report,
      ])
    ).rows[0].snapshot,
    /Message that needs review/,
  );
  await assert.rejects(
    asUser(
      null,
      (tx) =>
        tx.query("select review_content_report($1,'remove','')", [report]),
      "service_role",
    ),
    /specific message/,
  );
  await asUser(
    null,
    (tx) =>
      tx.query(
        "select review_content_report($1,'suspend','Reviewed concern')",
        [report],
      ),
    "service_role",
  );
  assert.equal(
    (await db.query("select status from content_reports where id=$1", [report]))
      .rows[0].status,
    "resolved",
  );
  assert.equal(await f.inbox(f.member), undefined); // inactive peers remain filtered
});

test("participation: Google-style incomplete accounts can browse but must supply age/gender before creating or joining", async () => {
  const user = (await db.query("select gen_random_uuid() id")).rows[0].id;
  await db.query(
    'insert into auth.users(id,email,raw_user_meta_data) values($1,\'new-google@test.example\',\'{"account_type":"personal","full_name":"Google Neighbour"}\')',
    [user],
  );
  const pid = await post();
  assert.equal(
    (
      await asUser(user, (tx) =>
        tx.query("select id from post_cards where id=$1", [pid]),
      )
    ).rows.length,
    1,
  );
  await assert.rejects(
    asUser(user, (tx) => tx.query("select request_join($1)", [pid])),
    /onboarding|profile/i,
  );
  await assert.rejects(
    asUser(user, (tx) =>
      tx.query(
        "insert into posts(author_id,title,description,starts_at,vacancies,venue_id) values($1,'My first plan','A friendly first plan',now()+interval '4 hours',2,'10000000-0000-0000-0000-000000000032')",
        [user],
      ),
    ),
    /onboarding|row-level security|profile/i,
  );
  await assert.rejects(
    asUser(user, (tx) =>
      tx.query(
        "select complete_personal_profile('New Person','female',17,true)",
      ),
    ),
    /18 and 100/,
  );
  await assert.rejects(
    asUser(user, (tx) =>
      tx.query("select complete_personal_profile('New Person',null,25,true)"),
    ),
    /name, gender/,
  );
  await assert.rejects(
    asUser(user, (tx) =>
      tx.query(
        "select complete_personal_profile('New Person','female',25,false)",
      ),
    ),
    /accept/,
  );
  await asUser(user, (tx) =>
    tx.query("select complete_personal_profile('New Person','female',25,true)"),
  );
  const own = (
    await asUser(user, (tx) => tx.query("select get_my_profile() p"))
  ).rows[0].p;
  assert.equal(own.age, 25);
  assert.equal(own.gender, "female");
  assert.equal(own.onboarding_completed, true);
  await assert.rejects(
    asUser(host, (tx) =>
      tx.query("select age from profiles where id=$1", [user]),
    ),
    /permission denied/,
  );
  await assert.rejects(
    asUser(host, (tx) => tx.query("select personal_profile_ready($1)", [user])),
    /permission denied/,
  );
  await assert.rejects(
    asUser(
      null,
      (tx) =>
        tx.query("select complete_personal_profile('Person','female',25,true)"),
      "anon",
    ),
    /permission denied/,
  );
  await request(user, pid);
  await asUser(user, (tx) =>
    tx.query(
      "insert into posts(author_id,title,description,starts_at,vacancies,venue_id) values($1,'My first plan','A friendly first plan',now()+interval '4 hours',2,'10000000-0000-0000-0000-000000000032')",
      [user],
    ),
  );
  // An old onboarding flag alone cannot bypass the new required details.
  await assert.rejects(
    asUser(user, (tx) =>
      tx.query("update profiles set age=null, gender=null where id=$1", [user]),
    ),
    /Age and gender cannot be changed/,
  );
  await db.query("update profiles set age=null where id=$1", [user]);
  await assert.rejects(
    asUser(user, (tx) =>
      tx.query(
        "insert into posts(author_id,title,description,starts_at,vacancies,venue_id) values($1,'Bypass attempt','A friendly first plan',now()+interval '4 hours',2,'10000000-0000-0000-0000-000000000032')",
        [user],
      ),
    ),
    /row-level security/,
  );
});

test("post_cards preserves the published audience for detail, feed, My posts and subsequent edits", async () => {
  // The fixture was inserted before migration 00028, with the stale view.
  const existing = (
    await db.query(
      "select p.gender_preference as stored,c.gender_preference as displayed from posts p join post_cards c using(id) where p.id='10000000-0000-0000-0000-000000000028'",
    )
  ).rows[0];
  assert.deepEqual(existing, { stored: "female", displayed: "female" });
  const owner = await corePersonal(),
    viewer = await corePersonal();
  for (const audience of ["female", "male", "any"] as const) {
    const saved = (
      await asUser(owner, (tx) =>
        tx.query(
          "insert into posts(author_id,title,description,starts_at,vacancies,gender_preference,venue_id) values($1,'Audience roundtrip','Keep the selected audience after publishing',now()+interval '4 hours',4,$2,'10000000-0000-0000-0000-000000000032') returning id,gender_preference",
          [owner, audience],
        ),
      )
    ).rows[0];
    assert.equal(saved.gender_preference, audience);
    for (const reader of [owner, viewer]) {
      const detail = (
        await asUser(reader, (tx) =>
          tx.query("select * from post_cards where id=$1", [saved.id]),
        )
      ).rows[0];
      assert.equal(detail.gender_preference, audience);
      assert.equal(detail.approved_count, 0);
      const feed = (
        await asUser(reader, (tx) =>
          tx.query(
            "select * from post_cards where author_id=$1 and status='open'",
            [owner],
          ),
        )
      ).rows.find((row: any) => row.id === saved.id);
      assert.equal(feed.gender_preference, audience);
    }
    const changed = audience === "female" ? "male" : "female";
    await asUser(owner, (tx) =>
      tx.query("update posts set gender_preference=$2 where id=$1", [
        saved.id,
        changed,
      ]),
    );
    const edited = (
      await asUser(viewer, (tx) =>
        tx.query("select * from post_cards where id=$1", [saved.id]),
      )
    ).rows[0];
    assert.equal(edited.gender_preference, changed);
  }
  const legacy = await post();
  assert.equal(
    (
      await asUser(viewer, (tx) =>
        tx.query("select gender_preference from post_cards where id=$1", [
          legacy,
        ]),
      )
    ).rows[0].gender_preference,
    null,
  );
  assert.deepEqual(
    (
      await db.query(
        "select reloptions from pg_class where oid='public.post_cards'::regclass",
      )
    ).rows[0].reloptions,
    ["security_invoker=true"],
  );
});

test("audience: requests and approvals enforce gender; Anyone includes Other; audience edits preserve approved participants", async () => {
  const owner = await corePersonal(),
    woman = await corePersonal(),
    man = await corePersonal(),
    other = await corePersonal();
  await db.query("update profiles set gender='female' where id=$1", [woman]);
  await db.query("update profiles set gender='other' where id=$1", [other]);
  const pid = (
    await db.query(
      "insert into posts(author_id,title,description,starts_at,vacancies,gender_preference,venue_id) values($1,'Women’s game','A friendly game for women',now()+interval '4 hours',4,'female','10000000-0000-0000-0000-000000000032') returning id",
      [owner],
    )
  ).rows[0].id;
  await assert.rejects(request(man, pid), /females only/);
  await assert.rejects(request(other, pid), /females only/);
  const wr = await request(woman, pid);
  await db.query("update profiles set gender='male' where id=$1", [woman]);
  await assert.rejects(
    asUser(owner, (tx) => tx.query("select approve_join_request($1)", [wr])),
    /females only/,
  );
  await db.query("update profiles set gender='female' where id=$1", [woman]);
  await asUser(owner, (tx) =>
    tx.query("select approve_join_request($1)", [wr]),
  );
  await assert.rejects(
    asUser(owner, (tx) =>
      tx.query("update posts set gender_preference='male' where id=$1", [pid]),
    ),
    /Approved participants/,
  );
  await asUser(owner, (tx) =>
    tx.query("update posts set gender_preference='any' where id=$1", [pid]),
  );
  const mr = await request(man, pid),
    or = await request(other, pid);
  await asUser(owner, (tx) =>
    tx.query("update posts set gender_preference='female' where id=$1", [pid]),
  );
  const affected = (
    await db.query(
      "select id,status,decline_count from join_requests where id=any($1::uuid[])",
      [[mr, or]],
    )
  ).rows;
  assert(
    affected.every(
      (row: any) => row.status === "declined" && row.decline_count === 0,
    ),
  );
  await asUser(owner, (tx) =>
    tx.query("update posts set gender_preference='any' where id=$1", [pid]),
  );
  await request(other, pid);
  const men = (
    await db.query(
      "insert into posts(author_id,title,description,starts_at,vacancies,gender_preference,venue_id) values($1,'Men’s game','A friendly game for men',now()+interval '4 hours',2,'male','10000000-0000-0000-0000-000000000032') returning id",
      [owner],
    )
  ).rows[0].id;
  await request(man, men);
  await assert.rejects(request(woman, men), /males only/);
});

test("photos: atomic edit keeps existing photos on failure, validates ownership, and changes order and cover without replacing retained IDs", async () => {
  const owner = await corePersonal(),
    pid = (
      await db.query(
        "insert into posts(author_id,title,description,starts_at,vacancies,venue_id) values($1,'Photo edit','A photo editing regression',now()+interval '4 hours',2,'10000000-0000-0000-0000-000000000032') returning id",
        [owner],
      )
    ).rows[0].id;
  const path = (suffix: string) => `${owner}/posts/${suffix}.jpg`;
  const url = (suffix: string) =>
    `https://photos.test/storage/v1/object/public/photos/${path(suffix)}`;
  for (const suffix of ["first", "second", "third"])
    await db.query(
      "insert into storage.objects(bucket_id,name)values('photos',$1)",
      [path(suffix)],
    );
  await asUser(owner, (tx) =>
    tx.query("select set_post_photos($1,$2)", [
      pid,
      [url("first"), url("second")],
    ]),
  );
  const before = (
    await db.query(
      "select id,photo_url,sort_order from post_photos where post_id=$1 order by sort_order",
      [pid],
    )
  ).rows;
  await assert.rejects(
    asUser(outsider, (tx) =>
      tx.query("select set_post_photos($1,$2)", [pid, []]),
    ),
    /active host/,
  );
  await assert.rejects(
    asUser(owner, (tx) =>
      tx.query("select set_post_photos($1,$2)", [
        pid,
        [url("third"), url("missing")],
      ]),
    ),
    /Upload your own/,
  );
  assert.deepEqual(
    (
      await db.query(
        "select id,photo_url,sort_order from post_photos where post_id=$1 order by sort_order",
        [pid],
      )
    ).rows,
    before,
  );
  await assert.rejects(
    asUser(owner, (tx) =>
      tx.query("select set_post_photos($1,$2)", [
        pid,
        [url("first"), url("first")],
      ]),
    ),
    /different photos/,
  );
  await assert.rejects(
    asUser(owner, (tx) =>
      tx.query("select set_post_photos($1,$2)", [
        pid,
        [
          "https://fake.test/a",
          "https://fake.test/b",
          "https://fake.test/c",
          "https://fake.test/d",
          "https://fake.test/e",
          "https://fake.test/f",
        ],
      ]),
    ),
    /5 different/,
  );
  await asUser(owner, (tx) =>
    tx.query("select set_post_photos($1,$2)", [
      pid,
      [url("third"), url("second")],
    ]),
  );
  const after = (
    await db.query(
      "select id,photo_url,sort_order from post_photos where post_id=$1 order by sort_order",
      [pid],
    )
  ).rows;
  assert.equal(after.length, 2);
  assert.equal(after[0].photo_url, url("third"));
  assert.equal(after[1].id, before[1].id);
  await asUser(owner, (tx) =>
    tx.query("select set_post_photos($1,$2)", [
      pid,
      [url("third"), url("second")],
    ]),
  );
  assert.deepEqual(
    (
      await db.query(
        "select id,photo_url,sort_order from post_photos where post_id=$1 order by sort_order",
        [pid],
      )
    ).rows,
    after,
  );
  await asUser(owner, (tx) =>
    tx.query("select set_post_photos($1,$2)", [pid, []]),
  );
  assert.equal(
    (await db.query("select id from post_photos where post_id=$1", [pid])).rows
      .length,
    0,
  );
});

test("admin dashboard rejects client actions and atomically audits trusted moderation", async () => {
  const reportId = (
    await db.query(
      "insert into content_reports(reporter_id,subject_user_id,target_kind,target_id,reason,details,snapshot) values($1,$2,'user',gen_random_uuid(),'spam','test','evidence') returning id",
      [host, b],
    )
  ).rows[0].id;
  const sql =
    "select admin_console_decide($1,'report',$2,'dismiss','reviewed in test')";
  await assert.rejects(
    asUser(host, (tx) => tx.query(sql, [host, reportId])),
    /permission denied/,
  );
  await assert.rejects(
    asUser(null, (tx) => tx.query(sql, [host, reportId]), "service_role"),
    /admin not authorized/,
  );
  await db.query(
    "insert into admin_console_members(user_id,role) values($1,'owner')",
    [host],
  );
  await asUser(null, (tx) => tx.query(sql, [host, reportId]), "service_role");
  assert.equal(
    (
      await db.query("select status from content_reports where id=$1", [
        reportId,
      ])
    ).rows[0].status,
    "dismissed",
  );
  const audit = (
    await db.query(
      "select actor_id,action from admin_console_audit where target_id=$1",
      [reportId],
    )
  ).rows;
  assert.equal(audit.length, 1);
  assert.equal(audit[0].actor_id, host);
  assert.equal(audit[0].action, "report:dismiss");
});

test("admin: business review queue, old requests, decisions and audit use current documents and private service access", async () => {
  const owner = await corePersonal();
  await db.query(
    "insert into admin_console_members(user_id,role) values($1,'owner')",
    [owner],
  );
  const makeBusiness = async (name: string) => {
    const id = (await db.query("select gen_random_uuid() id")).rows[0].id;
    await db.query(
      "insert into auth.users(id,email,raw_user_meta_data) values($1,'admin-review@test.example','{\"account_type\":\"business\"}')",
      [id],
    );
    const path = `${id}/current-proof.jpg`;
    await db.query(
      "insert into storage.objects(bucket_id,name) values('verification_docs',$1)",
      [path],
    );
    await db.query(
      'update profiles set display_name=$2,business_name=$2,business_details=\'{"category":"cafe","area":"Kochi"}\',verification_status=\'pending\',verification_doc_path=$3 where id=$1',
      [id, name, path],
    );
    const review = (
      await db.query(
        "select id from verification_review_jobs where user_id=$1 and reviewed_at is null",
        [id],
      )
    ).rows[0].id;
    await db.query(
      "update verification_review_jobs set venue_submission=$2 where id=$1",
      [review, JSON.stringify(submittedVenue)],
    );
    return { id, review, path };
  };
  const business = await makeBusiness("Older cafe request");
  await db.query(
    "update verification_review_jobs set created_at=now()-interval '14 days' where id=$1",
    [business.review],
  );
  const call = (id: string, decision = "approved", note = "") =>
    asUser(
      null,
      (tx) =>
        tx.query("select admin_console_decide($1,'business',$2,$3,$4,true)", [
          owner,
          id,
          decision,
          note,
        ]),
      "service_role",
    );
  const overview = await asUser(
    null,
    (tx) => tx.query("select admin_console_overview() result"),
    "service_role",
  );
  assert(overview.rows[0].result.users > 0);
  assert(overview.rows[0].result.pendingBusinessReviews > 0);
  const queue = (
    await asUser(
      null,
      (tx) => tx.query("select * from admin_console_business_queue(0,100)"),
      "service_role",
    )
  ).rows;
  assert.equal(
    queue.find((r: any) => r.id === business.review).business_name,
    "Older cafe request",
  );
  for (const role of ["anon", "authenticated"]) {
    await assert.rejects(
      asUser(owner, (tx) => tx.query("select admin_console_overview()"), role),
      /permission denied/,
    );
    await assert.rejects(
      asUser(
        owner,
        (tx) => tx.query("select * from admin_console_business_queue()"),
        role,
      ),
      /permission denied/,
    );
    await assert.rejects(
      asUser(
        owner,
        (tx) => tx.query("select * from admin_console_members"),
        role,
      ),
      /permission denied/,
    );
  }
  // The old emailed link remains expired; an authenticated admin can still act.
  await assert.rejects(
    asUser(
      null,
      (tx) =>
        tx.query("select review_verification($1,'approved','',true)", [
          business.review,
        ]),
      "service_role",
    ),
    /expired/,
  );
  await call(business.review);
  assert.equal(
    (
      await db.query("select verification_status from profiles where id=$1", [
        business.id,
      ])
    ).rows[0].verification_status,
    "verified",
  );
  assert.equal(
    (
      await db.query(
        "select count(*)::int n from admin_console_audit where target_id=$1",
        [business.review],
      )
    ).rows[0].n,
    1,
  );
  assert.equal(
    (
      await db.query(
        "select count(*)::int n from notifications where user_id=$1 and kind='verification_approved'",
        [business.id],
      )
    ).rows[0].n,
    1,
  );
  await assert.rejects(call(business.review), /already completed/);
  const rejection = await makeBusiness("Rejected cafe");
  await assert.rejects(call(rejection.review, "rejected"), /reason required/);
  await call(
    rejection.review,
    "rejected",
    "Business name does not match the proof",
  );
  assert.equal(
    (
      await db.query("select verification_note from profiles where id=$1", [
        rejection.id,
      ])
    ).rows[0].verification_note,
    "Business name does not match the proof",
  );
  const stale = await makeBusiness("Changed document");
  await db.query("update profiles set verification_doc_path=$2 where id=$1", [
    stale.id,
    `${stale.id}/new-proof.jpg`,
  ]);
  await assert.rejects(call(stale.review), /stale/);
  await db.query(
    "update admin_console_members set revoked_at=now() where user_id=$1",
    [owner],
  );
  const waiting = await makeBusiness("Waiting cafe");
  await assert.rejects(call(waiting.review), /admin not authorized/);
  assert.equal(
    (
      await db.query("select verification_status from profiles where id=$1", [
        waiting.id,
      ])
    ).rows[0].verification_status,
    "pending",
  );
});

async function selfieApplicant() {
  const id = await corePersonal();
  const avatar = `${id}/avatar-00000000-0000-0000-0000-000000000001.jpg`,
    path = `${id}/selfie-original.jpg`;
  const url = `https://project.supabase.co/storage/v1/object/public/avatars/${avatar}`;
  await asUser(id, (tx) =>
    tx.query(
      "insert into storage.objects(bucket_id,name)values('avatars',$1),('selfie_proofs',$2)",
      [avatar, path],
    ),
  );
  await asUser(id, (tx) =>
    tx.query("update profiles set avatar_url=$2 where id=$1", [id, url]),
  );
  return { id, avatar, path, url };
}
async function submitSelfie(id: string, path: string) {
  await asUser(id, (tx) =>
    tx.query("select submit_personal_selfie($1,true)", [path]),
  );
  return (
    await db.query(
      "select submission_id from personal_selfie_reviews where user_id=$1",
      [id],
    )
  ).rows[0].submission_id;
}
const checkedSelfie = async (id: string) =>
  (
    await asUser(id, (tx) =>
      tx.query("select is_personal_selfie_checked($1) checked", [id]),
    )
  ).rows[0].checked;

test("selfies: private owner-only media/status and service-only verdicts; pinned images cannot be replaced or deleted", async () => {
  const p = await selfieApplicant(),
    other = await corePersonal();
  const bucket = (
    await db.query(
      "select public,file_size_limit,allowed_mime_types from storage.buckets where id='selfie_proofs'",
    )
  ).rows[0];
  assert.equal(bucket.public, false);
  assert.equal(Number(bucket.file_size_limit), 5242880);
  assert.deepEqual(bucket.allowed_mime_types, [
    "image/jpeg",
    "image/png",
    "image/webp",
  ]);
  await assert.rejects(
    asUser(p.id, (tx) =>
      tx.query("select submit_personal_selfie($1,false)", [p.path]),
    ),
    /agree/,
  );
  await assert.rejects(
    asUser(other, (tx) =>
      tx.query("select submit_personal_selfie($1,true)", [p.path]),
    ),
    /profile photo/,
  );
  const submission = await submitSelfie(p.id, p.path);
  assert.equal(await checkedSelfie(p.id), false);
  for (const role of ["anon", "authenticated"]) {
    await assert.rejects(
      asUser(
        p.id,
        (tx) =>
          tx.query("select review_personal_selfie($1,$2,'verified','')", [
            p.id,
            submission,
          ]),
        role,
      ),
      /permission denied/,
    );
    await assert.rejects(
      asUser(
        p.id,
        (tx) => tx.query("select * from admin_console_selfie_queue()"),
        role,
      ),
      /permission denied/,
    );
  }
  await assert.rejects(
    asUser(p.id, (tx) =>
      tx.query("select selfie_path from personal_selfie_reviews"),
    ),
    /permission denied/,
  );
  assert.equal(
    (
      await asUser(p.id, (tx) =>
        tx.query("select status,note from personal_selfie_reviews"),
      )
    ).rows.length,
    1,
  );
  assert.equal(
    (
      await asUser(other, (tx) =>
        tx.query(
          "select status from personal_selfie_reviews where user_id=$1",
          [p.id],
        ),
      )
    ).rows.length,
    0,
  );
  await assert.rejects(
    asUser(p.id, (tx) =>
      tx.query(
        "update personal_selfie_reviews set status='verified' where user_id=$1",
        [p.id],
      ),
    ),
    /permission denied/,
  );
  for (const id of [other, null]) {
    const role = id ? "authenticated" : "anon";
    assert.equal(
      (
        await asUser(
          id,
          (tx) =>
            tx.query(
              "select name from storage.objects where bucket_id='selfie_proofs' and name=$1",
              [p.path],
            ),
          role,
        )
      ).rows.length,
      0,
    );
    assert.equal(
      (
        await asUser(
          id,
          (tx) =>
            tx.query(
              "delete from storage.objects where bucket_id='selfie_proofs' and name=$1 returning name",
              [p.path],
            ),
          role,
        )
      ).rows.length,
      0,
    );
  }
  await assert.rejects(
    asUser(other, (tx) =>
      tx.query(
        "insert into storage.objects(bucket_id,name)values('selfie_proofs',$1)",
        [`${p.id}/selfie-forged.jpg`],
      ),
    ),
    /row.level security/,
  );
  for (const [bucket, path] of [
    ["avatars", p.avatar],
    ["selfie_proofs", p.path],
  ]) {
    assert.equal(
      (
        await asUser(p.id, (tx) =>
          tx.query(
            "update storage.objects set name=name where bucket_id=$1 and name=$2 returning id",
            [bucket, path],
          ),
        )
      ).rows.length,
      0,
    );
    assert.equal(
      (
        await asUser(p.id, (tx) =>
          tx.query(
            "delete from storage.objects where bucket_id=$1 and name=$2 returning id",
            [bucket, path],
          ),
        )
      ).rows.length,
      0,
    );
  }
  await assert.rejects(
    asUser(p.id, (tx) =>
      tx.query(
        "insert into storage.objects(bucket_id,name)values('selfie_proofs',$1)",
        [`${p.id}/selfie-second.jpg`],
      ),
    ),
    /row.level security/,
  );
  await assert.rejects(submitSelfie(p.id, p.path), /already pending/);
});

test("selfies: audited approval is atomic, one-time, submission-specific and survives avatar changes", async () => {
  const p = await selfieApplicant(),
    owner = await corePersonal();
  await db.query(
    "insert into admin_console_members(user_id,role)values($1,'owner')",
    [owner],
  );
  const submission = await submitSelfie(p.id, p.path);
  const decide = (id: string, decision = "verified", note = "") =>
    asUser(
      null,
      (tx) =>
        tx.query("select admin_console_decide($1,'selfie',$2,$3,$4)", [
          owner,
          id,
          decision,
          note,
        ]),
      "service_role",
    );
  const queue = (
    await asUser(
      null,
      (tx) => tx.query("select * from admin_console_selfie_queue(0,100)"),
      "service_role",
    )
  ).rows;
  assert.equal(queue.find((r: any) => r.id === submission)?.user_id, p.id);
  assert.equal(
    "selfie_path" in queue.find((r: any) => r.id === submission),
    false,
  );
  await assert.rejects(decide(submission, "rejected", ""), /reason required/);
  await decide(submission);
  assert.equal(await checkedSelfie(p.id), true);
  const review = (
    await db.query(
      "select status,selfie_path from personal_selfie_reviews where user_id=$1",
      [p.id],
    )
  ).rows[0];
  assert.equal(review.status, "verified");
  assert.equal(review.selfie_path, null);
  assert.equal(
    (
      await db.query(
        "select count(*)::int n from media_cleanup_jobs where bucket='selfie_proofs' and path=$1",
        [p.path],
      )
    ).rows[0].n,
    1,
  );
  assert.equal(
    (
      await db.query(
        "select count(*)::int n from notifications where user_id=$1 and kind='selfie_review'",
        [p.id],
      )
    ).rows[0].n,
    1,
  );
  assert.deepEqual(
    (
      await db.query(
        "select title,body from notifications where user_id=$1 and kind='selfie_review'",
        [p.id],
      )
    ).rows[0],
    {
      title: "Selfie approved",
      body: "Your selfie check is complete. Open Verify profile to see your progress.",
    },
  );
  assert.equal(
    (
      await db.query(
        "select count(*)::int n from admin_console_audit where action='selfie:verified' and target_id=$1",
        [submission],
      )
    ).rows[0].n,
    1,
  );
  await assert.rejects(decide(submission), /unavailable/);
  // An owner cannot delete/reinsert the approved avatar to replace its bytes.
  assert.equal(
    (
      await asUser(p.id, (tx) =>
        tx.query(
          "delete from storage.objects where bucket_id='avatars' and name=$1 returning name",
          [p.avatar],
        ),
      )
    ).rows.length,
    0,
  );
  const nextAvatar = `${p.id}/avatar-00000000-0000-0000-0000-000000000002.jpg`,
    nextPath = `${p.id}/selfie-new.jpg`;
  await asUser(p.id, (tx) =>
    tx.query(
      "insert into storage.objects(bucket_id,name)values('avatars',$1)",
      [nextAvatar],
    ),
  );
  await asUser(p.id, (tx) =>
    tx.query("update profiles set avatar_url=$2 where id=$1", [
      p.id,
      `https://project.supabase.co/storage/v1/object/public/avatars/${nextAvatar}`,
    ]),
  );
  assert.equal(await checkedSelfie(p.id), true);
  const verified = async () =>
    (
      await asUser(p.id, (tx) =>
        tx.query("select is_personal_profile_verified($1) as verified", [p.id]),
      )
    ).rows[0].verified;
  assert.equal(await verified(), true);
  await asUser(p.id, (tx) => tx.query("select withdraw_personal_selfie()"));
  assert.equal(await verified(), false);
  assert.equal(
    (
      await db.query(
        "select count(*)::int n from media_cleanup_jobs where bucket='avatars' and path=$1",
        [p.avatar],
      )
    ).rows[0].n,
    1,
  );
  await db.query(
    "update personal_selfie_reviews set submitted_at=now()-interval '3 minutes' where user_id=$1",
    [p.id],
  );
  await asUser(p.id, (tx) =>
    tx.query(
      "insert into storage.objects(bucket_id,name)values('selfie_proofs',$1)",
      [nextPath],
    ),
  );
  const next = await submitSelfie(p.id, nextPath);
  assert.notEqual(next, submission);
  await assert.rejects(decide(submission), /unavailable/);
  await decide(
    next,
    "rejected",
    "Please use a clear photo without sunglasses.",
  );
  assert.equal(await checkedSelfie(p.id), false);
  assert.equal(
    (
      await asUser(p.id, (tx) =>
        tx.query("select note from personal_selfie_reviews where user_id=$1", [
          p.id,
        ]),
      )
    ).rows[0].note,
    "Please use a clear photo without sunglasses.",
  );
});

test("selfies: cancellation, avatar replacement, expiry and orphan retention queue private files for the existing worker", async () => {
  const p = await selfieApplicant();
  await submitSelfie(p.id, p.path);
  await asUser(p.id, (tx) => tx.query("select withdraw_personal_selfie()"));
  assert.equal(await checkedSelfie(p.id), false);
  assert.equal(
    (
      await db.query(
        "select status,selfie_path from personal_selfie_reviews where user_id=$1",
        [p.id],
      )
    ).rows[0].status,
    "unverified",
  );
  assert.equal(
    (
      await db.query(
        "select count(*)::int n from media_cleanup_jobs where path=$1",
        [p.path],
      )
    ).rows[0].n,
    1,
  );
  const q = await selfieApplicant();
  const version = await submitSelfie(q.id, q.path);
  await asUser(q.id, (tx) =>
    tx.query("update profiles set avatar_url=null where id=$1", [q.id]),
  );
  await assert.rejects(
    asUser(
      null,
      (tx) =>
        tx.query("select review_personal_selfie($1,$2,'verified','')", [
          q.id,
          version,
        ]),
      "service_role",
    ),
    /unavailable/,
  );
  assert.equal(
    (
      await db.query(
        "select count(*)::int n from media_cleanup_jobs where path=$1",
        [q.path],
      )
    ).rows[0].n,
    1,
  );
  const expired = await selfieApplicant();
  const expiredVersion = await submitSelfie(expired.id, expired.path);
  await db.query(
    "update personal_selfie_reviews set submitted_at=now()-interval '8 days' where user_id=$1",
    [expired.id],
  );
  await assert.rejects(
    asUser(
      null,
      (tx) =>
        tx.query("select review_personal_selfie($1,$2,'verified','')", [
          expired.id,
          expiredVersion,
        ]),
      "service_role",
    ),
    /expired/,
  );
  const orphan = await selfieApplicant();
  await db.query(
    "update storage.objects set created_at=now()-interval '25 hours' where bucket_id='selfie_proofs' and name=$1",
    [orphan.path],
  );
  await asUser(
    null,
    (tx) => tx.query("select maintenance_retention_cleanup()"),
    "service_role",
  );
  assert.equal(
    (
      await db.query(
        "select status,selfie_path from personal_selfie_reviews where user_id=$1",
        [expired.id],
      )
    ).rows[0].status,
    "rejected",
  );
  for (const path of [expired.path, orphan.path])
    assert.equal(
      (
        await db.query(
          "select count(*)::int n from media_cleanup_jobs where path=$1",
          [path],
        )
      ).rows[0].n,
      1,
    );
  const deleting = await selfieApplicant();
  await submitSelfie(deleting.id, deleting.path);
  await asUser(deleting.id, (tx) =>
    tx.query("select request_account_deletion('DELETE')"),
  );
  const files = (
    await asUser(
      null,
      (tx) =>
        tx.query("select deletion_storage_batch($1) files", [deleting.id]),
      "service_role",
    )
  ).rows[0].files;
  assert(
    files.some(
      (f: any) => f.bucket === "selfie_proofs" && f.path === deleting.path,
    ),
  );
  assert.equal(await checkedSelfie(deleting.id), false);
});

test("selfies: owned avatars, profile readiness, missing media and server submission limits are enforced", async () => {
  const p = await selfieApplicant();
  await db.query("update profiles set age=null where id=$1", [p.id]);
  await assert.rejects(submitSelfie(p.id, p.path), /Complete your profile/);
  await db.query("update profiles set age=25 where id=$1", [p.id]);
  await assert.rejects(
    submitSelfie(p.id, `${p.id}/selfie-missing.jpg`),
    /invalid private selfie/,
  );
  const submission = await submitSelfie(p.id, p.path);
  await db.query(
    "delete from storage.objects where bucket_id='avatars' and name=$1",
    [p.avatar],
  );
  assert.equal(await checkedSelfie(p.id), false);
  await assert.rejects(
    asUser(
      null,
      (tx) =>
        tx.query("select review_personal_selfie($1,$2,'verified','')", [
          p.id,
          submission,
        ]),
      "service_role",
    ),
    /missing/,
  );
  await asUser(p.id, (tx) => tx.query("select withdraw_personal_selfie()"));
  await db.query(
    "insert into storage.objects(bucket_id,name)values('avatars',$1),('selfie_proofs',$2)",
    [p.avatar, `${p.id}/selfie-next.jpg`],
  );
  await assert.rejects(
    submitSelfie(p.id, `${p.id}/selfie-next.jpg`),
    /two minutes/,
  );
  await db.query(
    "update personal_selfie_reviews set submitted_at=now()-interval '3 minutes',attempt_day=(now() at time zone 'UTC')::date,attempts_today=5 where user_id=$1",
    [p.id],
  );
  await assert.rejects(
    submitSelfie(p.id, `${p.id}/selfie-next.jpg`),
    /five selfies/,
  );
});

test("selfies: existing app builds can update legacy avatars, which are excluded from new comparisons", async () => {
  const id = await corePersonal(),
    path = `${id}/avatar.jpg`;
  await asUser(id, (tx) =>
    tx.query(
      "insert into storage.objects(bucket_id,name)values('avatars',$1),('selfie_proofs',$2)",
      [path, `${id}/selfie-legacy.jpg`],
    ),
  );
  assert.equal(
    (
      await asUser(id, (tx) =>
        tx.query(
          "update storage.objects set name=name where bucket_id='avatars' and name=$1 returning name",
          [path],
        ),
      )
    ).rows.length,
    1,
  );
  await asUser(id, (tx) =>
    tx.query("update profiles set avatar_url=$2 where id=$1", [
      id,
      `https://project.supabase.co/storage/v1/object/public/avatars/${path}`,
    ]),
  );
  await assert.rejects(
    submitSelfie(id, `${id}/selfie-legacy.jpg`),
    /Upload a clear profile photo/,
  );
});

test("meeting location writes preserve user labels, enforce host ownership and delete expired Google coordinates", async () => {
  const owner = "00000000-0000-0000-0000-000000003110";
  const stranger = "00000000-0000-0000-0000-000000003111";
  for (const id of [owner, stranger]) {
    await db.query(
      "insert into auth.users(id,email,raw_user_meta_data) values($1,$2,$3)",
      [
        id,
        `${id}@test.example`,
        JSON.stringify({
          account_type: "personal",
          display_name: "Location tester",
        }),
      ],
    );
    await db.query(
      "update profiles set age=25,gender='male',terms_version='2026-10-19',onboarding_completed=true where id=$1",
      [id],
    );
  }
  const saved = await asUser(
    owner,
    async (tx) =>
      (
        await tx.query(
          `insert into posts(author_id,title,description,starts_at,vacancies,venue_name,location_lat,location_lng,location_source,location_place_id,location_cached_at)
    values($1,'Meet at the courtyard','Friendly coffee in the courtyard',now()+interval '4 hours',2,'My courtyard',10,76,'google','google-place',now()+interval '1 year') returning *`,
          [owner],
        )
      ).rows[0],
  );
  assert.ok(
    Math.abs(Date.parse(saved.location_cached_at) - Date.now()) < 10000,
  );
  const card = await asUser(
    owner,
    async (tx) =>
      (await tx.query("select * from post_cards where id=$1", [saved.id]))
        .rows[0],
  );
  assert.equal(card.location_lat, 10);
  assert.equal(card.venue_id, null);
  assert.equal(card.venue_name, "My courtyard");
  await asUser(stranger, async (tx) =>
    tx.query("update posts set location_lat=11 where id=$1", [saved.id]),
  );
  assert.equal(
    (await db.query("select location_lat from posts where id=$1", [saved.id]))
      .rows[0].location_lat,
    10,
  );
  await assert.rejects(() =>
    asUser(owner, async (tx) =>
      tx.query("update posts set location_lng=181 where id=$1", [saved.id]),
    ),
  );
  await assert.rejects(() =>
    asUser(owner, async (tx) =>
      tx.query("update posts set location_cached_at=now() where id=$1", [
        saved.id,
      ]),
    ),
  );
  // Simulate an old cache in this disposable DB; clients cannot edit its timestamp.
  await db.exec("alter table posts disable trigger guard_post_location");
  await db.query(
    "update posts set location_cached_at=now()-interval '30 days' where id=$1",
    [saved.id],
  );
  await db.exec("alter table posts enable trigger guard_post_location");
  assert.equal(
    (
      await asUser(owner, async (tx) =>
        tx.query("select location_lat from post_cards where id=$1", [saved.id]),
      )
    ).rows[0].location_lat,
    null,
  );
  await db.exec("select maintenance_retention_cleanup()");
  const expired = (
    await db.query(
      "select location_lat,location_lng,location_place_id,venue_name from posts where id=$1",
      [saved.id],
    )
  ).rows[0];
  assert.equal(expired.location_lat, null);
  assert.equal(expired.location_lng, null);
  assert.equal(expired.location_place_id, "google-place");
  assert.equal(expired.venue_name, "My courtyard");
  await asUser(owner, async (tx) =>
    tx.query(
      "update posts set location_source='manual',location_place_id=null,location_lat=0,location_lng=-76 where id=$1",
      [saved.id],
    ),
  );
  assert.equal(
    (await db.query("select location_lat from posts where id=$1", [saved.id]))
      .rows[0].location_lat,
    0,
  );
});

test(
  "PostGIS discovers external meeting spots and legacy venues with radius and RLS",
  { skip: !process.env.TEST_DATABASE_URL },
  async () => {
    const owner = "00000000-0000-0000-0000-000000003110",
      stranger = "00000000-0000-0000-0000-000000003111";
    const make = async (lat: number, lng: number) =>
      (
        await asUser(owner, async (tx) =>
          tx.query(
            `insert into posts(author_id,title,description,starts_at,vacancies,venue_name,location_lat,location_lng,location_source)
    values($1,'Coordinate plan','Meet at the coordinate spot',now()+interval '4 hours',2,'Host chosen spot',$2,$3,'manual') returning id`,
            [owner, lat, lng],
          ),
        )
      ).rows[0].id;
    const near = await make(10.007, 76.363),
      far = await make(12.97, 77.64);
    const venue = (
      await db.query(
        "insert into venues(name,category,area,location) values('Legacy location','Café','Kakkanad',st_setsrid(st_makepoint(76.363,10.007),4326)::geography) returning id",
      )
    ).rows[0].id;
    const legacy = (
      await asUser(owner, async (tx) =>
        tx.query(
          "insert into posts(author_id,title,description,starts_at,vacancies,venue_id) values($1,'Legacy venue plan','Meet at a registered venue',now()+interval '4 hours',2,$2) returning id",
          [owner, venue],
        ),
      )
    ).rows[0].id;
    const results = await asUser(stranger, async (tx) =>
      tx.query("select nearby_post_cards(10.007,76.363,5000) card"),
    );
    assert.ok(
      results.rows.some(
        (r: any) => r.card.id === near && r.card.distance_km < 0.01,
      ),
    );
    assert.ok(results.rows.some((r: any) => r.card.id === legacy));
    assert.ok(!results.rows.some((r: any) => r.card.id === far));
    await assert.rejects(() =>
      asUser(stranger, async (tx) =>
        tx.query("select nearby_post_cards(100,76,5000)"),
      ),
    );
    await assert.rejects(() =>
      asUser(
        null,
        async (tx) => tx.query("select nearby_post_cards(10,76,5000)"),
        "anon",
      ),
    );
    await asUser(stranger, async (tx) =>
      tx.query("select set_user_block($1,true)", [owner]),
    );
    assert.ok(
      !(
        await asUser(stranger, async (tx) =>
          tx.query("select nearby_post_cards(10.007,76.363,5000) card"),
        )
      ).rows.some((r: any) => [near, legacy].includes(r.card.id)),
    );
  },
);

test("new posts require a selected venue or confirmed coordinates, while legacy posts remain readable", async () => {
  // A fresh author: the shared host has already used up its daily plan limit.
  const author = await corePersonal();
  for (const label of [null, "", "  ", "Typed name only"]) {
    await assert.rejects(
      () =>
        asUser(author, (tx) =>
          tx.query(
            `insert into posts(author_id,title,description,starts_at,vacancies,venue_id,venue_name)
      values($1,'A meeting plan','Friendly meeting with neighbours',now()+interval '4 hours',2,null,$2)`,
            [author, label],
          ),
        ),
      /Select a meeting place/,
    );
  }
  const selected = await asUser(author, (tx) =>
    tx.query(
      `insert into posts(author_id,title,description,starts_at,vacancies,venue_id)
    values($1,'Registered venue','Meet at the selected venue',now()+interval '4 hours',2,'10000000-0000-0000-0000-000000000032') returning id`,
      [author],
    ),
  );
  assert.ok(selected.rows[0].id);
  const manual = await asUser(author, (tx) =>
    tx.query(
      `insert into posts(author_id,title,description,starts_at,vacancies,venue_name,location_lat,location_lng,location_source)
    values($1,'Manual meeting spot','Meet at my confirmed meeting spot',now()+interval '4 hours',2,'Courtyard entrance',10,76,'manual') returning id`,
      [author],
    ),
  );
  assert.ok(manual.rows[0].id);
  assert.equal(
    (
      await db.query(
        "select venue_id,location_lat from posts where id='10000000-0000-0000-0000-000000000028'",
      )
    ).rows[0].venue_id,
    null,
  );
});

test("admin account controls require owner authorization and reasons, protect admins, and audit suspend/restore", async () => {
  const owner = await corePersonal(),
    moderator = await corePersonal(),
    target = await corePersonal();
  await db.query(
    "insert into admin_console_members(user_id,role) values($1,'owner'),($2,'moderator')",
    [owner, moderator],
  );
  const decide = (
    actor: string,
    id: string,
    decision: string,
    note = "Reviewed appeal",
  ) =>
    asUser(
      null,
      (tx) =>
        tx.query("select admin_console_decide($1,'account',$2,$3,$4)", [
          actor,
          id,
          decision,
          note,
        ]),
      "service_role",
    );
  await assert.rejects(
    asUser(owner, (tx) =>
      tx.query(
        "select admin_console_decide($1,'account',$2,'suspend','test')",
        [owner, target],
      ),
    ),
    /permission denied/,
  );
  await assert.rejects(decide(moderator, target, "suspend"), /only owner/);
  await assert.rejects(
    decide(owner, target, "suspend", "  "),
    /reason required/,
  );
  await assert.rejects(
    decide(owner, moderator, "suspend"),
    /Cannot suspend an administrator/,
  );
  await decide(owner, target, "suspend");
  assert.ok(
    (await db.query("select suspended_at from profiles where id=$1", [target]))
      .rows[0].suspended_at,
  );
  await assert.rejects(decide(owner, target, "suspend"), /already suspended/);
  await decide(owner, target, "unsuspend");
  assert.equal(
    (await db.query("select suspended_at from profiles where id=$1", [target]))
      .rows[0].suspended_at,
    null,
  );
  assert.deepEqual(
    (
      await db.query(
        "select action,note from admin_console_audit where target_id=$1 order by created_at",
        [target],
      )
    ).rows,
    [
      { action: "account:suspend", note: "Reviewed appeal" },
      { action: "account:unsuspend", note: "Reviewed appeal" },
    ],
  );
});

test("an owner can delete an account from the console; it is queued like the in-app delete", async () => {
  const owner = await corePersonal();
  const moderator = await corePersonal();
  await db.query(
    "insert into admin_console_members(user_id,role) values($1,'owner'),($2,'moderator')",
    [owner, moderator],
  );
  const del = (actor: string, id: string, note = "Owner asked by email") =>
    asUser(
      null,
      (tx) =>
        tx.query("select admin_console_decide($1,'account',$2,'delete',$3)", [
          actor,
          id,
          note,
        ]),
      "service_role",
    );
  const target = await corePersonal();
  await assert.rejects(del(moderator, target), /only owner/);
  await assert.rejects(del(owner, target, " "), /reason required/);
  await assert.rejects(del(owner, moderator), /Cannot delete an administrator/);
  await assert.rejects(del(owner, owner), /delete your own account/);
  await del(owner, target);
  assert.ok(
    (
      await db.query("select deletion_requested_at from profiles where id=$1", [
        target,
      ])
    ).rows[0].deletion_requested_at,
  );
  assert.equal(
    (
      await db.query(
        "select count(*)::int n from account_deletion_jobs where user_id=$1",
        [target],
      )
    ).rows[0].n,
    1,
  );
  await assert.rejects(del(owner, target), /already requested/);
  assert.deepEqual(
    (
      await db.query(
        "select action,note from admin_console_audit where target_id=$1",
        [target],
      )
    ).rows,
    [{ action: "account:delete", note: "Owner asked by email" }],
  );
});

test("admin cancellation preserves claimed deletion jobs and only cancels an unstarted owner request", async () => {
  const owner = await corePersonal();
  await db.query(
    "insert into admin_console_members(user_id,role) values($1,'owner')",
    [owner],
  );
  const cancel = (id: string) =>
    asUser(
      null,
      (tx) =>
        tx.query(
          "select admin_console_decide($1,'account',$2,'cancel-deletion','Owner request reviewed')",
          [owner, id],
        ),
      "service_role",
    );
  const target = await corePersonal();
  await db.query("select queue_account_deletion($1)", [target]);
  await cancel(target);
  assert.equal(
    (
      await db.query("select deletion_requested_at from profiles where id=$1", [
        target,
      ])
    ).rows[0].deletion_requested_at,
    null,
  );
  assert.equal(
    (
      await db.query(
        "select count(*)::int n from account_deletion_jobs where user_id=$1",
        [target],
      )
    ).rows[0].n,
    0,
  );
  assert.equal(
    (
      await db.query(
        "select action from admin_console_audit where target_id=$1",
        [target],
      )
    ).rows[0].action,
    "account:cancel-deletion",
  );
  // File removal starts when a worker claims the job, not at prepared_at.
  const claimed = await corePersonal();
  await db.query("select queue_account_deletion($1)", [claimed]);
  await db.query("select * from claim_account_deletions()");
  await assert.rejects(cancel(claimed), /Deletion already in progress/);
  assert.ok(
    (
      await db.query("select deletion_requested_at from profiles where id=$1", [
        claimed,
      ])
    ).rows[0].deletion_requested_at,
  );
  assert.ok(
    (
      await db.query(
        "select lease_id from account_deletion_jobs where user_id=$1",
        [claimed],
      )
    ).rows[0].lease_id,
  );
  for (const assignment of [
    "attempts=1,lease_id=null,prepared_at=null",
    "attempts=0,lease_id=gen_random_uuid(),prepared_at=null",
    "attempts=0,lease_id=null,prepared_at=now()",
  ]) {
    await db.query(
      `update account_deletion_jobs set ${assignment} where user_id=$1`,
      [claimed],
    );
    await assert.rejects(cancel(claimed), /Deletion already in progress/);
  }
  assert.equal(
    (
      await db.query(
        "select count(*)::int n from admin_console_audit where target_id=$1",
        [claimed],
      )
    ).rows[0].n,
    0,
  );
  await db.query("delete from account_deletion_jobs where user_id=$1", [
    claimed,
  ]);
  await assert.rejects(cancel(claimed), /Deletion request unavailable/);
});

test("bright onboarding saves private preferences and profile atomically without weakening adult, role or terms checks", async () => {
  const user = await corePersonal();
  await db.query(
    "update profiles set age=null,gender=null,onboarding_completed=false,terms_version=null where id=$1",
    [user],
  );
  const prefs = {
    days: ["Sat", "Sun"],
    times: ["Evening"],
    radiusKm: 10,
    area: {
      label: "Kakkanad",
      latitude: 10,
      longitude: 76,
      source: "google",
      acquiredAt: new Date().toISOString(),
    },
  };
  const finish = (
    actor: string,
    age = 25,
    terms = true,
    preferences: unknown = prefs,
    interests = ["Gym", "Cafés"],
  ) =>
    asUser(actor, (tx) =>
      tx.query(
        "select finish_personal_onboarding('New Neighbour','female',$1,$2,$3,$4)",
        [age, interests, JSON.stringify(preferences), terms],
      ),
    );
  await assert.rejects(finish(user, 17), /18 and 100/);
  await assert.rejects(finish(user, 25, false), /accept/);
  for (const bad of [
    { ...prefs, birthday: "2000-01-01" },
    { ...prefs, radiusKm: 999 },
    { ...prefs, days: ["invalid"] },
    { ...prefs, area: { ...prefs.area, latitude: 91 } },
    null,
  ])
    await assert.rejects(finish(user, 25, true, bad), /Invalid setup/);
  await assert.rejects(finish(biz), /Personal account/);
  // Fail the second write after complete_personal_profile to prove it cannot mark a partial setup complete.
  await db.exec(
    "create function test_reject_setup_interests() returns trigger as $$ begin if new.interests @> array['reject-atomic'] then raise exception 'test rollback'; end if; return new; end; $$ language plpgsql; create trigger test_setup_rollback before update on profiles for each row execute function test_reject_setup_interests();",
  );
  try {
    await assert.rejects(
      finish(user, 25, true, prefs, ["reject-atomic"]),
      /test rollback/,
    );
  } finally {
    await db.exec(
      "drop trigger test_setup_rollback on profiles;drop function test_reject_setup_interests();",
    );
  }
  const unchanged = (
    await db.query(
      "select age,onboarding_completed,terms_version from profiles where id=$1",
      [user],
    )
  ).rows[0];
  assert.equal(unchanged.age, null);
  assert.equal(unchanged.onboarding_completed, false);
  assert.equal(unchanged.terms_version, null);
  await finish(user);
  const saved = (
    await asUser(user, (tx) => tx.query("select get_my_profile() p"))
  ).rows[0].p;
  assert.equal(saved.onboarding_completed, true);
  assert.equal(saved.age, 25);
  assert.equal(saved.gender, "female");
  assert.deepEqual(saved.onboarding_preferences, prefs);
  assert.deepEqual(saved.interests, ["Gym", "Cafés"]);
  assert.equal("birthday" in saved.onboarding_preferences, false);
  for (const actor of [user, host])
    await assert.rejects(
      asUser(actor, (tx) =>
        tx.query("select onboarding_preferences from profiles where id=$1", [
          user,
        ]),
      ),
      /permission denied/,
    );
  await assert.rejects(
    asUser(
      null,
      (tx) =>
        tx.query(
          "select finish_personal_onboarding('Name','female',25,'{}','{}',true)",
        ),
      "anon",
    ),
    /permission denied/,
  );
  const foreignUpdate = await asUser(host, (tx) =>
    tx.query(
      "update profiles set onboarding_preferences='{}' where id=$1 returning id",
      [user],
    ),
  );
  assert.equal(foreignUpdate.rows.length, 0);
  await asUser(user, (tx) =>
    tx.query("update profiles set onboarding_preferences=$1 where id=$2", [
      JSON.stringify({ ...prefs, days: ["Mon"] }),
      user,
    ]),
  );
  await assert.rejects(
    asUser(user, (tx) =>
      tx.query("update profiles set onboarding_preferences=$1 where id=$2", [
        JSON.stringify({ dob: "2000-01-01" }),
        user,
      ]),
    ),
    /check constraint/,
  );
  await db.query("update profiles set suspended_at=now() where id=$1", [user]);
  await assert.rejects(finish(user), /Personal account/);
  const old = new Date(Date.now() - 30 * 86400000).toISOString();
  await db.query("update profiles set onboarding_preferences=$1 where id=$2", [
    JSON.stringify({ ...prefs, area: { ...prefs.area, acquiredAt: old } }),
    user,
  ]);
  await db.query(
    "update profiles set business_details=business_details || $1::jsonb where id=$2",
    [
      JSON.stringify({
        latitude: 10,
        longitude: 76,
        locationSource: "google",
        locationCachedAt: old,
      }),
      biz,
    ],
  );
  await asUser(
    null,
    (tx) => tx.query("select maintenance_retention_cleanup()"),
    "service_role",
  );
  const retained = (
    await db.query("select onboarding_preferences from profiles where id=$1", [
      user,
    ])
  ).rows[0].onboarding_preferences;
  // Since 00060 the area is kept until the person removes it (nearby alerts).
  assert.equal(retained.area.label, "Kakkanad");
  assert.deepEqual(retained.days, ["Sat", "Sun"]);
  const businessDetails = (
    await db.query("select business_details from profiles where id=$1", [biz])
  ).rows[0].business_details;
  assert.equal(businessDetails.latitude, undefined);
  assert.equal(businessDetails.longitude, undefined);
});

test("existing group notifications gain the sender without changing read state or requeuing push", async () => {
  assert.ok(legacyGroupNotice);
  const notice = (
    await db.query(
      `select n.id,n.title,n.body,n.created_at::text,n.read_at::text,
      (select count(*)::int from push_jobs where notification_id=n.id) push_jobs
      from notifications n where n.id=$1`,
      [legacyGroupNotice.id],
    )
  ).rows[0];
  assert.deepEqual(notice, {
    ...legacyGroupNotice,
    body: "Existing member: Legacy hello",
  });
});

test("group notification sender names support Unicode, missing names and bounded previews", async () => {
  const pid = await post(2);
  const rid = await request(b, pid);
  await asUser(host, (tx) =>
    tx.query("select approve_join_request($1)", [rid]),
  );
  const group = (
    await db.query("select id from plan_groups where post_id=$1", [pid])
  ).rows[0].id;
  const originalName = (
    await db.query("select display_name from profiles where id=$1", [host])
  ).rows[0].display_name;
  const sendAndRead = async (name: string, message: string, key: string) => {
    await db.query("update profiles set display_name=$1 where id=$2", [
      name,
      host,
    ]);
    const sent = await asUser(host, (tx) =>
      tx.query("select send_plan_group_message($1,$2,$3) m", [
        group,
        message,
        key,
      ]),
    );
    return (
      await db.query(
        "select body from notifications where kind='plan_group_message' and ref_id=$1 and user_id=$2",
        [sent.rows[0].m.id, b],
      )
    ).rows[0].body;
  };
  try {
    assert.equal(
      await sendAndRead("  ശ്രീ\n 🌿  ", "Hi 👋", "sender-unicode-00042"),
      "ശ്രീ 🌿: Hi 👋",
    );
    assert.equal(
      await sendAndRead(" \n ", "Hello", "sender-empty-00042"),
      "Someone: Hello",
    );
    assert.equal(
      await sendAndRead("A".repeat(100), "x".repeat(200), "sender-long-00042"),
      `${"A".repeat(80)}: ${"x".repeat(140)}`,
    );
  } finally {
    await db.query("update profiles set display_name=$1 where id=$2", [
      originalName,
      host,
    ]);
  }
});

test("plan groups are automatic, private and follow approved membership and released capacity", async () => {
  const pid = await post(1);
  assert.equal(
    (await db.query("select id from plan_groups where post_id=$1", [pid])).rows
      .length,
    0,
  );
  const hostInbox = () =>
    asUser(host, (tx) => tx.query("select list_my_plan_groups() g"));
  assert.ok(!(await hostInbox()).rows[0].g.some((g: any) => g.postId === pid));
  const requestId = await request(b, pid);
  assert.equal(
    (await db.query("select id from plan_groups where post_id=$1", [pid])).rows
      .length,
    0,
  );
  await assert.rejects(
    asUser(b, (tx) => tx.query("select get_plan_group(null,$1) g", [pid])),
    /approved plan members/,
  );
  await asUser(host, (tx) =>
    tx.query("select approve_join_request($1)", [requestId]),
  );
  const group = (
    await db.query("select id from plan_groups where post_id=$1", [pid])
  ).rows[0].id;
  const get = (actor: string) =>
    asUser(actor, (tx) => tx.query("select get_plan_group($1) g", [group]));
  assert.equal((await get(b)).rows[0].g.memberCount, 2);
  assert.equal(
    (await db.query("select status from posts where id=$1", [pid])).rows[0]
      .status,
    "closed",
  );
  const send = () =>
    asUser(host, (tx) =>
      tx.query("select send_plan_group_message($1,$2,$3) m", [
        group,
        "Meet by the entrance",
        "test-client-key-0001",
      ]),
    );
  const first = (await send()).rows[0].m;
  const notice = (
    await db.query(
      "select user_id,title,body from notifications where kind='plan_group_message' and ref_id=$1",
      [first.id],
    )
  ).rows;
  assert.deepEqual(notice, [
    {
      user_id: b,
      title: "Football tonight",
      body: "Test User: Meet by the entrance",
    },
  ]);
  assert.equal((await send()).rows[0].m.id, first.id);
  assert.equal(
    (
      await db.query(
        "select count(*)::int n from plan_group_messages where group_id=$1",
        [group],
      )
    ).rows[0].n,
    1,
  );
  assert.equal(
    (
      await asUser(b, (tx) =>
        tx.query("select id from plan_group_messages where group_id=$1", [
          group,
        ]),
      )
    ).rows.length,
    1,
  );
  assert.equal(
    (
      await asUser(c, (tx) =>
        tx.query("select id from plan_group_messages where group_id=$1", [
          group,
        ]),
      )
    ).rows.length,
    0,
  );
  await assert.rejects(
    asUser(c, (tx) =>
      tx.query(
        "select send_plan_group_message($1,'Not a member','outsider-client-1')",
        [group],
      ),
    ),
    /no longer/,
  );
  await assert.rejects(
    asUser(b, (tx) =>
      tx.query("select rename_plan_group($1,'New group')", [group]),
    ),
    /Only the host/,
  );
  await asUser(host, (tx) =>
    tx.query("select rename_plan_group($1,'Weekend crew')", [group]),
  );
  await asUser(b, (tx) => tx.query("select leave_plan_group($1)", [group]));
  await asUser(b, (tx) => tx.query("select leave_plan_group($1)", [group]));
  assert.equal(
    (await db.query("select status from posts where id=$1", [pid])).rows[0]
      .status,
    "open",
  );
  assert.equal(
    (await db.query("select approved_join_count($1) n", [pid])).rows[0].n,
    0,
  );
  await assert.rejects(get(b), /approved plan members/);
  assert.equal(
    (
      await asUser(b, (tx) =>
        tx.query("select id from plan_group_messages where group_id=$1", [
          group,
        ]),
      )
    ).rows.length,
    0,
  );
  await assert.rejects(
    asUser(host, (tx) => tx.query("select leave_plan_group($1)", [group])),
    /host cannot leave/,
  );
  await asUser(host, (tx) =>
    tx.query("update posts set title='Updated plan title' where id=$1", [pid]),
  );
  await assert.rejects(get(host), /approved plan members/);
  assert.ok(!(await hostInbox()).rows[0].g.some((g: any) => g.postId === pid));
  assert.equal(
    (await db.query("select name from plan_groups where id=$1", [group]))
      .rows[0].name,
    "Weekend crew",
  );
  const again = await request(b, pid);
  await asUser(host, (tx) =>
    tx.query("select approve_join_request($1)", [again]),
  );
  assert.equal((await get(b)).rows[0].g.memberCount, 2);
  assert.equal((await get(host)).rows[0].g.name, "Weekend crew");
  assert.equal((await get(host)).rows[0].g.id, group);
  await assert.rejects(
    asUser(
      null,
      (tx) => tx.query("select get_plan_group($1)", [group]),
      "anon",
    ),
    /permission denied/,
  );
});

test("group read markers, notifications, blocks and message reports keep authorization after leaving", async () => {
  const pid = await post(3);
  for (const member of [b, c]) {
    const r = await request(member, pid);
    await asUser(host, (tx) =>
      tx.query("select approve_join_request($1)", [r]),
    );
  }
  const group = (
    await db.query("select id from plan_groups where post_id=$1", [pid])
  ).rows[0].id;
  const first = (
    await asUser(host, (tx) =>
      tx.query(
        "select send_plan_group_message($1,'First message','read-test-message-1') m",
        [group],
      ),
    )
  ).rows[0].m;
  const second = (
    await asUser(host, (tx) =>
      tx.query(
        "select send_plan_group_message($1,'Second message','read-test-message-2') m",
        [group],
      ),
    )
  ).rows[0].m;
  await asUser(b, (tx) =>
    tx.query("select mark_plan_group_read($1,$2)", [group, first.id]),
  );
  const groups = (
    await asUser(b, (tx) => tx.query("select list_my_plan_groups() g"))
  ).rows[0].g;
  assert.equal(groups.find((g: any) => g.id === group).unreadCount, 1);
  assert.equal(
    (
      await asUser(b, (tx) =>
        tx.query(
          "select count(*)::int n from notifications where kind='plan_group_message' and ref_id=$1 and read_at is null",
          [second.id],
        ),
      )
    ).rows[0].n,
    1,
  );
  await assert.rejects(
    asUser(b, (tx) =>
      tx.query(
        "select submit_content_report('plan_message',$1,'spam','private group evidence')",
        ["00000000-0000-0000-0000-000000000000"],
      ),
    ),
    /unavailable/,
  );
  const reportId = (
    await asUser(b, (tx) =>
      tx.query(
        "select submit_content_report('plan_message',$1,'spam','private group evidence') r",
        [first.id],
      ),
    )
  ).rows[0].r;
  assert.match(
    (
      await db.query("select snapshot from content_reports where id=$1", [
        reportId,
      ])
    ).rows[0].snapshot,
    /First message/,
  );
  await asUser(
    null,
    (tx) =>
      tx.query(
        "select review_content_report($1,'remove','Reviewed group message')",
        [reportId],
      ),
    "service_role",
  );
  assert.equal(
    (
      await db.query("select id from plan_group_messages where id=$1", [
        first.id,
      ])
    ).rows.length,
    0,
  );
  assert.equal(
    (
      await db.query(
        "select id from notifications where kind='plan_group_message' and ref_id=$1",
        [first.id],
      )
    ).rows.length,
    0,
  );
  await asUser(b, (tx) => tx.query("select set_user_block($1,true)", [host]));
  assert.equal(
    (
      await asUser(b, (tx) =>
        tx.query(
          "select id from notifications where kind='plan_group_message' and ref_id=$1",
          [second.id],
        ),
      )
    ).rows.length,
    0,
  );
  await asUser(b, (tx) => tx.query("select leave_plan_group($1)", [group]));
  await asUser(b, (tx) => tx.query("select set_user_block($1,false)", [host]));
  await assert.rejects(
    asUser(b, (tx) =>
      tx.query("select mark_plan_group_read($1,$2)", [group, second.id]),
    ),
    /unavailable/,
  );
  assert.equal(
    (
      await asUser(b, (tx) =>
        tx.query(
          "select id from notifications where kind='plan_group_message' and ref_id=$1",
          [second.id],
        ),
      )
    ).rows.length,
    0,
  );
  await asUser(host, (tx) => tx.query("select cancel_post($1)", [pid]));
  await assert.rejects(
    asUser(c, (tx) =>
      tx.query(
        "select send_plan_group_message($1,'After cancellation','cancelled-message-1')",
        [group],
      ),
    ),
    /read-only/,
  );
});

test("editor preferences survive reads and enforce private age eligibility on the server", async () => {
  const pid = await post(3);
  const prefs = {
    activity: "badminton",
    durationMinutes: 90,
    level: "beginner",
    venueBooked: true,
    costMode: "free",
    ageMin: 18,
    ageMax: 30,
  };
  await asUser(host, (tx) =>
    tx.query("update posts set plan_details=$1 where id=$2", [
      JSON.stringify(prefs),
      pid,
    ]),
  );
  assert.deepEqual(
    (
      await asUser(host, (tx) =>
        tx.query("select plan_details from post_cards where id=$1", [pid]),
      )
    ).rows[0].plan_details,
    prefs,
  );
  await db.query("update profiles set age=40 where id=$1", [b]);
  try {
    await assert.rejects(request(b, pid), /age range/);
  } finally {
    await db.query("update profiles set age=25 where id=$1", [b]);
  }
  const r = await request(b, pid);
  await asUser(host, (tx) => tx.query("select approve_join_request($1)", [r]));
  await assert.rejects(
    asUser(host, (tx) =>
      tx.query("update posts set plan_details=$1 where id=$2", [
        JSON.stringify({ ...prefs, ageMin: 30 }),
        pid,
      ]),
    ),
    /age range.*approved/,
  );
  for (const invalid of [
    { ...prefs, ageMin: 17 },
    { ...prefs, ageMax: 101 },
    { ...prefs, durationMinutes: 500 },
    { ...prefs, birthday: "2000-01-01" },
  ])
    await assert.rejects(
      asUser(host, (tx) =>
        tx.query("update posts set plan_details=$1 where id=$2", [
          JSON.stringify(invalid),
          pid,
        ]),
      ),
    );
});

test("existing plans receive a private group without rewriting their participants", async () => {
  const legacy = "10000000-0000-0000-0000-000000000028";
  assert.equal(
    (
      await db.query(
        "select count(*)::int n from plan_groups where post_id=$1",
        [legacy],
      )
    ).rows[0].n,
    1,
  );
});

test("a concurrent group departure and last-spot approval keep membership and capacity consistent", async (t) => {
  if (!external) return t.skip("Requires the disposable PostGIS database.");
  const pid = await post(2);
  const first = await request(b, pid),
    second = await request(c, pid);
  await asUser(host, (tx) =>
    tx.query("select approve_join_request($1)", [first]),
  );
  const group = (
    await db.query("select id from plan_groups where post_id=$1", [pid])
  ).rows[0].id;
  await Promise.all([
    asUser(b, (tx) => tx.query("select leave_plan_group($1)", [group])),
    asUser(host, (tx) => tx.query("select approve_join_request($1)", [second])),
  ]);
  const snapshot = (
    await asUser(host, (tx) => tx.query("select get_plan_group($1) g", [group]))
  ).rows[0].g;
  assert.equal(snapshot.memberCount, 2);
  assert.deepEqual(
    snapshot.members.map((m: any) => m.id).sort(),
    [host, c].sort(),
  );
  assert.equal(
    (await db.query("select approved_join_count($1) n", [pid])).rows[0].n,
    1,
  );
  assert.equal(
    (await db.query("select status from posts where id=$1", [pid])).rows[0]
      .status,
    "open",
  );
});

test("members approved before the group migration are included without rejoining", async () => {
  const member = "00000000-0000-0000-0000-000000003602",
    postId = "10000000-0000-0000-0000-000000003601";
  const snapshot = (
    await asUser(member, (tx) =>
      tx.query("select get_plan_group(null,$1) g", [postId]),
    )
  ).rows[0].g;
  assert.equal(snapshot.memberCount, 2);
  assert.ok(snapshot.members.some((m: any) => m.id === member));
  assert.equal(
    (
      await db.query(
        "select status from join_requests where post_id=$1 and requester_id=$2",
        [postId, member],
      )
    ).rows[0].status,
    "approved",
  );
});

test("group message throttling spans groups and still permits a safe retry", async () => {
  const actor = await corePersonal();
  const pid = (
    await db.query(
      "insert into posts(author_id,title,description,starts_at,vacancies,venue_id) values($1,'Rate test plan','A safe message rate test',now()+interval '6 hours',2,'10000000-0000-0000-0000-000000000032') returning id",
      [actor],
    )
  ).rows[0].id;
  const participant = await corePersonal();
  const join = await request(participant, pid);
  await asUser(actor, (tx) =>
    tx.query("select approve_join_request($1)", [join]),
  );
  const group = (
    await db.query("select id from plan_groups where post_id=$1", [pid])
  ).rows[0].id;
  await db.query(
    "insert into plan_group_messages(group_id,sender_id,body,client_key) select $1,$2,'Seed message','rate-test-key-'||n from generate_series(1,30) n",
    [group, actor],
  );
  const retry = (
    await asUser(actor, (tx) =>
      tx.query(
        "select send_plan_group_message($1,'Seed message','rate-test-key-1') m",
        [group],
      ),
    )
  ).rows[0].m;
  assert.ok(retry.id);
  await assert.rejects(
    asUser(actor, (tx) =>
      tx.query(
        "select send_plan_group_message($1,'One more message','rate-test-new-key')",
        [group],
      ),
    ),
    /wait a moment/,
  );
});

test("plan inbox uses the plan calendar before the 200 group limit and returns reminder metadata privately", async () => {
  const owner = await corePersonal();
  // "Today" ends at 23:59 local; posts must start 15+ minutes ahead, so pick a
  // zone whose day isn't about to end (Kiritimati's ends at 10:00 UTC).
  const hourUtc = new Date().getUTCHours();
  const zone = hourUtc === 9 ? "Pacific/Pago_Pago" : "Pacific/Kiritimati";
  const next = await db.query(
    `insert into posts(author_id,title,description,starts_at,vacancies,venue_id,plan_details)
    select $1,'Future noisy plan','A future plan with recent messages',now()+interval '3 days'+n*interval '1 minute',3,'10000000-0000-0000-0000-000000000032','{"durationMinutes":90,"activity":"movies"}'::jsonb from generate_series(1,201) n returning id`,
    [owner],
  );
  const today = (
    await db.query(
      `insert into posts(author_id,title,description,starts_at,vacancies,venue_name,location_lat,location_lng,location_source,plan_details)
    values($1,'Today movie date','A plan pinned by its actual date',timezone($2,date_trunc('day',timezone($2,now()))+interval '23 hours 59 minutes'),3,'Cinema',-30,-140,'manual','{"durationMinutes":120,"activity":"movies"}') returning id,starts_at`,
      [owner, zone],
    )
  ).rows[0];
  const participant = await corePersonal();
  await db.query(
    "insert into join_requests(post_id,requester_id,status) select id,$2,'approved' from posts where author_id=$1",
    [owner, participant],
  );
  const firstGroup = (
    await db.query("select id from plan_groups where post_id=$1", [today.id])
  ).rows[0].id;
  const laterGroup = (
    await db.query("select id from plan_groups where post_id=$1", [
      next.rows[0].id,
    ])
  ).rows[0].id;
  await asUser(owner, (tx) =>
    tx.query(
      "select send_plan_group_message($1,'Tomorrow has a newer message','calendar-test-key')",
      [laterGroup],
    ),
  );
  const inbox = (
    await asUser(owner, (tx) =>
      tx.query("select list_my_plan_groups($1) g", [zone]),
    )
  ).rows[0].g;
  assert.equal(inbox.length, 200);
  assert.equal(inbox[0].postId, today.id);
  assert.equal(inbox[0].venueName, "Cinema");
  assert.equal(inbox[0].durationMinutes, 120);
  assert.equal(inbox[0].activity, "movies");
  assert.equal(
    new Date(inbox[0].startsAt).getTime(),
    new Date(today.starts_at).getTime(),
  );
  const details = (
    await asUser(owner, (tx) =>
      tx.query("select get_plan_group($1) g", [firstGroup]),
    )
  ).rows[0].g;
  assert.equal(details.startsAt, inbox[0].startsAt);
  assert.equal(details.durationMinutes, 120);
  assert.ok(!("age" in details) && !("email" in details));
  const invisible = (
    await asUser(outsider, (tx) =>
      tx.query("select list_my_plan_groups($1) g", [zone]),
    )
  ).rows[0].g;
  assert.ok(!invisible.some((g: any) => g.postId === today.id));
  assert.equal(
    (
      await db.query(
        "select has_function_privilege('anon','public.list_my_plan_groups(text)','execute') ok",
      )
    ).rows[0].ok,
    false,
  );
  await assert.rejects(
    asUser(
      null,
      (tx) => tx.query("select list_my_plan_groups('Pacific/Kiritimati')"),
      "anon",
    ),
    /permission denied/,
  );
  const fallback = (
    await asUser(owner, (tx) =>
      tx.query("select list_my_plan_groups('not-a-timezone') g"),
    )
  ).rows[0].g;
  const legacy = (
    await asUser(owner, (tx) => tx.query("select list_my_plan_groups() g"))
  ).rows[0].g;
  assert.deepEqual(fallback, legacy);
});

test("safe_timezone keeps real zones and falls back for anything else", async () => {
  const zone = async (z: string | null) =>
    (await db.query("select safe_timezone($1) z", [z])).rows[0].z;
  assert.equal(await zone("Asia/Kolkata"), "Asia/Kolkata");
  assert.equal(await zone("Pacific/Kiritimati"), "Pacific/Kiritimati");
  assert.equal(
    await zone("America/Argentina/Buenos_Aires"),
    "America/Argentina/Buenos_Aires",
  );
  assert.equal(await zone("UTC"), "UTC");
  for (const bad of [
    null,
    "",
    "not-a-timezone",
    "Mars/Olympus",
    "Asia/Kolkata'; select 1--",
    "x".repeat(80),
  ])
    assert.equal(await zone(bad), "Asia/Kolkata", String(bad));
  for (const role of ["anon", "authenticated"])
    assert.equal(
      (
        await db.query(
          "select has_function_privilege($1,'public.safe_timezone(text)','execute') ok",
          [role],
        )
      ).rows[0].ok,
      false,
    );
});

test("legacy host-only groups are hidden without losing custom names or message history", async () => {
  const owner = "00000000-0000-0000-0000-000000003601",
    participant = "00000000-0000-0000-0000-000000003602",
    pid = "10000000-0000-0000-0000-000000003801";
  const group = (
    await db.query("select id,name from plan_groups where post_id=$1", [pid])
  ).rows[0];
  const inbox = () =>
    asUser(owner, (tx) => tx.query("select list_my_plan_groups() g"));
  assert.ok(!(await inbox()).rows[0].g.some((g: any) => g.id === group.id));
  assert.equal(
    (
      await asUser(owner, (tx) =>
        tx.query("select id from plan_groups where id=$1", [group.id]),
      )
    ).rows.length,
    0,
  );
  await assert.rejects(
    asUser(owner, (tx) =>
      tx.query(
        "select send_plan_group_message($1,'No more host-only messages','host-only-send-001')",
        [group.id],
      ),
    ),
    /no longer/,
  );
  assert.equal(
    (
      await db.query(
        "select count(*)::int n from plan_group_messages where group_id=$1",
        [group.id],
      )
    ).rows[0].n,
    1,
  );
  const req = await request(participant, pid);
  await asUser(owner, (tx) =>
    tx.query("select approve_join_request($1)", [req]),
  );
  const reopened = (await inbox()).rows[0].g.find((g: any) => g.postId === pid);
  assert.equal(reopened.id, group.id);
  assert.equal(reopened.name, "Original custom name");
  assert.equal(reopened.lastBody, "Preserve this old message");
  assert.equal(reopened.memberCount, 2);
});

test("rolling back the first approval leaves no group and no approved participant", async () => {
  const pid = await post(2),
    req = await request(b, pid);
  await assert.rejects(
    asUser(host, async (tx) => {
      await tx.query("select approve_join_request($1)", [req]);
      throw new Error("rollback approval");
    }),
    /rollback approval/,
  );
  assert.equal(
    (await db.query("select id from plan_groups where post_id=$1", [pid])).rows
      .length,
    0,
  );
  assert.equal(
    (await db.query("select status from join_requests where id=$1", [req]))
      .rows[0].status,
    "pending",
  );
});

test("concurrent first approvals create exactly one shared group", async (t) => {
  if (!external) return t.skip("Requires the disposable PostGIS database.");
  const pid = await post(2),
    r1 = await request(b, pid),
    r2 = await request(c, pid);
  await Promise.all([
    asUser(host, (tx) => tx.query("select approve_join_request($1)", [r1])),
    asUser(host, (tx) => tx.query("select approve_join_request($1)", [r2])),
  ]);
  const rows = (
    await db.query("select id from plan_groups where post_id=$1", [pid])
  ).rows;
  assert.equal(rows.length, 1);
  assert.equal(
    (
      await asUser(host, (tx) =>
        tx.query("select get_plan_group($1) g", [rows[0].id]),
      )
    ).rows[0].g.memberCount,
    3,
  );
});

test("selfie poses: the server issues a random pose; a submission must use it once, in time, and the reviewer sees it", async () => {
  const p = await selfieApplicant();
  const start = async (id = p.id) =>
    (await asUser(id, (tx) => tx.query("select start_selfie_challenge() c")))
      .rows[0].c;
  const submitWith = (challenge: string, id = p.id, path = p.path) =>
    asUser(id, (tx) =>
      tx.query("select submit_personal_selfie($1,true,$2)", [path, challenge]),
    );
  const first = await start();
  const poses = (await db.query("select id,label from selfie_poses()")).rows;
  assert.ok(poses.length >= 6);
  assert.ok(poses.some((pose: any) => pose.id === first.pose));
  assert.equal(
    first.label,
    poses.find((pose: any) => pose.id === first.pose).label,
  );
  const minutes = (Date.parse(first.expiresAt) - Date.now()) / 60000;
  assert.ok(minutes > 9 && minutes <= 10, String(minutes));
  // Challenges are private: not readable or writable directly.
  await assert.rejects(
    asUser(p.id, (tx) => tx.query("select * from personal_selfie_challenges")),
    /permission denied/,
  );
  // A new request replaces the old pose.
  const second = await start();
  assert.notEqual(second.challengeId, first.challengeId);
  await assert.rejects(submitWith(first.challengeId), /pose|expired/i);
  // Another person cannot use my challenge.
  const other = await selfieApplicant();
  await assert.rejects(
    submitWith(second.challengeId, other.id, other.path),
    /pose|expired/i,
  );
  // An expired pose is refused.
  await db.query(
    "update personal_selfie_challenges set expires_at=now()-interval '1 second' where user_id=$1",
    [p.id],
  );
  await assert.rejects(submitWith(second.challengeId), /expired/i);
  const third = await start();
  await submitWith(third.challengeId);
  const review = (
    await db.query(
      "select status,pose from personal_selfie_reviews where user_id=$1",
      [p.id],
    )
  ).rows[0];
  assert.deepEqual(review, { status: "pending", pose: third.pose });
  // One-time: the challenge is consumed.
  assert.equal(
    (
      await db.query(
        "select count(*)::int n from personal_selfie_challenges where user_id=$1",
        [p.id],
      )
    ).rows[0].n,
    0,
  );
  // No new pose while a review is pending.
  await assert.rejects(start(), /pending|checked/i);
  const queue = (
    await asUser(
      null,
      (tx) => tx.query("select * from admin_console_selfie_queue(0,100)"),
      "service_role",
    )
  ).rows.find((r: any) => r.user_id === p.id);
  assert.equal(queue.pose_label, third.label);
});

test("selfie poses: older app builds can still submit without a pose, shown to the reviewer as no pose", async () => {
  const p = await selfieApplicant();
  await submitSelfie(p.id, p.path);
  const queue = (
    await asUser(
      null,
      (tx) => tx.query("select * from admin_console_selfie_queue(0,100)"),
      "service_role",
    )
  ).rows.find((r: any) => r.user_id === p.id);
  assert.equal(queue.pose_label, null);
});

test("booking limits: up to 4 people, one booking per offer per day, at most 3 waiting requests", async () => {
  const business = await auditBusiness(),
    customer = await corePersonal();
  // Slots every hour from 10:00 India time two days ahead to 12:00 the day after.
  const offer = (
    await db.query(
      `insert into offers(business_id,title,description,starts_at,ends_at,slot_capacity,slot_minutes,resource_key,status)
       values($1,'Gym session','A friendly gym session',
        (date_trunc('day',now() at time zone 'Asia/Kolkata')+interval '2 days 10 hours') at time zone 'Asia/Kolkata',
        (date_trunc('day',now() at time zone 'Asia/Kolkata')+interval '3 days 12 hours') at time zone 'Asia/Kolkata',
        4,60,gen_random_uuid()::text,'live') returning id`,
      [business],
    )
  ).rows[0].id;
  const slots = (
    await db.query(
      "select id from offer_slots where offer_id=$1 order by starts_at",
      [offer],
    )
  ).rows.map((r: any) => r.id);
  const [dayOne10, dayOne11] = slots;
  const dayTwo10 = slots[24];
  const book = (slot: string, party = 1, who = customer) =>
    asUser(
      who,
      async (tx) =>
        (await tx.query("select book_offer_slot($1,$2) r", [slot, party]))
          .rows[0].r,
    );
  await assert.rejects(book(dayOne10, 5), /1 to 4 people/);
  await assert.rejects(book(dayOne10, 0), /1 to 4 people/);
  const first = await book(dayOne10, 4);
  // A retry of the same slot still returns the same booking.
  assert.equal((await book(dayOne10, 4)).booking_id, first.booking_id);
  await assert.rejects(
    book(dayOne11),
    /one booking for this offer on that day/,
  );
  await book(dayTwo10);
  await asUser(customer, (tx) =>
    tx.query("select change_booking_status($1,'cancelled')", [
      first.booking_id,
    ]),
  );
  // After cancelling, another time that day is fine.
  await book(dayOne11);

  // Waiting (unconfirmed) requests are capped at 3 across all offers.
  const busy = await corePersonal();
  const offers = [];
  for (let i = 0; i < 4; i++) offers.push(await auditOffer(business));
  for (const o of offers.slice(0, 3)) await book(o.slot, 1, busy);
  await assert.rejects(book(offers[3].slot, 1, busy), /3 requests/);
  // Once the business confirms one, there is room again.
  const pending = (
    await db.query(
      "select id from bookings where customer_id=$1 and status='pending' limit 1",
      [busy],
    )
  ).rows[0].id;
  await asUser(business, (tx) =>
    tx.query("select change_booking_status($1,'confirmed')", [pending]),
  );
  await book(offers[3].slot, 1, busy);
});

test("auto-confirm offers confirm bookings at once, keep every limit and tell both sides", async () => {
  const business = await auditBusiness(),
    customer = await corePersonal();
  const offer = await auditOffer(business);
  // Businesses can switch it on when creating or editing an offer.
  await asUser(business, (tx) =>
    tx.query("select update_offer($1,$2::jsonb)", [
      offer.id,
      JSON.stringify({ auto_confirm: true }),
    ]),
  );
  await asUser(business, (tx) =>
    tx.query(
      "insert into offers(business_id,title,description,starts_at,ends_at,slot_capacity,slot_minutes,resource_key,status,auto_confirm) values($1,'Auto draft','A friendly draft offer',now()+interval '1 day',now()+interval '2 days',2,60,gen_random_uuid()::text,'draft',true)",
      [business],
    ),
  );
  const book = (party: number) =>
    asUser(
      customer,
      async (tx) =>
        (await tx.query("select book_offer_slot($1,$2) r", [offer.slot, party]))
          .rows[0].r,
    );
  await assert.rejects(book(5), /1 to 4 people/);
  const res = await book(1);
  const row = (
    await db.query(
      "select status,hold_expires_at,pass_code from bookings where id=$1",
      [res.booking_id],
    )
  ).rows[0];
  assert.equal(row.status, "confirmed");
  assert.equal(row.hold_expires_at, null);
  assert.match(row.pass_code, /^NR-[A-HJ-NP-Z2-9]{6}$/);
  // The slot holds one person, so it is now full.
  const other = await corePersonal();
  await assert.rejects(
    asUser(other, (tx) =>
      tx.query("select book_offer_slot($1,1)", [offer.slot]),
    ),
    /not enough seats/,
  );
  const latest = async (user: string, kind: string) =>
    (
      await db.query(
        "select title,body from notifications where user_id=$1 and kind=$2 order by created_at desc limit 1",
        [user, kind],
      )
    ).rows[0];
  const toBusiness = await latest(business, "booking");
  assert.equal(toBusiness.title, "New booking");
  assert.match(toBusiness.body, /Confirmed automatically\.$/);
  assert.equal(
    (await latest(customer, "booking_confirmed")).title,
    "Booking confirmed",
  );
  // The business can still cancel in an emergency.
  await asUser(business, (tx) =>
    tx.query("select change_booking_status($1,'cancelled')", [res.booking_id]),
  );
});

test("booking passes: issued on confirmation, checked in once by the offer's business only", async () => {
  const business = await auditBusiness(),
    rival = await auditBusiness(),
    customer = await corePersonal();
  const offer = await auditOffer(business);
  const { booking_id } = await asUser(
    customer,
    async (tx) =>
      (await tx.query("select book_offer_slot($1,1) r", [offer.slot])).rows[0]
        .r,
  );
  const code = async () =>
    (await db.query("select pass_code from bookings where id=$1", [booking_id]))
      .rows[0].pass_code;
  assert.equal(await code(), null, "no pass while waiting for the business");
  const checkIn = (who: string, value: string, force = false) =>
    asUser(
      who,
      async (tx) =>
        (await tx.query("select check_in_booking($1,$2) r", [value, force]))
          .rows[0].r,
    );
  assert.equal((await checkIn(business, "NR-ZZZZZZ")).result, "not_found");
  await asUser(business, (tx) =>
    tx.query("select change_booking_status($1,'confirmed')", [booking_id]),
  );
  const pass = await code();
  assert.match(pass, /^NR-[A-HJ-NP-Z2-9]{6}$/);
  const chatRows = (
    await db.query("select id from conversations where booking_id=$1", [
      booking_id,
    ])
  ).rows;
  assert.equal(chatRows.length, 1);
  const chatSafety = (who: string) =>
    asUser(
      who,
      async (tx) =>
        (await tx.query("select conversation_safety($1) r", [chatRows[0].id]))
          .rows[0].r,
    );
  const customerChat = await chatSafety(customer);
  assert.equal(customerChat.bookingPass.code, pass);
  assert.equal(customerChat.bookingPass.offerTitle, "Audit haircut");
  assert.ok(customerChat.bookingPass.businessName);
  assert.equal((await chatSafety(business)).bookingPass, null);
  assert.equal(await chatSafety(rival), null);
  // Another business, or the customer, learns nothing about the booking.
  for (const who of [rival, customer]) {
    const r = await checkIn(who, pass);
    assert.equal(r.result, "other_business");
    assert.equal(r.customer_name, undefined);
  }
  // The slot starts in 2 hours: too early without "Check in anyway".
  const early = await checkIn(business, pass);
  assert.equal(early.result, "wrong_time");
  assert.equal(early.offer_title, "Audit haircut");
  assert.equal(early.party_size, 1);
  // QR text, lower case and spaces all resolve to the same pass.
  const scanned = await checkIn(
    business,
    `nearry-pass:${pass.toLowerCase().replace("-", " - ")}`,
    true,
  );
  assert.equal(scanned.result, "checked_in");
  assert.equal(scanned.customer_name, "Neighbour");
  const again = await checkIn(business, pass.slice(3), true);
  assert.equal(again.result, "already");
  assert.ok(again.checked_in_at);
  assert.ok((await chatSafety(customer)).bookingPass.checkedInAt);
  // Nobody can mark a check-in or change a pass directly.
  for (const who of [customer, business])
    await assert.rejects(
      asUser(who, (tx) =>
        tx.query(
          "update bookings set checked_in_at=now(), pass_code='NR-AAAAAA' where id=$1",
          [booking_id],
        ),
      ),
    );
  // Pending and cancelled bookings don't check in.
  const second = await auditOffer(business);
  const other = await corePersonal();
  const pending = await asUser(
    other,
    async (tx) =>
      (await tx.query("select book_offer_slot($1,1) r", [second.slot])).rows[0]
        .r,
  );
  await db.query("update bookings set pass_code='NR-PEND22' where id=$1", [
    pending.booking_id,
  ]);
  assert.equal(
    (await checkIn(business, "NR-PEND22", true)).result,
    "not_confirmed",
  );
  await asUser(other, (tx) =>
    tx.query("select change_booking_status($1,'cancelled')", [
      pending.booking_id,
    ]),
  );
  assert.equal(
    (await checkIn(business, "NR-PEND22", true)).result,
    "cancelled",
  );
  // Only signed-in users can call it.
  assert.equal(
    (
      await db.query(
        "select has_function_privilege('anon','public.check_in_booking(text,boolean)','execute') ok",
      )
    ).rows[0].ok,
    false,
  );
});

test("the usage report runs on the real schema and lists no people", async () => {
  const sql = await readFile("supabase/ops/usage-report.sql", "utf8");
  // Read-only: no writes or definitions anywhere in the report.
  assert.doesNotMatch(
    sql.replace(/--.*$/gm, ""),
    /\b(insert|update|delete|drop|alter|create|grant|truncate)\b/i,
  );
  const blocks = sql
    .split(/;\s*\n/)
    .map((b) => b.replace(/--.*$/gm, "").trim())
    .filter(Boolean);
  assert.equal(blocks.length, 5);
  for (const block of blocks) {
    const { fields } = await db.query(block);
    // Aggregates only: no id, name or email columns come back.
    for (const f of fields)
      assert.doesNotMatch(f.name, /(^|_)(id|name|email)$/);
  }
});

test("business venue: proof and immutable location are reviewed atomically; offers inherit the approved venue", async () => {
  const owner = await auditBusiness(false),
    path = `${owner}/venue-proof.jpg`;
  await asUser(owner, (tx) =>
    tx.query(
      "insert into storage.objects(bucket_id,name) values('verification_docs',$1)",
      [path],
    ),
  );
  await assert.rejects(
    asUser(owner, (tx) => tx.query("select submit_verification($1)", [path])),
    /include your business address/,
  );
  await assert.rejects(
    asUser(owner, (tx) =>
      tx.query("select submit_business_verification($1,$2)", [
        path,
        JSON.stringify({ ...submittedVenue, address: "" }),
      ]),
    ),
    /full address/,
  );
  await assert.rejects(
    asUser(b, (tx) =>
      tx.query("select submit_business_verification($1,$2)", [
        path,
        JSON.stringify(submittedVenue),
      ]),
    ),
    /business profile/,
  );
  await asUser(owner, (tx) =>
    tx.query("select submit_business_verification($1,$2)", [
      path,
      JSON.stringify(submittedVenue),
    ]),
  );
  const job = (
    await db.query(
      "select id,venue_submission from verification_review_jobs where user_id=$1 and reviewed_at is null",
      [owner],
    )
  ).rows[0];
  assert.deepEqual(job.venue_submission, submittedVenue);
  await assert.rejects(
    asUser(owner, (tx) =>
      tx.query(
        "update verification_review_jobs set venue_submission='{}' where id=$1",
        [job.id],
      ),
    ),
    /permission denied/,
  );
  await assert.rejects(
    asUser(owner, (tx) =>
      tx.query("select submit_business_verification($1,$2)", [
        path,
        JSON.stringify(submittedVenue),
      ]),
    ),
    /already under review/,
  );
  // Changing the private profile after submission must not move the reviewed pin.
  await asUser(owner, (tx) =>
    tx.query("update profiles set business_details=$2 where id=$1", [
      owner,
      JSON.stringify({
        category: "Salon",
        area: "A different city",
        latitude: 40,
        longitude: 20,
      }),
    ]),
  );
  assert.equal(
    (
      await db.query(
        "select count(*)::int n from venues where business_id=$1",
        [owner],
      )
    ).rows[0].n,
    0,
  );
  const draft = (
    await asUser(owner, (tx) =>
      tx.query(
        "insert into offers(business_id,title,description,starts_at,ends_at,status) values($1,'Review offer','A review test offer description',now()+interval '3 hours',now()+interval '5 hours','draft') returning id,venue_id",
        [owner],
      ),
    )
  ).rows[0];
  assert.equal(draft.venue_id, null);
  await asUser(
    null,
    (tx) =>
      tx.query("select review_verification($1,'approved',null,true)", [job.id]),
    "service_role",
  );
  const venue = (
    await db.query("select * from venues where business_id=$1", [owner])
  ).rows[0];
  assert.equal(venue.name, submittedVenue.name);
  assert.equal(venue.address, submittedVenue.address);
  assert.equal(venue.area, submittedVenue.area);
  assert.equal(venue.location_lat, submittedVenue.latitude);
  assert.equal(venue.location_lng, submittedVenue.longitude);
  if (external)
    assert.equal(
      (
        await db.query(
          "select st_dwithin(location,st_setsrid(st_makepoint(76.35,10.01),4326)::geography,1) matches from venues where id=$1",
          [venue.id],
        )
      ).rows[0].matches,
      true,
    );
  assert.equal(
    (await db.query("select venue_id from offers where id=$1", [draft.id]))
      .rows[0].venue_id,
    venue.id,
  );
  const second = (
    await asUser(owner, (tx) =>
      tx.query(
        "insert into offers(business_id,title,description,starts_at,ends_at,status) values($1,'Next offer','Next approved venue offer',now()+interval '7 hours',now()+interval '9 hours','draft') returning venue_id",
        [owner],
      ),
    )
  ).rows[0];
  assert.equal(second.venue_id, venue.id);
  const state = (
    await asUser(owner, (tx) => tx.query("select get_my_business_venue() v"))
  ).rows[0].v;
  assert.equal(state.venue.id, venue.id);
  assert.deepEqual(state.submission, submittedVenue);
  assert.equal(
    (await asUser(b, (tx) => tx.query("select get_my_business_venue() v")))
      .rows[0].v,
    null,
  );
  await assert.rejects(
    asUser(owner, (tx) =>
      tx.query(
        "update venues set address='Unreviewed address',location_lat=40 where id=$1",
        [venue.id],
      ),
    ),
    /permission denied/,
  );
  await assert.rejects(
    asUser(
      null,
      (tx) =>
        tx.query("select review_verification($1,'approved',null,true)", [
          job.id,
        ]),
      "service_role",
    ),
    /already completed/,
  );
  assert.equal(
    (
      await db.query(
        "select count(*)::int n from venues where business_id=$1",
        [owner],
      )
    ).rows[0].n,
    1,
  );
});

test("business venue: rejected or old proof-only requests never create a venue or grant approval", async () => {
  const owner = await auditBusiness(false),
    path = `${owner}/old-proof.jpg`;
  await db.query(
    "insert into storage.objects(bucket_id,name) values('verification_docs',$1)",
    [path],
  );
  // Reproduce a request submitted by an older app before location was required.
  await db.query(
    "update profiles set verification_status='pending',verification_doc_path=$2 where id=$1",
    [owner, path],
  );
  const old = (
    await db.query(
      "select id from verification_review_jobs where user_id=$1 and reviewed_at is null",
      [owner],
    )
  ).rows[0].id;
  await assert.rejects(
    asUser(
      null,
      (tx) =>
        tx.query("select review_verification($1,'approved',null,true)", [old]),
      "service_role",
    ),
    /no complete venue/,
  );
  assert.equal(
    (
      await db.query("select verification_status from profiles where id=$1", [
        owner,
      ])
    ).rows[0].verification_status,
    "pending",
  );
  await asUser(owner, (tx) =>
    tx.query("select submit_business_verification($1,$2)", [
      path,
      JSON.stringify(submittedVenue),
    ]),
  );
  const current = (
    await db.query(
      "select id from verification_review_jobs where user_id=$1 and reviewed_at is null",
      [owner],
    )
  ).rows[0].id;
  assert.notEqual(current, old);
  await assert.rejects(
    asUser(
      null,
      (tx) =>
        tx.query("select review_verification($1,'approved',null,true)", [old]),
      "service_role",
    ),
    /already completed/,
  );
  await asUser(
    null,
    (tx) =>
      tx.query(
        "select review_verification($1,'rejected','Address does not match proof')",
        [current],
      ),
    "service_role",
  );
  assert.equal(
    (
      await db.query(
        "select count(*)::int n from venues where business_id=$1",
        [owner],
      )
    ).rows[0].n,
    0,
  );
});

test("business venue: a verified legacy account must add its venue before publishing", async () => {
  const owner = await auditBusiness(false),
    path = `${owner}/legacy-location.jpg`;
  await db.query(
    "update profiles set verification_status='verified' where id=$1",
    [owner],
  );
  await assert.rejects(auditOffer(owner), /business venue/);
  await db.query(
    "insert into storage.objects(bucket_id,name) values('verification_docs',$1)",
    [path],
  );
  await asUser(owner, (tx) =>
    tx.query("select submit_business_verification($1,$2)", [
      path,
      JSON.stringify(submittedVenue),
    ]),
  );
  const job = (
    await db.query(
      "select id from verification_review_jobs where user_id=$1 and reviewed_at is null",
      [owner],
    )
  ).rows[0].id;
  await asUser(
    null,
    (tx) =>
      tx.query("select review_verification($1,'approved',null,true)", [job]),
    "service_role",
  );
  const offer = await auditOffer(owner);
  assert.ok(
    (await db.query("select venue_id from offers where id=$1", [offer.id]))
      .rows[0].venue_id,
  );
});

test("business venue: approving a legacy live offer attaches its venue without changing slots, bookings or chat", async () => {
  const owner = await auditBusiness(false),
    customer = await corePersonal(),
    path = `${owner}/location-proof.jpg`;
  await db.query(
    "update profiles set verification_status='verified' where id=$1",
    [owner],
  );
  // Simulate the old release, which allowed live offers without venue_id.
  let offer: { id: string; slot: string };
  await db.exec("alter table offers disable trigger trg_guard_offer_publish");
  try {
    offer = await auditOffer(owner);
  } finally {
    await db.exec("alter table offers enable trigger trg_guard_offer_publish");
  }
  const booking = (
    await asUser(customer, (tx) =>
      tx.query("select book_offer_slot($1,1) r", [offer!.slot]),
    )
  ).rows[0].r;
  await asUser(owner, (tx) =>
    tx.query("select change_booking_status($1,'confirmed')", [
      booking.booking_id,
    ]),
  );
  const chat = (
    await asUser(customer, (tx) =>
      tx.query("select get_or_create_conversation($1,null,$2) id", [
        owner,
        booking.booking_id,
      ]),
    )
  ).rows[0].id;
  await asUser(customer, (tx) =>
    tx.query(
      "insert into messages(conversation_id,sender_id,body) values($1,$2,'Keep our booking conversation')",
      [chat, customer],
    ),
  );
  const before = (
    await db.query(
      "select id,starts_at::text,ends_at::text,capacity from offer_slots where offer_id=$1 order by id",
      [offer!.id],
    )
  ).rows;
  const reservation = (
    await db.query("select to_jsonb(b) b from bookings b where id=$1", [
      booking.booking_id,
    ])
  ).rows[0].b;
  await db.query(
    "insert into storage.objects(bucket_id,name) values('verification_docs',$1)",
    [path],
  );
  await asUser(owner, (tx) =>
    tx.query("select submit_business_verification($1,$2)", [
      path,
      JSON.stringify(submittedVenue),
    ]),
  );
  const job = (
    await db.query(
      "select id from verification_review_jobs where user_id=$1 and reviewed_at is null",
      [owner],
    )
  ).rows[0].id;
  await asUser(
    null,
    (tx) =>
      tx.query("select review_verification($1,'approved',null,true)", [job]),
    "service_role",
  );
  assert.ok(
    (await db.query("select venue_id from offers where id=$1", [offer!.id]))
      .rows[0].venue_id,
  );
  assert.deepEqual(
    (
      await db.query(
        "select id,starts_at::text,ends_at::text,capacity from offer_slots where offer_id=$1 order by id",
        [offer!.id],
      )
    ).rows,
    before,
  );
  assert.deepEqual(
    (
      await db.query("select to_jsonb(b) b from bookings b where id=$1", [
        booking.booking_id,
      ])
    ).rows[0].b,
    reservation,
  );
  assert.equal(
    (
      await db.query(
        "select count(*)::int n from conversations where booking_id=$1",
        [booking.booking_id],
      )
    ).rows[0].n,
    1,
  );
  assert.equal(
    (
      await db.query("select body from messages where conversation_id=$1", [
        chat,
      ])
    ).rows[0].body,
    "Keep our booking conversation",
  );
});

test("business venue: old service callers cannot approve without confirming the location", async () => {
  const owner = await auditBusiness(false),
    path = `${owner}/confirm-map.jpg`;
  await db.query(
    "insert into storage.objects(bucket_id,name) values('verification_docs',$1)",
    [path],
  );
  await asUser(owner, (tx) =>
    tx.query("select submit_business_verification($1,$2)", [
      path,
      JSON.stringify(submittedVenue),
    ]),
  );
  const job = (
    await db.query(
      "select id from verification_review_jobs where user_id=$1 and reviewed_at is null",
      [owner],
    )
  ).rows[0].id;
  await assert.rejects(
    asUser(
      null,
      (tx) => tx.query("select review_verification($1,'approved',null)", [job]),
      "service_role",
    ),
    /confirm the business address/,
  );
  await assert.rejects(
    asUser(
      null,
      (tx) =>
        tx.query(
          "select admin_console_decide($1,'business',$2,'approved','')",
          [host, job],
        ),
      "service_role",
    ),
    /confirm the business address/,
  );
  await assert.rejects(
    asUser(
      null,
      (tx) =>
        tx.query(
          "select review_verification_before_venue($1,'approved',null)",
          [job],
        ),
      "service_role",
    ),
    /permission denied/,
  );
  assert.equal(
    (
      await db.query("select verification_status from profiles where id=$1", [
        owner,
      ])
    ).rows[0].verification_status,
    "pending",
  );
});

test("business chats carry the business name; message notices use it", async () => {
  const business = await auditBusiness(),
    customer = await corePersonal();
  await db.query(
    "update profiles set display_name='Renil',business_name='Café Nine' where id=$1",
    [business],
  );
  const offer = await auditOffer(business);
  const booked = (
    await asUser(customer, (tx) =>
      tx.query("select book_offer_slot($1,1) result", [offer.slot]),
    )
  ).rows[0].result;
  const conversation = (
    await asUser(customer, (tx) =>
      tx.query("select get_or_create_conversation($1,null,$2) id", [
        business,
        booked.booking_id,
      ]),
    )
  ).rows[0].id;
  await asUser(business, (tx) =>
    tx.query(
      "insert into messages(conversation_id,sender_id,body) values($1,$2,'See you at https://wa.me/918075012815')",
      [conversation, business],
    ),
  );
  const listed = (
    await asUser(customer, (tx) =>
      tx.query("select list_my_conversations() list"),
    )
  ).rows[0].list.find((c: any) => c.id === conversation);
  assert.equal(listed.other_name, "Renil");
  assert.equal(listed.other_is_business, true);
  assert.equal(listed.other_business_name, "Café Nine");
  assert.equal(listed.context_title, "Audit haircut");
  const safety = (
    await asUser(customer, (tx) =>
      tx.query("select conversation_safety($1) s", [conversation]),
    )
  ).rows[0].s;
  assert.equal(safety.name, "Renil");
  assert.equal(safety.isBusiness, true);
  assert.equal(safety.businessName, "Café Nine");
  assert.equal(safety.kind, "booking");
  assert.equal(safety.contextTitle, "Audit haircut");
  // The business sees the customer as a person, not a business.
  const fromBusiness = (
    await asUser(business, (tx) =>
      tx.query("select conversation_safety($1) s", [conversation]),
    )
  ).rows[0].s;
  assert.equal(fromBusiness.isBusiness, false);
  assert.equal(fromBusiness.businessName, null);
  const notice = (
    await db.query(
      "select title from notifications where user_id=$1 and kind='message' order by created_at desc limit 1",
      [customer],
    )
  ).rows[0];
  assert.equal(notice.title, "Message from Café Nine");
});

test("booking notices say when, where and to pay at the venue, and point at the offer", async () => {
  const business = await auditBusiness(),
    customer = await corePersonal();
  const offer = await auditOffer(business);
  await db.query("update offers set price_cents=19900 where id=$1", [offer.id]);
  await db.query("update offer_slots set capacity=2 where id=$1", [offer.slot]);
  const booked = (
    await asUser(customer, (tx) =>
      tx.query("select book_offer_slot($1,2) result", [offer.slot]),
    )
  ).rows[0].result;
  const when = (
    await db.query(
      "select booking_notice_when(slot) w from bookings where id=$1",
      [booked.booking_id],
    )
  ).rows[0].w;
  assert.match(
    when,
    /^[A-Z][a-z]{2} \d{1,2} [A-Z][a-z]{2}, \d{1,2}:\d{2} (AM|PM)$/,
  );
  const latest = async (user: string, kind: string) =>
    (
      await db.query(
        "select title,body,ref_id from notifications where user_id=$1 and kind=$2 order by created_at desc limit 1",
        [user, kind],
      )
    ).rows[0];
  const request = await latest(business, "booking");
  assert.equal(request.title, "New booking request");
  assert.equal(
    request.body,
    `Neighbour wants 2 people for "Audit haircut" · ${when}. Waiting for you to confirm.`,
  );
  await asUser(business, (tx) =>
    tx.query("select change_booking_status($1,'confirmed')", [
      booked.booking_id,
    ]),
  );
  const confirmed = await latest(customer, "booking_confirmed");
  assert.equal(confirmed.title, "Booking confirmed");
  assert.equal(
    confirmed.body,
    `"Audit haircut" at Audit Salon · ${when} · 2 people. Pay ₹398 at the venue (₹199 / person).`,
  );
  assert.equal(confirmed.ref_id, offer.id);
  assert.equal(
    (await db.query("select booking_notice_rupees(4950) r")).rows[0].r,
    "49.50",
  );
  await asUser(customer, (tx) =>
    tx.query("select change_booking_status($1,'cancelled')", [
      booked.booking_id,
    ]),
  );
  const cancelled = await latest(business, "booking_cancelled");
  assert.equal(cancelled.body, `"Audit haircut" · ${when} was cancelled.`);
});

test("notification switches gate push per category; account notices always push", async () => {
  const u = await corePersonal();
  const pushed = async (kind: string) => {
    const n = (
      await db.query(
        "insert into notifications(user_id,kind,title,body,ref_id) values($1,$2,'t','b',gen_random_uuid()) returning id",
        [u, kind],
      )
    ).rows[0].id;
    return (
      await db.query(
        "select count(*)::int c from push_jobs where notification_id=$1",
        [n],
      )
    ).rows[0].c;
  };
  const prefs = async () =>
    (
      await asUser(u, (tx) =>
        tx.query("select get_notification_preferences() p"),
      )
    ).rows[0].p;
  assert.deepEqual(
    {
      messages: (await prefs()).messages,
      plans: (await prefs()).plans,
      bookings: (await prefs()).bookings,
      nearby: (await prefs()).nearby,
    },
    { messages: true, plans: true, bookings: true, nearby: true },
  );
  assert.equal(await pushed("request_approved"), 1);
  await asUser(u, (tx) =>
    tx.query("select set_notification_category('plans',false)"),
  );
  assert.equal((await prefs()).plans, false);
  assert.equal(await pushed("request_approved"), 0);
  assert.equal(await pushed("booking_confirmed"), 1);
  for (const c of ["messages", "bookings", "nearby"])
    await asUser(u, (tx) =>
      tx.query("select set_notification_category($1,false)", [c]),
    );
  assert.equal(await pushed("booking_confirmed"), 0);
  assert.equal(await pushed("verification_approved"), 1);
  await assert.rejects(
    asUser(u, (tx) =>
      tx.query("select set_notification_category('nope',false)"),
    ),
    /unknown notification category/,
  );
});

test("alert area is kept, rounded when from GPS, and removable", async () => {
  const u = await corePersonal();
  const old = new Date(Date.now() - 40 * 86400000).toISOString();
  const area = (o: any) =>
    asUser(u, (tx) => tx.query("select set_alert_area($1::jsonb)", [o]));
  const stored = async () =>
    (
      await db.query(
        "select onboarding_preferences->'area' a from profiles where id=$1",
        [u],
      )
    ).rows[0].a;
  await area(
    JSON.stringify({
      label: "Kakkanad",
      latitude: 10.016789,
      longitude: 76.341234,
      source: "device",
      acquiredAt: old,
    }),
  );
  assert.equal((await stored()).latitude, 10.02);
  assert.equal((await stored()).longitude, 76.34);
  await db.query("select maintenance_retention_cleanup()");
  assert.equal((await stored()).label, "Kakkanad");
  assert.equal(
    (
      await asUser(u, (tx) =>
        tx.query("select get_notification_preferences() p"),
      )
    ).rows[0].p.alertArea.label,
    "Kakkanad",
  );
  await area(
    JSON.stringify({
      label: "Edappally",
      latitude: 10.025678,
      longitude: 76.308912,
      source: "google",
      acquiredAt: old,
    }),
  );
  assert.equal((await stored()).latitude, 10.025678);
  await area(null);
  assert.equal(await stored(), null);
  await assert.rejects(area(JSON.stringify({ label: "x" })), /invalid area/i);
});

// ── Players needed (00060) ────────────────────────────────────────────
const KM_LAT = 1 / 111.195; // degrees of latitude per km
async function nearbyPerson(
  latKm: number | null,
  opts: { radiusKm?: number; gender?: string; age?: number; area?: any } = {},
) {
  const id = await corePersonal();
  const area =
    opts.area ??
    (latKm === null
      ? undefined
      : {
          label: "Near the turf",
          latitude: 10 + latKm * KM_LAT,
          longitude: 76,
          source: "google",
          acquiredAt: new Date().toISOString(),
        });
  await db.query(
    "update profiles set gender=$2,age=$3,onboarding_preferences=$4 where id=$1",
    [
      id,
      opts.gender ?? "male",
      opts.age ?? 25,
      JSON.stringify({
        ...(opts.radiusKm ? { radiusKm: opts.radiusKm } : {}),
        ...(area ? { area } : {}),
      }),
    ],
  );
  return id;
}
async function urgentPlan(
  host: string,
  opts: {
    urgent?: boolean;
    autoAccept?: boolean;
    startsIn?: string;
    vacancies?: number;
    gender?: string;
    ageMin?: number;
    venueId?: string;
  } = {},
) {
  const common = [
    host,
    opts.startsIn ?? "2 hours",
    opts.vacancies ?? 2,
    opts.urgent ?? true,
    opts.autoAccept ?? false,
    opts.gender ?? null,
    JSON.stringify({
      activity: "football",
      ...(opts.ageMin ? { ageMin: opts.ageMin } : {}),
    }),
  ];
  const place = opts.venueId
    ? { cols: "venue_id", vals: "$8", params: [opts.venueId] }
    : {
        cols: "venue_name,location_lat,location_lng,location_source",
        vals: "'Unity Turf',10,76,'manual'",
        params: [],
      };
  return (
    await asUser(host, (tx) =>
      tx.query(
        `insert into posts(author_id,title,description,starts_at,vacancies,urgent,auto_accept,gender_preference,plan_details,${place.cols})
         values($1,'Football tonight','Need players for five-a-side',now()+$2::interval,$3,$4,$5,$6,$7,${place.vals}) returning id,starts_at`,
        [...common, ...place.params],
      ),
    )
  ).rows[0];
}
const alerts = async (user: string, postId?: string) =>
  (
    await db.query(
      "select title,body,ref_id from notifications where user_id=$1 and kind='nearby_plan'" +
        (postId ? " and ref_id=$2" : ""),
      postId ? [user, postId] : [user],
    )
  ).rows;

test("urgent plans alert eligible people nearby, nearest first, within limits", async () => {
  const host = await nearbyPerson(0);
  const near = await nearbyPerson(3); // radius defaults to 5 km
  const far = await nearbyPerson(8);
  const wide = await nearbyPerson(8, { radiusKm: 10 });
  const noCoords = await nearbyPerson(null, {
    area: {
      label: "Kakkanad",
      latitude: "x",
    },
  }).catch(() => null);
  const noArea = await nearbyPerson(null);
  const woman = await nearbyPerson(1, { gender: "female" });
  const young = await nearbyPerson(1, { age: 19 });
  const blocked = await nearbyPerson(1);
  await db.query(
    "insert into user_blocks(blocker_id,blocked_id) values($1,$2)",
    [blocked, host],
  );
  const muted = await nearbyPerson(1);
  await asUser(muted, (tx) =>
    tx.query("select set_notification_category('nearby',false)"),
  );
  const plan = await urgentPlan(host, { gender: "male", ageMin: 21 });
  const [alert] = await alerts(near, plan.id);
  const time = (
    await db.query(
      "select to_char($1::timestamptz at time zone 'Asia/Kolkata','FMHH12:MI AM') t",
      [plan.starts_at],
    )
  ).rows[0].t;
  assert.equal(alert.title, "Players needed nearby");
  assert.equal(
    alert.body,
    `"Football tonight" at Unity Turf · ${time} · 2 spots · 3.0 km`,
  );
  assert.equal((await alerts(wide, plan.id)).length, 1);
  for (const user of [host, far, noArea, woman, young, blocked, muted])
    assert.equal((await alerts(user, plan.id)).length, 0, user);
  if (noCoords) assert.equal((await alerts(noCoords)).length, 0);
  // Not urgent: nobody is alerted.
  const calm = await urgentPlan(host, { urgent: false });
  assert.equal((await alerts(near, calm.id)).length, 0);
  // A plan at a Nearry venue uses the venue's location.
  const venue = (
    await db.query(
      "insert into venues(name,category,area,location_lat,location_lng) values('Smash Arena','Sports','Kakkanad',10.009,76) returning id",
    )
  ).rows[0].id;
  const otherHost = await nearbyPerson(0);
  const atVenue = await urgentPlan(otherHost, { venueId: venue });
  const [venueAlert] = await alerts(near, atVenue.id);
  assert.match(
    venueAlert.body,
    /^"Football tonight" at Smash Arena · .* · 2\.0 km$/,
  );
  // Third alert of the day is the last one.
  const thirdHost = await nearbyPerson(0);
  await urgentPlan(thirdHost);
  await urgentPlan(thirdHost);
  assert.equal((await alerts(near)).length, 3);
  // A notice for a plan the person can no longer see is hidden.
  assert.equal(
    (
      await asUser(blocked, (tx) =>
        tx.query("select my_notification_visible('nearby_plan',$1) v", [
          plan.id,
        ]),
      )
    ).rows[0].v,
    false,
  );
});

test("urgent plan rules: 6 hours, 2 a day, cannot change after posting", async () => {
  const host = await nearbyPerson(0);
  await assert.rejects(
    urgentPlan(host, { startsIn: "7 hours" }),
    /only for plans starting within 6 hours/,
  );
  const first = await urgentPlan(host);
  await urgentPlan(host, { startsIn: "5 hours" });
  await assert.rejects(urgentPlan(host), /2 urgent plans a day/);
  await urgentPlan(host, { urgent: false, startsIn: "9 hours" });
  await assert.rejects(
    asUser(host, (tx) =>
      tx.query("update posts set urgent=false where id=$1", [first.id]),
    ),
    /can.t be changed after posting|permission denied/,
  );
  await assert.rejects(
    asUser(host, (tx) =>
      tx.query("update posts set auto_accept=true where id=$1", [first.id]),
    ),
    /can.t be changed after posting|permission denied/,
  );
});

test("auto-accept joins instantly, respects audience and capacity, tells the host", async () => {
  const host = await nearbyPerson(0);
  const one = await nearbyPerson(1);
  const two = await nearbyPerson(1);
  const plan = await urgentPlan(host, { autoAccept: true, vacancies: 1 });
  const joined = (
    await asUser(one, (tx) => tx.query("select request_join($1) r", [plan.id]))
  ).rows[0].r;
  assert.equal(joined.status, "approved");
  const notes = (
    await db.query(
      "select user_id,kind,title,body from notifications where ref_id=$1 and kind in ('join_request','request_approved') order by created_at",
      [plan.id],
    )
  ).rows;
  const byKind = (k: string) => notes.filter((n: any) => n.kind === k);
  assert.deepEqual(
    byKind("request_approved").map((n: any) => [n.user_id, n.title]),
    [[one, "Request approved"]],
  );
  // The host hears once, that someone joined (no "wants to join" request).
  assert.deepEqual(
    byKind("join_request").map((n: any) => [n.user_id, n.title, n.body]),
    [[host, "New player joined", 'Neighbour joined "Football tonight"']],
  );
  await assert.rejects(
    asUser(two, (tx) => tx.query("select request_join($1)", [plan.id])),
    /post is full|closed/,
  );
  const womenOnly = await urgentPlan(host, {
    autoAccept: true,
    gender: "female",
    urgent: false,
  });
  await assert.rejects(
    asUser(two, (tx) => tx.query("select request_join($1)", [womenOnly.id])),
    /females only/,
  );
  // Without auto-accept the host still approves by hand.
  const manual = await urgentPlan(host, { urgent: false });
  assert.equal(
    (
      await asUser(two, (tx) =>
        tx.query("select request_join($1) r", [manual.id]),
      )
    ).rows[0].r.status,
    "pending",
  );
});
test("review: edited meeting places, direct retry keys and cross-account messaging stay protected", async () => {
  const h = "00000000-0000-0000-0000-000000005001",
    m = "00000000-0000-0000-0000-000000005002",
    x = "00000000-0000-0000-0000-000000005003";
  await db.query(
    "insert into auth.users(id,email,raw_user_meta_data) values($1,'review-host@test.example','{\"account_type\":\"personal\"}'),($2,'review-member@test.example','{\"account_type\":\"personal\"}'),($3,'review-other@test.example','{\"account_type\":\"personal\"}')",
    [h, m, x],
  );
  await db.query(
    "update profiles set display_name='Review tester',role_selected=true,onboarding_completed=true,age=25,gender='female',terms_version='2026-10-19' where id=any($1::uuid[])",
    [[h, m, x]],
  );
  const pid = await asUser(
    h,
    async (tx) =>
      (
        await tx.query(
          "insert into posts(author_id,title,description,starts_at,vacancies,venue_name,location_lat,location_lng,location_source) values($1,'Review game','A new review game',now()+interval '3 days',4,'Review ground',10,76,'manual') returning id",
          [h],
        )
      ).rows[0].id,
  );
  await assert.rejects(
    asUser(h, (tx) =>
      tx.query(
        "update posts set venue_id=null,venue_name=null,location_lat=null,location_lng=null,location_source=null where id=$1",
        [pid],
      ),
    ),
    /meeting place/i,
  );
  await asUser(h, (tx) =>
    tx.query("update posts set title='Updated review game' where id=$1", [pid]),
  );
  const r = await request(m, pid);
  await asUser(h, (tx) => tx.query("select approve_join_request($1)", [r]));
  const conversation = await asUser(
    h,
    async (tx) =>
      (
        await tx.query("select get_or_create_conversation($1,$2,null) id", [
          m,
          pid,
        ])
      ).rows[0].id,
  );
  const first = await asUser(
    h,
    async (tx) =>
      (
        await tx.query(
          "select send_direct_message($1,'Retry-safe hello','review-send-001') item",
          [conversation],
        )
      ).rows[0].item,
  );
  const retry = await asUser(
    h,
    async (tx) =>
      (
        await tx.query(
          "select send_direct_message($1,'Retry-safe hello','review-send-001') item",
          [conversation],
        )
      ).rows[0].item,
  );
  assert.equal(first.id, retry.id);
  await assert.rejects(
    asUser(h, (tx) =>
      tx.query(
        "select send_direct_message($1,'Changed body','review-send-001')",
        [conversation],
      ),
    ),
    /already used/,
  );
  await assert.rejects(
    asUser(x, (tx) =>
      tx.query(
        "select send_direct_message($1,'Not a member','review-send-002')",
        [conversation],
      ),
    ),
    /policy|allowed|member/i,
  );
});

test("review: grouped notification pages retain actionable rows, enforce boundaries and remain private", async () => {
  const h = "00000000-0000-0000-0000-000000005001",
    m = "00000000-0000-0000-0000-000000005002",
    x = "00000000-0000-0000-0000-000000005003";
  const conversation = (
    await db.query(
      "select id from conversations where user_a=least($1::uuid,$2::uuid) and user_b=greatest($1::uuid,$2::uuid) limit 1",
      [h, m],
    )
  ).rows[0].id;
  for (let i = 0; i < 4; i++)
    await db.query(
      "insert into messages(conversation_id,sender_id,body) values($1,$2,$3)",
      [conversation, h, "Burst " + i],
    );
  const page = await asUser(
    m,
    async (tx) =>
      (await tx.query("select notification_cards(1,null,false) page")).rows[0]
        .page,
  );
  assert.equal(page.items.length, 1);
  assert.ok(page.cursor);
  assert.equal(page.items[0].thread_key, conversation);
  assert.ok(page.items[0].unread_count >= 4);
  const next = await asUser(
    m,
    async (tx) =>
      (
        await tx.query("select notification_cards(1,$1,false) page", [
          page.cursor,
        ])
      ).rows[0].page,
  );
  assert.notEqual(next.items[0]?.id, page.items[0].id);
  const updates = await asUser(
    m,
    async (tx) =>
      (await tx.query("select notification_cards(80,null,true) page")).rows[0]
        .page,
  );
  assert.ok(
    updates.items.every(
      (n: any) => !["message", "plan_group_message"].includes(n.kind),
    ),
  );
  const other = await asUser(
    x,
    async (tx) =>
      (await tx.query("select notification_cards(80,null,false) page")).rows[0]
        .page,
  );
  assert.equal(other.items.length, 0);
  const before = (
    await db.query(
      "select count(*)::int n from notifications where user_id=$1 and kind='message' and read_at is null",
      [m],
    )
  ).rows[0].n;
  await asUser(x, (tx) =>
    tx.query("select change_notice_thread($1,'delete')", [page.items[0].id]),
  );
  assert.equal(
    (
      await db.query(
        "select count(*)::int n from notifications where user_id=$1 and kind='message' and read_at is null",
        [m],
      )
    ).rows[0].n,
    before,
  );
  await asUser(m, (tx) =>
    tx.query("select change_notice_thread($1,'read')", [page.items[0].id]),
  );
  assert.equal(
    (
      await db.query(
        "select count(*)::int n from notifications where user_id=$1 and kind='message' and read_at is null",
        [m],
      )
    ).rows[0].n,
    0,
  );
});

test("review: a device revocation capability removes only its own push installation after logout", async () => {
  const h = "00000000-0000-0000-0000-000000005001",
    m = "00000000-0000-0000-0000-000000005002",
    token = "ExpoPushToken[review-device-5001]",
    secret = "ab".repeat(32);
  await asUser(h, (tx) =>
    tx.query("select register_push_installation($1,'android',$2)", [
      token,
      secret,
    ]),
  );
  await asUser(
    null,
    (tx) =>
      tx.query("select revoke_push_installation($1,$2)", [
        token,
        "cd".repeat(32),
      ]),
    "anon",
  );
  assert.equal(
    (
      await db.query("select count(*)::int n from push_tokens where token=$1", [
        token,
      ])
    ).rows[0].n,
    1,
  );
  await asUser(
    null,
    (tx) => tx.query("select revoke_push_installation($1,$2)", [token, secret]),
    "anon",
  );
  assert.equal(
    (
      await db.query("select count(*)::int n from push_tokens where token=$1", [
        token,
      ])
    ).rows[0].n,
    0,
  );
  await assert.rejects(
    asUser(m, (tx) =>
      tx.query("select register_push_installation($1,'android','bad')", [
        token,
      ]),
    ),
    /Invalid installation/,
  );
  await assert.rejects(
    asUser(
      null,
      (tx) =>
        tx.query("select register_push_installation($1,'android',$2)", [
          token,
          secret,
        ]),
      "anon",
    ),
    /permission denied/,
  );
});

test("review: direct photo writes enforce ownership, origin and cap; safe removal queues both renditions", async () => {
  const owner = await corePersonal(),
    pid = (
      await db.query(
        "insert into posts(author_id,title,description,starts_at,vacancies,venue_id) values($1,'Photo guard','Direct writes stay safe',now()+interval '2 days',2,'10000000-0000-0000-0000-000000000032') returning id",
        [owner],
      )
    ).rows[0].id;
  const path = (i: number) => owner + "/posts/review-" + i + "-full.jpg",
    url = (i: number) =>
      "https://photos.test/storage/v1/object/public/photos/" + path(i);
  for (let i = 0; i < 6; i++)
    await db.query(
      "insert into storage.objects(bucket_id,name) values('photos',$1)",
      [path(i)],
    );
  await assert.rejects(
    asUser(owner, (tx) =>
      tx.query("insert into post_photos(post_id,photo_url)values($1,$2)", [
        pid,
        url(0).replace("photos.test", "evil.test"),
      ]),
    ),
    /Upload your own/,
  );
  for (let i = 0; i < 5; i++)
    await asUser(owner, (tx) =>
      tx.query(
        "insert into post_photos(post_id,photo_url,sort_order)values($1,$2,$3)",
        [pid, url(i), i],
      ),
    );
  await assert.rejects(
    asUser(owner, (tx) =>
      tx.query("insert into post_photos(post_id,photo_url)values($1,$2)", [
        pid,
        url(5),
      ]),
    ),
    /maximum 5/,
  );
  await asUser(owner, (tx) =>
    tx.query("delete from post_photos where post_id=$1 and photo_url=$2", [
      pid,
      url(0),
    ]),
  );
  const jobs = (
    await db.query(
      "select path from media_cleanup_jobs where bucket='photos' and path like $1 order by path",
      [owner + "/%"],
    )
  ).rows;
  assert.deepEqual(
    jobs.map((r: any) => r.path),
    [path(0), path(0).replace("-full", "-thumb")].sort(),
  );
  // Reattaching before the lease removes both pending deletions.
  await asUser(owner, (tx) =>
    tx.query("insert into post_photos(post_id,photo_url)values($1,$2)", [
      pid,
      url(0),
    ]),
  );
  assert.equal(
    (
      await db.query(
        "select count(*)::int n from media_cleanup_jobs where bucket='photos' and path like $1",
        [owner + "/%"],
      )
    ).rows[0].n,
    0,
  );
});

test("review: old push registrations invalidate the previous user's revocation capability", async () => {
  const a = await corePersonal(),
    b = await corePersonal(),
    token = "ExpoPushToken[legacy-reassign]",
    secret = "ef".repeat(32);
  await asUser(a, (tx) =>
    tx.query("select register_push_installation($1,'android',$2)", [
      token,
      secret,
    ]),
  );
  await asUser(b, (tx) =>
    tx.query("select register_push_token($1,'android')", [token]),
  );
  await asUser(
    null,
    (tx) => tx.query("select revoke_push_installation($1,$2)", [token, secret]),
    "anon",
  );
  assert.equal(
    (await db.query("select user_id from push_tokens where token=$1", [token]))
      .rows[0].user_id,
    b,
  );
});

test("review: paged Activity is private and host requests do not require one query per post", async () => {
  const owner = await corePersonal(),
    member = await corePersonal(),
    stranger = await corePersonal();
  const pid = (
    await db.query(
      "insert into posts(author_id,title,description,starts_at,vacancies,venue_id) values($1,'Activity page','A future activity page',now()+interval '2 days',4,'10000000-0000-0000-0000-000000000032') returning id",
      [owner],
    )
  ).rows[0].id;
  await request(member, pid);
  const mine = (
    await asUser(member, (tx) =>
      tx.query("select activity_requests(false,null,1) page"),
    )
  ).rows[0].page;
  assert.equal(mine.items.length, 1);
  assert.equal(mine.items[0].post_title, "Activity page");
  const incoming = (
    await asUser(owner, (tx) =>
      tx.query("select host_request_page(null,1) page"),
    )
  ).rows[0].page;
  assert.equal(incoming.items.length, 1);
  assert.equal(incoming.items[0].post.id, pid);
  assert.equal(
    (
      await asUser(stranger, (tx) =>
        tx.query("select host_request_page(null,1) page"),
      )
    ).rows[0].page.items.length,
    0,
  );
  assert.equal(
    (
      await asUser(member, (tx) =>
        tx.query("select activity_requests(true,null,1) page"),
      )
    ).rows[0].page.items.length,
    0,
  );
});

test(
  "review PostGIS: 10k plans have bounded stable filtered pages, current locations and RLS",
  { skip: !process.env.TEST_DATABASE_URL },
  async (t) => {
    const owner = await corePersonal(),
      viewer = await corePersonal();
    try {
      await db.query(
        `insert into posts(author_id,title,description,starts_at,vacancies,cost_cents,gender_preference,tags,venue_name,location_lat,location_lng,location_source)
   select $1,'Badminton review '||n,'A disposable bounded-load regression',now()+interval '2 days'+n*interval '1 minute',4,0,'female',array['review-bulk'],'Review court',10.007+(n%20)*0.0001,76.363,'manual' from generate_series(1,10000)n`,
        [owner],
      );
      const filter = {
        latitude: 10.007,
        longitude: 76.363,
        radiusM: 5000,
        authorId: owner,
        category: "Play",
        audience: "female",
        freeOnly: true,
        sort: "nearest",
      };
      const page = async (f = filter, cursor: any = null, limit = 30) =>
        (
          await asUser(viewer, (tx) =>
            tx.query("select discover_posts($1,$2,$3) page", [
              f,
              cursor,
              limit,
            ]),
          )
        ).rows[0].page;
      const a = await page(),
        b = await page(filter, a.cursor);
      assert.equal(a.items.length, 30);
      assert.equal(b.items.length, 30);
      assert.ok(a.cursor);
      assert.equal(
        new Set([...a.items, ...b.items].map((p: any) => p.id)).size,
        60,
      );
      assert.ok(
        a.items.every(
          (p: any) =>
            p.distance_km >= 0 &&
            p.distance_km < 5 &&
            p.gender_preference === "female",
        ),
      );
      assert.equal(
        (await page({ ...filter, audience: "male" })).items.length,
        0,
      );
      assert.equal(
        (await page({ ...filter, excludeAuthorId: owner } as any)).items.length,
        0,
      );
      assert.equal(
        (await page({ ...filter, search: "' OR 1=1 --" } as any)).items.length,
        0,
      );
      assert.equal((await page(filter, null, 500)).items.length, 80);
      const newest = await page({ ...filter, sort: "newest" });
      assert.equal(
        new Set(
          [
            ...newest.items,
            ...(await page({ ...filter, sort: "newest" }, newest.cursor)).items,
          ].map((p: any) => p.id),
        ).size,
        60,
      );
      const start = Date.now();
      await Promise.all(Array.from({ length: 12 }, () => page()));
      t.diagnostic(
        "12 concurrent 30-card pages across 10,000 fixtures: " +
          (Date.now() - start) +
          " ms (disposable CI database, not production capacity)",
      );
      const gid = (
        await db.query("select id from posts where author_id=$1 limit 1", [
          owner,
        ])
      ).rows[0].id;
      await db.query(
        "update posts set location_source='google',location_place_id='review-google' where id=$1",
        [gid],
      );
      // Simulate time passing without a maintenance/write trigger refreshing or removing the cache.
      // Only this disposable database's test fixture disables triggers, within a transaction.
      await db.transaction(async (tx: any) => {
        await tx.exec(
          "alter table posts disable trigger guard_post_location;alter table posts disable trigger sync_post_location_index;",
        );
        await tx.query(
          "update posts set location_cached_at=now()-interval '30 days' where id=$1",
          [gid],
        );
        await tx.exec(
          "alter table posts enable trigger guard_post_location;alter table posts enable trigger sync_post_location_index;",
        );
      });
      assert.equal(
        (await db.query("select * from post_locations where post_id=$1", [gid]))
          .rows.length,
        1,
      );
      assert.equal(
        (
          await asUser(viewer, (tx) =>
            tx.query("select * from post_locations where post_id=$1", [gid]),
          )
        ).rows.length,
        0,
      );
      await asUser(viewer, (tx) =>
        tx.query("select set_user_block($1,true)", [owner]),
      );
      assert.equal((await page()).items.length, 0);
    } finally {
      await db.query("delete from posts where author_id=$1", [owner]);
    }
  },
);

test(
  "review PostGIS: offer filters and cursors retain ordinary offers and private booking totals",
  { skip: !process.env.TEST_DATABASE_URL },
  async () => {
    const owner = await auditBusiness(),
      viewer = await corePersonal();
    await db.query(
      "update venues set location=st_setsrid(st_makepoint(76.363,10.007),4326)::geography where business_id=$1",
      [owner],
    );
    const a = await auditOffer(owner),
      b = await auditOffer(owner);
    await db.query(
      "update offers set title='Gym membership',is_spotlight=true where id=$1",
      [a.id],
    );
    await db.query(
      "update offers set title='Coffee break',is_spotlight=false where id=$1",
      [b.id],
    );
    const venue = (
      await db.query("select id from venues where business_id=$1", [owner])
    ).rows[0].id;
    const filter = {
      latitude: 10.007,
      longitude: 76.363,
      radiusM: 5000,
      venueIds: [venue],
    };
    const page = async (f: any, cursor: any = null) =>
      (
        await asUser(viewer, (tx) =>
          tx.query("select discover_offers($1,$2,1) page", [f, cursor]),
        )
      ).rows[0].page;
    const first = await page(filter),
      second = await page(filter, first.cursor);
    assert.equal(first.items[0].id, a.id);
    assert.equal(second.items[0].id, b.id);
    assert.equal(second.cursor, null);
    assert.ok(first.items[0].distance_km < 0.01);
    assert.equal(
      (await page({ ...filter, category: "food" })).items[0].id,
      b.id,
    );
    assert.equal(
      (await page({ ...filter, discoveryCategory: "Play" })).items[0].id,
      a.id,
    );
    assert.equal(
      (await page({ ...filter, search: "Coffee" })).items[0].id,
      b.id,
    );
    assert.equal((await page({ ...filter, spotlight: true })).cursor, null);
    assert.equal(
      (await page({ ...filter, latitude: 12.97, longitude: 77.64 })).items
        .length,
      0,
    );
    await asUser(viewer, (tx) =>
      tx.query("select book_offer_slot($1,1)", [a.slot]),
    );
    assert.equal(
      (
        await asUser(owner, (tx) =>
          tx.query("select offer_booking_counts($1) counts", [[a.id, b.id]]),
        )
      ).rows[0].counts[a.id],
      1,
    );
    assert.deepEqual(
      (
        await asUser(viewer, (tx) =>
          tx.query("select offer_booking_counts($1) counts", [[a.id]]),
        )
      ).rows[0].counts,
      {},
    );
  },
);

test(
  "review PostgreSQL: concurrent retries publish a direct message exactly once",
  { skip: !process.env.TEST_DATABASE_URL },
  async () => {
    const h = "00000000-0000-0000-0000-000000005001",
      m = "00000000-0000-0000-0000-000000005002";
    const cid = (
      await db.query(
        "select id from conversations where user_a=least($1::uuid,$2::uuid) and user_b=greatest($1::uuid,$2::uuid) limit 1",
        [h, m],
      )
    ).rows[0].id;
    const results = await Promise.all(
      Array.from({ length: 12 }, () =>
        asUser(h, (tx) =>
          tx.query(
            "select send_direct_message($1,'A concurrent retry','review-concurrent-send') item",
            [cid],
          ),
        ),
      ),
    );
    assert.equal(new Set(results.map((r) => r.rows[0].item.id)).size, 1);
    assert.equal(
      (
        await db.query(
          "select count(*)::int n from messages where conversation_id=$1 and client_key='review-concurrent-send'",
          [cid],
        )
      ).rows[0].n,
      1,
    );
  },
);

test("plan chats log who joined and who left, visible only to members", async () => {
  const pid = await post(3);
  const approve = async (who: string) => {
    const id = await request(who, pid);
    await asUser(host, (tx) =>
      tx.query("select approve_join_request($1)", [id]),
    );
  };
  await approve(b);
  await approve(c);
  const group = (
    await db.query("select id from plan_groups where post_id=$1", [pid])
  ).rows[0].id;
  await asUser(b, (tx) => tx.query("select leave_plan_group($1)", [group]));
  const events = (actor: string) =>
    asUser(actor, (tx) =>
      tx.query(
        "select user_id,kind from plan_group_events where post_id=$1 order by created_at,id",
        [pid],
      ),
    );
  const seen = (await events(c)).rows;
  assert.deepEqual(
    seen.map((r: any) => [r.user_id, r.kind]),
    [
      [b, "joined"],
      [c, "joined"],
      [b, "left"],
    ],
  );
  assert.equal((await events(host)).rows.length, 3);
  // Someone who left, and anyone outside the plan, can't read its log.
  assert.equal((await events(b)).rows.length, 0);
  assert.equal((await events(outsider)).rows.length, 0);
  // Only the database writes the log.
  await assert.rejects(
    asUser(c, (tx) =>
      tx.query(
        "insert into plan_group_events(post_id,user_id,kind) values($1,$2,'left')",
        [pid, c],
      ),
    ),
    /permission denied/,
  );
  // A request that is declined or withdrawn before approval leaves no line.
  const pending = await request(outsider, pid);
  await asUser(host, (tx) =>
    tx.query("select decline_join_request($1)", [pending]),
  );
  assert.equal((await events(c)).rows.length, 3);
});

test("spam limits: plans per day, join requests per hour, messages per minute, offers per day", async () => {
  const insertPlan = (who: string, title = "Evening walk") =>
    asUser(who, (tx) =>
      tx.query(
        "insert into posts(author_id,title,description,starts_at,vacancies,venue_id) values($1,$2,'A friendly evening walk',now()+interval '4 hours',2,'10000000-0000-0000-0000-000000000032') returning id",
        [who, title],
      ),
    );
  // Plans: 10 a day for one person.
  const poster = await corePersonal();
  for (let i = 0; i < 10; i++) await insertPlan(poster);
  await assert.rejects(insertPlan(poster), /up to 10 plans a day/);

  // Join requests: 40 an hour for one person.
  const joiner = await corePersonal();
  const hostIds: string[] = [];
  for (let i = 0; i < 41; i++)
    hostIds.push(
      (
        await db.query(
          "insert into posts(author_id,title,description,starts_at,expires_at,vacancies,venue_id) values($1,'Football tonight','Friendly football game',now()+interval '4 hours',now()+interval '3 hours',5,'10000000-0000-0000-0000-000000000032') returning id",
          [host],
        )
      ).rows[0].id,
    );
  for (let i = 0; i < 40; i++) await request(joiner, hostIds[i]);
  await assert.rejects(request(joiner, hostIds[40]), /join requests/);

  // Chat messages: 30 a minute for one sender.
  const owner = await corePersonal(),
    guest = await corePersonal();
  const plan = (
    await db.query(
      "insert into posts(author_id,title,description,starts_at,vacancies,venue_id) values($1,'Chai walk','A friendly chai walk',now()+interval '4 hours',2,'10000000-0000-0000-0000-000000000032') returning id",
      [owner],
    )
  ).rows[0].id;
  const r = await request(guest, plan);
  await asUser(owner, (tx) => tx.query("select approve_join_request($1)", [r]));
  const conv = (
    await asUser(guest, (tx) =>
      tx.query("select get_or_create_conversation($1,$2,null) id", [
        owner,
        plan,
      ]),
    )
  ).rows[0].id;
  const say = () =>
    asUser(guest, (tx) =>
      tx.query(
        "insert into messages(conversation_id,sender_id,body) values($1,$2,'hello')",
        [conv, guest],
      ),
    );
  for (let i = 0; i < 30; i++) await say();
  await assert.rejects(say(), /slow down/i);

  // Offers: 30 a day for one business.
  const shop = await auditBusiness();
  const offer = () =>
    asUser(shop, (tx) =>
      tx.query(
        "insert into offers(business_id,title,description,starts_at,ends_at,status) values($1,'Haircut deal','A friendly haircut offer',now()+interval '2 hours',now()+interval '4 hours','draft')",
        [shop],
      ),
    );
  for (let i = 0; i < 30; i++) await offer();
  await assert.rejects(offer(), /up to 30 offers a day/);
});

test("text fields have server-side length limits, so the API can't be used to post walls of text", async () => {
  const who = await corePersonal();
  await assert.rejects(
    asUser(who, (tx) =>
      tx.query(
        "insert into posts(author_id,title,description,starts_at,vacancies,venue_id) values($1,$2,'A friendly evening walk',now()+interval '4 hours',2,'10000000-0000-0000-0000-000000000032')",
        [who, "x".repeat(81)],
      ),
    ),
    // Already guarded by the plan trigger; kept here so it stays guarded.
    /invalid post details/,
  );
  await assert.rejects(
    asUser(who, (tx) =>
      tx.query("update profiles set bio=$2 where id=$1", [
        who,
        "x".repeat(501),
      ]),
    ),
    /check constraint/,
  );
  await assert.rejects(
    asUser(who, (tx) =>
      tx.query("update profiles set display_name=$2 where id=$1", [
        who,
        "x".repeat(101),
      ]),
    ),
    /check constraint/,
  );
  // Normal values still pass.
  await asUser(who, (tx) =>
    tx.query("update profiles set bio=$2 where id=$1", [who, "x".repeat(500)]),
  );
});

test("upload buckets only take images, within each bucket's size cap", async () => {
  const rows = (
    await db.query(
      "select id,file_size_limit,allowed_mime_types from storage.buckets where id in ('avatars','photos','verification_docs') order by id",
    )
  ).rows;
  assert.deepEqual(
    rows.map((r: any) => [
      r.id,
      Number(r.file_size_limit),
      r.allowed_mime_types,
    ]),
    (
      [
        ["avatars", 2097152],
        ["photos", 5242880],
        ["verification_docs", 10485760],
      ] as const
    ).map(([id, cap]) => [id, cap, ["image/jpeg", "image/png", "image/webp"]]),
  );
});

test("signed-out visitors can't call internal helper functions or read push tokens", async () => {
  for (const sql of [
    "select account_active('00000000-0000-0000-0000-000000000001')",
    "select approved_join_count(gen_random_uuid())",
    "select token from push_tokens limit 1",
    // The app never reads while signed out, so plans can't be scraped anonymously.
    "select count(*) from posts",
  ])
    await assert.rejects(
      asUser(null, (tx) => tx.query(sql), "anon"),
      /permission denied/,
    );
});

test("00053 pins search_path only on our own trigger functions, never on extension ones", async () => {
  const sql = await readFile(
    new URL(
      "../supabase/migrations/00053_media_write_safety.sql",
      import.meta.url,
    ),
    "utf8",
  );
  const loop = sql.match(
    /do \$\$ declare f record;begin[\s\S]*?end \$\$;/,
  )?.[0];
  assert.ok(loop, "00053 still has its search_path loop");
  // Supabase's PostGIS ships trigger functions in public that only its own
  // role may alter; a stand-in extension member reproduces that here.
  await db.exec(`
    create function public.ext_owned_trigger() returns trigger language plpgsql as $f$begin return new;end$f$;
    alter extension plpgsql add function public.ext_owned_trigger();
    create function public.own_unpinned_trigger() returns trigger language plpgsql as $f$begin return new;end$f$;
  `);
  try {
    await db.exec(loop);
    const config = async (name: string) =>
      (
        await db.query(
          "select proconfig from pg_proc where proname=$1 and pronamespace='public'::regnamespace",
          [name],
        )
      ).rows[0].proconfig;
    assert.equal(await config("ext_owned_trigger"), null);
    assert.deepEqual(await config("own_unpinned_trigger"), [
      "search_path=public, pg_temp",
    ]);
  } finally {
    await db.exec(`
      alter extension plpgsql drop function public.ext_owned_trigger();
      drop function public.ext_owned_trigger();
      drop function public.own_unpinned_trigger();
    `);
  }
});

test("daily cleanup removes photos of plans that ended a week ago, old notifications and old cron history", async () => {
  await db.exec(
    "create schema if not exists cron; create table if not exists cron.job_run_details(runid bigserial primary key, start_time timestamptz)",
  );
  await db.query(
    "insert into cron.job_run_details(start_time) values(now()-interval '8 days'),(now()-interval '1 hour')",
  );
  const photoUrl = (name: string) =>
    "https://photos.test/storage/v1/object/public/photos/" +
    host +
    "/posts/" +
    name;
  const oldPlan = await post(),
    recentPlan = await post();
  // Start times can't be moved into the past through the guards; setup skips them.
  await db.transaction(async (tx: any) => {
    await tx.exec("set local session_replication_role = replica");
    await tx.query(
      "update posts set starts_at=now()-interval '8 days', expires_at=null where id=$1",
      [oldPlan],
    );
    await tx.query(
      "update posts set starts_at=now()-interval '2 days', expires_at=null where id=$1",
      [recentPlan],
    );
  });
  await db.query(
    "insert into post_photos(post_id,photo_url,sort_order) values($1,$2,0),($3,$4,0)",
    [
      oldPlan,
      photoUrl("old-full.jpg"),
      recentPlan,
      photoUrl("recent-full.jpg"),
    ],
  );
  await db.query(
    "insert into notifications(user_id,kind,title,body,created_at) values($1,'message','Old','Old notice',now()-interval '91 days'),($1,'message','New','New notice',now()-interval '1 day')",
    [b],
  );

  const result = (await db.query("select public.daily_cleanup() r")).rows[0].r;
  assert.equal(result.planPhotos, 1);

  const photos = (
    await db.query("select post_id from post_photos where post_id in ($1,$2)", [
      oldPlan,
      recentPlan,
    ])
  ).rows.map((r: any) => r.post_id);
  assert.deepEqual(photos, [recentPlan]);
  // The stored files are queued for the storage worker (full size + thumbnail).
  const queued = (
    await db.query(
      "select path from media_cleanup_jobs where path like $1 order by path",
      [host + "/posts/old-%"],
    )
  ).rows.map((r: any) => r.path);
  assert.deepEqual(queued, [
    host + "/posts/old-full.jpg",
    host + "/posts/old-thumb.jpg",
  ]);
  const notices = (
    await db.query(
      "select title from notifications where user_id=$1 and title in ('Old','New')",
      [b],
    )
  ).rows.map((r: any) => r.title);
  assert.deepEqual(notices, ["New"]);
  assert.equal(
    (
      await db.query(
        "select count(*)::int n from cron.job_run_details where start_time<now()-interval '7 days'",
      )
    ).rows[0].n,
    0,
  );
  // Users can't run it.
  await assert.rejects(
    asUser(b, (tx) => tx.query("select public.daily_cleanup()")),
    /permission denied/,
  );
});

test("daily cleanup queues stored photos nothing uses any more, but keeps used ones, their thumbnails and fresh uploads", async () => {
  const dir = host + "/unused-test/";
  const pid = await post();
  await db.query(
    "insert into post_photos(post_id,photo_url,sort_order) values($1,$2,0)",
    [
      pid,
      "https://photos.test/storage/v1/object/public/photos/" +
        dir +
        "used-full.jpg",
    ],
  );
  await db.query(
    `insert into storage.objects(bucket_id,name,created_at) values
      ('photos',$1,now()-interval '3 days'),
      ('photos',$2,now()-interval '3 days'),
      ('photos',$3,now()-interval '3 days'),
      ('photos',$4,now()-interval '1 hour'),
      ('avatars',$5,now()-interval '3 days')`,
    [
      dir + "orphan.png",
      dir + "used-full.jpg",
      dir + "used-thumb.jpg",
      dir + "uploading.jpg",
      host + "/avatar-old.jpg",
    ],
  );
  await db.query("select public.daily_cleanup()");
  const queued = (
    await db.query(
      "select bucket,path from media_cleanup_jobs where path like $1 or path like $2 order by path",
      [dir + "%", host + "/avatar%"],
    )
  ).rows.map((r: any) => r.bucket + ":" + r.path);
  assert.deepEqual(queued, ["photos:" + dir + "orphan.png"]);
});

test("row-security rules read the signed-in user once per query, not once per row", async () => {
  const perRow = (
    await db.query(`
      select tablename||'.'||policyname p from pg_policies
      where schemaname='public'
        and regexp_replace(coalesce(qual,'')||' '||coalesce(with_check,''), '\\(\\s*select\\s+auth\\.uid\\(\\)(\\s+as\\s+uid)?\\s*\\)', '', 'gi') ~ 'auth\\.uid\\(\\)'
      order by 1`)
  ).rows.map((r: any) => r.p);
  assert.deepEqual(perRow, []);
});

test("every foreign key used for lookups and account removal has an index", async () => {
  const missing = (
    await db.query(`
      select c.conrelid::regclass||'.'||a.attname col
      from pg_constraint c
      join pg_attribute a on a.attrelid=c.conrelid and a.attnum=c.conkey[1]
      where c.contype='f' and c.connamespace='public'::regnamespace and array_length(c.conkey,1)=1
        and not exists(select 1 from pg_index i where i.indrelid=c.conrelid and i.indkey[0]=c.conkey[1])
      order by 1`)
  ).rows.map((r: any) => r.col);
  assert.deepEqual(missing, []);
});

// Plan reminders: times are fixed in India time so the tests never depend on
// when they run. `istAt(days, "HH:MM")` is that clock time N days from today.
const istAt = async (days: number, hhmm: string) =>
  (
    await db.query(
      "select ((timezone('Asia/Kolkata',now())::date + $1::int + $2::time) at time zone 'Asia/Kolkata') t",
      [days, hhmm],
    )
  ).rows[0].t as Date;

async function planOn(
  author: string,
  startsAt: Date,
  title = "Evening football",
) {
  const id = (
    await db.query(
      "insert into posts(author_id,title,description,starts_at,vacancies,venue_id) values($1,$2,'Friendly game',now()+interval '1 day',5,'10000000-0000-0000-0000-000000000032') returning id",
      [author, title],
    )
  ).rows[0].id;
  // Start times further than the guards allow are set directly for the test.
  await db.transaction(async (tx: any) => {
    await tx.exec("set local session_replication_role = replica");
    await tx.query(
      "update posts set starts_at=$2, expires_at=null where id=$1",
      [id, startsAt],
    );
  });
  return id;
}

test("plan reminders go out at 8 am India time, or 2 hours before an earlier plan, once each", async () => {
  const hostId = await corePersonal(),
    member = await corePersonal(),
    pending = await corePersonal();
  const evening = await planOn(
    hostId,
    await istAt(2, "18:00"),
    "Evening football",
  );
  const early = await planOn(hostId, await istAt(2, "07:00"), "Sunrise run");
  for (const pid of [evening, early]) {
    const r = await request(member, pid);
    await asUser(hostId, (tx) =>
      tx.query("select approve_join_request($1)", [r]),
    );
  }
  await request(pending, evening); // not approved: no reminder
  const reminders = async () =>
    (
      await db.query(
        "select user_id, ref_id, title, body from notifications where kind='plan_reminder' and ref_id in ($1,$2) order by ref_id, user_id",
        [evening, early],
      )
    ).rows;
  // Other tests' plans can fall on the same day, so count only this test's.
  let seen = 0;
  const run = async (at: Date) => {
    await db.query("select public.send_plan_reminders($1)", [at]);
    const now = (await reminders()).length;
    const added = now - seen;
    seen = now;
    return added;
  };

  assert.equal(await run(await istAt(2, "04:59")), 0);
  // 5:00 am: the 7 am plan is due (2 hours before); the 6 pm one isn't yet.
  assert.equal(await run(await istAt(2, "05:00")), 2);
  assert.equal(await run(await istAt(2, "07:59")), 0);
  // 8:00 am: the evening plan is due; nobody gets a second reminder.
  assert.equal(await run(await istAt(2, "08:00")), 2);
  assert.equal(await run(await istAt(2, "12:00")), 0);
  const sent = await reminders();
  assert.equal(sent.length, 4);
  const toMember = sent.find(
    (n: any) => n.user_id === member && n.ref_id === evening,
  );
  assert.equal(toMember.title, "Today: Evening football");
  assert.match(toMember.body, /^6:00 pm at .+\. Still going\?$/);
  const toHost = sent.find(
    (n: any) => n.user_id === hostId && n.ref_id === evening,
  );
  assert.equal(toHost.title, "You're hosting today: Evening football");
  assert.match(toHost.body, /0 of 1 confirmed so far\.$/);
  assert.ok(!sent.some((n: any) => n.user_id === pending));
});

test("cancelled plans and plans on other days get no reminder", async () => {
  const hostId = await corePersonal();
  const tomorrow = await planOn(hostId, await istAt(3, "18:00"));
  const cancelled = await planOn(hostId, await istAt(2, "18:00"));
  await db.query("update posts set status='cancelled' where id=$1", [
    cancelled,
  ]);
  await db.query("select public.send_plan_reminders($1)", [
    await istAt(2, "09:00"),
  ]);
  const n = (
    await db.query(
      "select count(*)::int n from notifications where kind='plan_reminder' and ref_id in ($1,$2)",
      [tomorrow, cancelled],
    )
  ).rows[0].n;
  assert.equal(n, 0);
});

test("members answer Going / Not going; the host sees the count; outsiders can't answer", async () => {
  const hostId = await corePersonal(),
    a = await corePersonal(),
    bb = await corePersonal(),
    stranger = await corePersonal();
  const pid = await planOn(hostId, await istAt(2, "18:00"));
  for (const who of [a, bb]) {
    const r = await request(who, pid);
    await asUser(hostId, (tx) =>
      tx.query("select approve_join_request($1)", [r]),
    );
  }
  await asUser(a, (tx) =>
    tx.query("select set_plan_attendance($1,true)", [pid]),
  );
  await asUser(bb, (tx) =>
    tx.query("select set_plan_attendance($1,false)", [pid]),
  );
  // Changing your mind updates the same answer.
  await asUser(bb, (tx) =>
    tx.query("select set_plan_attendance($1,true)", [pid]),
  );
  await assert.rejects(
    asUser(stranger, (tx) =>
      tx.query("select set_plan_attendance($1,true)", [pid]),
    ),
    /Only people in this plan/,
  );
  await assert.rejects(
    asUser(hostId, (tx) =>
      tx.query("select set_plan_attendance($1,true)", [pid]),
    ),
    /Only people in this plan/,
  );
  const summary = (
    await asUser(hostId, (tx) =>
      tx.query("select plan_attendance_summary($1) s", [pid]),
    )
  ).rows[0].s;
  assert.deepEqual(summary, { going: 2, notGoing: 0, members: 2 });
  await assert.rejects(
    asUser(a, (tx) => tx.query("select plan_attendance_summary($1)", [pid])),
    /Only the host/,
  );
  // Nobody writes answers directly.
  await assert.rejects(
    asUser(a, (tx) =>
      tx.query(
        "insert into plan_attendance(post_id,user_id,status) values($1,$2,'going')",
        [pid, stranger],
      ),
    ),
    /permission denied/,
  );
});

test("today's plans list shows the person's upcoming plans for the day with their answer", async () => {
  const hostId = await corePersonal(),
    member = await corePersonal();
  const morning = await planOn(hostId, await istAt(2, "07:00"), "Sunrise run");
  const evening = await planOn(
    hostId,
    await istAt(2, "18:00"),
    "Evening football",
  );
  const otherDay = await planOn(hostId, await istAt(3, "18:00"), "Next day");
  for (const pid of [morning, evening, otherDay]) {
    const r = await request(member, pid);
    await asUser(hostId, (tx) =>
      tx.query("select approve_join_request($1)", [r]),
    );
  }
  await asUser(member, (tx) =>
    tx.query("select set_plan_attendance($1,true)", [evening]),
  );
  const list = async (who: string, at: Date) =>
    (await asUser(who, (tx) => tx.query("select plans_for_day($1) l", [at])))
      .rows[0].l;
  // At 9 am the 7 am plan has started, so only the evening plan remains.
  const mine = await list(member, await istAt(2, "09:00"));
  assert.deepEqual(
    mine.map((p: any) => [p.title, p.host, p.myStatus]),
    [["Evening football", false, "going"]],
  );
  const hosting = await list(hostId, await istAt(2, "06:00"));
  assert.deepEqual(
    hosting.map((p: any) => [p.title, p.host, p.going, p.members]),
    [
      ["Sunrise run", true, 0, 1],
      ["Evening football", true, 1, 1],
    ],
  );
});

test("offers: different offers can run at the same time; only a duplicate title on the same court is blocked", async () => {
  const business = await auditBusiness();
  const offer = (
    title: string,
    startH: number,
    endH: number,
    resource = "Main",
  ) =>
    db
      .query(
        `insert into offers(business_id,title,description,starts_at,ends_at,slot_capacity,slot_minutes,resource_key,status)
         values($1,$2,'A friendly test session',date_trunc('hour',now())+make_interval(hours=>$3::int),
           date_trunc('hour',now())+make_interval(hours=>$4::int),2,60,$5,'live') returning id`,
        [business, title, startH, endH, resource],
      )
      .then((r) => r.rows[0].id as string);
  const yoga = await offer("Morning yoga", 3, 6);
  // Same time, same default court name, different offer: fine.
  const gym = await offer("Gym session", 3, 6);
  await assert.rejects(
    offer("  morning YOGA ", 4, 7),
    /already have a live offer called "Morning yoga" at these times/,
  );
  // Same title at a time that doesn't overlap: fine.
  await offer("Morning yoga", 30, 33);
  // Same title on a different court: fine.
  await offer("Morning yoga", 3, 6, "Court 2");
  // A draft can be saved; publishing it is what's blocked.
  const draft = (
    await db.query(
      `insert into offers(business_id,title,description,starts_at,ends_at,slot_capacity,slot_minutes,resource_key,status)
       values($1,'Morning yoga','A friendly test session',date_trunc('hour',now())+interval '4 hours',
         date_trunc('hour',now())+interval '5 hours',2,60,'Main','draft') returning id`,
      [business],
    )
  ).rows[0].id;
  await assert.rejects(
    db.query("update offers set status='live' where id=$1", [draft]),
    /already have a live offer called/,
  );

  // Bookings on two offers that only share the default court name don't block each other.
  const slotAt = async (o: string) =>
    (
      await db.query(
        "select id from offer_slots where offer_id=$1 order by starts_at limit 1",
        [o],
      )
    ).rows[0].id;
  const a = await corePersonal(),
    b = await corePersonal();
  const book = (who: string, slot: string) =>
    asUser(who, (tx) => tx.query("select book_offer_slot($1,1) r", [slot]));
  await book(a, await slotAt(yoga));
  await book(b, await slotAt(gym));

  // Offers that name the same court still share it.
  const c1 = await offer("Badminton singles", 50, 52, "Court 1");
  const c2 = await offer("Badminton doubles", 50, 52, "court 1 ");
  await book(a, await slotAt(c1));
  await assert.rejects(book(b, await slotAt(c2)), /resource already booked/);
});

test("storage caps: profile photos 2 MB, plan and venue photos 5 MB", async () => {
  const limits = Object.fromEntries(
    (
      await db.query(
        "select id, file_size_limit from storage.buckets where id in ('avatars','photos')",
      )
    ).rows.map((r: any) => [r.id, Number(r.file_size_limit)]),
  );
  assert.deepEqual(limits, {
    avatars: 2 * 1024 * 1024,
    photos: 5 * 1024 * 1024,
  });
});

test("booking reminders: confirmed bookings get one push on the day, at 8 am or 2 hours before", async () => {
  const business = await auditBusiness();
  const [anu, ben, cara] = [
    await corePersonal(),
    await corePersonal(),
    await corePersonal(),
  ];
  const offer = (
    await db.query(
      `insert into offers(business_id,title,description,starts_at,ends_at,slot_capacity,slot_minutes,resource_key,status)
       values($1,'Evening turf','A friendly evening turf session',$2,$3,6,60,gen_random_uuid()::text,'live') returning id`,
      [business, await istAt(2, "09:00"), await istAt(2, "20:00")],
    )
  ).rows[0].id;
  const slotAt = async (hhmm: string) =>
    (
      await db.query(
        "select id from offer_slots where offer_id=$1 and starts_at=$2",
        [offer, await istAt(2, hhmm)],
      )
    ).rows[0].id;
  const book = async (who: string, slot: string, party: number) =>
    (
      await asUser(who, (tx) =>
        tx.query("select book_offer_slot($1,$2) r", [slot, party]),
      )
    ).rows[0].r.booking_id as string;
  const confirm = (id: string) =>
    asUser(business, (tx) =>
      tx.query("select change_booking_status($1,'confirmed')", [id]),
    );
  // Anu: confirmed, 6 pm, 2 people. Ben: confirmed, 9 am (earlier than 8 + 2 h).
  await confirm(await book(anu, await slotAt("18:00"), 2));
  await confirm(await book(ben, await slotAt("09:00"), 1));
  // Cara: still waiting for the business, so no reminder.
  await book(cara, await slotAt("12:00"), 1);

  const mine = async () =>
    (
      await db.query(
        "select user_id, title, body from notifications where kind='booking_reminder' and ref_id=$1 order by user_id",
        [offer],
      )
    ).rows;
  const run = (day: number, hhmm: string) =>
    istAt(day, hhmm).then((t) =>
      db.query("select public.send_booking_reminders($1)", [t]),
    );

  await run(1, "23:00");
  await run(2, "06:59");
  assert.deepEqual(await mine(), []);
  await run(2, "07:00");
  assert.deepEqual(
    (await mine()).map((r: any) => r.user_id),
    [ben],
  );
  await run(2, "08:00");
  await run(2, "08:10");
  const rows = await mine();
  assert.deepEqual(rows.map((r: any) => r.user_id).sort(), [anu, ben].sort());
  const anuRow = rows.find((r: any) => r.user_id === anu);
  assert.equal(anuRow.title, "Today: Evening turf");
  assert.match(anuRow.body, /^6:00 pm at Audit Salon · 2 people\./);
  assert.match(anuRow.body, /Can't make it\? Cancel it in the app/);

  // Only the scheduler (service_role) can send them.
  await assert.rejects(
    asUser(anu, (tx) => tx.query("select public.send_booking_reminders()")),
  );
  assert.equal(
    (
      await db.query(
        "select public.notification_category('booking_reminder') c",
      )
    ).rows[0].c,
    "bookings",
  );
});

test("plan details accept a co-ride with a bike or car choice", async () => {
  const ok = async (v: object) =>
    (
      await db.query("select valid_plan_details($1::jsonb) v", [
        JSON.stringify(v),
      ])
    ).rows[0].v as boolean;
  assert.equal(await ok({ activity: "ride", rideMode: "bike" }), true);
  assert.equal(await ok({ activity: "ride", rideMode: "car" }), true);
  assert.equal(await ok({ activity: "ride" }), true);
  assert.equal(await ok({ activity: "ride", rideMode: "boat" }), false);
  assert.equal(await ok({ activity: "football", rideMode: "car" }), false);
  assert.equal(await ok({ activity: "rocket" }), false);
});

test("push worker: claims due notifications and skips ones too old to be useful", async () => {
  const u = await corePersonal();
  await db.query("update push_jobs set sent_at=now() where sent_at is null");
  const notify = async (age: string) => {
    const n = (
      await db.query(
        `insert into notifications(user_id,kind,title,body,created_at)
         values($1,'booking','Booking update','Open Nearry',now()-$2::interval) returning id`,
        [u, age],
      )
    ).rows[0].id;
    await db.query(
      "update push_jobs set next_attempt_at=now()-$2::interval where notification_id=$1",
      [n, age],
    );
    return n;
  };
  const fresh = await notify("1 minute");
  const stale = await notify("2 days");
  const claimed = (await db.query("select claim_push_jobs() j")).rows[0].j as {
    notification_id: string;
  }[];
  assert.deepEqual(
    claimed.map((j) => j.notification_id),
    [fresh],
  );
  const job = async (n: string) =>
    (
      await db.query(
        "select attempts, sent_at, last_error from push_jobs where notification_id=$1",
        [n],
      )
    ).rows[0];
  assert.equal((await job(fresh)).attempts, 1);
  assert.ok((await job(stale)).sent_at);
  assert.equal((await job(stale)).last_error, "too old to push");
  // Nothing due: the dispatcher doesn't call the push worker at all.
  await db.query("update push_jobs set sent_at=now() where sent_at is null");
  assert.equal((await db.query("select push_work_due() d")).rows[0].d, false);
  await notify("1 minute");
  assert.equal((await db.query("select push_work_due() d")).rows[0].d, true);
  await db.query("update push_jobs set sent_at=now() where sent_at is null");
});

async function soonPlan(gender: string | null = null) {
  return (
    await db.query(
      `insert into posts(author_id,title,description,starts_at,vacancies,venue_id,gender_preference)
       values($1,'Coffee at the food court','Anyone up for a quick coffee?',now()+interval '40 minutes',2,'10000000-0000-0000-0000-000000000032',$2) returning id`,
      [host, gender],
    )
  ).rows[0].id;
}
const startSharing = (pid: string, who = host) =>
  asUser(
    who,
    async (tx) =>
      (await tx.query("select start_plan_beacon($1) r", [pid])).rows[0].r,
  );
const lookAround = (codes: string[], who = b) =>
  asUser(
    who,
    async (tx) =>
      (await tx.query("select resolve_plan_beacons($1::text[]) r", [codes]))
        .rows[0].r as string[],
  );

test("plans around you: the host shares a plan starting soon and gets codes that change every 10 minutes", async () => {
  const pid = await soonPlan();
  const r = await startSharing(pid);
  const codes = r.codes as {
    code: string;
    from_ms: number;
    until_ms: number;
  }[];
  // Starts in 40 min, so sharing runs until 30 min after the start: 70 min → 7 codes.
  assert.equal(codes.length, 7);
  for (const c of codes) assert.match(c.code, /^[0-9a-f]{16}$/);
  assert.equal(new Set(codes.map((c) => c.code)).size, 7);
  for (let i = 1; i < codes.length; i++)
    assert.equal(codes[i].from_ms, codes[i - 1].until_ms);
  assert.equal(codes.at(-1)!.until_ms, Number(r.ends_ms));
  const startsMs = Number(
    (
      await db.query(
        "select extract(epoch from starts_at)*1000 ms from posts where id=$1",
        [pid],
      )
    ).rows[0].ms,
  );
  assert.ok(Math.abs(Number(r.ends_ms) - (startsMs + 30 * 60_000)) < 2000);
  // Sharing again replaces the old codes.
  const again = await startSharing(pid);
  assert.deepEqual(await lookAround([codes[0].code]), []);
  assert.deepEqual(await lookAround([again.codes[0].code]), [pid]);
});

test("plans around you: only the host can share, only open plans starting within 2 hours", async () => {
  const pid = await soonPlan();
  await assert.rejects(startSharing(pid, b), /Only the host/);
  const later = await post(); // starts in 4 hours
  await assert.rejects(startSharing(later), /starting within 2 hours/);
  await db.query("update posts set status='cancelled' where id=$1", [pid]);
  await assert.rejects(startSharing(pid), /open plans/);
  await assert.rejects(
    asUser(null, (tx) => tx.query("select start_plan_beacon($1)", [later])),
    /permission denied|not authenticated/,
  );
});

test("plans around you: people nearby find the plan from its current code; nothing else leaks", async () => {
  const pid = await soonPlan();
  const r = await startSharing(pid);
  const [now, next] = r.codes;
  assert.deepEqual(
    await lookAround([now.code, "0123456789abcdef", "not a code"]),
    [pid],
  );
  // A code for a later 10-minute window doesn't work yet; the host's own plan isn't shown to them.
  assert.deepEqual(await lookAround([next.code]), []);
  assert.deepEqual(await lookAround([now.code], host), []);
  // Too many codes at once is refused.
  await assert.rejects(lookAround(Array(65).fill(now.code)), /Too many/);
  // Nobody can read the code tables directly.
  await assert.rejects(
    asUser(b, (tx) => tx.query("select * from plan_beacon_codes")),
    /permission denied/,
  );
  await assert.rejects(
    asUser(b, (tx) => tx.query("select * from plan_beacons")),
    /permission denied/,
  );
});

test("plans around you: blocked people, the wrong gender and stopped sharing get nothing", async () => {
  const pid = await soonPlan();
  const { codes } = await startSharing(pid);
  await db.query(
    "insert into user_blocks(blocker_id,blocked_id) values($1,$2)",
    [host, c],
  );
  try {
    assert.deepEqual(await lookAround([codes[0].code], c), []);
  } finally {
    await db.query(
      "delete from user_blocks where blocker_id=$1 and blocked_id=$2",
      [host, c],
    );
  }
  const womenOnly = await soonPlan("female");
  const w = await startSharing(womenOnly);
  assert.deepEqual(await lookAround([w.codes[0].code]), []); // b is male
  assert.equal(
    (
      await asUser(host, (tx) =>
        tx.query("select plan_beacon_status($1) s", [pid]),
      )
    ).rows[0].s.sharing,
    true,
  );
  await asUser(host, (tx) => tx.query("select stop_plan_beacon($1)", [pid]));
  assert.deepEqual(await lookAround([codes[0].code]), []);
  assert.equal(
    (
      await asUser(host, (tx) =>
        tx.query("select plan_beacon_status($1) s", [pid]),
      )
    ).rows[0].s.sharing,
    false,
  );
  await assert.rejects(
    asUser(b, (tx) => tx.query("select stop_plan_beacon($1)", [pid])),
    /Only the host/,
  );
});

test(
  "discovery: with nothing nearby, plans anywhere come back nearest first",
  { skip: !process.env.TEST_DATABASE_URL },
  async () => {
    const owner = await corePersonal(),
      viewer = await corePersonal();
    try {
      // Kochi is the viewer's area; plans are 30 km, 120 km and 300 km away.
      await db.query(
        `insert into posts(author_id,title,description,starts_at,vacancies,venue_name,location_lat,location_lng,location_source)
         select $1,'Far plan '||km,'Somewhere else in Kerala',now()+interval '1 day',3,'Somewhere',9.9312+km/111.0,76.2673,'manual'
         from unnest(array[300,30,120]) km`,
        [owner],
      );
      const page = (
        f: Record<string, unknown>,
        cursor: unknown = null,
        limit = 30,
      ) =>
        asUser(viewer, (tx) =>
          tx.query("select discover_posts($1,$2,$3) page", [
            { latitude: 9.9312, longitude: 76.2673, authorId: owner, ...f },
            cursor,
            limit,
          ]),
        ).then((r) => r.rows[0].page);
      const titles = (p: any) => p.items.map((x: any) => x.title);
      // Within 50 km only the 30 km plan shows.
      assert.deepEqual(
        titles(await page({ radiusM: 50000, sort: "nearest" })),
        ["Far plan 30"],
      );
      // Anywhere: every plan, nearest first, with its distance; pages continue in order.
      const all = await page({ anyDistance: true, sort: "nearest" });
      assert.deepEqual(titles(all), [
        "Far plan 30",
        "Far plan 120",
        "Far plan 300",
      ]);
      assert.ok(all.items.every((x: any) => x.distance_km > 25));
      const first = await page({ anyDistance: true, sort: "nearest" }, null, 2);
      const rest = await page(
        { anyDistance: true, sort: "nearest" },
        first.cursor,
        2,
      );
      assert.deepEqual([...titles(first), ...titles(rest)], titles(all));
      // A search area is required to sort by distance.
      await assert.rejects(
        asUser(viewer, (tx) =>
          tx.query("select discover_posts($1,null,30)", [
            { anyDistance: true, sort: "nearest" },
          ]),
        ),
        /valid search area/,
      );
    } finally {
      await db.query("delete from posts where author_id=$1", [owner]);
    }
  },
);

test("security: signed-out callers cannot write tables, and nobody can truncate them", async () => {
  for (const table of ["posts", "messages", "notifications", "post_photos"]) {
    const grants = (
      await db.query(
        `select has_table_privilege('anon','public.'||$1,'insert') anon_insert,
                has_table_privilege('anon','public.'||$1,'update') anon_update,
                has_table_privilege('anon','public.'||$1,'delete') anon_delete,
                has_table_privilege('authenticated','public.'||$1,'truncate') user_truncate,
                has_table_privilege('anon','public.'||$1,'select') anon_select`,
        [table],
      )
    ).rows[0];
    assert.deepEqual(
      grants,
      {
        anon_insert: false,
        anon_update: false,
        anon_delete: false,
        user_truncate: false,
        anon_select: true,
      },
      table,
    );
  }
  await assert.rejects(
    asUser(
      null,
      (tx) =>
        tx.query(
          "insert into posts(author_id,title,description,starts_at,vacancies) values($1,'x','y',now()+interval '1 day',2)",
          [host],
        ),
      "anon",
    ),
    /permission denied/,
  );
});

test("security: trigger functions run as triggers but cannot be called through the API", async () => {
  const callable = (
    await db.query(
      `select count(*)::int n from pg_proc p join pg_namespace s on s.oid=p.pronamespace
       where s.nspname='public' and p.prorettype='trigger'::regtype
         and (has_function_privilege('anon',p.oid,'execute') or has_function_privilege('authenticated',p.oid,'execute'))
         and not exists(select 1 from pg_depend d where d.objid=p.oid and d.deptype='e')`,
    )
  ).rows[0].n;
  assert.equal(callable, 0);
  // Triggers still fire for signed-in users: a new post still gets its card.
  const pid = await post();
  assert.ok(pid);
});

test("security: the API refuses writes to PostGIS reference tables", async () => {
  const check = (method: string, path: string) =>
    asUser(
      null,
      async (tx) => {
        await tx.query("select set_config('request.method',$1,true)", [method]);
        await tx.query("select set_config('request.path',$1,true)", [path]);
        await tx.query("select public.guard_api_request()");
        return "allowed";
      },
      "anon",
    );
  for (const path of [
    "/spatial_ref_sys",
    "/geometry_columns",
    "/geography_columns",
  ]) {
    for (const method of ["POST", "PATCH", "DELETE", "PUT"])
      await assert.rejects(
        check(method, path),
        /read-only/,
        `${method} ${path}`,
      );
    assert.equal(await check("GET", path), "allowed");
  }
  assert.equal(await check("POST", "/posts"), "allowed");
  assert.equal(await check("POST", "/rpc/discover_posts"), "allowed");
  // Missing request settings (direct SQL, cron, tests) never block anything.
  await db.query("select public.guard_api_request()");
});

test("content filter: offensive words are refused everywhere, ordinary words still save", async () => {
  const refused = /Please remove offensive words\./;
  await assert.rejects(
    db.query(
      `insert into posts(author_id,title,description,starts_at,expires_at,vacancies,venue_id) values($1,'Bh0sdike game','Friendly game',now()+interval '4 hours',now()+interval '3 hours',2,'10000000-0000-0000-0000-000000000032')`,
      [host],
    ),
    refused,
  );
  const ok = (
    await db.query(
      `insert into posts(author_id,title,description,starts_at,expires_at,vacancies,venue_id) values($1,'Scunthorpe class meetup','Passing notes at Essex Park',now()+interval '4 hours',now()+interval '3 hours',2,'10000000-0000-0000-0000-000000000032') returning id`,
      [host],
    )
  ).rows[0].id;
  assert.ok(ok);
  await assert.rejects(
    db.query("update profiles set bio='you N1GGER' where id=$1", [b]),
    refused,
  );
  await assert.rejects(
    db.query(
      `insert into offers(business_id,title,description,starts_at,ends_at,status)values($1,'Madarchod deal','A regular offer description',now()+interval '2 hours',now()+interval '4 hours','draft')`,
      [biz],
    ),
    refused,
  );
  const p = await post();
  const r = await request(b, p);
  await asUser(host, (tx) => tx.query("select approve_join_request($1)", [r]));
  const conversation = (
    await asUser(b, (tx) =>
      tx.query("select get_or_create_conversation($1,$2,null) id", [host, p]),
    )
  ).rows[0].id;
  await assert.rejects(
    asUser(b, (tx) =>
      tx.query(
        "insert into messages(conversation_id,sender_id,body) values($1,$2,'Hey THAYOLI')",
        [conversation, b],
      ),
    ),
    refused,
  );
  // A title saved before a word was added still lets other changes through.
  const older = await post();
  await db.query("update posts set title='Zorblax night' where id=$1", [older]);
  await db.query("insert into blocked_terms(term) values('zorblax')");
  await db.query("update posts set vacancies=3 where id=$1", [older]);
  await assert.rejects(
    db.query("update posts set title='Zorblax again' where id=$1", [older]),
    refused,
  );
  await db.query("delete from blocked_terms where term='zorblax'");
  // Signed-in people cannot read or change the list itself.
  await assert.rejects(
    asUser(b, (tx) => tx.query("insert into blocked_terms(term) values('x')")),
  );
});

async function ticketListing(owner = host, quantity = 3, price = 0) {
  return asUser(
    owner,
    async (tx) =>
      (
        await tx.query("select create_ticket_listing($1::jsonb) id", [
          JSON.stringify({
            kind: "movie",
            title: "Night show",
            venue_name: "PVR Lulu",
            lat: 10.027,
            lng: 76.308,
            starts_at: new Date(Date.now() + 6 * 3600_000).toISOString(),
            quantity,
            price_cents: price,
            at_or_below_cost: price > 0,
            note: "Row H",
          }),
        ])
      ).rows[0].id,
  );
}
const askTickets = (who: string, listing: string, count: number) =>
  asUser(
    who,
    async (tx) =>
      (
        await tx.query("select request_tickets($1,$2,'Can collect') id", [
          listing,
          count,
        ])
      ).rows[0].id,
  );
const decideTickets = (who: string, request: string, approve: boolean) =>
  asUser(who, (tx) =>
    tx.query("select decide_ticket_request($1,$2)", [request, approve]),
  );

test("spare tickets: post, request, approve until gone, chat, withdraw", async () => {
  const listing = await ticketListing(host, 3, 18000);
  const nearby = await asUser(
    b,
    async (tx) =>
      (await tx.query("select list_nearby_tickets(10.03,76.31) j")).rows[0].j,
  );
  const shown = nearby.find((t: any) => t.id === listing);
  assert.equal(shown.remaining, 3);
  assert.equal(shown.price_cents, 18000);
  assert.ok(shown.distance_km < 1);
  const far = await asUser(
    b,
    async (tx) =>
      (await tx.query("select list_nearby_tickets(12.97,77.59) j")).rows[0].j,
  );
  assert.ok(!far.some((t: any) => t.id === listing));

  const fromB = await askTickets(b, listing, 2);
  const fromC = await askTickets(c, listing, 2);
  const ownerNote = await db.query(
    "select title,body from notifications where user_id=$1 and kind='ticket_request' and ref_id=$2 order by created_at",
    [host, listing],
  );
  assert.equal(ownerNote.rows.length, 2);
  assert.match(ownerNote.rows[0].body, /wants 2 tickets for "Night show"/);
  await assert.rejects(askTickets(b, listing, 1), /already asked/);

  // Only the owner decides; chat waits for approval.
  await assert.rejects(decideTickets(b, fromC, true), /Request not found/);
  await assert.rejects(
    asUser(b, (tx) => tx.query("select open_ticket_chat($1)", [fromB])),
    /chat not allowed/,
  );
  await decideTickets(host, fromB, true);
  await assert.rejects(decideTickets(host, fromC, true), /Only 1 ticket left/);
  const approved = await db.query(
    "select body from notifications where user_id=$1 and kind='ticket_approved'",
    [b],
  );
  assert.match(approved.rows[0].body, /Pay only after you receive the ticket/);

  const chat = await asUser(
    b,
    async (tx) =>
      (await tx.query("select open_ticket_chat($1) id", [fromB])).rows[0].id,
  );
  const again = await asUser(
    host,
    async (tx) =>
      (await tx.query("select open_ticket_chat($1) id", [fromB])).rows[0].id,
  );
  assert.equal(chat, again);
  await asUser(b, (tx) =>
    tx.query(
      "insert into messages(conversation_id,sender_id,body) values($1,$2,'Sending UPI now')",
      [chat, b],
    ),
  );
  const safety = await asUser(
    host,
    async (tx) =>
      (await tx.query("select conversation_safety($1) s", [chat])).rows[0].s,
  );
  assert.equal(safety.kind, "ticket");
  assert.equal(safety.contextTitle, "Night show");
  const list = await asUser(
    host,
    async (tx) =>
      (await tx.query("select list_my_conversations() l")).rows[0].l,
  );
  assert.equal(list.find((x: any) => x.id === chat).ticket_id, listing);

  // A third asker takes the last ticket; the listing is then gone and the
  // waiting request is declined with a notice.
  const fromOut = await askTickets(outsider, listing, 1);
  await decideTickets(host, fromOut, true);
  const state = (
    await db.query(
      "select l.status,l.remaining,r.status as c_status from ticket_listings l join ticket_requests r on r.listing_id=l.id and r.id=$2 where l.id=$1",
      [listing, fromC],
    )
  ).rows[0];
  assert.deepEqual(
    [state.status, state.remaining, state.c_status],
    ["given", 0, "declined"],
  );
  const gone = await db.query(
    "select title from notifications where user_id=$1 and kind='ticket_declined' and ref_id=$2",
    [c, listing],
  );
  assert.equal(gone.rows[0].title, "Tickets are gone");
  const hidden = await asUser(
    c,
    async (tx) =>
      (await tx.query("select list_nearby_tickets(10.03,76.31) j")).rows[0].j,
  );
  assert.ok(!hidden.some((t: any) => t.id === listing));
  // c asked, so c can still open the details and see the outcome.
  const seen = await asUser(
    c,
    async (tx) =>
      (await tx.query("select get_ticket_listing($1) j", [listing])).rows[0].j,
  );
  assert.equal(seen.my_request.status, "declined");
  const ownerView = await asUser(
    host,
    async (tx) =>
      (await tx.query("select get_ticket_listing($1) j", [listing])).rows[0].j,
  );
  assert.equal(ownerView.requests.length, 3);

  // Withdrawing declines whoever is still waiting.
  const second = await ticketListing(host, 2);
  const waiting = await askTickets(b, second, 1);
  await asUser(host, (tx) =>
    tx.query("select withdraw_ticket_listing($1)", [second]),
  );
  assert.equal(
    (
      await db.query("select status from ticket_requests where id=$1", [
        waiting,
      ])
    ).rows[0].status,
    "declined",
  );
  const activity = await asUser(
    host,
    async (tx) =>
      (await tx.query("select list_my_ticket_activity() a")).rows[0].a,
  );
  assert.ok(
    activity.listings.some(
      (t: any) => t.id === second && t.status === "withdrawn",
    ),
  );

  // A reported ticket post can be removed by moderators.
  const report = await asUser(
    c,
    async (tx) =>
      (
        await tx.query(
          "select submit_content_report('ticket',$1,'scam','Asked for money first') id",
          [listing],
        )
      ).rows[0].id,
  );
  await db.query("select review_content_report($1,'remove','Scam')", [report]);
  assert.equal(
    (
      await db.query(
        "select count(*)::int n from ticket_listings where id=$1",
        [listing],
      )
    ).rows[0].n,
    0,
  );
});

test("spare tickets: blocked, own, started and over-asking requests are refused", async () => {
  const listing = await ticketListing(host, 2);
  await assert.rejects(askTickets(host, listing, 1), /your own tickets/);
  await assert.rejects(askTickets(b, listing, 3), /Only 2 tickets left/);
  await asUser(c, (tx) => tx.query("select set_user_block($1,true)", [host]));
  await assert.rejects(askTickets(c, listing, 1), /no longer available/);
  const blockedView = await asUser(
    c,
    async (tx) =>
      (await tx.query("select list_nearby_tickets(10.03,76.31) j")).rows[0].j,
  );
  assert.ok(!blockedView.some((t: any) => t.id === listing));
  await asUser(c, (tx) => tx.query("select set_user_block($1,false)", [host]));
  await db.query(
    "update ticket_listings set starts_at=now()-interval '1 minute' where id=$1",
    [listing],
  );
  await assert.rejects(askTickets(b, listing, 1), /no longer available/);
  // Paid tickets need the "not more than I paid" tick; businesses can't post.
  await assert.rejects(
    asUser(host, (tx) =>
      tx.query("select create_ticket_listing($1::jsonb)", [
        JSON.stringify({
          kind: "event",
          title: "Concert",
          venue_name: "Stadium",
          lat: 10,
          lng: 76,
          starts_at: new Date(Date.now() + 86400_000).toISOString(),
          quantity: 1,
          price_cents: 50000,
        }),
      ]),
    ),
    /not more than you paid/,
  );
  await assert.rejects(ticketListing(biz, 1), /Finish your profile/);
  // Nobody reads the tables directly.
  await assert.rejects(
    asUser(b, (tx) => tx.query("select * from ticket_listings")),
  );
});

test("app release config: anyone can read the minimum version, nobody can change it", async () => {
  const read = await asUser(
    null,
    (tx) => tx.query("select get_app_release_config('android') c"),
    "anon",
  );
  assert.deepEqual(read.rows[0].c, { min_version_code: 0, message: "" });
  await assert.rejects(
    asUser(b, (tx) =>
      tx.query("update app_release_config set min_version_code=99"),
    ),
  );
  await db.query(
    "update app_release_config set min_version_code=7, message='Please update' where platform='android'",
  );
  const after = await asUser(b, (tx) =>
    tx.query("select get_app_release_config('android') c"),
  );
  assert.deepEqual(after.rows[0].c, {
    min_version_code: 7,
    message: "Please update",
  });
  assert.deepEqual(
    (await db.query("select get_app_release_config('windows') c")).rows[0].c,
    { min_version_code: 0, message: "" },
  );
  await db.query(
    "update app_release_config set min_version_code=0, message='' where platform='android'",
  );
});

test("chat media: voice everywhere, photos only in ticket chats, members-only files", async () => {
  const upload = (who: string, path: string) =>
    asUser(who, (tx) =>
      tx.query(
        "insert into storage.objects(bucket_id,name) values('chat_media',$1)",
        [path],
      ),
    );
  const canRead = async (who: string, path: string) =>
    (
      await asUser(who, (tx) =>
        tx.query(
          "select count(*)::int n from storage.objects where bucket_id='chat_media' and name=$1",
          [path],
        ),
      )
    ).rows[0].n === 1;

  // A plan chat between host and b: voice yes, photos no.
  const p = await post();
  const r = await request(b, p);
  await asUser(host, (tx) => tx.query("select approve_join_request($1)", [r]));
  const planChat = (
    await asUser(b, (tx) =>
      tx.query("select get_or_create_conversation($1,$2,null) id", [host, p]),
    )
  ).rows[0].id;
  const voice = `dm/${planChat}/${b}/voice-key-0001.m4a`;
  await upload(b, voice);
  // Someone else's folder or another chat's folder is refused.
  await assert.rejects(upload(c, `dm/${planChat}/${c}/voice-key-0002.m4a`));
  await assert.rejects(upload(b, `dm/${planChat}/${host}/voice-key-0003.m4a`));
  await assert.rejects(upload(b, `dm/${planChat}/${b}/photo-key-0001.jpg`));
  const sent = (
    await asUser(b, (tx) =>
      tx.query(
        "select send_direct_media($1,'voice',$2,4200,'voice-key-0001') m",
        [planChat, voice],
      ),
    )
  ).rows[0].m;
  assert.equal(sent.media_kind, "voice");
  assert.equal(sent.body, "🎤 Voice message");
  assert.equal(sent.media_duration_ms, 4200);
  // Retrying the same send returns the same message.
  const again = (
    await asUser(b, (tx) =>
      tx.query(
        "select send_direct_media($1,'voice',$2,4200,'voice-key-0001') m",
        [planChat, voice],
      ),
    )
  ).rows[0].m;
  assert.equal(again.id, sent.id);
  const notice = await db.query(
    "select body from notifications where kind='message' and message_id=$1",
    [sent.id],
  );
  assert.equal(notice.rows[0].body, "🎤 Voice message");
  assert.equal(await canRead(host, voice), true);
  assert.equal(await canRead(c, voice), false);
  await assert.rejects(
    asUser(b, (tx) =>
      tx.query(
        "select send_direct_media($1,'image',$2,null,'photo-key-0001')",
        [planChat, `dm/${planChat}/${b}/photo-key-0001.jpg`],
      ),
    ),
    /only be sent in spare-tickets chats/,
  );
  // Too long, or never uploaded.
  await assert.rejects(
    asUser(b, (tx) =>
      tx.query(
        "select send_direct_media($1,'voice',$2,180000,'voice-key-0004')",
        [planChat, `dm/${planChat}/${b}/voice-key-0004.m4a`],
      ),
    ),
    /up to 2 minutes/,
  );
  await assert.rejects(
    asUser(b, (tx) =>
      tx.query(
        "select send_direct_media($1,'voice',$2,3000,'voice-key-0005')",
        [planChat, `dm/${planChat}/${b}/voice-key-0005.m4a`],
      ),
    ),
    /upload didn't finish/,
  );
  // Media columns can't be written directly.
  await assert.rejects(
    asUser(b, (tx) =>
      tx.query(
        "insert into messages(conversation_id,sender_id,body,media_kind,media_path) values($1,$2,'x','image',$3)",
        [planChat, b, voice],
      ),
    ),
  );

  // A ticket chat allows photos (the ticket QR).
  const listing = await ticketListing(host, 1);
  const ask = await askTickets(c, listing, 1);
  await decideTickets(host, ask, true);
  const ticketChat = (
    await asUser(c, (tx) => tx.query("select open_ticket_chat($1) id", [ask]))
  ).rows[0].id;
  const qr = `dm/${ticketChat}/${host}/qr-photo-0001.jpg`;
  await upload(host, qr);
  const photo = (
    await asUser(host, (tx) =>
      tx.query(
        "select send_direct_media($1,'image',$2,null,'qr-photo-0001') m",
        [ticketChat, qr],
      ),
    )
  ).rows[0].m;
  assert.equal(photo.body, "📷 Photo");
  assert.equal(await canRead(c, qr), true);
  assert.equal(await canRead(b, qr), false);

  // Group chats take voice only.
  const group = (
    await db.query("select id from plan_groups where post_id=$1", [p])
  ).rows[0].id;
  const groupVoice = `group/${group}/${host}/group-voice-01.m4a`;
  await upload(host, groupVoice);
  await assert.rejects(upload(c, `group/${group}/${c}/group-voice-02.m4a`));
  await assert.rejects(
    upload(host, `group/${group}/${host}/group-photo-01.jpg`),
  );
  const gm = (
    await asUser(host, (tx) =>
      tx.query(
        "select send_plan_group_media($1,'voice',$2,9000,'group-voice-01') m",
        [group, groupVoice],
      ),
    )
  ).rows[0].m;
  assert.equal(gm.media_kind, "voice");
  assert.equal(await canRead(b, groupVoice), true);
  assert.equal(await canRead(c, groupVoice), false);

  // Deleting a message queues its file for removal.
  await db.query("delete from messages where id=$1", [sent.id]);
  assert.equal(
    (
      await db.query(
        "select count(*)::int n from media_cleanup_jobs where bucket='chat_media' and path=$1",
        [voice],
      )
    ).rows[0].n,
    1,
  );
});

test("admin user areas aggregate accounts, normalize labels, expire private areas and deny clients", async () => {
  const before = (await db.query("select admin_console_user_locations() j"))
    .rows[0].j;
  const ids = Array.from(
    { length: 6 },
    (_, i) => `00000000-0000-0000-0000-00000000740${i}`,
  );
  for (const id of ids)
    await db.query(
      "insert into auth.users(id,email,raw_user_meta_data) values($1,$2,'{}')",
      [id, `${id}@test.example`],
    );
  const label = "Admin area test 7400";
  const area = (name: string, at: string) =>
    JSON.stringify({
      area: {
        label: name,
        acquiredAt: at,
        latitude: 10,
        longitude: 76,
        source: "manual",
      },
    });
  const fresh = new Date(Date.now() - 60_000).toISOString();
  for (const i of [0, 5])
    await db.query(
      "update profiles set onboarding_preferences=$2::jsonb,onboarding_completed=true where id=$1",
      [ids[i], area(i === 0 ? `  ${label}  ` : label.toUpperCase(), fresh)],
    );
  await db.query(
    "update profiles set created_at=now()-interval '40 days' where id=$1",
    [ids[5]],
  );
  await db.query(
    "update profiles set account_type='business',business_details=$2::jsonb where id=$1",
    [ids[1], JSON.stringify({ area: label })],
  );
  await db.query(
    "update profiles set onboarding_preferences=$2::jsonb where id=$1",
    [
      ids[2],
      area(
        "Expired area 7400",
        new Date(Date.now() - 31 * 86400000).toISOString(),
      ),
    ],
  );
  await db.query(
    "update profiles set onboarding_preferences=$2::jsonb where id=$1",
    [ids[3], area("Invalid area 7400", "2026-99-99T00:00:00Z")],
  );
  await db.query(
    "update profiles set deletion_requested_at=now(),onboarding_preferences=$2::jsonb where id=$1",
    [ids[4], area(label, fresh)],
  );
  const after = (await db.query("select admin_console_user_locations() j"))
    .rows[0].j;
  assert.equal(after.totalUsers, before.totalUsers + 5);
  assert.equal(after.locatedUsers, before.locatedUsers + 3);
  assert.equal(after.unknownUsers, before.unknownUsers + 2);
  const row = after.rows.find(
    (r: any) => r.area.toLowerCase() === label.toLowerCase(),
  );
  assert.equal(row.users, 3);
  assert.equal(row.personal, 2);
  assert.equal(row.business, 1);
  assert.equal(row.new7, 2);
  assert.equal(row.new30, 2);
  assert.equal(row.completed, 2);
  assert(
    !after.rows.some((r: any) => /^(Expired|Invalid) area 7400/.test(r.area)),
  );
  assert(!JSON.stringify(after).includes("latitude"));
  await assert.rejects(
    asUser(host, (tx) => tx.query("select admin_console_user_locations()")),
    /permission denied/,
  );
  await assert.rejects(
    asUser(
      null,
      (tx) => tx.query("select admin_console_user_locations()"),
      "anon",
    ),
    /permission denied/,
  );
  for (const id of ids)
    await db.query("delete from auth.users where id=$1", [id]);
});

test("ads stay off until an owner adds an ad unit and turns them on; apps can only read", async () => {
  const off = await asUser(
    null,
    (tx) => tx.query("select get_ad_settings('android') s"),
    "anon",
  );
  assert.deepEqual(off.rows[0].s, {
    enabled: false,
    unitId: "",
    nearby: true,
    offers: true,
    everyN: 7,
  });
  for (const role of ["anon", "authenticated"]) {
    await assert.rejects(
      asUser(
        role === "anon" ? null : b,
        (tx) => tx.query("update app_ad_settings set enabled=true"),
        role,
      ),
    );
    await assert.rejects(
      asUser(
        role === "anon" ? null : b,
        (tx) =>
          tx.query("select admin_console_set_ads($1,'android',false,'')", [b]),
        role,
      ),
    );
    await assert.rejects(
      asUser(
        role === "anon" ? null : b,
        (tx) => tx.query("select admin_console_ad_settings()"),
        role,
      ),
    );
  }
  const unit = "ca-app-pub-3940256099942544/2247696110";
  await assert.rejects(
    db.query("select admin_console_set_ads($1,'android',true,'')", [b]),
    /add the ad unit ID/,
  );
  await assert.rejects(
    db.query("select admin_console_set_ads($1,'android',true,'not-a-unit')", [
      b,
    ]),
    /Invalid ad unit ID/,
  );
  await db.query("select admin_console_set_ads($1,'android',true,$2)", [
    b,
    unit,
  ]);
  const on = await asUser(b, (tx) =>
    tx.query("select get_ad_settings('android') s"),
  );
  assert.equal(on.rows[0].s.enabled, true);
  assert.equal(on.rows[0].s.unitId, unit);
  assert.equal(
    (await db.query("select get_ad_settings('ios') s")).rows[0].s.enabled,
    false,
  );
  assert.equal(
    (
      await db.query(
        "select count(*)::int n from admin_console_audit where actor_id=$1 and action='ads:on' and note='android'",
        [b],
      )
    ).rows[0].n,
    1,
  );
  // Turning off keeps the unit for next time but no longer hands it out.
  await db.query("select admin_console_set_ads($1,'android',false,$2)", [
    b,
    unit,
  ]);
  const admin = (await db.query("select admin_console_ad_settings() j")).rows[0]
    .j;
  assert.equal(admin.find((r: any) => r.platform === "android").unitId, unit);
  assert.deepEqual(
    (await db.query("select get_ad_settings('android') s")).rows[0].s.unitId,
    "",
  );
  await db.query("select admin_console_set_ads($1,'android',false,'')", [b]);
});

test("private account warnings are owner-only, unique until acknowledged and tied to the recipient", async () => {
  const owner = await corePersonal();
  await db.query(
    "insert into admin_console_members(user_id,role) values($1,'owner')",
    [owner],
  );
  const member = await corePersonal();
  const warn = "select admin_warn_account($1,$2,'Update your name')";
  await assert.rejects(
    asUser(member, (tx) => tx.query(warn, [owner, member])),
    /permission denied/,
  );
  await assert.rejects(db.query(warn, [member, owner]), /admin not authorized/);
  await db.query(warn, [owner, member]);
  await assert.rejects(db.query(warn, [owner, member]), /already pending/);
  const snapshot = (
    await db.query("select admin_account_snapshot($1) s", [member])
  ).rows[0].s;
  assert.equal(snapshot.warning.message, "Update your name");
  const pending = async (id: string) =>
    (
      await asUser<any>(id, (tx) =>
        tx.query("select unread_with_warning()->'warning' w"),
      )
    ).rows[0].w;
  const warning = await pending(member);
  assert.equal(warning.userId, member);
  assert.equal(await pending(owner), null);
  const ack = async (id: string) =>
    (
      await asUser<any>(id, (tx) =>
        tx.query("select acknowledge_warning($1) ok", [warning.id]),
      )
    ).rows[0].ok;
  assert.equal(await ack(owner), false);
  assert.equal(await ack(member), true);
  assert.equal(await pending(member), null);
});

test("walk-in offers never create booking slots and draft format can be changed", async () => {
  const owner = await auditBusiness();
  const id = (
    await asUser<any>(owner, (tx) =>
      tx.query(
        `insert into offers(business_id,title,description,starts_at,ends_at,slot_capacity,slot_minutes,walk_in,status)
         values($1,'Gym membership','Valid at the reception',now()+interval '1 hour',now()+interval '2 hours',1,15,true,'draft')
         returning id`,
        [owner],
      ),
    )
  ).rows[0].id;
  const slotCount = async () =>
    (
      await db.query(
        "select count(*)::int as total from offer_slots where offer_id=$1",
        [id],
      )
    ).rows[0].total;
  const patch = (change: Record<string, unknown>) =>
    asUser(owner, (tx) =>
      tx.query("select update_offer($1,$2::jsonb)", [
        id,
        JSON.stringify(change),
      ]),
    );

  assert.equal(await slotCount(), 0);
  await patch({ walk_in: false });
  assert.equal(await slotCount(), 4);
  await patch({ walk_in: true });
  assert.equal(await slotCount(), 0);
  await patch({ status: "live" });
  assert.equal(await slotCount(), 0);
  await assert.rejects(
    patch({ walk_in: false }),
    /offer type can only change on drafts/,
  );
  assert.equal(await slotCount(), 0);
});

test("fitness businesses cannot create timed offers", async () => {
  const owner = await auditBusiness();
  await db.query("update venues set category='Fitness' where business_id=$1", [
    owner,
  ]);
  await assert.rejects(
    asUser(owner, (tx) =>
      tx.query(
        `insert into offers(business_id,title,description,starts_at,ends_at,slot_capacity,slot_minutes,status)
         values($1,'Gym membership','Available at the reception',now()+interval '1 hour',now()+interval '2 hours',10,30,'draft')`,
        [owner],
      ),
    ),
    /Gym offers must use shared quantity/,
  );
});

test("a limited annual offer shares quantity across the whole promotion", async () => {
  const business = await auditBusiness();
  const buyer = await corePersonal();
  const anotherBuyer = await corePersonal();
  const id = (
    await asUser<any>(business, (tx) =>
      tx.query(
        `insert into offers(business_id,title,description,starts_at,ends_at,slot_capacity,slot_minutes,
                            walk_in,price_per_year,price_cents,max_redemptions,status)
         values($1,'Annual gym membership','Pay at the venue',now()-interval '1 hour',now()+interval '2 weeks',
                1,15,true,true,999900,1,'live')
         returning id`,
        [business],
      ),
    )
  ).rows[0].id;
  const claim = (customer: string) =>
    asUser(customer, (tx) => tx.query("select claim_walk_in_offer($1)", [id]));
  await claim(buyer);
  await claim(buyer);
  await assert.rejects(claim(anotherBuyer), /All spots have been claimed/);
  const ownClaims = (customer: string) =>
    asUser<any>(customer, (tx) =>
      tx.query("select offer_id from walk_in_offer_claims where offer_id=$1", [
        id,
      ]),
    );
  assert.equal((await ownClaims(buyer)).rows.length, 1);
  assert.equal((await ownClaims(anotherBuyer)).rows.length, 0);
  const { rows } = await db.query(
    "select redemptions,price_per_year,walk_in from discovery_offers where id=$1",
    [id],
  );
  assert.deepEqual(rows[0], {
    redemptions: 1,
    price_per_year: true,
    walk_in: true,
  });
});

test("hosts can decline with an optional reason and only the requester is notified", async () => {
  const pid = await post();
  const rid = await request(b, pid);
  const decline = (actor: string, reason: string | null) =>
    asUser(actor, (tx) =>
      tx.query("select decline_join_request($1,$2)", [rid, reason]),
    );

  await assert.rejects(decline(outsider, "Not my plan"), /only the host/);
  await assert.rejects(decline(b, "My own request"), /only the host/);
  await assert.rejects(decline(host, "x".repeat(281)), /280/);
  assert.equal(
    (await db.query("select status from join_requests where id=$1", [rid]))
      .rows[0].status,
    "pending",
  );

  await decline(host, "  We already have enough goalkeepers.  ");
  const row = (
    await db.query(
      "select status,decline_count,decline_reason from join_requests where id=$1",
      [rid],
    )
  ).rows[0];
  assert.deepEqual(row, {
    status: "declined",
    decline_count: 1,
    decline_reason: "We already have enough goalkeepers.",
  });
  const notes = (
    await db.query(
      "select user_id,body from notifications where ref_id=$1 and kind='request_declined'",
      [pid],
    )
  ).rows;
  assert.equal(notes.length, 1);
  assert.equal(notes[0].user_id, b);
  assert.match(notes[0].body, /Reason: We already have enough goalkeepers\./);
  await assert.rejects(decline(host, "Changed reason"), /not pending/);

  const fresh = await request(b, pid);
  await asUser(host, (tx) =>
    tx.query("select decline_join_request($1,$2)", [fresh, "   "]),
  );
  const blank = (
    await db.query("select decline_reason from join_requests where id=$1", [
      fresh,
    ])
  ).rows[0];
  assert.equal(blank.decline_reason, null);

  const oldClientRequest = await request(c, await post());
  await asUser(host, (tx) =>
    tx.query("select decline_join_request($1)", [oldClientRequest]),
  );
  assert.equal(
    (
      await db.query("select status from join_requests where id=$1", [
        oldClientRequest,
      ])
    ).rows[0].status,
    "declined",
  );
});

test("ticket text filter rejects prohibited listing text and request notes", async () => {
  const listing = await ticketListing();
  const refused = /Please remove offensive words/;
  await assert.rejects(
    db.query("update ticket_listings set title='child porn' where id=$1", [
      listing,
    ]),
    refused,
  );
  await assert.rejects(
    db.query("update ticket_listings set note='child porn' where id=$1", [
      listing,
    ]),
    refused,
  );
  // BEFORE triggers check the note even when unrelated required fields are absent.
  await assert.rejects(
    db.query("insert into ticket_requests(note) values ('child porn')"),
    refused,
  );
});

test("the Chats badge counts unread chats, not unread messages", async () => {
  const f = await chatFixture();
  const count = async () =>
    Number(
      (
        await asUser(f.member, (tx) =>
          tx.query("select unread_counts() counts"),
        )
      ).rows[0].counts.messages,
    );
  const before = await count();
  for (const body of ["One", "Two", "Three"]) await f.send(f.owner, body);
  assert.equal(await count(), before + 1);
  assert.equal(Number((await f.inbox(f.member)).unread_count), 3);
});

test("the urgent alert title matches the plan's category", async () => {
  const titles = await db.query(
    "select pg_get_functiondef('alert_nearby_players()'::regprocedure) def",
  );
  const def = (titles.rows[0] as { def: string }).def;
  for (const { id } of PLAN_ACTIVITIES) {
    const expected = `${urgentLabel(id)} nearby`;
    if (urgentLabel(id) === "People needed")
      assert.ok(
        def.includes(`else '${expected}' end`) && !def.includes(`when '${id}'`),
        id,
      );
    else assert.ok(def.includes(`when '${id}' then '${expected}'`), id);
  }
});
