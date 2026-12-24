import { NextResponse } from "next/server";
import { isRecord, isResponse, jsonError, requireProfile } from "@/lib/api";
import { createAdminClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const authorization = await requireProfile(["rider", "hub_manager"]);
  if (isResponse(authorization)) return authorization.response;
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return jsonError("Request body must be valid JSON.");
  }
  if (!isRecord(payload)) return jsonError("Request body must be a JSON object.");
  const hasQrToken = typeof payload.qrToken === "string" && payload.qrToken.length > 0;
  const hasPin =
    typeof payload.dropoffPin === "string" &&
    /^\d{4}$/.test(payload.dropoffPin) &&
    typeof payload.batchId === "string";
  if (!hasQrToken && !hasPin) {
    return jsonError("Provide a qrToken or a four-digit dropoffPin with batchId.");
  }

  try {
    const admin = createAdminClient();
    let batchQuery = admin
      .from("food_batches")
      .select("id,dropoff_pin,qr_token,safe_until,status,total_safe_servings");
    batchQuery = hasQrToken
      ? batchQuery.eq("qr_token", payload.qrToken as string)
      : batchQuery.eq("id", payload.batchId as string).eq("dropoff_pin", payload.dropoffPin as string);
    const { data: batch, error: batchError } = await batchQuery.maybeSingle();
    if (batchError) throw batchError;
    if (!batch) return jsonError("Handover credential did not match.", 403);
    if (batch.status !== "IN_TRANSIT") {
      return jsonError("Batch must be in transit before handover.", 409);
    }
    if (!batch.safe_until || Date.now() >= new Date(batch.safe_until).getTime()) {
      return jsonError("The estimated safe window has expired.", 422);
    }

    const { data: dispatch, error: dispatchError } = await admin
      .from("dispatches")
      .select("id,hub_id,rider_id,status")
      .eq("batch_id", batch.id)
      .maybeSingle();
    if (dispatchError) throw dispatchError;
    if (!dispatch || dispatch.status !== "IN_TRANSIT") {
      return jsonError("Active dispatch was not found for this batch.", 409);
    }
    if (
      authorization.profile.role === "rider" &&
      dispatch.rider_id !== authorization.profile.id
    ) {
      return jsonError("This handover is assigned to another rider.", 403);
    }
    if (authorization.profile.role === "hub_manager" && !authorization.profile.hub_id) {
      return jsonError("This manager is not assigned to a hub.", 403);
    }
    if (
      authorization.profile.role === "hub_manager" &&
      (typeof payload.hubId !== "string" || payload.hubId !== dispatch.hub_id)
    ) {
      return jsonError("Select the destination hub before verifying this handover.", 403);
    }

    const deliveredAt = new Date().toISOString();
    const { data: updatedDispatch, error: updateDispatchError } = await admin
      .from("dispatches")
      .update({ status: "DELIVERED", delivered_at: deliveredAt })
      .eq("id", dispatch.id)
      .eq("status", "IN_TRANSIT")
      .select("id,status,hub_id")
      .maybeSingle();
    if (updateDispatchError || !updatedDispatch) {
      if (updateDispatchError) throw updateDispatchError;
      return jsonError("Dispatch status changed; handover was not completed.", 409);
    }
    const { data: deliveredBatch, error: deliverError } = await admin
      .from("food_batches")
      .update({ status: "DELIVERED" })
      .eq("id", batch.id)
      .eq("status", "IN_TRANSIT")
      .gt("safe_until", deliveredAt)
      .select("id,status,total_safe_servings")
      .maybeSingle();
    if (deliverError || !deliveredBatch) {
      const { error: rollbackError } = await admin
        .from("dispatches")
        .update({ status: "IN_TRANSIT", delivered_at: null })
        .eq("id", dispatch.id)
        .eq("status", "DELIVERED");
      if (rollbackError) console.error("Failed to roll back handover status", rollbackError);
      if (deliverError) throw deliverError;
      return jsonError("Batch status changed or safe window expired.", 409);
    }

    const { data: hub, error: hubError } = await admin
      .from("hubs")
      .select("id,current_demand_meals")
      .eq("id", dispatch.hub_id)
      .single();
    if (hubError) throw hubError;
    const nextDemand = Math.max(0, hub.current_demand_meals - batch.total_safe_servings);
    const { error: demandError } = await admin
      .from("hubs")
      .update({ current_demand_meals: nextDemand })
      .eq("id", hub.id);
    if (demandError) throw demandError;
    const { error: logError } = await admin.from("custody_logs").insert({
      batch_id: batch.id,
      event_type: "HANDOVER_VERIFIED",
      actor_role: authorization.profile.role,
      notes: `Handover verified at hub ${hub.id}.`,
    });
    if (logError) throw logError;

    return NextResponse.json({ batch: deliveredBatch, dispatch: updatedDispatch });
  } catch (error) {
    console.error("POST /api/verify-handover failed", error);
    return jsonError("Handover could not be verified.", 500);
  }
}
