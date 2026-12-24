"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";
import { Building2, PackageCheck, Plus, Radio, ShieldAlert, X } from "lucide-react";
import KarachiMap, { type MapPoint } from "@/components/KarachiMap";
import SafeCountdown from "@/components/SafeCountdown";
import { useI18n } from "@/lib/i18n";
import { createClient } from "@/lib/supabase/client";
import type { BatchDish, CustodyLog, Dispatch, FoodBatch, Hub, UserRole } from "@/lib/types";

interface ImpactDispatch extends Dispatch {
  hubs: Hub | Hub[] | null;
}

interface ImpactBatch extends Omit<FoodBatch, "pickup_pin" | "dropoff_pin" | "qr_token"> {
  batch_dishes: BatchDish[];
  dispatches: ImpactDispatch[];
  custody_logs: CustodyLog[];
}

interface HubForm {
  name: string;
  area: string;
  capacity: string;
  openTonight: boolean;
}

const karachiCenter: MapPoint = { lat: 24.8607, lng: 67.0011, label: "Karachi" };

function eventLabel(event: string, t: ReturnType<typeof useI18n>["t"]) {
  switch (event) {
    case "BATCH_CREATED": return t("eventBatchCreated");
    case "SAFETY_CHECKED": return t("eventSafetyChecked");
    case "DISPATCH_CLAIMED": return t("eventRiderClaimed");
    case "PICKED_UP": return t("eventPickup");
    case "HANDOVER_VERIFIED": return t("eventHandover");
    default: return t("eventUnknown");
  }
}

export default function ImpactPage() {
  const { lang, t } = useI18n();
  const [batches, setBatches] = useState<ImpactBatch[]>([]);
  const [hubs, setHubs] = useState<Hub[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [role, setRole] = useState<UserRole | null>(null);
  const [loading, setLoading] = useState(true);
  const [realtime, setRealtime] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [modalOpen, setModalOpen] = useState(false);
  const [savingHub, setSavingHub] = useState(false);
  const [hubError, setHubError] = useState("");
  const [hubNotice, setHubNotice] = useState("");
  const [hubPoint, setHubPoint] = useState<MapPoint>(karachiCenter);
  const [hubForm, setHubForm] = useState<HubForm>({
    name: "",
    area: "",
    capacity: "150",
    openTonight: true,
  });

  const refresh = useCallback(async (showLoading = true) => {
    if (showLoading) setLoading(true);
    try {
      const supabase = createClient();
      const { data: { user } } = await supabase.auth.getUser();
      if (user) {
        const { data: profile, error: profileError } = await supabase
          .from("profiles").select("role").eq("id", user.id).maybeSingle();
        if (profileError) throw profileError;
        setRole((profile?.role as UserRole | undefined) ?? null);
      } else {
        setRole(null);
      }
      const [hubResponse, firstBatchResponse] = await Promise.all([
        fetch("/api/hubs"),
        fetch("/api/batches?history=all&offset=0"),
      ]);
      if (!firstBatchResponse.ok || !hubResponse.ok) throw new Error(t("noData"));
      const [firstBatchPage, hubResult] = (await Promise.all([
        firstBatchResponse.json(),
        hubResponse.json(),
      ])) as [
        { batches?: ImpactBatch[]; nextOffset?: number | null },
        { hubs?: Hub[] },
      ];
      const nextBatches = [...(firstBatchPage.batches ?? [])];
      let nextOffset = firstBatchPage.nextOffset ?? null;
      while (nextOffset !== null) {
        const pageResponse = await fetch(`/api/batches?history=all&offset=${nextOffset}`);
        if (!pageResponse.ok) throw new Error(t("noData"));
        const page = (await pageResponse.json()) as {
          batches?: ImpactBatch[];
          nextOffset?: number | null;
        };
        nextBatches.push(...(page.batches ?? []));
        nextOffset = page.nextOffset ?? null;
      }
      setBatches(nextBatches);
      setHubs(hubResult.hubs ?? []);
      setSelectedId((current) => nextBatches.some((batch) => batch.id === current) ? current : nextBatches[0]?.id ?? "");
      setErrorMessage("");
    } catch {
      setErrorMessage(t("noData"));
    } finally {
      if (showLoading) setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    const timer = window.setTimeout(() => void refresh(), 0);
    const supabase = createClient();
    const channel = supabase
      .channel("impact-dashboard")
      .on("postgres_changes", { event: "*", schema: "public", table: "dispatches" }, () => {
        void refresh(false);
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "food_batches" }, () => {
        void refresh(false);
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "custody_logs" }, () => {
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

  const rescuedMeals = batches
    .filter((batch) => batch.status === "DELIVERED")
    .reduce((sum, batch) => sum + batch.total_safe_servings, 0);
  const blockedItems = batches.reduce((sum, batch) => sum + batch.discarded_items_count, 0);
  const activeRescues = batches.filter((batch) =>
    batch.status === "OPEN" || batch.status === "ASSIGNED" || batch.status === "IN_TRANSIT",
  ).length;
  const verifiedHubs = hubs.filter((hub) => hub.is_verified).length;
  const format = (count: number) => new Intl.NumberFormat(lang === "ur" ? "ur-PK" : "en-PK").format(count);
  const stats = [
    { icon: PackageCheck, label: t("safeMealsRescued"), value: rescuedMeals, color: "bg-emerald-100 text-emerald-800" },
    { icon: ShieldAlert, label: t("unsafeItemsBlocked"), value: blockedItems, color: "bg-amber-100 text-amber-800" },
    { icon: Radio, label: t("activeMidnightRescues"), value: activeRescues, color: "bg-sky-100 text-sky-800" },
    { icon: Building2, label: t("verifiedCivicHubs"), value: verifiedHubs, color: "bg-violet-100 text-violet-800" },
  ];

  const selectedBatch = batches.find((batch) => batch.id === selectedId) ?? null;
  const timeline = useMemo(() => {
    if (!selectedBatch) return [];
    const events = [...selectedBatch.custody_logs];
    if (!events.some((event) => event.event_type === "BATCH_CREATED")) {
      events.push({
        id: `${selectedBatch.id}-created`,
        batch_id: selectedBatch.id,
        event_type: "BATCH_CREATED",
        actor_role: "donor",
        notes: null,
        created_at: selectedBatch.created_at,
      });
    }
    if (!events.some((event) => event.event_type === "SAFETY_CHECKED")) {
      events.push({
        id: `${selectedBatch.id}-safety`,
        batch_id: selectedBatch.id,
        event_type: "SAFETY_CHECKED",
        actor_role: "system",
        notes: selectedBatch.overall_verdict,
        created_at: selectedBatch.created_at,
      });
    }
    return events.sort((left, right) => left.created_at.localeCompare(right.created_at));
  }, [selectedBatch]);

  async function submitHub(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSavingHub(true);
    setHubError("");
    setHubNotice("");
    try {
      const response = await fetch("/api/hubs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: hubForm.name.trim(),
          area: hubForm.area.trim(),
          capacity_meals: Number(hubForm.capacity),
          is_open_night: hubForm.openTonight,
          lat: hubPoint.lat,
          lng: hubPoint.lng,
        }),
      });
      if (!response.ok) throw new Error(t("requestError"));
      const result = (await response.json()) as { hub: Hub };
      setHubs((current) => [...current, result.hub].sort((a, b) => a.name.localeCompare(b.name)));
      setHubNotice(t("hubAdded"));
      setModalOpen(false);
      setHubForm({ name: "", area: "", capacity: "150", openTonight: true });
      await refresh(false);
    } catch {
      setHubError(t("requestError"));
    } finally {
      setSavingHub(false);
    }
  }

  return (
    <main className="min-h-screen">
      <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6 lg:py-14">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-sm font-bold text-emerald-800">{t("navImpact")}</p>
            <h1 className="mt-1 text-3xl font-extrabold text-slate-950">{t("impactTitle")}</h1>
            <p className="mt-3 max-w-2xl text-slate-600">{t("impactBody")}</p>
          </div>
          <span className={`inline-flex items-center gap-2 rounded-full px-3 py-2 text-sm font-bold ${realtime ? "bg-emerald-50 text-emerald-800" : "bg-slate-100 text-slate-600"}`}>
            <Radio size={16} /> {t(realtime ? "connectionLive" : "connectionOffline")}
          </span>
        </div>

        {role === "hub_manager" && (
          <button
            type="button"
            onClick={() => {
              setHubError("");
              setModalOpen(true);
            }}
            className="mt-5 inline-flex min-h-12 items-center gap-2 rounded-xl bg-emerald-600 px-5 font-extrabold text-white"
          >
            <Plus size={19} /> {t("onboardHub")}
          </button>
        )}
        {hubNotice && <p role="status" className="mt-4 rounded-xl bg-emerald-50 p-4 text-emerald-800">{hubNotice}</p>}

        {loading ? (
          <p className="mt-8 rounded-2xl bg-white p-6 text-slate-500">{t("loadingData")}</p>
        ) : errorMessage ? (
          <div className="mt-8 rounded-2xl bg-rose-50 p-5 text-rose-800">
            <p>{errorMessage}</p>
            <button type="button" onClick={() => void refresh()} className="mt-3 font-bold">{t("retry")}</button>
          </div>
        ) : (
          <>
            <div className="mt-8 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              {stats.map(({ icon: Icon, label, value, color }) => (
                <article key={label} className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
                  <span className={`grid size-12 place-items-center rounded-2xl ${color}`}><Icon size={22} /></span>
                  <p className="mt-5 text-sm font-bold text-slate-500">{label}</p>
                  <p className="mt-2 text-4xl font-black tracking-tight text-slate-950">{format(value)}</p>
                </article>
              ))}
            </div>

            <section className="mt-7 rounded-3xl border border-slate-200 bg-white p-5 sm:p-7">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-xl font-extrabold text-slate-950">{t("custodyTitle")}</h2>
                {selectedBatch && <SafeCountdown safeUntil={selectedBatch.safe_until} compact />}
              </div>
              {batches.length === 0 ? (
                <p className="mt-4 rounded-xl bg-slate-50 p-4 text-slate-600">{t("noBatches")}</p>
              ) : (
                <label className="mt-4 block max-w-2xl text-sm font-bold text-slate-700">
                  {t("selectBatch")}
                  <select className="field-control" value={selectedId} onChange={(event) => setSelectedId(event.target.value)}>
                    {batches.map((batch) => <option key={batch.id} value={batch.id}>{batch.venue_name} · {format(batch.total_safe_servings)} · {batch.status}</option>)}
                  </select>
                </label>
              )}
              {selectedBatch && (
                <div className="mt-6 grid gap-5 lg:grid-cols-[1fr_0.8fr]">
                  <ol className="relative space-y-4 border-s-2 border-emerald-100 ps-5">
                    {timeline.map((log) => (
                      <li key={log.id} className="relative">
                        <span className="absolute -start-[27px] top-1 grid size-3 place-items-center rounded-full bg-emerald-500 ring-4 ring-white" />
                        <p className="font-bold text-slate-900">{eventLabel(log.event_type, t)}</p>
                        <time className="mt-1 block text-xs text-slate-500" dateTime={log.created_at}>
                          {new Intl.DateTimeFormat(lang === "ur" ? "ur-PK" : "en-PK", {
                            dateStyle: "medium",
                            timeStyle: "short",
                          }).format(new Date(log.created_at))}
                        </time>
                        {log.notes && <p className="mt-1 text-sm text-slate-600">{log.notes}</p>}
                      </li>
                    ))}
                  </ol>
                  <div className="rounded-2xl bg-slate-50 p-4">
                    <p className="font-extrabold text-slate-900">{selectedBatch.venue_name}</p>
                    <p className="mt-1 text-sm text-slate-600">{selectedBatch.address_text}</p>
                    <p className="mt-3 text-sm font-semibold text-emerald-800">{selectedBatch.total_safe_servings} {t("safeServings")}</p>
                    <div className="mt-4 flex flex-wrap gap-2">
                      {selectedBatch.batch_dishes.map((dish) => (
                        <span key={dish.id} className={`rounded-full px-3 py-1 text-xs font-bold ${dish.safety_status === "DISCARD" ? "bg-rose-100 text-rose-800" : "bg-white text-slate-700"}`}>
                          {dish.name}
                        </span>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </section>
          </>
        )}
      </div>

      {modalOpen && (
        <div className="fixed inset-0 z-[1000] overflow-y-auto bg-slate-950/50 p-4">
          <section role="dialog" aria-modal="true" aria-labelledby="hub-modal-title" className="mx-auto my-6 max-w-3xl rounded-3xl bg-white p-5 shadow-2xl sm:p-7">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-sm font-bold text-emerald-800">{t("navImpact")}</p>
                <h2 id="hub-modal-title" className="mt-1 text-2xl font-extrabold text-slate-950">{t("onboardHub")}</h2>
              </div>
              <button type="button" aria-label={t("close")} onClick={() => setModalOpen(false)} className="grid size-10 place-items-center rounded-xl bg-slate-100 text-slate-700"><X size={20} /></button>
            </div>
            <form onSubmit={(event) => void submitHub(event)} className="mt-5 grid gap-4 md:grid-cols-2">
              <label className="text-sm font-bold text-slate-700">{t("hubName")}
                <input required maxLength={100} className="field-control" value={hubForm.name} onChange={(event) => setHubForm((form) => ({ ...form, name: event.target.value }))} />
              </label>
              <label className="text-sm font-bold text-slate-700">{t("hubArea")}
                <input required maxLength={100} className="field-control" value={hubForm.area} onChange={(event) => setHubForm((form) => ({ ...form, area: event.target.value }))} />
              </label>
              <label className="text-sm font-bold text-slate-700">{t("hubCapacity")}
                <input required type="number" min="1" max="100000" step="1" className="field-control" value={hubForm.capacity} onChange={(event) => setHubForm((form) => ({ ...form, capacity: event.target.value }))} />
              </label>
              <label className="flex min-h-12 items-center gap-3 rounded-xl bg-slate-50 px-3 text-sm font-bold text-slate-700">
                <input type="checkbox" className="size-5 accent-emerald-600" checked={hubForm.openTonight} onChange={(event) => setHubForm((form) => ({ ...form, openTonight: event.target.checked }))} />
                {t("openTonight")}
              </label>
              <div className="md:col-span-2">
                <p className="mb-2 text-sm font-bold text-slate-700">{t("hubLocation")}: {hubPoint.lat.toFixed(5)}, {hubPoint.lng.toFixed(5)} · {t("choosePin")}</p>
                <div className="h-72 overflow-hidden rounded-2xl border border-slate-200">
                  <KarachiMap mode="picker" pickup={hubPoint} onPick={setHubPoint} className="h-full" />
                </div>
              </div>
              {hubError && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-800 md:col-span-2">{hubError}</p>}
              <button type="submit" disabled={savingHub} className="min-h-12 rounded-xl bg-emerald-600 px-5 font-extrabold text-white disabled:opacity-50 md:col-span-2">
                {savingHub ? t("loading") : t("saveHub")}
              </button>
            </form>
          </section>
        </div>
      )}
    </main>
  );
}
