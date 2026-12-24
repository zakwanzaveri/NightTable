"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowRight, CheckCircle2, Radio, Truck } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import KarachiMap from "@/components/KarachiMap";
import RoleGuard from "@/components/RoleGuard";
import SafeCountdown from "@/components/SafeCountdown";
import { useI18n } from "@/lib/i18n";
import { createClient } from "@/lib/supabase/client";
import type { BatchDish, Dispatch, FoodBatch, Hub, VehicleType } from "@/lib/types";

interface RiderDispatch extends Dispatch {
  hubs: Hub | Hub[] | null;
}

interface RiderBatch extends Omit<FoodBatch, "pickup_pin" | "dropoff_pin" | "qr_token"> {
  qr_token?: string;
  dropoff_pin?: string;
  batch_dishes: BatchDish[];
  dispatches: RiderDispatch[];
}

interface Mission {
  batch: RiderBatch;
  dispatch: RiderDispatch;
  hub: Hub | null;
}

function firstHub(value: RiderDispatch["hubs"]): Hub | null {
  return Array.isArray(value) ? value[0] ?? null : value;
}

function mapLink(lat: number, lng: number) {
  return `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`;
}

export default function RiderPage() {
  const { t } = useI18n();
  const [batches, setBatches] = useState<RiderBatch[]>([]);
  const [allHubs, setAllHubs] = useState<Hub[]>([]);
  const [userId, setUserId] = useState<string | null>(null);
  const [vehicle, setVehicle] = useState<VehicleType>("van");
  const [pickupPin, setPickupPin] = useState("");
  const [safetyConfirmed, setSafetyConfirmed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [realtime, setRealtime] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");

  const refresh = useCallback(async (showLoading = true) => {
    if (showLoading) setLoading(true);
    try {
      const supabase = createClient();
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) {
        setUserId(null);
        setBatches([]);
        return;
      }
      setUserId(user.id);
      const { data: profile, error: profileError } = await supabase
        .from("profiles")
        .select("vehicle_type")
        .eq("id", user.id)
        .maybeSingle();
      if (profileError) throw profileError;
      setVehicle(profile?.vehicle_type === "bike" ? "bike" : "van");

      const [batchResponse, hubsResponse] = await Promise.all([
        fetch("/api/batches"),
        fetch("/api/hubs"),
      ]);
      if (!batchResponse.ok || !hubsResponse.ok) throw new Error(t("requestError"));
      const [batchResult, hubsResult] = (await Promise.all([
        batchResponse.json(),
        hubsResponse.json(),
      ])) as [{ batches?: RiderBatch[] }, { hubs?: Hub[] }];
      setBatches(batchResult.batches ?? []);
      setAllHubs(hubsResult.hubs ?? []);
      setErrorMessage("");
    } catch {
      setErrorMessage(t("requestError"));
    } finally {
      if (showLoading) setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    const timer = window.setTimeout(() => void refresh(), 0);
    const supabase = createClient();
    const channel = supabase
      .channel("rider-missions")
      .on("postgres_changes", { event: "*", schema: "public", table: "dispatches" }, () => {
        void refresh(false);
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "food_batches" }, () => {
        void refresh(false);
      })
      .subscribe((status) => setRealtime(status === "SUBSCRIBED"));
    return () => {
      window.clearTimeout(timer);
      void supabase.removeChannel(channel);
    };
  }, [refresh]);

  const missions = useMemo<Mission[]>(() => batches.flatMap((batch) =>
    (batch.dispatches ?? []).map((dispatch) => ({ batch, dispatch, hub: firstHub(dispatch.hubs) })),
  ), [batches]);
  const active = missions.find(({ dispatch }) =>
    dispatch.rider_id === userId && (dispatch.status === "ASSIGNED" || dispatch.status === "IN_TRANSIT"),
  );
  const openTasks = missions.filter(({ dispatch, hub, batch }) =>
    dispatch.status === "OPEN" &&
    dispatch.required_vehicle === vehicle &&
    batch.status === "OPEN" &&
    Boolean(hub?.is_open_night),
  );

  async function changeVehicle(nextVehicle: VehicleType) {
    if (!userId || nextVehicle === vehicle) return;
    setBusy(true);
    setErrorMessage("");
    try {
      const { error } = await createClient()
        .from("profiles")
        .update({ vehicle_type: nextVehicle })
        .eq("id", userId);
      if (error) throw error;
      setVehicle(nextVehicle);
    } catch {
      setErrorMessage(t("vehicleChangeError"));
    } finally {
      setBusy(false);
    }
  }

  async function performAction(url: string, payload: Record<string, unknown>) {
    setBusy(true);
    setErrorMessage("");
    try {
      const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!response.ok) throw new Error(t("requestError"));
      setPickupPin("");
      setSafetyConfirmed(false);
      await refresh(false);
    } catch {
      setErrorMessage(t("requestError"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <RoleGuard requiredRole="rider">
    <main className="min-h-screen">
      <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:py-12">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-sm font-bold text-emerald-800">{t("navRider")}</p>
            <h1 className="mt-1 text-3xl font-extrabold text-slate-950">{t("riderWorkspace")}</h1>
          </div>
          <span className={`inline-flex items-center gap-2 rounded-full px-3 py-2 text-sm font-bold ${realtime ? "bg-emerald-50 text-emerald-800" : "bg-slate-100 text-slate-600"}`}>
            <Radio size={16} /> {t(realtime ? "connectionLive" : "connectionOffline")}
          </span>
        </div>

        {loading ? (
          <div className="mt-8 rounded-3xl bg-white p-8 text-slate-500">{t("loadingData")}</div>
        ) : (
          <>
            <div className="mt-6 flex flex-wrap items-center gap-2 rounded-2xl border border-slate-200 bg-white p-3">
              <span className="mr-2 text-sm font-bold text-slate-700">{t("incomingVehicle")}:</span>
              {(["van", "bike"] as const).map((type) => (
                <button
                  type="button"
                  key={type}
                  disabled={busy}
                  onClick={() => void changeVehicle(type)}
                  aria-pressed={vehicle === type}
                  className={`min-h-11 rounded-xl px-4 text-sm font-bold transition ${vehicle === type ? "bg-emerald-600 text-white" : "bg-slate-100 text-slate-700 hover:bg-emerald-50"}`}
                >
                  {t(type === "van" ? "fleetVan" : "bikeRider")}
                </button>
              ))}
            </div>

            {errorMessage && <p role="alert" className="mt-5 rounded-xl bg-rose-50 p-4 text-rose-800">{errorMessage}</p>}

            {active ? (
              <div className="mt-6 grid gap-5 lg:grid-cols-[0.95fr_1.05fr]">
                <section className="self-start rounded-3xl border border-slate-200 bg-white p-5 sm:p-7">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-sm font-bold text-emerald-800">{active.batch.venue_name}</p>
                      <h2 className="mt-1 text-xl font-extrabold text-slate-950">{active.hub?.name ?? t("destinationHub")}</h2>
                      <p className="mt-1 text-sm leading-6 text-slate-600">{active.batch.address_text}</p>
                    </div>
                    <span className="rounded-full bg-emerald-50 px-3 py-1 text-xs font-extrabold text-emerald-800">
                      {t(active.dispatch.status === "ASSIGNED" ? "dispatchAssigned" : "dispatchTransit")}
                    </span>
                  </div>
                  <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-slate-50 p-3">
                    <span className="text-sm font-bold text-slate-700">{active.batch.total_safe_servings} {t("safeServings")}</span>
                    <SafeCountdown safeUntil={active.batch.safe_until} compact />
                  </div>

                  {active.dispatch.status === "ASSIGNED" ? (
                    <>
                      <a
                        href={mapLink(active.batch.lat, active.batch.lng)}
                        target="_blank"
                        rel="noreferrer"
                        className="mt-4 inline-flex min-h-11 items-center gap-2 rounded-xl border border-emerald-200 px-4 text-sm font-bold text-emerald-800"
                      >
                        {t("openGoogleMaps")} <ArrowRight size={15} />
                      </a>
                      <div className="mt-5 rounded-2xl border border-slate-200 p-4">
                        <h3 className="font-extrabold text-slate-900">{t("packChecklist")}</h3>
                        <p className="mt-3 text-xs font-bold uppercase tracking-wide text-emerald-800">{t("readyItems")}</p>
                        {active.batch.batch_dishes.filter((dish) => dish.safety_status !== "DISCARD").map((dish) => (
                          <p key={dish.id} className="mt-2 flex items-center gap-2 text-sm text-slate-700">
                            <CheckCircle2 size={16} className="shrink-0 text-emerald-600" />
                            {dish.name} · {dish.estimated_servings}
                          </p>
                        ))}
                        {active.batch.discarded_items_count > 0 && (
                          <>
                            <p className="mt-4 text-xs font-bold uppercase tracking-wide text-rose-700">{t("discardItems")}</p>
                            {active.batch.batch_dishes.filter((dish) => dish.safety_status === "DISCARD").map((dish) => (
                              <p key={dish.id} className="mt-2 text-sm font-semibold text-rose-700">✕ {dish.name}</p>
                            ))}
                          </>
                        )}
                      </div>
                      <label className="mt-5 block text-sm font-bold text-slate-700">
                        {t("pickupPin")}
                        <input
                          className="field-control text-center font-mono text-3xl tracking-[0.35em]"
                          value={pickupPin}
                          onChange={(event) => setPickupPin(event.target.value.replace(/\D/g, "").slice(0, 4))}
                          inputMode="numeric"
                          maxLength={4}
                          autoComplete="one-time-code"
                        />
                      </label>
                      {active.batch.discarded_items_count > 0 && (
                        <label className="mt-4 flex gap-3 rounded-xl bg-amber-50 p-3 text-sm font-semibold text-amber-950">
                          <input type="checkbox" className="mt-1 size-4 accent-emerald-600" checked={safetyConfirmed} onChange={(event) => setSafetyConfirmed(event.target.checked)} />
                          {t("confirmRedRemoved")}
                        </label>
                      )}
                      <button
                        type="button"
                        disabled={busy || pickupPin.length !== 4 || (active.batch.discarded_items_count > 0 && !safetyConfirmed)}
                        onClick={() => void performAction("/api/dispatches/pickup", {
                          dispatchId: active.dispatch.id,
                          pickupPin,
                          safetyGateConfirmed: safetyConfirmed,
                        })}
                        className="mt-5 min-h-14 w-full rounded-xl bg-emerald-600 px-4 font-extrabold text-white disabled:opacity-50"
                      >
                        {t("sealedPickup")}
                      </button>
                    </>
                  ) : (
                    <div className="mt-5">
                      <p className="text-sm font-bold text-slate-800">{t("hubContact")}: {active.hub?.contact_desk ?? "—"}</p>
                      {active.hub && (
                        <a
                          href={mapLink(active.hub.lat, active.hub.lng)}
                          target="_blank"
                          rel="noreferrer"
                          className="mt-3 inline-flex min-h-11 items-center gap-2 rounded-xl border border-emerald-200 px-4 text-sm font-bold text-emerald-800"
                        >
                          {t("navigateToHub")} <ArrowRight size={15} />
                        </a>
                      )}
                      <div className="mt-5 grid justify-items-center gap-4 rounded-2xl bg-slate-50 p-5 sm:grid-cols-[1fr_auto] sm:items-center">
                        <div>
                          <p className="text-sm font-bold text-slate-700">{t("handoverQrPass")}</p>
                          <p className="mt-4 text-xs font-bold text-slate-500">{t("dropoffPinLabel")}</p>
                          <p className="mt-1 font-mono text-5xl font-black tracking-[0.25em] text-slate-950">
                            {active.batch.dropoff_pin ?? "----"}
                          </p>
                        </div>
                        {active.batch.qr_token ? (
                          <QRCodeSVG value={active.batch.qr_token} size={144} level="M" includeMargin />
                        ) : (
                          <p className="max-w-40 text-center text-sm text-slate-500">{t("requestError")}</p>
                        )}
                      </div>
                    </div>
                  )}
                </section>

                <section className="h-[420px] overflow-hidden rounded-3xl border border-slate-200 bg-white p-2 sm:h-[600px]">
                  {active.hub ? (
                    <KarachiMap
                      mode="dispatch"
                      pickup={{ lat: active.batch.lat, lng: active.batch.lng, label: active.batch.venue_name }}
                      destination={active.hub}
                      hubs={allHubs}
                      className="h-full"
                    />
                  ) : <p className="p-6 text-slate-600">{t("chooseMission")}</p>}
                </section>
              </div>
            ) : (
              <section className="mt-7">
                <h2 className="text-xl font-extrabold text-slate-950">{t("missionsTitle")}</h2>
                <p className="mt-1 text-sm text-slate-600">{t("missionsSubtitle")}</p>
                {openTasks.length === 0 ? (
                  <div className="mt-5 rounded-3xl border border-slate-200 bg-white p-8 text-center text-slate-600">
                    <Truck size={25} className="mx-auto text-emerald-700" />
                    <p className="mt-3">{t("noOpenMissions")}</p>
                  </div>
                ) : (
                  <div className="mt-5 grid gap-4 md:grid-cols-2">
                    {openTasks.map(({ batch, dispatch, hub }) => (
                      <article key={dispatch.id} className="rounded-3xl border border-slate-200 bg-white p-5 sm:p-6">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <span className="rounded-full bg-emerald-50 px-3 py-1 text-xs font-extrabold text-emerald-800">
                            {t(dispatch.required_vehicle === "van" ? "vehicleVan" : "vehicleBike")}
                          </span>
                          <SafeCountdown safeUntil={batch.safe_until} compact />
                        </div>
                        <h3 className="mt-4 text-xl font-extrabold text-slate-950">{batch.venue_name}</h3>
                        <p className="mt-1 text-sm text-slate-600">{batch.address_text}</p>
                        <p className="mt-3 text-sm font-semibold text-emerald-800">{t("venueToHub")}: {hub?.name ?? t("destinationHub")}</p>
                        <p className="mt-2 text-sm text-slate-600">
                          {batch.total_safe_servings} {t("safeServings")} · {dispatch.eta_minutes} {t("minuteShort")} · {dispatch.distance_km} {t("kilometerShort")}
                        </p>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void performAction("/api/dispatches/claim", { dispatchId: dispatch.id })}
                          className="mt-5 min-h-14 w-full rounded-xl bg-emerald-600 px-4 font-extrabold text-white disabled:opacity-50"
                        >
                          {t("acceptRescue")}
                        </button>
                      </article>
                    ))}
                  </div>
                )}
              </section>
            )}
          </>
        )}
      </div>
    </main>
    </RoleGuard>
  );
}
