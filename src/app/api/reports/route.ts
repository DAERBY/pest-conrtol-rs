import { NextRequest, NextResponse } from "next/server";
import { queryDb } from "@/lib/daeroom";
import { isSupabaseConfigured, supabaseDb } from "@/lib/supabase";
import { Report } from "@/types/report";

interface DbReportRow {
  id: string;
  date: string;
  customer: string;
  address: string | null;
  officer: string;
  arrival_time: string | null;
  departure_time: string | null;
  floors: unknown;
  chemicals: unknown;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

function mapRowToReport(row: DbReportRow): Report {
  return {
    id: row.id,
    date: row.date,
    customer: row.customer,
    address: row.address || "",
    officer: row.officer,
    arrivalTime: row.arrival_time || "08:00",
    departureTime: row.departure_time || "16:00",
    floors: Array.isArray(row.floors)
      ? (row.floors as Report["floors"])
      : typeof row.floors === "string"
      ? JSON.parse(row.floors)
      : [],
    chemicals: Array.isArray(row.chemicals)
      ? (row.chemicals as Report["chemicals"])
      : typeof row.chemicals === "string"
      ? JSON.parse(row.chemicals)
      : [],
    notes: row.notes || "",
    updatedAt: row.updated_at || new Date().toISOString(),
  };
}

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const month = searchParams.get("month");

    // 1. Primary fast read: Supabase
    if (isSupabaseConfigured()) {
      const supaRes = await supabaseDb.getReports(month);
      if (supaRes.success && supaRes.reports) {
        return NextResponse.json({
          success: true,
          source: "supabase",
          reports: supaRes.reports,
        });
      }
      console.warn(
        "[reports GET] Supabase failed, falling back to Daeroom:",
        supaRes.error
      );
    }

    // 2. Fallback read: Daeroom Cloud PostgreSQL
    let sql =
      "SELECT id, date, customer, address, officer, arrival_time, departure_time, floors, chemicals, notes, created_at, updated_at FROM reports";
    const params: unknown[] = [];

    if (month && /^\d{4}-\d{2}$/.test(month)) {
      sql += " WHERE date LIKE $1 ORDER BY date ASC";
      params.push(`${month}%`);
    } else {
      sql += " ORDER BY date ASC";
    }

    const result = await queryDb<DbReportRow>(sql, params);

    if (!result.success) {
      return NextResponse.json(
        { success: false, error: result.error },
        { status: 500 }
      );
    }

    const reports = (result.rows || []).map(mapRowToReport);
    return NextResponse.json({
      success: true,
      source: "daeroom",
      reports,
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    return NextResponse.json(
      { success: false, error: message },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as Report;

    if (!body || !body.id || !body.date) {
      return NextResponse.json(
        { success: false, error: "Field id dan date wajib diisi." },
        { status: 400 }
      );
    }

    const sql = `
      INSERT INTO reports (id, date, customer, address, officer, arrival_time, departure_time, floors, chemicals, notes, updated_at)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, NOW())
      ON CONFLICT (id) DO UPDATE SET
        date = EXCLUDED.date,
        customer = EXCLUDED.customer,
        address = EXCLUDED.address,
        officer = EXCLUDED.officer,
        arrival_time = EXCLUDED.arrival_time,
        departure_time = EXCLUDED.departure_time,
        floors = EXCLUDED.floors,
        chemicals = EXCLUDED.chemicals,
        notes = EXCLUDED.notes,
        updated_at = NOW()
    `;

    const params = [
      body.id,
      body.date,
      body.customer || "RSU Kota Tangerang Selatan",
      body.address || "",
      body.officer || "",
      body.arrivalTime || "08:00",
      body.departureTime || "16:00",
      JSON.stringify(body.floors || []),
      JSON.stringify(body.chemicals || []),
      body.notes || "",
    ];

    // Dual-write in parallel to Supabase & Daeroom Cloud
    const [supaRes, daeroomRes] = await Promise.all([
      isSupabaseConfigured()
        ? supabaseDb.upsertReport(body)
        : Promise.resolve({ success: false, error: "Supabase not configured" }),
      queryDb(sql, params),
    ]);

    if (!supaRes.success && !daeroomRes.success) {
      return NextResponse.json(
        {
          success: false,
          error: supaRes.error || daeroomRes.error || "Gagal menyimpan laporan.",
        },
        { status: 500 }
      );
    }

    return NextResponse.json({
      success: true,
      id: body.id,
      synced: {
        supabase: supaRes.success,
        daeroom: daeroomRes.success,
      },
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    return NextResponse.json(
      { success: false, error: message },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const id = searchParams.get("id");

    if (!id) {
      return NextResponse.json(
        { success: false, error: "Parameter id wajib diisi." },
        { status: 400 }
      );
    }

    const sql = "DELETE FROM reports WHERE id = $1";
    const [supaRes, daeroomRes] = await Promise.all([
      isSupabaseConfigured()
        ? supabaseDb.deleteReport(id)
        : Promise.resolve({ success: false, error: "Supabase not configured" }),
      queryDb(sql, [id]),
    ]);

    if (!supaRes.success && !daeroomRes.success) {
      return NextResponse.json(
        {
          success: false,
          error: supaRes.error || daeroomRes.error || "Gagal menghapus laporan.",
        },
        { status: 500 }
      );
    }

    return NextResponse.json({
      success: true,
      id,
      synced: {
        supabase: supaRes.success,
        daeroom: daeroomRes.success,
      },
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    return NextResponse.json(
      { success: false, error: message },
      { status: 500 }
    );
  }
}
