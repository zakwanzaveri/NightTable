import { NextResponse } from "next/server";
import { isRecord, isResponse, jsonError, requireProfile } from "@/lib/api";
import { createAdminClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const authorization = await requireProfile(["rider"]);
  if (isResponse(authorization)) return authorization.response;
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return jsonError("Request body must be valid JSON.");
  }
  if (
    !isRecord(payload) ||
    typeof payload.dispatchId !== "string" ||
    typeof payload.pickupPin !== "string" ||
    !/^\d{4}$/.test(payload.pickupPin) ||
    typeof payload.safetyGateConfirmed !== "boolean"
  ) {
    return jsonError("dispatchId, a four-digit pickupPin, and safetyGateConfirmed are required.");
  }

  try {
    const admin = createAdminClient();
    const { data: dispatch, error: dispatchError } = await admin
      .from("dispatches")
      .select("id,batch_id,rider_id,status")
      .eq("id", payload.dispatchId)
      .maybeSingle();
    if (dispatchError) throw dispatchError;
    if (
      !dispatch ||
      dispatch.status !== "ASSIGNED" ||
      dispatch.rider_id !== authorization.profile.id
    ) {
      return jsonError("This dispatch is not assigned to you.", 403);
    }
    const { data: batch, error: batchError } = await admin
      .from("food_batches")
      .select("id,pickup_pin,discarded_items_count,status")
      .eq("id", dispatch.batch_id)
      .single();
    if (batchError) throw batchError;
    if (batch.pickup_pin !== payload.pickupPin) {
      return jsonError("Pickup PIN does not match.", 403);
    }
    if (batch.discarded_items_count > 0 && !payload.safetyGateConfirmed) {
      return jsonError("Confirm the discarded items safety gate before pickup.", 422);
    }

    const now = new Date().toISOString();
    const { data: updatedDispatch, error: updateError } = await admin
      .from("dispatches")
      .update({ status: "IN_TRANSIT", picked_up_at: now })
      .eq("id", dispatch.id)
      .eq("rider_id", authorization.profile.id)
      .eq("status", "ASSIGNED")
      .select("*")
      .maybeSingle();
    if (updateError) throw updateError;
    if (!updatedDispatch) return jsonError("Dispatch status changed; pickup was not recorded.", 409);
    const { data: updatedBatch, error: batchUpdateError } = await admin
      .from("food_batches")
      .update({ status: "IN_TRANSIT" })
      .eq("id", batch.id)
      .eq("status", "ASSIGNED")
      .select("id,status")
      .maybeSingle();
    if (batchUpdateError || !updatedBatch) {
      const { error: rollbackError } = await admin
        .from("dispatches")
        .update({ status: "ASSIGNED", picked_up_at: null })
        .eq("id", dispatch.id)
        .eq("status", "IN_TRANSIT");
      if (rollbackError) console.error("Failed to roll back pickup status", rollbackError);
      if (batchUpdateError) throw batchUpdateError;
      return jsonError("Batch status changed; pickup could not be completed.", 409);
    }

    const { error: logError } = await admin.from("custody_logs").insert({
      batch_id: batch.id,
      event_type: "PICKED_UP",
      actor_role: "rider",
      notes: `Pickup confirmed by rider ${authorization.profile.id}.`,
    });
    if (logError) throw logError;
    return NextResponse.json({ dispatch: updatedDispatch, batch: updatedBatch });
  } catch (error) {
    console.error("POST /api/dispatches/pickup failed", error);
    return jsonError("Pickup could not be recorded.", 500);
  }
}
