import { NextResponse } from "next/server";
import { isRecord, jsonError } from "@/lib/api";
import { createAdminClient } from "@/lib/supabase/admin";
import type { UserRole } from "@/lib/types";

export const runtime = "nodejs";

const userRoles: readonly UserRole[] = ["donor", "rider", "hub_manager"];

function normalizeRole(value: unknown): UserRole | null {
  if (typeof value !== "string") return null;
  const role = value.trim().toLowerCase();
  return userRoles.includes(role as UserRole) ? role as UserRole : null;
}

export async function POST(request: Request) {
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return jsonError("Request body must be valid JSON.");
  }

  if (!isRecord(payload)) return jsonError("Request body must be a JSON object.");
  const fullName = typeof payload.fullName === "string" ? payload.fullName.trim() : "";
  const email = typeof payload.email === "string" ? payload.email.trim().toLowerCase() : "";
  const password = payload.password;
  const role = normalizeRole(payload.role);

  if (
    !fullName ||
    fullName.length > 120 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
    typeof password !== "string" ||
    password.length < 8 ||
    !role
  ) {
    return jsonError("A valid name, email, password, and account role are required.");
  }

  try {
    const admin = createAdminClient();
    const { data: created, error: createError } = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { full_name: fullName, role },
    });
    if (createError) {
      if (createError.code === "email_exists") {
        return jsonError("An account with this email already exists.", 409);
      }
      throw createError;
    }
    if (!created.user) throw new Error("Supabase did not return the created user.");

    const { data: profile, error: profileError } = await admin
      .from("profiles")
      .upsert(
        {
          id: created.user.id,
          full_name: fullName,
          role,
          vehicle_type: "van",
        },
        { onConflict: "id" },
      )
      .select("id,full_name,role,vehicle_type")
      .single();

    if (profileError) {
      const { error: deleteError } = await admin.auth.admin.deleteUser(created.user.id);
      if (deleteError) console.error("Could not clean up signup after profile upsert failed", deleteError);
      throw profileError;
    }

    return NextResponse.json({ profile }, { status: 201 });
  } catch (error) {
    console.error("POST /api/auth/signup failed", error);
    return jsonError("Account could not be created.");
  }
}
