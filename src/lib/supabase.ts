/**
 * Supabase - Zero-dependency REST & Storage client helper
 * Used as Fast Primary Read + Dual-Write Mirror alongside Daeroom Cloud.
 * Runs on Localhost, Coolify, and Vercel without extra SDK dependencies.
 */

import { MonthApproval, Report } from "@/types/report";

const SUPABASE_URL = (process.env.SUPABASE_URL || "").replace(/\/+$/, "");
const SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
const SUPABASE_BUCKET =
  process.env.SUPABASE_S3_BUCKET || "pest-control-rs-assets";

export interface SupabaseReportRow {
  id: string;
  date: string;
  customer: string;
  address: string | null;
  officer: string;
  arrival_time: string | null;
  departure_time: string | null;
  floors: Report["floors"] | string;
  chemicals: Report["chemicals"] | string;
  notes: string | null;
  created_at?: string;
  updated_at?: string;
}

export interface SupabaseApprovalRow {
  month_key: string;
  pj_name: string | null;
  pw_name: string | null;
  dk_name: string | null;
  pj_img: string | null;
  pw_img: string | null;
  dk_img: string | null;
  created_at?: string;
  updated_at?: string;
}

export interface SupabaseUploadResult {
  success: boolean;
  bucket?: string;
  name?: string;
  size?: number;
  url?: string;
  error?: string;
}

export function isSupabaseConfigured(): boolean {
  return Boolean(SUPABASE_URL && SUPABASE_SERVICE_KEY);
}

function getHeaders(extra: Record<string, string> = {}): Record<string, string> {
  return {
    apikey: SUPABASE_SERVICE_KEY,
    Authorization: `Bearer ${SUPABASE_SERVICE_KEY}`,
    ...extra,
  };
}

export function mapSupabaseRowToReport(row: SupabaseReportRow): Report {
  return {
    id: row.id,
    date: row.date,
    customer: row.customer,
    address: row.address || "",
    officer: row.officer,
    arrivalTime: row.arrival_time || "08:00",
    departureTime: row.departure_time || "16:00",
    floors: Array.isArray(row.floors)
      ? row.floors
      : typeof row.floors === "string"
      ? (JSON.parse(row.floors) as Report["floors"])
      : [],
    chemicals: Array.isArray(row.chemicals)
      ? row.chemicals
      : typeof row.chemicals === "string"
      ? (JSON.parse(row.chemicals) as Report["chemicals"])
      : [],
    notes: row.notes || "",
    updatedAt: row.updated_at || new Date().toISOString(),
  };
}

export function reportToSupabaseRow(report: Report): SupabaseReportRow {
  return {
    id: report.id,
    date: report.date,
    customer: report.customer || "RSU Kota Tangerang Selatan",
    address: report.address || "",
    officer: report.officer || "",
    arrival_time: report.arrivalTime || "08:00",
    departure_time: report.departureTime || "16:00",
    floors: report.floors || [],
    chemicals: report.chemicals || [],
    notes: report.notes || "",
    updated_at: new Date().toISOString(),
  };
}

export const supabaseDb = {
  async getReports(
    month?: string | null
  ): Promise<{ success: boolean; reports?: Report[]; error?: string }> {
    if (!isSupabaseConfigured()) {
      return { success: false, error: "Supabase belum dikonfigurasi." };
    }

    try {
      const params = new URLSearchParams({
        select:
          "id,date,customer,address,officer,arrival_time,departure_time,floors,chemicals,notes,created_at,updated_at",
        order: "date.asc",
      });

      if (month && /^\d{4}-\d{2}$/.test(month)) {
        params.append("date", `like.${month}*`);
      }

      const res = await fetch(
        `${SUPABASE_URL}/rest/v1/reports?${params.toString()}`,
        {
          method: "GET",
          headers: getHeaders(),
          cache: "no-store",
        }
      );

      if (!res.ok) {
        const text = await res.text();
        return {
          success: false,
          error: `Supabase HTTP ${res.status}: ${text}`,
        };
      }

      const rows = (await res.json()) as SupabaseReportRow[];
      return {
        success: true,
        reports: rows.map(mapSupabaseRowToReport),
      };
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      return { success: false, error: `Supabase read failed: ${message}` };
    }
  },

  async upsertReport(
    report: Report
  ): Promise<{ success: boolean; error?: string }> {
    if (!isSupabaseConfigured()) {
      return { success: false, error: "Supabase belum dikonfigurasi." };
    }

    try {
      const res = await fetch(
        `${SUPABASE_URL}/rest/v1/reports?on_conflict=id`,
        {
          method: "POST",
          headers: getHeaders({
            "Content-Type": "application/json",
            Prefer: "resolution=merge-duplicates,return=minimal",
          }),
          body: JSON.stringify(reportToSupabaseRow(report)),
        }
      );

      if (!res.ok) {
        const text = await res.text();
        return {
          success: false,
          error: `Supabase HTTP ${res.status}: ${text}`,
        };
      }

      return { success: true };
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      return { success: false, error: `Supabase upsert failed: ${message}` };
    }
  },

  async deleteReport(
    id: string
  ): Promise<{ success: boolean; error?: string }> {
    if (!isSupabaseConfigured()) {
      return { success: false, error: "Supabase belum dikonfigurasi." };
    }

    try {
      const res = await fetch(
        `${SUPABASE_URL}/rest/v1/reports?id=eq.${encodeURIComponent(id)}`,
        {
          method: "DELETE",
          headers: getHeaders(),
        }
      );

      if (!res.ok) {
        const text = await res.text();
        return {
          success: false,
          error: `Supabase HTTP ${res.status}: ${text}`,
        };
      }

      return { success: true };
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      return { success: false, error: `Supabase delete failed: ${message}` };
    }
  },

  async getApprovals(month?: string | null): Promise<{
    success: boolean;
    months?: Record<string, MonthApproval>;
    approval?: MonthApproval;
    error?: string;
  }> {
    if (!isSupabaseConfigured()) {
      return { success: false, error: "Supabase belum dikonfigurasi." };
    }

    try {
      const params = new URLSearchParams({
        select: "month_key,pj_name,pw_name,dk_name,pj_img,pw_img,dk_img",
        order: "month_key.desc",
      });

      if (month) {
        params.append("month_key", `eq.${month}`);
      }

      const res = await fetch(
        `${SUPABASE_URL}/rest/v1/month_approvals?${params.toString()}`,
        {
          method: "GET",
          headers: getHeaders(),
          cache: "no-store",
        }
      );

      if (!res.ok) {
        const text = await res.text();
        return {
          success: false,
          error: `Supabase HTTP ${res.status}: ${text}`,
        };
      }

      const rows = (await res.json()) as SupabaseApprovalRow[];

      if (month) {
        const row = rows[0];
        return {
          success: true,
          approval: {
            pjName: row?.pj_name || "",
            pwName: row?.pw_name || "",
            dkName: row?.dk_name || "",
            pjImg: row?.pj_img || "",
            pwImg: row?.pw_img || "",
            dkImg: row?.dk_img || "",
          },
        };
      }

      const months: Record<string, MonthApproval> = {};
      for (const r of rows) {
        months[r.month_key] = {
          pjName: r.pj_name || "",
          pwName: r.pw_name || "",
          dkName: r.dk_name || "",
          pjImg: r.pj_img || "",
          pwImg: r.pw_img || "",
          dkImg: r.dk_img || "",
        };
      }

      return { success: true, months };
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      return {
        success: false,
        error: `Supabase approvals read failed: ${message}`,
      };
    }
  },

  async upsertApproval(
    monthKey: string,
    approval: MonthApproval
  ): Promise<{ success: boolean; error?: string }> {
    if (!isSupabaseConfigured()) {
      return { success: false, error: "Supabase belum dikonfigurasi." };
    }

    try {
      const res = await fetch(
        `${SUPABASE_URL}/rest/v1/month_approvals?on_conflict=month_key`,
        {
          method: "POST",
          headers: getHeaders({
            "Content-Type": "application/json",
            Prefer: "resolution=merge-duplicates,return=minimal",
          }),
          body: JSON.stringify({
            month_key: monthKey,
            pj_name: approval.pjName || "",
            pw_name: approval.pwName || "",
            dk_name: approval.dkName || "",
            pj_img: approval.pjImg || "",
            pw_img: approval.pwImg || "",
            dk_img: approval.dkImg || "",
            updated_at: new Date().toISOString(),
          }),
        }
      );

      if (!res.ok) {
        const text = await res.text();
        return {
          success: false,
          error: `Supabase HTTP ${res.status}: ${text}`,
        };
      }

      return { success: true };
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      return {
        success: false,
        error: `Supabase approvals upsert failed: ${message}`,
      };
    }
  },
};

export const supabaseStorage = {
  async upload(
    file: Blob,
    customPath?: string
  ): Promise<SupabaseUploadResult> {
    if (!isSupabaseConfigured()) {
      return { success: false, error: "Supabase belum dikonfigurasi." };
    }

    try {
      const rawName =
        customPath ||
        (file instanceof File && file.name ? file.name : `upload-${Date.now()}.jpg`);
      const cleanName = rawName.replace(/^\/+/, "");
      const arrayBuffer = await file.arrayBuffer();

      const res = await fetch(
        `${SUPABASE_URL}/storage/v1/object/${SUPABASE_BUCKET}/${cleanName}`,
        {
          method: "POST",
          headers: getHeaders({
            "Content-Type": file.type || "image/jpeg",
            "x-upsert": "true",
          }),
          body: arrayBuffer,
        }
      );

      if (!res.ok) {
        const text = await res.text();
        return {
          success: false,
          error: `Supabase Storage HTTP ${res.status}: ${text}`,
        };
      }

      const publicUrl = `${SUPABASE_URL}/storage/v1/object/public/${SUPABASE_BUCKET}/${cleanName}`;
      return {
        success: true,
        bucket: SUPABASE_BUCKET,
        name: cleanName,
        size: file.size,
        url: publicUrl,
      };
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      return {
        success: false,
        error: `Supabase Storage upload failed: ${message}`,
      };
    }
  },
};
