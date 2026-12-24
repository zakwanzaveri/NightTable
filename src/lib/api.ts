import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import type { Profile, UserRole } from "@/lib/types";

export function jsonError(message: string, status = 400) {
  return NextResponse.json({ error: message }, { status });
}

export async function requireProfile(
  roles?: UserRole[],
): Promise<{ profile: Profile } | { response: NextResponse }> {
  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();
  if (authError || !user) {
    return { response: jsonError("Authentication required.", 401) };
  }
  const { data: profile, error } = await supabase
    .from("profiles")
    .select("*")
    .eq("id", user.id)
    .single();
  if (error || !profile) {
    return { response: jsonError("User profile not found.", 403) };
  }
  const typedProfile = profile as Profile;
  if (roles && !roles.includes(typedProfile.role)) {
    return { response: jsonError("This account is not permitted to perform this action.", 403) };
  }
  return { profile: typedProfile };
}

export function isResponse(
  result: { profile: Profile } | { response: NextResponse },
): result is { response: NextResponse } {
  return "response" in result;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}
