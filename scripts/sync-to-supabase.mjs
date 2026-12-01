/**
 * One-time / on-demand sync script:
 * Copies all reports and month_approvals from Daeroom Cloud PostgreSQL into Supabase.
 * Usage: node --env-file=.env.local scripts/sync-to-supabase.mjs
 */

const DAEROOM_URL = process.env.DAEROOM_URL || "https://apiv1.daeroom.my.id";
const DAEROOM_API_KEY = process.env.DAEROOM_API_KEY || "";
const SUPABASE_URL = (process.env.SUPABASE_URL || "").replace(/\/+$/, "");
const SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || "";

if (!DAEROOM_API_KEY || !SUPABASE_URL || !SUPABASE_SERVICE_KEY) {
  console.error("Missing DAEROOM_API_KEY, SUPABASE_URL, or SUPABASE_SERVICE_ROLE_KEY");
  process.exit(1);
}

async function queryDaeroom(sql, params = []) {
  const res = await fetch(`${DAEROOM_URL}/v1/query`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${DAEROOM_API_KEY}`,
    },
    body: JSON.stringify({ sql, params }),
  });
  return res.json();
}

async function upsertSupabase(table, rows, conflictCol) {
  if (!rows.length) return { ok: true, count: 0 };
  const res = await fetch(
    `${SUPABASE_URL}/rest/v1/${table}?on_conflict=${conflictCol}`,
    {
      method: "POST",
      headers: {
        apikey: SUPABASE_SERVICE_KEY,
        Authorization: `Bearer ${SUPABASE_SERVICE_KEY}`,
        "Content-Type": "application/json",
        Prefer: "resolution=merge-duplicates,return=minimal",
      },
      body: JSON.stringify(rows),
    }
  );
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Supabase ${table} error (${res.status}): ${text}`);
  }
  return { ok: true, count: rows.length };
}

async function main() {
  console.log("1. Fetching reports from Daeroom Cloud...");
  const repRes = await queryDaeroom(
    "SELECT id, date, customer, address, officer, arrival_time, departure_time, floors, chemicals, notes, created_at, updated_at FROM reports ORDER BY date ASC"
  );
  if (!repRes.success) {
    throw new Error(`Failed reading Daeroom reports: ${repRes.error}`);
  }
  const reports = repRes.rows || [];
  console.log(`   Found ${reports.length} reports in Daeroom Cloud.`);

  if (reports.length > 0) {
    const mappedReports = reports.map((r) => ({
      id: r.id,
      date: r.date,
      customer: r.customer,
      address: r.address || "",
      officer: r.officer || "",
      arrival_time: r.arrival_time || "08:00",
      departure_time: r.departure_time || "16:00",
      floors: typeof r.floors === "string" ? JSON.parse(r.floors) : r.floors || [],
      chemicals:
        typeof r.chemicals === "string" ? JSON.parse(r.chemicals) : r.chemicals || [],
      notes: r.notes || "",
      created_at: r.created_at || new Date().toISOString(),
      updated_at: r.updated_at || new Date().toISOString(),
    }));
    await upsertSupabase("reports", mappedReports, "id");
    console.log(`   Synced ${mappedReports.length} reports to Supabase.`);
  }

  console.log("2. Fetching month_approvals from Daeroom Cloud...");
  const apprvRes = await queryDaeroom(
    "SELECT month_key, pj_name, pw_name, dk_name, pj_img, pw_img, dk_img, created_at, updated_at FROM month_approvals ORDER BY month_key ASC"
  );
  if (!apprvRes.success) {
    throw new Error(`Failed reading Daeroom approvals: ${apprvRes.error}`);
  }
  const approvals = apprvRes.rows || [];
  console.log(`   Found ${approvals.length} approvals in Daeroom Cloud.`);

  if (approvals.length > 0) {
    const mappedApprovals = approvals.map((a) => ({
      month_key: a.month_key,
      pj_name: a.pj_name || "",
      pw_name: a.pw_name || "",
      dk_name: a.dk_name || "",
      pj_img: a.pj_img || "",
      pw_img: a.pw_img || "",
      dk_img: a.dk_img || "",
      created_at: a.created_at || new Date().toISOString(),
      updated_at: a.updated_at || new Date().toISOString(),
    }));
    await upsertSupabase("month_approvals", mappedApprovals, "month_key");
    console.log(`   Synced ${mappedApprovals.length} approvals to Supabase.`);
  }

  console.log("Sync complete!");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
