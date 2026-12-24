"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { FormEvent } from "react";
import type { Html5Qrcode } from "html5-qrcode";
import { Building2, CheckCircle2, Radio, ScanLine, Users } from "lucide-react";
import RoleGuard from "@/components/RoleGuard";
import SafeCountdown from "@/components/SafeCountdown";
import { useI18n } from "@/lib/i18n";
import { createClient } from "@/lib/supabase/client";
import type { BatchDish, CustodyLog, Dispatch, FoodBatch, Hub } from "@/lib/types";

interface HubDispatch extends Dispatch {
  hubs: Hub | Hub[] | null;
}

interface HubBatch extends Omit<FoodBatch, "pickup_pin" | "dropoff_pin" | "qr_token"> {
  qr_token?: string;
  batch_dishes: BatchDish[];
  dispatches: HubDispatch[];
  custody_logs: CustodyLog[];
}

interface VerificationResult {
  batch?: { total_safe_servings: number };
}

export default function HubDeskPage() {
  const { t } = useI18n();
  const [hubs, setHubs] = useState<Hub[]>([]);
  const [batches, setBatches] = useState<HubBatch[]>([]);
  const [hub, setHub] = useState<Hub | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [realtime, setRealtime] = useState(false);
  const [verifierTab, setVerifierTab] = useState<"camera" | "pin">("camera");
  const [scanning, setScanning] = useState(false);
  const [scannerLoading, setScannerLoading] = useState(false);
  const [cameraError, setCameraError] = useState("");
  const [pin, setPin] = useState("");
  const [selectedBatchId, setSelectedBatchId] = useState("");
  const [rescuedCount, setRescuedCount] = useState<number | null>(null);
  const [errorMessage, setErrorMessage] = useState("");
  const scannerRef = useRef<Html5Qrcode | null>(null);

  const refresh = useCallback(async (showLoading = true) => {
    if (showLoading) setLoading(true);
    try {
      const supabase = createClient();
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) {
        setHub(null);
        setHubs([]);
        setBatches([]);
        return;
      }
      const { data: profile, error: profileError } = await supabase
        .from("profiles")
        .select("role,hub_id")
        .eq("id", user.id)
        .maybeSingle();
      if (profileError) throw profileError;
      const [hubsResponse, batchesResponse] = await Promise.all([
        fetch("/api/hubs"),
        fetch("/api/batches"),
      ]);
      if (!hubsResponse.ok || !batchesResponse.ok) throw new Error(t("requestError"));
      const [hubsResult, batchesResult] = (await Promise.all([
        hubsResponse.json(),
        batchesResponse.json(),
      ])) as [{ hubs?: Hub[] }, { batches?: HubBatch[] }];
      const nextHubs = hubsResult.hubs ?? [];
      setHubs(nextHubs);
      setBatches(batchesResult.batches ?? []);
      setHub((current) => {
        if (current && nextHubs.some((item) => item.id === current.id)) {
          return nextHubs.find((item) => item.id === current.id) ?? current;
        }
        return nextHubs.find((item) => item.id === profile?.hub_id) ?? nextHubs[0] ?? null;
      });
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
      .channel("hub-night-desk")
      .on("postgres_changes", { event: "*", schema: "public", table: "dispatches" }, () => {
        void refresh(false);
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "food_batches" }, () => {
        void refresh(false);
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "hubs" }, () => {
        void refresh(false);
      })
      .subscribe((status) => setRealtime(status === "SUBSCRIBED"));
    return () => {
      window.clearTimeout(timer);
      void supabase.removeChannel(channel);
    };
  }, [refresh]);

  useEffect(() => () => {
    const scanner = scannerRef.current;
    if (scanner?.isScanning) {
      void scanner.stop().then(() => scanner.clear()).catch(() => undefined);
    }
  }, []);

  const incoming = useMemo(() => batches.flatMap((batch) =>
    (batch.dispatches ?? [])
      .filter((dispatch) => dispatch.hub_id === hub?.id && (dispatch.status === "ASSIGNED" || dispatch.status === "IN_TRANSIT"))
      .map((dispatch) => ({ batch, dispatch })),
  ), [batches, hub?.id]);
  const inTransit = incoming.filter(({ dispatch }) => dispatch.status === "IN_TRANSIT");
  const selectedIncoming = inTransit.find(({ batch }) => batch.id === selectedBatchId) ?? inTransit[0] ?? null;

  async function updateHub(updates: { is_open_night?: boolean; current_demand_meals?: number }) {
    if (!hub) return;
    setBusy(true);
    setErrorMessage("");
    try {
      const response = await fetch("/api/hubs", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ hubId: hub.id, ...updates }),
      });
      if (!response.ok) throw new Error(t("requestError"));
      const result = (await response.json()) as { hub: Hub };
      setHub(result.hub);
      setHubs((current) => current.map((item) => item.id === result.hub.id ? result.hub : item));
    } catch {
      setErrorMessage(t("requestError"));
    } finally {
      setBusy(false);
    }
  }

  async function verify(payload: { qrToken?: string; batchId?: string; dropoffPin?: string }) {
    setBusy(true);
    setErrorMessage("");
    setRescuedCount(null);
    try {
      const response = await fetch("/api/verify-handover", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...payload, hubId: hub?.id }),
      });
      const result = (await response.json()) as VerificationResult & { error?: string };
      if (!response.ok || !result.batch) throw new Error(t("requestError"));
      setRescuedCount(result.batch.total_safe_servings);
      setPin("");
      await refresh(false);
    } catch {
      setErrorMessage(t("requestError"));
    } finally {
      setBusy(false);
    }
  }

  async function startScanner() {
    setScannerLoading(true);
    setCameraError("");
    try {
      const { Html5Qrcode } = await import("html5-qrcode");
      const scanner = new Html5Qrcode("nighttable-qr-reader");
      scannerRef.current = scanner;
      await scanner.start(
        { facingMode: "environment" },
        { fps: 10, qrbox: { width: 230, height: 230 } },
        (decodedText) => {
          setScanning(false);
          const activeScanner = scannerRef.current;
          if (activeScanner?.isScanning) {
            void activeScanner.stop().then(() => activeScanner.clear()).catch(() => undefined);
          }
          void verify({ qrToken: decodedText });
        },
        () => undefined,
      );
      setScanning(true);
    } catch {
      scannerRef.current = null;
      setCameraError(t("cameraPermissionError"));
    } finally {
      setScannerLoading(false);
    }
  }

  async function stopScanner() {
    const scanner = scannerRef.current;
    if (scanner?.isScanning) {
      try {
        await scanner.stop();
        await scanner.clear();
      } catch {
        setCameraError(t("cameraPermissionError"));
      }
    }
    scannerRef.current = null;
    setScanning(false);
  }

  function submitPin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedIncoming || pin.length !== 4) return;
    void verify({ batchId: selectedIncoming.batch.id, dropoffPin: pin });
  }

  function verifyDemoBatch() {
    if (!selectedIncoming) {
      setErrorMessage(t("noVerificationTarget"));
      return;
    }
    if (!selectedIncoming.batch.qr_token) {
      setErrorMessage(t("requestError"));
      return;
    }
    void verify({ qrToken: selectedIncoming.batch.qr_token });
  }

  return (
    <RoleGuard requiredRole="hub_manager">
    <main className="min-h-screen">
      <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:py-12">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-sm font-bold text-emerald-800">{t("navHub")}</p>
            <h1 className="mt-1 text-3xl font-extrabold text-slate-950">{t("hubWorkspace")}</h1>
          </div>
          <span className={`inline-flex items-center gap-2 rounded-full px-3 py-2 text-sm font-bold ${realtime ? "bg-emerald-50 text-emerald-800" : "bg-slate-100 text-slate-600"}`}>
            <Radio size={16} /> {t(realtime ? "connectionLive" : "connectionOffline")}
          </span>
        </div>

        {loading ? (
          <div className="mt-8 rounded-3xl bg-white p-8 text-slate-500">{t("loadingData")}</div>
        ) : !hub ? (
          <section className="mt-8 rounded-3xl border border-slate-200 bg-white p-8 text-slate-700">{t("roleMissing")}</section>
        ) : (
          <>
            <label className="mt-6 block max-w-lg text-sm font-bold text-slate-700">
              {t("hubSelector")}
              <select
                className="field-control"
                value={hub.id}
                onChange={(event) => {
                  const selected = hubs.find((item) => item.id === event.target.value);
                  if (selected) {
                    setHub(selected);
                    setRescuedCount(null);
                    setErrorMessage("");
                  }
                }}
              >
                {hubs.map((item) => <option key={item.id} value={item.id}>{item.name} · {item.area}</option>)}
              </select>
            </label>

            {errorMessage && <p role="alert" className="mt-5 rounded-xl bg-rose-50 p-4 text-rose-800">{errorMessage}</p>}

            <div className="mt-5 grid gap-5 lg:grid-cols-[0.85fr_1.15fr]">
              <section className="rounded-3xl border border-slate-200 bg-white p-5 sm:p-7">
                <span className="grid size-12 place-items-center rounded-2xl bg-emerald-100 text-emerald-800"><Building2 size={22} /></span>
                <h2 className="mt-4 text-xl font-extrabold text-slate-950">{hub.name}</h2>
                <p className="mt-1 text-sm text-slate-600">{hub.area}</p>
                <div className={`mt-5 rounded-2xl p-4 ${hub.is_open_night ? "bg-emerald-50 text-emerald-900" : "bg-slate-100 text-slate-700"}`}>
                  <p className="text-xs font-bold uppercase tracking-wide">{t("acceptingMeals")}</p>
                  <p className="mt-1 text-xl font-black">{t(hub.is_open_night ? "statusOn" : "statusOff")}</p>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={hub.is_open_night}
                    disabled={busy}
                    onClick={() => void updateHub({ is_open_night: !hub.is_open_night })}
                    className={`mt-4 min-h-14 w-full rounded-xl px-4 text-sm font-extrabold text-white disabled:opacity-50 ${hub.is_open_night ? "bg-emerald-700" : "bg-slate-700"}`}
                  >
                    {t("acceptingMeals")}: {t(hub.is_open_night ? "statusOn" : "statusOff")}
                  </button>
                </div>
                <div className="mt-5 rounded-2xl border border-slate-200 p-4">
                  <h3 className="flex items-center gap-2 font-extrabold text-slate-900"><Users size={18} /> {t("demandPresets")}</h3>
                  <p className="mt-1 text-sm text-slate-500">{hub.current_demand_meals} / {hub.capacity_meals} {t("serving")}</p>
                  <div className="mt-3 grid grid-cols-2 gap-2">
                    {([50, 100, 150, 200] as const).map((count) => (
                      <button
                        key={count}
                        type="button"
                        disabled={busy}
                        onClick={() => void updateHub({ current_demand_meals: count })}
                        className={`min-h-11 rounded-xl border px-3 text-sm font-bold disabled:opacity-50 ${hub.current_demand_meals === count ? "border-emerald-600 bg-emerald-50 text-emerald-800" : "border-slate-200 text-slate-700 hover:bg-slate-50"}`}
                      >
                        {t(count === 50 ? "meals50" : count === 100 ? "meals100" : count === 150 ? "meals150" : "meals200")}
                      </button>
                    ))}
                  </div>
                </div>
              </section>

              <section className="rounded-3xl border border-slate-200 bg-white p-5 sm:p-7">
                <div className="flex items-center justify-between gap-3">
                  <h2 className="text-xl font-extrabold text-slate-950">{t("incomingTitle")}</h2>
                  <span className="rounded-full bg-emerald-50 px-3 py-1 text-sm font-bold text-emerald-800">{incoming.length}</span>
                </div>
                {incoming.length === 0 ? (
                  <p className="mt-4 rounded-xl bg-slate-50 p-4 text-sm text-slate-600">{t("noIncoming")}</p>
                ) : (
                  <div className="mt-4 grid gap-3">
                    {incoming.map(({ batch, dispatch }) => (
                      <article key={dispatch.id} className="rounded-2xl border border-slate-200 p-4">
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div>
                            <p className="font-extrabold text-slate-900">{batch.venue_name}</p>
                            <p className="mt-1 text-sm text-slate-600">{batch.total_safe_servings} {t("safeServings")} · {t(dispatch.required_vehicle === "van" ? "vehicleVan" : "vehicleBike")}</p>
                          </div>
                          <SafeCountdown safeUntil={batch.safe_until} compact />
                        </div>
                        <p className="mt-3 text-xs font-bold uppercase tracking-wide text-slate-500">{t("dishSummary")}</p>
                        <p className="mt-1 text-sm text-slate-700">{batch.batch_dishes.map((dish) => dish.name).join(", ")}</p>
                        <p className="mt-2 text-xs font-bold text-emerald-800">{t(dispatch.status === "ASSIGNED" ? "dispatchAssigned" : "arrivingAtHub")}</p>
                      </article>
                    ))}
                  </div>
                )}
              </section>
            </div>

            <section className="mt-5 rounded-3xl border border-slate-200 bg-white p-5 sm:p-7">
              <div className="flex items-center gap-3">
                <span className="grid size-11 place-items-center rounded-xl bg-emerald-100 text-emerald-800"><ScanLine size={21} /></span>
                <div>
                  <h2 className="text-xl font-extrabold text-slate-950">{t("verifyDelivery")}</h2>
                  <p className="text-sm text-slate-600">{t("chooseIncoming")}</p>
                </div>
              </div>
              <div className="mt-5 flex flex-wrap gap-2">
                {(["camera", "pin"] as const).map((tab) => (
                  <button
                    type="button"
                    key={tab}
                    onClick={() => {
                      if (tab !== "camera" && scanning) void stopScanner();
                      setVerifierTab(tab);
                      setErrorMessage("");
                    }}
                    aria-pressed={verifierTab === tab}
                    className={`min-h-11 rounded-xl px-4 text-sm font-bold ${verifierTab === tab ? "bg-emerald-600 text-white" : "bg-slate-100 text-slate-700"}`}
                  >
                    {t(tab === "camera" ? "qrCameraTab" : "pinTab")}
                  </button>
                ))}
              </div>
              <label className="mt-4 block max-w-md text-sm font-bold text-slate-700">
                {t("chooseIncoming")}
                <select
                  className="field-control"
                  value={selectedIncoming?.batch.id ?? ""}
                  disabled={inTransit.length === 0}
                  onChange={(event) => setSelectedBatchId(event.target.value)}
                >
                  {inTransit.length === 0 && <option value="">{t("noVerificationTarget")}</option>}
                  {inTransit.map(({ batch }) => (
                    <option key={batch.id} value={batch.id}>{batch.venue_name} · {batch.total_safe_servings}</option>
                  ))}
                </select>
              </label>
              {verifierTab === "camera" ? (
                <div className="mt-4 max-w-md">
                  <p className="mb-3 text-sm text-slate-600">{t("cameraInstructions")}</p>
                  <div id="nighttable-qr-reader" className="min-h-12 overflow-hidden rounded-2xl bg-slate-950" />
                  {cameraError && <p role="alert" className="mt-3 rounded-xl bg-rose-50 p-3 text-sm text-rose-800">{cameraError}</p>}
                  <button
                    type="button"
                    disabled={scannerLoading || busy}
                    onClick={() => scanning ? void stopScanner() : void startScanner()}
                    className="mt-4 min-h-12 rounded-xl bg-slate-900 px-5 font-bold text-white disabled:opacity-50"
                  >
                    {scannerLoading ? t("loading") : t(scanning ? "stopCamera" : "startCamera")}
                  </button>
                </div>
              ) : (
                <form onSubmit={submitPin} className="mt-4 max-w-md">
                  <label className="block text-sm font-bold text-slate-700">
                    {t("dropoffPinLabel")}
                    <input
                      className="field-control text-center font-mono text-3xl tracking-[0.35em]"
                      value={pin}
                      onChange={(event) => setPin(event.target.value.replace(/\D/g, "").slice(0, 4))}
                      inputMode="numeric"
                      maxLength={4}
                      autoComplete="one-time-code"
                    />
                  </label>
                  <button type="submit" disabled={busy || !selectedIncoming || pin.length !== 4} className="mt-3 min-h-12 w-full rounded-xl bg-emerald-600 px-4 font-extrabold text-white disabled:opacity-50">
                    {t("verifyPin")}
                  </button>
                </form>
              )}
              <button
                type="button"
                disabled={busy || !selectedIncoming}
                onClick={verifyDemoBatch}
                className="mt-4 block min-h-12 rounded-xl border border-emerald-200 px-4 font-bold text-emerald-800 disabled:opacity-50"
              >
                {t("verifyActiveDemo")}
              </button>
              {rescuedCount !== null && (
                <div role="status" className="mt-5 flex items-start gap-3 rounded-2xl bg-emerald-50 p-5 text-emerald-900">
                  <CheckCircle2 size={24} className="mt-0.5 shrink-0 text-emerald-700" />
                  <div>
                    <p className="font-extrabold">{t("deliveryVerified")}</p>
                    <p className="mt-1 text-sm">{rescuedCount} {t("mealsRescued")}</p>
                  </div>
                </div>
              )}
            </section>
          </>
        )}
      </div>
    </main>
    </RoleGuard>
  );
}
