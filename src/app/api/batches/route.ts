import { randomInt, randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import {
  isFiniteNumber,
  isRecord,
  isResponse,
  jsonError,
  requireProfile,
} from "@/lib/api";
import { matchDispatch } from "@/lib/dispatchMatcher";
import { evaluateFoodSafety } from "@/lib/safetyEngine";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient as createSessionClient } from "@/lib/supabase/server";
import type {
  DishCategory,
  DishInput,
  HygieneInput,
  StorageType,
} from "@/lib/types";

export const runtime = "nodejs";

const categories: DishCategory[] = [
  "rice_meat",
  "oil_curry",
  "raw_dairy",
  "bread_dry",
  "sweets",
];
const storageTypes: StorageType[] = [
  "ac_chafing",
  "ac_covered",
  "refrigerated",
  "open_lawn_covered",
  "open_uncovered",
];

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const history = url.searchParams.get("history") === "all";
    const rawOffset = url.searchParams.get("offset") ?? "0";
    const offset = Number(rawOffset);
    if (!Number.isSafeInteger(offset) || offset < 0 || offset > 1_000_000) {
      return jsonError("offset must be a non-negative integer.", 400);
    }
    const admin = createAdminClient();
    const sessionClient = await createSessionClient();
    const { data: { user } } = await sessionClient.auth.getUser();
    let profile: { role: string; hub_id: string | null } | null = null;
    if (user) {
      const { data } = await sessionClient
        .from("profiles")
        .select("role,hub_id")
        .eq("id", user.id)
        .maybeSingle();
      profile = data;
    }
    const since = new Date(Date.now() - 7 * 24 * 60 * 60_000).toISOString();
    let query = admin
      .from("food_batches")
      .select(
        "id,donor_id,venue_name,address_text,lat,lng,hours_since_cooked,storage_type,hygiene_sealed,hygiene_clean_utensils,hygiene_dairy_separated,ambient_temp_c,overall_verdict,safe_until,total_safe_servings,discarded_items_count,status,created_at,qr_token,dropoff_pin,batch_dishes(id,name,category,estimated_servings,ai_confidence,source,safety_status,safety_reason),dispatches(id,hub_id,rider_id,required_vehicle,distance_km,eta_minutes,feasibility_score,safety_gate_confirmed,status,picked_up_at,delivered_at,created_at,hubs(id,name,area,lat,lng,is_open_night,current_demand_meals,contact_desk)),custody_logs(id,event_type,actor_role,notes,created_at)",
      )
      .order("created_at", { ascending: false })
      .range(offset, offset + 99);
    if (!history) {
      query = query.or(`status.in.(OPEN,ASSIGNED,IN_TRANSIT),created_at.gte.${since}`);
    }
    const { data, error } = await query;
    if (error) throw error;
    const batches = (data ?? []).map((batch) => {
      const { qr_token, dropoff_pin, ...publicBatch } = batch;
      const isAssignedForHandover = Boolean(
        user &&
          profile &&
          (profile.role === "hub_manager" ||
            (batch.dispatches ?? []).some((dispatch) =>
              dispatch.rider_id === user.id && dispatch.status !== "OPEN",
            )),
      );
      return isAssignedForHandover
        ? { ...publicBatch, qr_token, dropoff_pin }
        : publicBatch;
    });
    return NextResponse.json({
      batches,
      nextOffset: data?.length === 100 ? offset + 100 : null,
    });
  } catch (error) {
    console.error("GET /api/batches failed", error);
    return jsonError("Could not load batches.", 500);
  }
}

export async function POST(request: Request) {
  const authorization = await requireProfile(["donor"]);
  if (isResponse(authorization)) return authorization.response;

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return jsonError("Request body must be valid JSON.");
  }
  if (!isRecord(payload) || !Array.isArray(payload.dishes)) {
    return jsonError("A batch object with at least one dish is required.");
  }
  const {
    venue_name,
    address_text,
    lat,
    lng,
    thumbnail_base64,
    hours_since_cooked,
    storage_type,
    hygiene,
  } = payload;
  if (
    typeof venue_name !== "string" ||
    !venue_name.trim() ||
    typeof address_text !== "string" ||
    !address_text.trim() ||
    !isFiniteNumber(lat) ||
    lat < -90 ||
    lat > 90 ||
    !isFiniteNumber(lng) ||
    lng < -180 ||
    lng > 180 ||
    (thumbnail_base64 !== undefined &&
      thumbnail_base64 !== null &&
      (typeof thumbnail_base64 !== "string" ||
        thumbnail_base64.length === 0 ||
        thumbnail_base64.length > 153600)) ||
    !isFiniteNumber(hours_since_cooked) ||
    hours_since_cooked < 0 ||
    typeof storage_type !== "string" ||
    !storageTypes.includes(storage_type as StorageType) ||
    !isRecord(hygiene) ||
    typeof hygiene.hygiene_sealed !== "boolean" ||
    typeof hygiene.hygiene_clean_utensils !== "boolean" ||
    typeof hygiene.hygiene_dairy_separated !== "boolean"
  ) {
    return jsonError("Batch location, food handling, and hygiene details are invalid.");
  }

  const dishes: DishInput[] = [];
  for (const dish of payload.dishes) {
    if (
      !isRecord(dish) ||
      typeof dish.name !== "string" ||
      typeof dish.category !== "string" ||
      !categories.includes(dish.category as DishCategory) ||
      !Number.isInteger(dish.estimated_servings) ||
      (dish.estimated_servings as number) < 0 ||
      (dish.ai_confidence !== undefined &&
        (typeof dish.ai_confidence !== "number" ||
          !Number.isFinite(dish.ai_confidence) ||
          dish.ai_confidence < 0 ||
          dish.ai_confidence > 1)) ||
      (dish.source !== undefined &&
        dish.source !== "ai_detected" &&
        dish.source !== "manual_user")
    ) {
      return jsonError("One or more dish entries are invalid.");
    }
    dishes.push({
      name: dish.name,
      category: dish.category as DishCategory,
      estimated_servings: dish.estimated_servings as number,
      ai_confidence: (dish.ai_confidence as number | undefined) ?? 1,
      source: (dish.source as DishInput["source"] | undefined) ?? "manual_user",
    });
  }
  if (dishes.length === 0) return jsonError("At least one dish is required.");

  const typedHygiene: HygieneInput = {
    hygiene_sealed: hygiene.hygiene_sealed,
    hygiene_clean_utensils: hygiene.hygiene_clean_utensils,
    hygiene_dairy_separated: hygiene.hygiene_dairy_separated,
  };
  let triage;
  try {
    triage = evaluateFoodSafety({
      dishes,
      hoursSinceCooked: hours_since_cooked,
      storageType: storage_type as StorageType,
      hygiene: typedHygiene,
    });
  } catch (error) {
    return jsonError(error instanceof Error ? error.message : "Food safety evaluation failed.");
  }
  if (triage.overall_verdict === "BLOCKED") {
    return NextResponse.json(
      { error: "No dishes pass the safety gate.", triage },
      { status: 422 },
    );
  }
  if (
    thumbnail_base64 &&
    !/^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=\r\n]+$/.test(thumbnail_base64)
  ) {
    return jsonError("Thumbnail must be an image data URL.");
  }

  try {
    const admin = createAdminClient();
    const { data: hubs, error: hubsError } = await admin
      .from("hubs")
      .select("*")
      .eq("is_verified", true);
    if (hubsError) throw hubsError;
    const safeUntil = new Date(
      Date.now() + triage.safe_until_minutes * 60_000,
    ).toISOString();
    const match = matchDispatch({
      origin: { lat, lng },
      hubs: hubs ?? [],
      servings: triage.total_safe_servings,
      safeUntilMinutes: triage.safe_until_minutes,
    });
    if (!match) {
      return NextResponse.json(
        { error: "No open hub can receive this batch within its safe window.", triage },
        { status: 422 },
      );
    }

    const { data: batch, error: batchError } = await admin
      .from("food_batches")
      .insert({
        donor_id: authorization.profile.id,
        venue_name: venue_name.trim(),
        address_text: address_text.trim(),
        lat,
        lng,
        thumbnail_base64: thumbnail_base64 ?? null,
        hours_since_cooked,
        storage_type,
        ...typedHygiene,
        overall_verdict: triage.overall_verdict,
        safe_until: safeUntil,
        total_safe_servings: triage.total_safe_servings,
        discarded_items_count: triage.discarded_items_count,
        status: "OPEN",
        pickup_pin: randomInt(0, 10000).toString().padStart(4, "0"),
        dropoff_pin: randomInt(0, 10000).toString().padStart(4, "0"),
        qr_token: randomUUID(),
      })
      .select("*")
      .single();
    if (batchError) throw batchError;

    try {
      const { error: dishesError } = await admin.from("batch_dishes").insert(
        triage.dishes.map((dish) => ({
          batch_id: batch.id,
          name: dish.name,
          category: dish.category,
          estimated_servings: dish.estimated_servings,
          ai_confidence: dish.ai_confidence,
          source: dish.source,
          safety_status: dish.safety_status,
          safety_reason: dish.safety_reason,
        })),
      );
      if (dishesError) throw dishesError;

      const { data: dispatch, error: dispatchError } = await admin
        .from("dispatches")
        .insert({
          batch_id: batch.id,
          hub_id: match.hub.id,
          required_vehicle: match.required_vehicle,
          distance_km: match.distance_km,
          eta_minutes: match.eta_minutes,
          feasibility_score: match.feasibility_score,
        })
        .select("*")
        .single();
      if (dispatchError) throw dispatchError;

      const { error: logError } = await admin.from("custody_logs").insert([
        {
          batch_id: batch.id,
          event_type: "BATCH_CREATED",
          actor_role: "donor",
          notes: `Batch routed to ${match.hub.name}.`,
        },
        {
          batch_id: batch.id,
          event_type: "SAFETY_CHECKED",
          actor_role: "system",
          notes: `${triage.overall_verdict}: ${triage.total_safe_servings} servings passed the safety gate.`,
        },
      ]);
      if (logError) throw logError;

      return NextResponse.json(
        { batch, dishes: triage.dishes, dispatch, hub: match.hub, triage },
        { status: 201 },
      );
    } catch (error) {
      const { error: cleanupError } = await admin
        .from("food_batches")
        .delete()
        .eq("id", batch.id);
      if (cleanupError) {
        console.error("Failed to clean up incomplete batch", cleanupError);
      }
      throw error;
    }
  } catch (error) {
    console.error("POST /api/batches failed", error);
    return jsonError("Batch could not be saved.", 500);
  }
}
