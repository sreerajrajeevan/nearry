import { createClient } from "@supabase/supabase-js";
const config = window.NEARRY_ADMIN_CONFIG;
const $ = (id) => document.getElementById(id);
const NAV = [
  ["overview", "Overview", "Your operations at a glance"],
  ["locations", "User locations", "Registered users by their chosen area"],
  [
    "business",
    "Business reviews",
    "Review the business, its address and map pin together",
  ],
  [
    "selfies",
    "Selfie reviews",
    "Compare a private selfie with the submitted profile photo",
  ],
  ["reports", "Safety reports", "Review the full reported context"],
  ["users", "Personal accounts", "Personal members and account status"],
  ["business_accounts", "Business accounts", "Businesses and account status"],
  ["plans", "Plans", "Posted activities"],
  ["offers", "Offers", "Business promotions"],
  ["bookings", "Bookings", "Reservations"],
  ["operations", "Operations", "Deletion requests and background queues"],
  ["audit", "Decision history", "Who reviewed what and when"],
  ["ads", "Ads", "Google ads between plans and offers in the app"],
];
const safe = (value) =>
  String(value ?? "—").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const date = (value) =>
  value && Number.isFinite(Date.parse(value))
    ? new Date(value).toLocaleString(undefined, {
        dateStyle: "medium",
        timeStyle: "short",
      })
    : "—";
const tag = (value) => '<span class="chip">' + safe(value) + "</span>";
const coords = (details) =>
  typeof details?.latitude === "number" &&
  typeof details?.longitude === "number"
    ? details.latitude.toFixed(4) + ", " + details.longitude.toFixed(4)
    : null;
const textCell = (value) =>
  '<td><span class="wrap">' + safe(value) + "</span></td>";
let client,
  section = "overview",
  offset = 0,
  session = null,
  role = "",
  currentRows = [],
  revision = 0,
  pendingRead,
  accountFilter = "all";
let factorId,
  enrollment,
  actionBusy = false,
  bootstrapRun = 0;
function feedback(text = "", auth = false) {
  $(auth ? "auth-message" : "feedback").textContent = text;
}
function login() {
  revision++;
  pendingRead?.abort();
  session = null;
  role = "";
  currentRows = [];
  $("dashboard").hidden = true;
  $("mfa").hidden = true;
  $("signin").hidden = false;
  $("content").replaceChildren();
  closeDialog(true);
}
async function call(payload, signal) {
  const { data, error } = await client.auth.getSession();
  if (error || !data.session)
    throw new Error("Your session expired. Sign in again.");
  session = data.session;
  const res = await fetch(config.supabaseUrl + "/functions/v1/admin-console", {
    method: "POST",
    headers: {
      Authorization: "Bearer " + session.access_token,
      apikey: config.publishableKey,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
    cache: "no-store",
    signal,
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401) login();
    if (body.code === "mfa_required") {
      $("dashboard").hidden = true;
      $("mfa").hidden = false;
    }
    throw new Error(body.error || "Admin service unavailable. Please retry.");
  }
  return body;
}
async function bootstrap() {
  const run = ++bootstrapRun;
  const { data, error } = await client.auth.getSession();
  if (error) throw error;
  if (!data.session) {
    login();
    return;
  }
  session = data.session;
  const me = await call({ action: "status" });
  if (run !== bootstrapRun) return;
  role = me.role;
  $("signin").hidden = true;
  $("operator").textContent =
    (session.user.email || "Administrator") + " · " + role;
  if (me.mfaRequired) {
    $("dashboard").hidden = true;
    $("mfa").hidden = false;
    await prepareMfa().catch(
      (error) => ($("mfa-message").textContent = error.message),
    );
    return;
  }
  $("mfa").hidden = true;
  $("dashboard").hidden = false;
  enrollment = null;
  factorId = null;
  $("mfa-qr").removeAttribute("src");
  $("mfa-secret").textContent = "";
  navigation();
  await load();
}
async function prepareMfa() {
  $("mfa-message").textContent = "Checking your authenticator…";
  const { data, error } = await client.auth.mfa.listFactors();
  if (error) throw error;
  const verified = data.totp.find((f) => f.status === "verified");
  if (verified) {
    factorId = verified.id;
    enrollment = null;
    $("mfa-enrollment").hidden = true;
    $("mfa-heading").textContent = "Verify your authenticator";
  } else {
    $("mfa-heading").textContent = "Protect your admin account";
    if (!enrollment) {
      // Only discard unfinished factors belonging to this dashboard, never a verified factor.
      for (const f of data.all.filter(
        (f) => f.status === "unverified" && f.friendly_name === "Nearry Admin",
      )) {
        const removed = await client.auth.mfa.unenroll({ factorId: f.id });
        if (removed.error) throw removed.error;
      }
      const result = await client.auth.mfa.enroll({
        factorType: "totp",
        friendlyName: "Nearry Admin",
        issuer: "Nearry",
      });
      if (result.error) throw result.error;
      enrollment = result.data;
      factorId = enrollment.id;
    }
    $("mfa-enrollment").hidden = false;
    const qr = enrollment.totp.qr_code;
    if (!qr.startsWith("data:image/svg+xml"))
      throw new Error(
        "Authenticator setup could not be displayed. Please retry.",
      );
    $("mfa-qr").src = qr;
    $("mfa-secret").textContent = enrollment.totp.secret;
  }
  $("mfa-message").textContent = "";
}
function navigation() {
  $("navigation").innerHTML = NAV.map(
    ([id, label]) =>
      '<button class="nav-item ' +
      (id === section ? "active" : "") +
      '" data-section="' +
      id +
      '" aria-current="' +
      (id === section ? "page" : "false") +
      '">' +
      safe(label) +
      "</button>",
  ).join("");
  const entry = NAV.find((n) => n[0] === section);
  $("section-title").textContent = entry[1];
  $("section-description").textContent = entry[2];
}
async function load() {
  const run = ++revision,
    requested = section,
    page = offset;
  pendingRead?.abort();
  pendingRead = new AbortController();
  $("refresh").disabled = true;
  $("content").setAttribute("aria-busy", "true");
  $("pagination").hidden = true;
  currentRows = [];
  $("content").innerHTML =
    '<div class="empty">Loading ' +
    safe(NAV.find((n) => n[0] === requested)[1].toLowerCase()) +
    "…</div>";
  feedback("");
  try {
    const res = await call(
      {
        action: "list",
        section: requested,
        offset: page,
        ...(["users", "business_accounts"].includes(requested)
          ? { filter: accountFilter }
          : {}),
      },
      pendingRead.signal,
    );
    if (run !== revision || !session) return;
    currentRows = res.rows || [];
    if (requested === "overview") renderMetrics(res.metrics);
    else if (requested === "locations") renderLocations(res.locations);
    else if (requested === "ads") renderAds(res.ads);
    else if (requested === "operations") renderOperations(res.operations);
    else renderTable(currentRows, requested);
    $("pagination").hidden =
      requested === "overview" ||
      requested === "operations" ||
      requested === "locations" ||
      requested === "ads";
    $("page-label").textContent = "Page " + (1 + page / 25);
    $("previous").disabled = page === 0;
    $("next").disabled = !res.hasMore || page >= 5000;
    $("last-updated").textContent =
      "Updated " +
      new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  } catch (error) {
    if (run !== revision || error.name === "AbortError") return;
    $("content").innerHTML =
      '<div class="empty">' +
      safe(error.message) +
      "<p>Use Refresh to try again.</p></div>";
  } finally {
    if (run === revision) {
      $("refresh").disabled = false;
      $("content").setAttribute("aria-busy", "false");
    }
  }
}
function table(headers, rows) {
  if (!rows.length)
    return '<div class="empty"><strong>All caught up.</strong><p>There are no items in this section.</p></div>';
  return (
    '<div class="table-wrap"><table><thead><tr>' +
    headers.map((h) => "<th>" + safe(h) + "</th>").join("") +
    "</tr></thead><tbody>" +
    rows.join("") +
    "</tbody></table></div>"
  );
}
function action(label, row, kind) {
  return (
    '<button class="action" data-action="' +
    safe(label) +
    '" data-kind="' +
    kind +
    '" data-id="' +
    safe(row.id) +
    '">' +
    safe(label) +
    "</button>"
  );
}
function renderLocations(data) {
  const d = data || {},
    rows = d.rows || [];
  const tiles = [
    ["Registered users", d.totalUsers || 0],
    ["Area available", d.locatedUsers || 0],
    ["Location not set", d.unknownUsers || 0],
  ];
  $("content").innerHTML =
    '<div class="cards">' +
    tiles
      .map(
        ([label, value]) =>
          '<div class="metric"><span>' +
          safe(label) +
          "</span><strong>" +
          safe(value) +
          "</strong></div>",
      )
      .join("") +
    '</div><section class="panel location-panel"><h2>Users by area</h2><p>Account counts, not installs. Areas come from a personal account’s chosen onboarding area or a business’s saved area. They are not live GPS locations. Personal areas expire after 30 days; missing or expired areas are counted as “Location not set”. Accounts awaiting deletion are excluded.</p><p>Showing ' +
    safe(rows.length) +
    " of " +
    safe(d.areaCount || 0) +
    " areas, largest first. New users means accounts created in the last 7 or 30 days.</p>" +
    table(
      [
        "Area",
        "Users",
        "Personal",
        "Business",
        "Profile complete",
        "New · 7 days",
        "New · 30 days",
      ],
      rows.map(
        (r) =>
          "<tr>" +
          [
            r.area,
            r.users,
            r.personal,
            r.business,
            r.completed,
            r.new7,
            r.new30,
          ]
            .map(textCell)
            .join("") +
          "</tr>",
      ),
    ) +
    "</section>";
}
const AD_PLATFORMS = { android: "Android", ios: "iPhone" };
function renderAds(rows) {
  const owner = role === "owner";
  $("content").innerHTML =
    '<section class="panel ads-panel"><h2>Google ads</h2><p>When ads are on, people with personal accounts see one ad card, marked “Ad”, after every few plans in Nearby and after every few offers in All offers. Business accounts never see ads. There are no ads in chats, while posting or during sign-up. Changes reach phones within about an hour. Earnings are in your AdMob account.</p>' +
    (owner ? "" : "<p><strong>Only owners can change ads.</strong></p>") +
    '<div class="ads-list">' +
    (rows || [])
      .map((r) => {
        const name = AD_PLATFORMS[r.platform] || r.platform;
        return (
          '<div class="ads-row" data-platform="' +
          safe(r.platform) +
          '"><div class="ads-state"><strong>' +
          safe(name) +
          "</strong> " +
          (r.enabled
            ? '<span class="chip ads-on">On</span>'
            : '<span class="chip">Off</span>') +
          '<p class="muted">Ad after every ' +
          safe(r.everyN) +
          " cards · Updated " +
          safe(date(r.updatedAt)) +
          (r.platform === "ios" ? " · The iPhone app isn’t released yet" : "") +
          '</p></div><label class="ads-unit">AdMob native ad unit ID<input data-ad-unit="' +
          safe(r.platform) +
          '" value="' +
          safe(r.unitId || "") +
          '" placeholder="ca-app-pub-1234567890123456/1234567890" autocomplete="off" spellcheck="false"' +
          (owner ? "" : " disabled") +
          '></label><button class="' +
          (r.enabled ? "secondary" : "primary") +
          '" data-ads-toggle="' +
          safe(r.platform) +
          '" data-ads-next="' +
          (r.enabled ? "off" : "on") +
          '"' +
          (owner ? "" : " disabled") +
          ">" +
          (r.enabled ? "Turn ads off" : "Turn ads on") +
          "</button></div>"
        );
      })
      .join("") +
    "</div></section>";
}
async function toggleAds(platform, next) {
  if (actionBusy) return;
  const input = document.querySelector('[data-ad-unit="' + platform + '"]');
  const unitId = (input?.value || "").trim();
  const enabled = next === "on";
  if (enabled && !/^ca-app-pub-[0-9]{16}\/[0-9]{10}$/.test(unitId)) {
    feedback(
      "Paste the native ad unit ID from AdMob first. It looks like ca-app-pub-1234567890123456/1234567890.",
    );
    input?.focus();
    return;
  }
  if (
    !confirm(
      enabled
        ? "Turn on Google ads for " +
            (AD_PLATFORMS[platform] || platform) +
            "? People will start seeing ad cards within about an hour."
        : "Turn off Google ads for " +
            (AD_PLATFORMS[platform] || platform) +
            "?",
    )
  )
    return;
  actionBusy = true;
  feedback(enabled ? "Turning ads on…" : "Turning ads off…");
  try {
    const res = await call({ action: "ads", platform, enabled, unitId });
    renderAds(res.ads);
    feedback(enabled ? "Ads are on." : "Ads are off.");
  } catch (error) {
    feedback(error.message);
  } finally {
    actionBusy = false;
  }
}
function renderMetrics(m) {
  const items = [
    ["Members", m.users],
    ["Plans", m.plans],
    ["Local offers", m.offers],
    ["Bookings", m.bookings],
    ["Open reports", m.openReports],
    ["Business reviews", m.pendingBusinessReviews],
    ["Selfie reviews", m.pendingSelfieReviews],
  ];
  $("content").innerHTML =
    '<div class="cards">' +
    items
      .map(
        ([label, value]) =>
          '<div class="metric"><span>' +
          safe(label) +
          "</span><strong>" +
          safe(value) +
          "</strong></div>",
      )
      .join("") +
    '</div><section class="panel welcome-panel"><p class="eyebrow">YOUR REVIEW DESK</p><h2>A little care keeps the neighbourhood running.</h2><p>Review business requests, optional selfie checks and safety reports. Every decision is recorded.</p><div class="actions"><button class="primary" data-section="business">Review businesses →</button><button class="secondary" data-section="selfies">Check selfies</button><button class="secondary" data-section="reports">Open reports</button></div></section>';
}
function renderTable(rows, view) {
  let headers, rendered;
  const row = (cells) => "<tr>" + cells + "</tr>";
  if (view === "business") {
    headers = ["Business", "Email", "Category / area", "Submitted", "Review"];
    rendered = rows.map((r) =>
      row(
        textCell(
          r.venue_submission?.name || r.business_name || r.display_name,
        ) +
          textCell(r.email || "—") +
          textCell(
            [
              r.venue_submission?.category || r.business_details?.category,
              r.venue_submission?.area || r.business_details?.area,
            ]
              .filter(Boolean)
              .join(" · "),
          ) +
          textCell(date(r.created_at)) +
          "<td>" +
          action("Review request", r, "business") +
          "</td>",
      ),
    );
  } else if (["users", "business_accounts"].includes(view)) {
    headers = ["Member", "Type", "Verification", "Status", "Joined", "Manage"];
    rendered = rows.map((r) =>
      row(
        textCell(r.business_name || r.display_name) +
          textCell(r.account_type) +
          textCell(r.verification_status) +
          textCell(
            r.deletion_requested_at
              ? "Deleting"
              : r.suspended_at
                ? "Suspended"
                : "Active",
          ) +
          textCell(date(r.created_at)) +
          '<td><button class="action" data-account="' +
          safe(r.id) +
          '">Manage</button></td>',
      ),
    );
    const filters = [
      [
        "all",
        view === "business_accounts"
          ? "All businesses"
          : "All personal accounts",
      ],
      ["suspended", "Suspended"],
      ["deletion", "Deletion requested"],
      ["active", "Active"],
    ];
    $("content").innerHTML =
      '<div class="filter-row" role="group" aria-label="Filter accounts">' +
      filters
        .map(
          ([value, label]) =>
            '<button class="secondary' +
            (accountFilter === value ? " active-filter" : "") +
            '" data-account-filter="' +
            value +
            '">' +
            label +
            "</button>",
        )
        .join("") +
      "</div>" +
      table(headers, rendered);
    return;
  } else if (view === "selfies") {
    headers = ["Member", "Submitted", "Review"];
    rendered = rows.map((r) =>
      row(
        textCell(r.display_name || "Nearry member") +
          textCell(date(r.submitted_at)) +
          "<td>" +
          action("Compare photos", r, "selfie") +
          "</td>",
      ),
    );
  } else if (view === "reports") {
    headers = [
      "Reason",
      "Reported person",
      "Reported by",
      "Submitted",
      "Review",
    ];
    rendered = rows.map((r) =>
      row(
        "<td>" +
          tag(r.reason) +
          "<br>" +
          safe(KIND_LABELS[r.target_kind] || r.target_kind) +
          "</td>" +
          textCell(r.subject) +
          textCell(r.reporter) +
          textCell(date(r.created_at)) +
          "<td>" +
          action("Review report", r, "report") +
          "</td>",
      ),
    );
  } else {
    const specs = {
      plans: [
        ["Plan", "Host", "When", "Audience", "Status"],
        (r) => [
          r.title,
          r.author_id,
          date(r.starts_at),
          r.gender_preference || "any",
          r.status,
        ],
      ],
      offers: [
        ["Offer", "Business", "Starts", "Ends", "Status"],
        (r) => [
          r.title,
          r.business_id,
          date(r.starts_at),
          date(r.ends_at),
          r.status,
        ],
      ],
      bookings: [
        ["Booking", "Customer", "Offer", "Slot", "Status"],
        (r) => [r.id, r.customer_id, r.offer_id, date(r.slot), r.status],
      ],
      audit: [
        ["Decision", "Administrator", "Record", "Reason", "When"],
        (r) => [r.action, r.actor_id, r.target_id, r.note, date(r.created_at)],
      ],
    };
    const spec = specs[view];
    headers = spec[0];
    rendered = rows.map((r) => row(spec[1](r).map(textCell).join("")));
  }
  $("content").innerHTML = table(headers, rendered);
}
function renderOperations(o) {
  const deletionRows = o.deletions.map(
    (r) =>
      "<tr>" +
      textCell(r.user_id) +
      textCell(date(r.requested_at)) +
      textCell(r.attempts) +
      textCell(r.last_error) +
      '<td><button class="action" data-account="' +
      safe(r.user_id) +
      '">Manage</button></td></tr>',
  );
  $("content").innerHTML =
    '<section class="panel"><h2>Account deletion queue</h2>' +
    table(
      ["Account", "Requested", "Attempts", "Last error", "Manage"],
      deletionRows,
    ) +
    "</section>" +
    [
      [
        "Pending file cleanup",
        o.media,
        ["Bucket", "File", "Attempts", "Last error"],
        (r) => [r.bucket, r.path, r.attempts, r.last_error],
      ],
      [
        "Pending push notifications",
        o.push,
        ["Job", "Attempts", "Last error"],
        (r) => [r.id, r.attempts, r.last_error],
      ],
    ]
      .map(
        ([name, rows, headers, values]) =>
          '<section class="panel"><h2>' +
          safe(name) +
          "</h2>" +
          table(
            headers,
            rows.map(
              (r) => "<tr>" + values(r).map(textCell).join("") + "</tr>",
            ),
          ) +
          "</section>",
      )
      .join("");
}
let reportRevision = 0;
const KIND_LABELS = {
  post: "Plan",
  photo: "Plan photo",
  offer: "Offer",
  venue: "Place",
  user: "Profile",
  message: "Private message",
  conversation: "Private chat",
  plan_message: "Group chat message",
  ticket: "Spare tickets",
};
const ISO = /^\d{4}-\d{2}-\d{2}T/;
const show = (v) =>
  v === null || v === undefined || v === ""
    ? "—"
    : String(v)
        .split(" → ")
        .map((part) => (ISO.test(part) ? date(part) : part))
        .join(" → ");
const detailRows = (pairs) =>
  pairs
    .filter(([, v]) => v !== null && v !== undefined && v !== "")
    .map(
      ([label, value]) =>
        '<div class="detail-row"><span>' +
        safe(label) +
        "</span><strong>" +
        safe(show(value)) +
        "</strong></div>",
    )
    .join("");
const ownImage = (url) =>
  typeof url === "string" &&
  url.startsWith(config.supabaseUrl + "/storage/v1/object/public/");
function personCard(title, p, history) {
  if (!p)
    return (
      '<section class="ctx-card"><h3>' +
      safe(title) +
      '</h3><p class="muted">Not recorded.</p></section>'
    );
  if (p.missing)
    return (
      '<section class="ctx-card"><h3>' +
      safe(title) +
      '</h3><p class="muted">This account has been deleted.</p></section>'
    );
  const status = p.deletion_requested_at
    ? "Deletion requested"
    : p.suspended_at
      ? "Suspended since " + date(p.suspended_at)
      : "Active";
  const name =
    p.account_type === "business" && p.business_name
      ? p.business_name + " (" + (p.display_name || "owner") + ")"
      : p.display_name || "Nearry member";
  return (
    '<section class="ctx-card"><h3>' +
    safe(title) +
    "</h3>" +
    detailRows([
      ["Name", name],
      ["Email", p.email],
      ["Account", p.account_type],
      ["Joined", p.created_at],
      [
        "Verification",
        p.account_type === "business" ? p.verification_status : null,
      ],
      ["Status", status],
      history,
    ]) +
    '<button class="secondary small" data-account="' +
    safe(p.id) +
    '">Open account</button></section>'
  );
}
function tally(t, label) {
  if (!t) return [label, null];
  if (!t.total) return [label, "None"];
  return [
    label,
    t.total +
      " (" +
      [
        t.open && t.open + " open",
        t.upheld && t.upheld + " upheld",
        t.dismissed && t.dismissed + " dismissed",
      ]
        .filter(Boolean)
        .join(", ") +
      ")",
  ];
}
function renderReportContext(ctx) {
  const r = ctx.report,
    c = ctx.content,
    s = ctx.subject;
  const state = c.missing
    ? '<span class="chip warn">No longer exists</span>'
    : c.removedAt
      ? '<span class="chip warn">Removed ' + safe(date(c.removedAt)) + "</span>"
      : c.kind === "user"
        ? ""
        : '<span class="chip ok">Still live</span>';
  const images = (c.images || [])
    .filter(ownImage)
    .map(
      (u) =>
        '<a href="' +
        safe(u) +
        '" target="_blank" rel="noopener noreferrer"><img src="' +
        safe(u) +
        '" alt="Reported content photo" referrerpolicy="no-referrer"' +
        (u === c.reportedImage ? ' class="reported"' : "") +
        " /></a>",
    )
    .join("");
  const thread = (c.messages || [])
    .map(
      (m) =>
        '<div class="msg' +
        (m.reported ? " reported" : "") +
        '"><div class="msg-meta">' +
        safe(m.sender) +
        " · " +
        safe(date(m.at)) +
        (m.reported ? " · <strong>reported</strong>" : "") +
        '</div><div class="msg-body">' +
        safe(m.body) +
        "</div></div>",
    )
    .join("");
  const others = (s?.recentReportsAgainst || [])
    .map(
      (o) =>
        "<li>" +
        safe(o.reason) +
        " · " +
        safe(KIND_LABELS[o.target_kind] || o.target_kind) +
        " · " +
        safe(date(o.created_at)) +
        " · " +
        safe(o.status) +
        "</li>",
    )
    .join("");
  $("report-context").innerHTML =
    '<section class="ctx-card ctx-why"><h3>Why it was reported</h3><p>' +
    tag(r.reason) +
    " " +
    safe(KIND_LABELS[r.target_kind] || r.target_kind) +
    " · " +
    safe(date(r.created_at)) +
    '</p><p class="note">' +
    (r.details
      ? safe(r.details)
      : '<span class="muted">No note added.</span>') +
    "</p></section>" +
    '<div class="ctx-people">' +
    personCard(
      "Reported by",
      ctx.reporter,
      tally(ctx.reporter?.reportsFiled, "Reports they filed"),
    ) +
    personCard(
      "Reported person",
      s,
      tally(s?.otherReportsAgainst, "Other reports against them"),
    ) +
    "</div>" +
    (others
      ? '<section class="ctx-card"><h3>Earlier reports against this person</h3><ul class="ctx-list">' +
        others +
        "</ul></section>"
      : "") +
    (c.kind === "user"
      ? ""
      : '<section class="ctx-card"><h3>What was reported ' +
        state +
        "</h3>" +
        (c.missing
          ? '<p class="muted">It was deleted after the report. Use the snapshot below.</p>'
          : (c.title ? "<p><strong>" + safe(c.title) + "</strong></p>" : "") +
            (c.body ? '<p class="note">' + safe(c.body) + "</p>" : "") +
            detailRows(c.fields || []) +
            (images ? '<div class="ctx-images">' + images + "</div>" : "") +
            (thread
              ? '<p class="footnote">' +
                safe(c.messageNote || "") +
                " Viewing private messages is recorded in the decision history.</p>" +
                '<div class="thread">' +
                thread +
                "</div>"
              : "")) +
        "</section>");
}
async function loadReportContext(item) {
  const mine = ++reportRevision;
  $("report-context").innerHTML =
    '<p class="muted">Loading who reported it, the person and the content…</p>';
  try {
    const ctx = await call({ action: "report", id: item.id });
    if (mine !== reportRevision || selected?.id !== item.id) return;
    renderReportContext(ctx);
  } catch (error) {
    if (mine !== reportRevision) return;
    $("report-context").innerHTML =
      '<p class="feedback">' +
      safe(error.message) +
      '</p><button class="secondary small" data-report-retry>Try again</button>';
  }
}
let selected = null,
  proofLoaded = false,
  selectedAccount = null,
  accountRevision = 0;
function closeAccount(force = false) {
  if (actionBusy && !force) return;
  accountRevision++;
  selectedAccount = null;
  $("account-dialog").close();
  $("warning-panel").hidden = true;
  $("warning-text").value = "";
  $("account-retry").hidden = true;
  $("account-note").value = "";
  $("account-message").textContent = "";
  $("account-details").innerHTML = "";
}
async function openAccount(id) {
  if (actionBusy) return;
  const requestRevision = ++accountRevision;
  selectedAccount = null;
  $("account-title").textContent = "Account";
  $("account-details").innerHTML = '<p class="muted">Loading account…</p>';
  $("warning-panel").hidden = true;
  $("warning-text").value = "";
  $("account-retry").hidden = true;
  $("account-note").value = "";
  $("account-message").textContent = "";
  document
    .querySelectorAll("[data-account-decision]")
    .forEach((b) => (b.hidden = true));
  if (!$("account-dialog").open) $("account-dialog").showModal();
  $("account-retry").onclick = () => openAccount(id);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);
  try {
    const a = await call({ action: "account", id }, controller.signal);
    if (requestRevision !== accountRevision || !$("account-dialog").open)
      return;
    selectedAccount = a;
    const deletionStarted =
      !!a.deletionJob &&
      (!!a.deletionJob.prepared_at ||
        !!a.deletionJob.started ||
        a.deletionJob.attempts > 0);
    $("account-title").textContent =
      a.business_name || a.display_name || "Nearry member";
    const status = a.deletion_requested_at
      ? "Deletion requested"
      : a.suspended_at
        ? "Suspended"
        : "Active";
    const details = [
      ["Email", a.email || "—"],
      ["Account", a.account_type],
      ["Verification", a.verification_status],
      ["Joined", date(a.created_at)],
      ["Status", status],
    ];
    if (a.business_details?.category || a.business_details?.area)
      details.push([
        "Business",
        [a.business_details.category, a.business_details.area]
          .filter(Boolean)
          .join(" · "),
      ]);
    if (a.suspended_at) {
      details.push(["Suspended since", date(a.suspended_at)]);
      if (a.suspendReason) details.push(["Suspension reason", a.suspendReason]);
    }
    if (a.deletion_requested_at) {
      details.push(["Deletion requested", date(a.deletion_requested_at)]);
      if (a.deletionJob) {
        details.push([
          "Deletion attempts",
          String(a.deletionJob.attempts ?? "—"),
        ]);
        details.push([
          "Next deletion attempt",
          date(a.deletionJob.next_attempt_at),
        ]);
        if (a.deletionJob.last_error)
          details.push(["Last deletion error", a.deletionJob.last_error]);
        if (deletionStarted)
          details.push([
            "Deletion",
            "Already being processed — cancellation is no longer possible",
          ]);
      } else {
        details.push([
          "Deletion",
          "Cleanup status unavailable. Refresh before taking action.",
        ]);
      }
      details.push([
        "Cancellation",
        "Cancelled plans and bookings will not be restored.",
      ]);
    }
    if (a.warning) {
      details.push(
        ["Last warning", a.warning.message],
        ["Sent", date(a.warning.sent)],
        [
          "Acknowledged",
          a.warning.acknowledged ? date(a.warning.acknowledged) : "Pending",
        ],
      );
    }
    $("account-details").innerHTML = details
      .map(
        ([label, value]) =>
          '<div class="detail-row"><span>' +
          safe(label) +
          "</span><strong>" +
          safe(value) +
          "</strong></div>",
      )
      .join("");
    const isOwner = role === "owner";
    const canWarn =
      isOwner &&
      !a.suspended_at &&
      !a.deletion_requested_at &&
      a.id !== session?.user?.id &&
      (!a.warning || a.warning.acknowledged);
    $("warning-panel").hidden = !canWarn;
    document.querySelector('[data-account-decision="warn"]').hidden = !canWarn;
    document.querySelector('[data-account-decision="suspend"]').hidden =
      !isOwner || !!a.suspended_at;
    document.querySelector('[data-account-decision="unsuspend"]').hidden =
      !isOwner || !a.suspended_at;
    document.querySelector('[data-account-decision="cancel-deletion"]').hidden =
      !isOwner || !a.deletion_requested_at || !a.deletionJob || deletionStarted;
    document.querySelector('[data-account-decision="delete"]').hidden =
      !isOwner || !!a.deletion_requested_at || a.id === session?.user?.id;
  } catch (error) {
    if (requestRevision === accountRevision && $("account-dialog").open) {
      selectedAccount = null;
      $("account-details").textContent = "Couldn’t load this account.";
      $("account-retry").hidden = false;
      $("account-message").textContent = controller.signal.aborted
        ? "Request timed out."
        : error.message;
    }
  } finally {
    clearTimeout(timeout);
  }
}
async function decideAccount(decision) {
  const item = selectedAccount;
  if (!item || actionBusy) return;
  const warning = decision === "warn";
  const note = $(warning ? "warning-text" : "account-note").value.trim();
  if (warning && !note) {
    $("account-message").textContent = "Enter a message for this member.";
    return;
  }
  if (!note) {
    $("account-message").textContent =
      "Please add a reason for this action. It is recorded in the audit.";
    return;
  }
  const labels = {
    warn:
      "Send this warning to " +
      $("account-title").textContent +
      "?\n\n" +
      note +
      "\n\n",
    suspend: "Suspend this account?",
    unsuspend: "Restore this account?",
    "cancel-deletion": "Cancel this deletion request?",
    delete:
      "Permanently delete this account? Their profile, plans, messages and photos are erased within about 5 minutes and cannot be recovered.",
  };
  if (!confirm(labels[decision] + " This action will be recorded.")) return;
  if (
    decision === "delete" &&
    prompt("Type DELETE to permanently delete this account.") !== "DELETE"
  ) {
    $("account-message").textContent = "Deletion not confirmed.";
    return;
  }
  actionBusy = true;
  $("account-dialog")
    .querySelectorAll("button")
    .forEach((b) => (b.disabled = true));
  $("account-message").textContent = "Saving…";
  try {
    await call({
      action: "decide",
      kind: "account",
      id: item.id,
      decision,
      note,
    });
    actionBusy = false;
    closeAccount();
    await load();
    feedback(
      decision === "delete"
        ? "Deletion started. The account is locked now and erased within about 5 minutes."
        : warning
          ? "Warning queued for the member."
          : "Account updated.",
    );
  } catch (error) {
    $("account-message").textContent = error.message;
  } finally {
    actionBusy = false;
    $("account-dialog")
      .querySelectorAll("button")
      .forEach((b) => (b.disabled = false));
  }
}
function closeDialog(force = false) {
  if (actionBusy && !force) return;
  selected = null;
  proofLoaded = false;
  closeAccount(force);
  $("review-dialog").close();
  $("proof-image").removeAttribute("src");
  $("proof-frame").removeAttribute("src");
  $("avatar-image").removeAttribute("src");
  $("avatar-image").hidden = true;
  $("avatar-comparison").hidden = true;
  $("proof-link").removeAttribute("href");
  $("dialog-message").textContent = "";
  $("report-evidence").textContent = "";
  $("report-context").innerHTML = "";
  reportRevision++;
  $("review-details").textContent = "";
  $("venue-review").hidden = true;
  $("venue-check").checked = false;
  $("venue-details").textContent = "";
  $("venue-map").hidden = true;
  $("venue-map").removeAttribute("href");
  $("review-note").value = "";
}
function openReview(id, kind) {
  const item = currentRows.find((r) => r.id === id);
  if (!item || actionBusy) return;
  selected = { ...item, kind };
  proofLoaded = false;
  $("dialog-title").textContent =
    kind === "business"
      ? item.business_name || item.display_name || "Business request"
      : kind === "selfie"
        ? "Selfie check · " + (item.display_name || "Nearry member")
        : "Safety report";
  $("venue-review").hidden = kind !== "business";
  $("venue-check").checked = false;
  const venue = item.venue_submission;
  const hasVenue =
    venue &&
    Number.isFinite(venue.latitude) &&
    Number.isFinite(venue.longitude);
  $("venue-details").textContent = hasVenue
    ? [
        venue.name,
        venue.category,
        venue.address,
        venue.area,
        `${venue.latitude}, ${venue.longitude}`,
        ...(venue.phone ? [`Business phone: ${venue.phone}`] : []),
      ].join("\n")
    : "No venue was submitted. Ask the business to update Nearry and resubmit with its address and location. This request cannot be approved.";
  $("venue-map").hidden = !hasVenue;
  $("venue-map").removeAttribute("href");
  if (hasVenue)
    $("venue-map").href =
      `https://www.google.com/maps/search/?api=1&query=${venue.latitude},${venue.longitude}`;
  $("review-note").value = "";
  $("proof-check").checked = false;
  $("business-review").hidden = !["business", "selfie"].includes(kind);
  $("report-review").hidden = kind !== "report";
  $("proof-image").hidden = true;
  $("proof-frame").hidden = true;
  $("proof-link").hidden = true;
  $("proof-image").removeAttribute("src");
  $("proof-frame").removeAttribute("src");
  $("avatar-image").removeAttribute("src");
  $("avatar-image").hidden = true;
  $("avatar-comparison").hidden = true;
  $("comparison-note").hidden = kind !== "selfie";
  $("selfie-label").hidden = kind !== "selfie";
  $("comparison").classList.toggle("photo-comparison", kind === "selfie");
  $("proof-check-label").textContent =
    kind === "selfie"
      ? "I compared both photos and they appear to show the same person."
      : "I reviewed this business and its supporting document.";
  $("view-proof").textContent =
    kind === "selfie" ? "Load comparison photos" : "Load private proof";
  $("proof-message").textContent =
    "The proof is private. Preview it before approving.";
  $("dialog-message").textContent = "";
  $("review-details").textContent =
    kind === "business"
      ? [
          item.display_name,
          item.email,
          item.business_details?.category,
          item.business_details?.area,
          coords(item.business_details),
          "Submitted " + date(item.created_at),
        ]
          .filter(Boolean)
          .join(" · ")
      : kind === "selfie"
        ? "Submitted " + date(item.submitted_at)
        : "Reported " + date(item.created_at);
  $("report-evidence").textContent = item.evidence || "Nothing was saved.";
  $("report-context").innerHTML = "";
  if (kind === "report") void loadReportContext(item);
  document
    .querySelectorAll(".business-action")
    .forEach((b) => (b.hidden = kind !== "business"));
  document.querySelector("[data-decision=verified]").hidden = kind !== "selfie";
  document.querySelector("[data-decision=rejected]").hidden = ![
    "business",
    "selfie",
  ].includes(kind);
  document.querySelector("[data-decision=rejected]").textContent =
    kind === "selfie" ? "Ask for another selfie" : "Reject request";
  $("proof-image").alt =
    kind === "selfie"
      ? "Private submitted selfie"
      : "Business verification proof";
  document
    .querySelectorAll(".report-action")
    .forEach((b) => (b.hidden = kind !== "report"));
  $("suspend").hidden =
    kind !== "report" || role !== "owner" || !item.subject_user_id;
  document.querySelector("[data-decision=remove]").hidden =
    kind !== "report" || ["user", "conversation"].includes(item.target_kind);
  $("review-dialog").showModal();
}
async function viewProof() {
  const item = selected;
  if (!item || !["business", "selfie"].includes(item.kind)) return;
  $("proof-check").checked = false;
  proofLoaded = false;
  $("view-proof").disabled = true;
  $("proof-message").textContent = "Loading private proof…";
  try {
    const res = await call({ action: "proof", kind: item.kind, id: item.id });
    if (selected !== item) return;
    const url = new URL(res.url),
      base = new URL(config.supabaseUrl);
    if (
      url.origin !== base.origin ||
      !url.pathname.startsWith(
        "/storage/v1/object/sign/" +
          (item.kind === "selfie" ? "selfie_proofs" : "verification_docs") +
          "/",
      )
    )
      throw new Error("Invalid proof link.");
    if (item.kind === "selfie") {
      const avatar = new URL(res.avatarUrl);
      if (
        avatar.origin !== base.origin ||
        !avatar.pathname.startsWith("/storage/v1/object/public/avatars/")
      )
        throw new Error("Invalid comparison photo.");
      $("avatar-image").src = avatar.href;
      $("avatar-image").hidden = false;
      $("avatar-comparison").hidden = false;
    }
    const pdf = /\.pdf$/i.test(decodeURIComponent(url.pathname));
    const preview = $(pdf ? "proof-frame" : "proof-image");
    preview.src = res.url;
    preview.hidden = false;
    if (item.kind === "selfie") {
      await Promise.all([
        $("avatar-image").decode(),
        $("proof-image").decode(),
      ]);
      if (selected !== item) return;
    }
    proofLoaded = true;
    $("proof-link").href = res.url;
    $("proof-link").hidden = false;
    $("proof-message").textContent =
      "Private preview link expires in one minute. Reload it if needed.";
  } catch (error) {
    if (selected === item) $("proof-message").textContent = error.message;
  } finally {
    $("view-proof").disabled = false;
  }
}
async function decide(decision) {
  const item = selected;
  if (!item || actionBusy) return;
  const note = $("review-note").value.trim();
  if (["rejected", "remove", "suspend"].includes(decision) && !note) {
    $("dialog-message").textContent = "Please add a reason for this decision.";
    return;
  }
  if (
    ["approved", "verified"].includes(decision) &&
    (!proofLoaded || !$("proof-check").checked)
  ) {
    $("dialog-message").textContent =
      "Load the photos or document and confirm that you reviewed them.";
    return;
  }
  if (
    item.kind === "business" &&
    decision === "approved" &&
    (!item.venue_submission || !$("venue-check").checked)
  ) {
    $("dialog-message").textContent =
      "Check the submitted address and map pin before approving. Requests without a venue must be resubmitted.";
    return;
  }
  const labels = {
    approved: "Approve this business?",
    verified: "Mark these photos as checked?",
    rejected:
      item.kind === "selfie"
        ? "Request another selfie?"
        : "Reject this business request?",
    dismiss: "Dismiss this report?",
    remove: "Remove the reported content?",
    suspend: "Suspend the reported account?",
  };
  if (!confirm(labels[decision] + " This decision will be recorded.")) return;
  actionBusy = true;
  $("review-dialog")
    .querySelectorAll("button")
    .forEach((b) => (b.disabled = true));
  $("dialog-message").textContent = "Saving decision…";
  try {
    await call({
      action: "decide",
      kind: item.kind,
      id: item.id,
      decision,
      note,
      locationConfirmed: item.kind === "business" && $("venue-check").checked,
    });
    actionBusy = false;
    closeDialog();
    await load();
    feedback("Decision saved. The review status has been updated.");
  } catch (error) {
    $("dialog-message").textContent = error.message;
  } finally {
    actionBusy = false;
    $("review-dialog")
      .querySelectorAll("button")
      .forEach((b) => (b.disabled = false));
  }
}
async function signout() {
  ++bootstrapRun;
  revision++;
  pendingRead?.abort();
  const result = await client.auth.signOut({ scope: "local" });
  login();
  if (result.error) feedback(result.error.message, true);
  $("otp").value = "";
  $("mfa-code").value = "";
  $("mfa-qr").removeAttribute("src");
  $("mfa-secret").textContent = "";
  enrollment = null;
  factorId = null;
}
async function start() {
  if (!config?.supabaseUrl || !config?.publishableKey)
    throw new Error("Admin configuration is missing.");
  client = createClient(config.supabaseUrl, config.publishableKey, {
    auth: {
      autoRefreshToken: true,
      persistSession: true,
      detectSessionInUrl: true,
      flowType: "pkce",
      storageKey: "nearry-admin-auth",
    },
  });
  $("email-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const button = $("send-code");
    button.disabled = true;
    feedback("Requesting code…", true);
    try {
      const email = $("email").value.trim();
      const res = await client.auth.signInWithOtp({
        email,
        options: { shouldCreateUser: false },
      });
      if (res.error) throw res.error;
      $("email").readOnly = true;
      $("code-form").hidden = false;
      feedback("Check your inbox for the sign-in code.", true);
      $("otp").focus();
    } catch (error) {
      feedback(error.message, true);
    } finally {
      button.disabled = false;
    }
  });
  $("change-email").addEventListener("click", () => {
    $("email").readOnly = false;
    $("code-form").hidden = true;
    $("otp").value = "";
    $("email").focus();
  });
  $("code-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const button = $("verify-code");
    button.disabled = true;
    try {
      const token = $("otp").value.replace(/\s/g, "");
      if (!/^\d{6,10}$/.test(token))
        throw new Error("Enter the complete numeric email code.");
      const res = await client.auth.verifyOtp({
        email: $("email").value.trim(),
        token,
        type: "email",
      });
      if (res.error) throw res.error;
      $("otp").value = "";
      await bootstrap();
    } catch (error) {
      feedback(error.message, true);
    } finally {
      button.disabled = false;
    }
  });
  $("mfa-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const button = $("verify-mfa");
    button.disabled = true;
    try {
      const code = $("mfa-code").value.trim();
      if (!/^\d{6}$/.test(code))
        throw new Error("Enter the six-digit authenticator code.");
      const res = await client.auth.mfa.challengeAndVerify({ factorId, code });
      if (res.error) throw res.error;
      $("mfa-code").value = "";
      await bootstrap();
    } catch (error) {
      $("mfa-message").textContent = error.message;
    } finally {
      button.disabled = false;
    }
  });
  for (const id of ["signout", "mfa-signout"])
    $(id).addEventListener("click", signout);
  $("mfa-retry").addEventListener("click", () =>
    prepareMfa().catch((e) => ($("mfa-message").textContent = e.message)),
  );
  $("refresh").addEventListener("click", load);
  $("previous").addEventListener("click", () => {
    offset = Math.max(0, offset - 25);
    load();
  });
  $("next").addEventListener("click", () => {
    offset += 25;
    load();
  });
  document.addEventListener("click", (event) => {
    const nav = event.target.closest("[data-section]");
    if (nav && !actionBusy) {
      section = nav.dataset.section;
      offset = 0;
      navigation();
      load();
      return;
    }
    const btn = event.target.closest("[data-action]");
    if (btn) openReview(btn.dataset.id, btn.dataset.kind);
    if (
      event.target.closest("[data-report-retry]") &&
      selected?.kind === "report"
    ) {
      void loadReportContext(selected);
      return;
    }
    const accountBtn = event.target.closest("[data-account]");
    if (accountBtn) {
      void openAccount(accountBtn.dataset.account);
      return;
    }
    const filterBtn = event.target.closest("[data-account-filter]");
    if (filterBtn) {
      accountFilter = filterBtn.dataset.accountFilter;
      offset = 0;
      load();
      return;
    }
    const accountDecision = event.target.closest("[data-account-decision]");
    if (accountDecision)
      void decideAccount(accountDecision.dataset.accountDecision);
    const decision = event.target.closest("[data-decision]");
    if (decision) void decide(decision.dataset.decision);
    const adsToggle = event.target.closest("[data-ads-toggle]");
    if (adsToggle)
      void toggleAds(adsToggle.dataset.adsToggle, adsToggle.dataset.adsNext);
  });
  $("view-proof").addEventListener("click", viewProof);
  $("dialog-close").addEventListener("click", () => closeDialog());
  $("name-template").addEventListener("click", () => {
    const field = $("warning-text");
    if (!field.value.trim() || confirm("Replace the current warning message?"))
      field.value =
        "Your profile name appears to be a nickname or a description. Please update it to your real name in Profile. Continued use of a misleading name may lead to account closure.";
    field.focus();
  });
  $("account-close").addEventListener("click", () => closeAccount());
  $("review-dialog").addEventListener("cancel", (event) => {
    event.preventDefault();
    closeDialog();
  });
  $("account-dialog").addEventListener("cancel", (event) => {
    event.preventDefault();
    closeAccount();
  });
  client.auth.onAuthStateChange((event) => {
    if (event === "SIGNED_OUT") login();
  });
  document.addEventListener("visibilitychange", () => {
    if (
      !document.hidden &&
      session &&
      !$("dashboard").hidden &&
      !$("review-dialog").open &&
      !$("account-dialog").open
    )
      void load();
  });
  await bootstrap();
}
start().catch((error) => {
  if (client) login();
  else $("signin").hidden = false;
  feedback(error.message, true);
});
