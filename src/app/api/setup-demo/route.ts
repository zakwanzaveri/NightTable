import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { matchDispatch } from "@/lib/dispatchMatcher";
import { jsonError } from "@/lib/api";
import type { Hub } from "@/lib/types";

export const runtime = "nodejs";

const demoPassword = "NightTable123!";
const demoAccounts = [
  { email: "donor@nighttable.pk", full_name: "NightTable Demo Donor", role: "donor" as const },
  { email: "rider@nighttable.pk", full_name: "NightTable Demo Rider", role: "rider" as const },
  { email: "hub@nighttable.pk", full_name: "NightTable Demo Hub Manager", role: "hub_manager" as const },
];

const hubSeeds = [
  { name: "JPMC Attendant Desk", area: "Jamshed Town", lat: 24.8520, lng: 67.0445 },
  { name: "Civil Hospital Night Gate", area: "Saddar", lat: 24.8588, lng: 67.0102 },
  { name: "SIUT Relief Point", area: "Saddar", lat: 24.8568, lng: 67.0085 },
  { name: "Abbasi Shaheed Pantry", area: "Nazimabad", lat: 24.9182, lng: 67.0308 },
  { name: "Bahadurabad Community Hub", area: "Bahadurabad", lat: 24.8824, lng: 67.0688 },
  { name: "Korangi Night Shelter", area: "Korangi", lat: 24.8350, lng: 67.1310 },
];

export async function POST() {
  try {
    const admin = createAdminClient();
    const { data: listedUsers, error: listError } =
      await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
    if (listError) throw listError;

    const hubRows = [];
    for (const seed of hubSeeds) {
      const { data: existing, error } = await admin
        .from("hubs")
        .select("*")
        .eq("name", seed.name)
        .maybeSingle();
      if (error) throw error;
      if (existing) {
        const { data: updatedHub, error: updateError } = await admin
          .from("hubs")
          .update({
            area: seed.area,
            lat: seed.lat,
            lng: seed.lng,
            is_verified: true,
          })
          .eq("id", existing.id)
          .select("*")
          .single();
        if (updateError) throw updateError;
        hubRows.push(updatedHub as Hub);
        continue;
      }
      const { data: createdHub, error: insertError } = await admin
        .from("hubs")
        .insert({ ...seed, is_verified: true })
        .select("*")
        .single();
      if (insertError) throw insertError;
      hubRows.push(createdHub as Hub);
    }

    const jpmc = hubRows.find((hub) => hub.name === "JPMC Attendant Desk");
    if (!jpmc) throw new Error("The JPMC demo hub could not be ensured.");

    const accounts: Array<{ email: string; id: string }> = [];
    for (const account of demoAccounts) {
      const existing = listedUsers.users.find(
        (user) => user.email?.toLowerCase() === account.email,
      );
      let userId: string;
      if (existing) {
        const { data, error } = await admin.auth.admin.updateUserById(existing.id, {
          password: demoPassword,
          email_confirm: true,
        });
        if (error) throw error;
        userId = data.user.id;
      } else {
        const { data, error } = await admin.auth.admin.createUser({
          email: account.email,
          password: demoPassword,
          email_confirm: true,
        });
        if (error || !data.user) throw error ?? new Error("Demo account creation failed.");
        userId = data.user.id;
      }
      const { error: profileError } = await admin.from("profiles").upsert(
        {
          id: userId,
          full_name: account.full_name,
          role: account.role,
          vehicle_type: "van",
          hub_id: account.role === "hub_manager" ? jpmc.id : null,
        },
        { onConflict: "id" },
      );
      if (profileError) throw profileError;
      accounts.push({ email: account.email, id: userId });
    }

    const { count, error: countError } = await admin
      .from("food_batches")
      .select("id", { count: "exact", head: true });
    if (countError) throw countError;
    let sampleCreated = false;
    if ((count ?? 0) === 0) {
      const donor = accounts.find((account) => account.email === "donor@nighttable.pk");
      if (!donor) throw new Error("The demo donor account could not be ensured.");
      const match = matchDispatch({
        origin: { lat: 24.867, lng: 67.052 },
        hubs: hubRows,
        servings: 52,
        safeUntilMinutes: 155,
      });
      if (!match) throw new Error("No suitable open hub is available for the sample dispatch.");

      const { data: batch, error: batchError } = await admin
        .from("food_batches")
        .insert({
          donor_id: donor.id,
          venue_name: "Garden East Community Kitchen",
          address_text: "Garden East, Karachi",
          lat: 24.867,
          lng: 67.052,
          hours_since_cooked: 1.25,
          storage_type: "ac_chafing",
          overall_verdict: "SAFE",
          safe_until: new Date(Date.now() + 155 * 60_000).toISOString(),
          total_safe_servings: 52,
          discarded_items_count: 0,
          status: "OPEN",
          pickup_pin: "4812",
          dropoff_pin: "7391",
          qr_token: crypto.randomUUID(),
        })
        .select("id")
        .single();
      if (batchError) throw batchError;

      const { error: dishesError } = await admin.from("batch_dishes").insert([
        {
          batch_id: batch.id,
          name: "Chicken Biryani",
          category: "rice_meat",
          estimated_servings: 52,
          ai_confidence: 0.97,
          source: "ai_detected",
          safety_status: "SAFE",
          safety_reason: "Within the estimated safe holding window.",
        },
      ]);
      if (dishesError) throw dishesError;

      const { error: dispatchError } = await admin
        .from("dispatches")
        .insert({
          batch_id: batch.id,
          hub_id: match.hub.id,
          required_vehicle: match.required_vehicle,
          distance_km: match.distance_km,
          eta_minutes: match.eta_minutes,
          feasibility_score: match.feasibility_score,
        });
      if (dispatchError) throw dispatchError;

      const { error: logError } = await admin.from("custody_logs").insert([
        {
          batch_id: batch.id,
          event_type: "BATCH_CREATED",
          actor_role: "donor",
          notes: `Sample batch routed to ${match.hub.name}.`,
        },
        {
          batch_id: batch.id,
          event_type: "SAFETY_CHECKED",
          actor_role: "system",
          notes: "SAFE: 52 servings passed the safety gate.",
        },
      ]);
      if (logError) throw logError;
      sampleCreated = true;
    }

    return NextResponse.json({
      ok: true,
      accounts: accounts.map(({ email, id }) => ({ email, id })),
      hubs_ensured: hubRows.length,
      sample_dispatch_created: sampleCreated,
    });
  } catch (error) {
    console.error("POST /api/setup-demo failed", error);
    return jsonError("Demo setup failed. Check database schema and server configuration.", 500);
  }
}
