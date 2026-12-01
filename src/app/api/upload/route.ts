import { NextRequest, NextResponse } from "next/server";
import { daeroomStorage } from "@/lib/daeroom";
import {
  isSupabaseConfigured,
  supabaseStorage,
  SupabaseUploadResult,
} from "@/lib/supabase";

export async function POST(req: NextRequest) {
  try {
    const formData = await req.formData();
    const file = formData.get("file");
    const path = formData.get("path");

    if (!file || !(file instanceof Blob)) {
      return NextResponse.json(
        { success: false, error: "File tidak ditemukan dalam request form-data." },
        { status: 400 }
      );
    }

    const rawName =
      typeof path === "string" && path.trim()
        ? path.trim()
        : file instanceof File && file.name
        ? file.name
        : `photo-${Date.now()}.jpg`;

    const safeName = rawName.replace(/[^a-zA-Z0-9._/-]/g, "_");
    const objectPath = safeName.includes("/")
      ? safeName
      : `uploads/${Date.now()}-${safeName}`;

    const [supaRes, daeroomRes] = await Promise.all([
      isSupabaseConfigured()
        ? supabaseStorage.upload(file, objectPath)
        : Promise.resolve<SupabaseUploadResult>({
            success: false,
            error: "Supabase not configured",
          }),
      daeroomStorage.upload(file, objectPath),
    ]);

    if (!supaRes.success && !daeroomRes.success) {
      return NextResponse.json(
        {
          success: false,
          error:
            supaRes.error ||
            daeroomRes.error ||
            "Gagal mengunggah file ke storage.",
        },
        { status: 500 }
      );
    }

    const primary = supaRes.success ? supaRes : daeroomRes;

    return NextResponse.json({
      success: true,
      name: primary.name,
      url: primary.url,
      size: primary.size,
      mirrors: {
        supabase: supaRes.success ? supaRes.url : null,
        daeroom: daeroomRes.success ? daeroomRes.url : null,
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
