import { NextResponse } from "next/server";
import {
  isFiniteNumber,
  isRecord,
  isResponse,
  jsonError,
  requireProfile,
} from "@/lib/api";
import { createAdminClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";

export async function GET() {
  try {
    const admin = createAdminClient();
    const { data, error } = await admin
      .from("hubs")
      .select("id,name,area,lat,lng,is_open_night,capacity_meals,current_demand_meals,contact_desk,is_verified,created_at")
      .eq("is_verified", true)
      .order("name");
    if (error) throw error;
    return NextResponse.json({ hubs: data });
  } catch (error) {
    console.error("GET /api/hubs failed", error);
    return jsonError("Could not load hubs.", 500);
  }
}

export async function POST(request: Request) {
  const authorization = await requireProfile(["hub_manager"]);
  if (isResponse(authorization)) return authorization.response;
  if (!authorization.profile.hub_id) {
    return jsonError("This manager is not assigned to a hub.", 403);
  }
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return jsonError("Request body must be valid JSON.");
  }
  if (
    !isRecord(payload) ||
    typeof payload.name !== "string" ||
    !payload.name.trim() ||
    typeof payload.area !== "string" ||
    !payload.area.trim() ||
    !isFiniteNumber(payload.lat) ||
    payload.lat < -90 ||
    payload.lat > 90 ||
    !isFiniteNumber(payload.lng) ||
    payload.lng < -180 ||
    payload.lng > 180 ||
    (payload.contact_desk !== undefined && typeof payload.contact_desk !== "string") ||
    (payload.is_open_night !== undefined && typeof payload.is_open_night !== "boolean") ||
    (payload.capacity_meals !== undefined &&
      (!Number.isInteger(payload.capacity_meals) || (payload.capacity_meals as number) < 1))
  ) {
    return jsonError("Hub name, area, coordinates, and valid capacity are required.");
  }

  try {
    const admin = createAdminClient();
    const { data, error } = await admin
      .from("hubs")
      .insert({
        name: payload.name.trim(),
        area: payload.area.trim(),
        lat: payload.lat,
        lng: payload.lng,
        contact_desk: payload.contact_desk ?? null,
        capacity_meals: payload.capacity_meals ?? 150,
        current_demand_meals: 0,
        is_open_night: payload.is_open_night ?? true,
        is_verified: true,
      })
      .select("id,name,area,lat,lng,is_open_night,capacity_meals,current_demand_meals,contact_desk,is_verified,created_at")
      .single();
    if (error) throw error;
    return NextResponse.json({ hub: data }, { status: 201 });
  } catch (error) {
    console.error("POST /api/hubs failed", error);
    return jsonError("Hub could not be onboarded.", 500);
  }
}

export async function PATCH(request: Request) {
  const authorization = await requireProfile(["hub_manager"]);
  if (isResponse(authorization)) return authorization.response;
  if (!authorization.profile.hub_id) {
    return jsonError("This manager is not assigned to a hub.", 403);
  }
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return jsonError("Request body must be valid JSON.");
  }
  if (!isRecord(payload) || typeof payload.hubId !== "string") {
    return jsonError("hubId is required.");
  }
  const updates: {
    is_open_night?: boolean;
    current_demand_meals?: number;
  } = {};
  if (payload.is_open_night !== undefined) {
    if (typeof payload.is_open_night !== "boolean") {
      return jsonError("is_open_night must be a boolean.");
    }
    updates.is_open_night = payload.is_open_night;
  }
  if (payload.current_demand_meals !== undefined) {
    if (
      !Number.isInteger(payload.current_demand_meals) ||
      (payload.current_demand_meals as number) < 0
    ) {
      return jsonError("current_demand_meals must be a non-negative integer.");
    }
    updates.current_demand_meals = payload.current_demand_meals as number;
  }
  if (Object.keys(updates).length === 0) {
    return jsonError("Provide is_open_night or current_demand_meals to update.");
  }

  try {
    const admin = createAdminClient();
    const { data: currentHub, error: currentError } = await admin
      .from("hubs")
      .select("id")
      .eq("id", payload.hubId)
      .eq("is_verified", true)
      .maybeSingle();
    if (currentError) throw currentError;
    if (!currentHub) return jsonError("Hub not found.", 404);
    const query = admin
      .from("hubs")
      .update(updates)
      .eq("id", payload.hubId)
      .eq("is_verified", true);
    const { data, error } = await query
      .select("id,name,area,lat,lng,is_open_night,capacity_meals,current_demand_meals,contact_desk,is_verified,created_at")
      .maybeSingle();
    if (error) throw error;
    if (!data) return jsonError("Hub not found.", 404);
    return NextResponse.json({ hub: data });
  } catch (error) {
    console.error("PATCH /api/hubs failed", error);
    return jsonError("Hub could not be updated.", 500);
  }
}
