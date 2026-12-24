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
  if (!isRecord(payload) || typeof payload.dispatchId !== "string") {
    return jsonError("dispatchId is required.");
  }

  try {
    const admin = createAdminClient();
    const { data: openDispatch, error: lookupError } = await admin
      .from("dispatches")
      .select("id,batch_id,required_vehicle,status")
      .eq("id", payload.dispatchId)
      .eq("status", "OPEN")
      .maybeSingle();
    if (lookupError) throw lookupError;
    if (!openDispatch) return jsonError("Dispatch is no longer available.", 409);
    if (openDispatch.required_vehicle !== authorization.profile.vehicle_type) {
      return jsonError("Your registered vehicle does not meet this dispatch requirement.", 403);
    }

    const { data: claimed, error: claimError } = await admin
      .from("dispatches")
      .update({ status: "ASSIGNED", rider_id: authorization.profile.id })
      .eq("id", openDispatch.id)
      .eq("status", "OPEN")
      .select("*")
      .maybeSingle();
    if (claimError) throw claimError;
    if (!claimed) return jsonError("Dispatch was claimed by another rider.", 409);

    const { data: batch, error: batchError } = await admin
      .from("food_batches")
      .update({ status: "ASSIGNED" })
      .eq("id", openDispatch.batch_id)
      .eq("status", "OPEN")
      .select("id,status")
      .maybeSingle();
    if (batchError || !batch) {
      const { error: rollbackError } = await admin
        .from("dispatches")
        .update({ status: "OPEN", rider_id: null })
        .eq("id", claimed.id)
        .eq("rider_id", authorization.profile.id)
        .eq("status", "ASSIGNED");
      if (rollbackError) console.error("Failed to roll back dispatch claim", rollbackError);
      if (batchError) throw batchError;
      return jsonError("Batch is no longer available for assignment.", 409);
    }

    const { error: logError } = await admin.from("custody_logs").insert({
      batch_id: openDispatch.batch_id,
      event_type: "DISPATCH_CLAIMED",
      actor_role: "rider",
      notes: `Claimed by rider ${authorization.profile.id}.`,
    });
    if (logError) throw logError;

    return NextResponse.json({ dispatch: claimed, batch });
  } catch (error) {
    console.error("POST /api/dispatches/claim failed", error);
    return jsonError("Dispatch could not be claimed.", 500);
  }
}
