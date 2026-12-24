"use client";

import Image from "next/image";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CloudUpload,
  CookingPot,
  Leaf,
  MapPin,
  Minus,
  Plus,
  Refrigerator,
  ShieldCheck,
  Soup,
  TentTree,
  Trash2,
  Upload,
  Utensils,
  Wind,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import KarachiMap, { type MapPoint } from "@/components/KarachiMap";
import RoleGuard from "@/components/RoleGuard";
import { useI18n } from "@/lib/i18n";
import { haversineKm, matchDispatch } from "@/lib/dispatchMatcher";
import { compressDonorPhoto } from "@/lib/donorPhoto";
import { evaluateFoodSafety } from "@/lib/safetyEngine";
import { createClient } from "@/lib/supabase/client";
import type {
  BatchStatus,
  Dispatch,
  DispatchStatus,
  DishCategory,
  DishInput,
  FoodBatch,
  HygieneInput,
  Hub,
  StorageType,
  TriageResult,
} from "@/lib/types";

interface AddressResult {
  place_id: number;
  display_name: string;
  lat: string;
  lon: string;
}

interface BatchResponse {
  batch: FoodBatch;
  dispatch: Dispatch;
  hub: Hub;
}

const cookingOptions: Array<{ key: "underOne" | "oneTwo" | "twoThree" | "threeFour" | "overFour"; hours: number }> = [
  { key: "underOne", hours: 0.5 },
  { key: "oneTwo", hours: 1.5 },
  { key: "twoThree", hours: 2.5 },
  { key: "threeFour", hours: 3.5 },
  { key: "overFour", hours: 5 },
];

const storageOptions: Array<{
  value: StorageType;
  title: "storageChafing" | "storageAc" | "storageCold" | "storageLawn" | "storageOpen";
  helper: "storageChafingHelp" | "storageAcHelp" | "storageColdHelp" | "storageLawnHelp" | "storageOpenHelp";
  icon: typeof CookingPot;
}> = [
  { value: "ac_chafing", title: "storageChafing", helper: "storageChafingHelp", icon: CookingPot },
  { value: "ac_covered", title: "storageAc", helper: "storageAcHelp", icon: Wind },
  { value: "refrigerated", title: "storageCold", helper: "storageColdHelp", icon: Refrigerator },
  { value: "open_lawn_covered", title: "storageLawn", helper: "storageLawnHelp", icon: TentTree },
  { value: "open_uncovered", title: "storageOpen", helper: "storageOpenHelp", icon: Soup },
];

const categoryOptions: Array<{ value: DishCategory; label: "categoryRice" | "categoryCurry" | "categoryDairy" | "categoryBread" | "categorySweets" }> = [
  { value: "rice_meat", label: "categoryRice" },
  { value: "oil_curry", label: "categoryCurry" },
  { value: "raw_dairy", label: "categoryDairy" },
  { value: "bread_dry", label: "categoryBread" },
  { value: "sweets", label: "categorySweets" },
];

const quickDishes: Array<{ name: string; label: "dishChickenBiryani" | "dishBeefPulao" | "dishChickenQorma" | "dishMuttonKarahi" | "dishHaleem" | "dishNaanRoti" | "dishMintRaita" | "dishKheerZarda"; category: DishCategory }> = [
  { name: "Chicken Biryani", label: "dishChickenBiryani", category: "rice_meat" },
  { name: "Beef Pulao", label: "dishBeefPulao", category: "rice_meat" },
  { name: "Chicken Qorma", label: "dishChickenQorma", category: "oil_curry" },
  { name: "Mutton Karahi", label: "dishMuttonKarahi", category: "oil_curry" },
  { name: "Haleem", label: "dishHaleem", category: "oil_curry" },
  { name: "Naan / Roti", label: "dishNaanRoti", category: "bread_dry" },
  { name: "Mint Raita", label: "dishMintRaita", category: "raw_dairy" },
  { name: "Kheer / Zarda", label: "dishKheerZarda", category: "sweets" },
];

const presets = [
  {
    label: "presetFresh" as const,
    hours: 0.5,
    storage: "ac_chafing" as const,
    dishes: [
      { name: "Chicken Biryani", category: "rice_meat" as const, estimated_servings: 36, source: "manual_user" as const },
      { name: "Chicken Qorma", category: "oil_curry" as const, estimated_servings: 20, source: "manual_user" as const },
    ],
  },
  {
    label: "presetPartial" as const,
    hours: 2,
    storage: "open_lawn_covered" as const,
    dishes: [
      { name: "Chicken Pulao", category: "rice_meat" as const, estimated_servings: 24, source: "manual_user" as const },
      { name: "Mint Raita", category: "raw_dairy" as const, estimated_servings: 12, source: "manual_user" as const },
    ],
  },
  {
    label: "presetBlocked" as const,
    hours: 5,
    storage: "open_uncovered" as const,
    dishes: [
      { name: "Chicken Biryani", category: "rice_meat" as const, estimated_servings: 16, source: "manual_user" as const },
      { name: "Chicken Qorma", category: "oil_curry" as const, estimated_servings: 12, source: "manual_user" as const },
    ],
  },
];

const initialHygiene: HygieneInput = {
  hygiene_sealed: true,
  hygiene_clean_utensils: true,
  hygiene_dairy_separated: true,
};

function getTriage(
  dishes: DishInput[],
  hours: number,
  storage: StorageType,
  hygiene: HygieneInput,
): TriageResult {
  try {
    return evaluateFoodSafety({
      dishes,
      hoursSinceCooked: hours,
      storageType: storage,
      hygiene,
    });
  } catch {
    return {
      dishes: dishes.map((dish) => ({
        ...dish,
        ai_confidence: dish.ai_confidence ?? 1,
        source: dish.source ?? "manual_user",
        safety_status: "DISCARD",
        remaining_minutes: 0,
        safety_reason: "Food details need review.",
      })),
      overall_verdict: "BLOCKED",
      total_safe_servings: 0,
      discarded_items_count: dishes.length,
      safe_until_minutes: 0,
      warnings: [],
    };
  }
}

function formatNumber(value: number, language: "en" | "ur") {
  return new Intl.NumberFormat(language === "ur" ? "ur-PK" : "en-PK", {
    maximumFractionDigits: 2,
  }).format(value);
}

function statusTranslation(
  status: "SAFE" | "URGENT" | "DISCARD",
  t: ReturnType<typeof useI18n>["t"],
) {
  if (status === "SAFE") return t("dishSafe");
  if (status === "URGENT") return t("dishUrgent");
  return t("dishDiscard");
}

export default function DonorWizard() {
  const { lang, t } = useI18n();
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [photo, setPhoto] = useState<string | null>(null);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [venueName, setVenueName] = useState("");
  const [addressText, setAddressText] = useState("");
  const [addressQuery, setAddressQuery] = useState("");
  const [addressResults, setAddressResults] = useState<AddressResult[]>([]);
  const [addressBusy, setAddressBusy] = useState(false);
  const [location, setLocation] = useState<MapPoint | null>(null);
  const [showPicker, setShowPicker] = useState(false);
  const [gpsBusy, setGpsBusy] = useState(false);
  const [hours, setHours] = useState(0.5);
  const [storageType, setStorageType] = useState<StorageType>("ac_chafing");
  const [hygiene, setHygiene] = useState<HygieneInput>(initialHygiene);
  const [dishes, setDishes] = useState<DishInput[]>([]);
  const [customName, setCustomName] = useState("");
  const [hubs, setHubs] = useState<Hub[]>([]);
  const [analysisBusy, setAnalysisBusy] = useState(false);
  const [dispatchBusy, setDispatchBusy] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [notice, setNotice] = useState("");
  const [dispatchedBatch, setDispatchedBatch] = useState<FoodBatch | null>(null);
  const [dispatchedHub, setDispatchedHub] = useState<Hub | null>(null);
  const [dispatchStatus, setDispatchStatus] = useState<DispatchStatus>("OPEN");
  const [batchStatus, setBatchStatus] = useState<BatchStatus>("OPEN");
  const [realtimeConnected, setRealtimeConnected] = useState(false);
  const cameraInput = useRef<HTMLInputElement>(null);
  const uploadInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    const query = addressQuery.trim();
    if (query.length < 3) return () => controller.abort();
    const timeout = window.setTimeout(async () => {
      setAddressBusy(true);
      try {
        const params = new URLSearchParams({
          q: `${query}, Karachi, Pakistan`,
          format: "jsonv2",
          addressdetails: "1",
          limit: "5",
        });
        const response = await fetch(
          `https://nominatim.openstreetmap.org/search?${params.toString()}`,
          { signal: controller.signal },
        );
        if (!response.ok) throw new Error(t("addressError"));
        const results = (await response.json()) as AddressResult[];
        setAddressResults(
          results.filter((result) =>
            haversineKm(
              { lat: Number(result.lat), lng: Number(result.lon) },
              { lat: 24.8607, lng: 67.0011 },
            ) <= 55,
          ),
        );
      } catch {
        if (!controller.signal.aborted) {
          setAddressResults([]);
          setErrorMessage(t("addressError"));
        }
      } finally {
        if (!controller.signal.aborted) setAddressBusy(false);
      }
    }, 350);
    return () => {
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [addressQuery, t]);

  useEffect(() => {
    const batchId = dispatchedBatch?.id;
    if (!batchId || !process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) {
      return;
    }
    const supabase = createClient();
    const channel = supabase
      .channel(`batch-tracker-${batchId}`)
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "food_batches", filter: `id=eq.${batchId}` },
        (payload) => {
          const record = payload.new as Partial<FoodBatch>;
          if (record.status) setBatchStatus(record.status);
          setDispatchedBatch((current) => current ? { ...current, ...record } : current);
        },
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "dispatches", filter: `batch_id=eq.${batchId}` },
        (payload) => {
          const record = payload.new as Partial<Dispatch>;
          if (record.status) setDispatchStatus(record.status);
        },
      )
      .subscribe((status) => setRealtimeConnected(status === "SUBSCRIBED"));
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [dispatchedBatch?.id]);

  const triage = useMemo(
    () => getTriage(dishes, hours, storageType, hygiene),
    [dishes, hours, hygiene, storageType],
  );
  const matchedHub = useMemo(
    () => location
      ? matchDispatch({
          origin: location,
          hubs,
          servings: triage.total_safe_servings,
          safeUntilMinutes: triage.safe_until_minutes,
        })
      : null,
    [hubs, location, triage.safe_until_minutes, triage.total_safe_servings],
  );
  const stepTitles = [t("foodPhoto"), t("locationStorage"), t("safetyDispatch")];

  const handlePhoto = useCallback(async (file?: File) => {
    if (!file) return;
    setPhotoBusy(true);
    setErrorMessage("");
    try {
      setPhoto(await compressDonorPhoto(file));
    } catch (error) {
      setErrorMessage(
        error instanceof RangeError ? t("photoLimit") : t("requestError"),
      );
    } finally {
      setPhotoBusy(false);
    }
  }, [t]);

  function applyPreset(index: number) {
    const preset = presets[index];
    setHours(preset.hours);
    setStorageType(preset.storage);
    setDishes(preset.dishes);
    setErrorMessage("");
    setStep(2);
  }

  async function locatePickup() {
    if (!navigator.geolocation) {
      setErrorMessage(t("gpsError"));
      return;
    }
    setGpsBusy(true);
    setErrorMessage("");
    navigator.geolocation.getCurrentPosition(
      async ({ coords }) => {
        const nextLocation = { lat: coords.latitude, lng: coords.longitude };
        if (haversineKm(nextLocation, { lat: 24.8607, lng: 67.0011 }) > 55) {
          setGpsBusy(false);
          setErrorMessage(t("karachiBoundaryError"));
          return;
        }
        setLocation(nextLocation);
        setShowPicker(false);
        setAddressQuery("");
        setGpsBusy(false);
        setAddressText(
          `${nextLocation.lat.toFixed(5)}, ${nextLocation.lng.toFixed(5)}, Karachi`,
        );
        try {
          const params = new URLSearchParams({
            lat: String(nextLocation.lat),
            lon: String(nextLocation.lng),
            format: "jsonv2",
          });
          const response = await fetch(`https://nominatim.openstreetmap.org/reverse?${params}`);
          if (response.ok) {
            const result = (await response.json()) as { display_name?: string };
            if (result.display_name) setAddressText(result.display_name);
          }
        } catch {
          // Coordinates are still usable if reverse geocoding is unavailable.
        }
      },
      () => {
        setGpsBusy(false);
        setErrorMessage(t("gpsError"));
      },
      { enableHighAccuracy: true, timeout: 12_000, maximumAge: 60_000 },
    );
  }

  function chooseAddress(result: AddressResult) {
    const point = { lat: Number(result.lat), lng: Number(result.lon) };
    if (haversineKm(point, { lat: 24.8607, lng: 67.0011 }) > 55) {
      setErrorMessage(t("karachiBoundaryError"));
      setAddressResults([]);
      return;
    }
    setAddressText(result.display_name);
    setAddressQuery("");
    setLocation(point);
    setAddressResults([]);
    setErrorMessage("");
  }

  async function moveToStepThree() {
    if (!venueName.trim()) {
      setErrorMessage(t("venueRequired"));
      return;
    }
    if (!addressText.trim() || !location) {
      setErrorMessage(t("chooseAddress"));
      return;
    }
    setErrorMessage("");
    setNotice("");
    setAnalysisBusy(true);
    let analyzedDishes = dishes;

    if (photo) {
      try {
        const response = await fetch("/api/analyze-food", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            imageBase64: photo,
            hoursSinceCooked: hours,
            storageType,
            hygiene,
          }),
        });
        const result = (await response.json()) as {
          dishes?: TriageResult["dishes"];
          fallback_used?: boolean;
        };
        if (!response.ok) throw new Error(t("analysisError"));
        if (result.dishes?.length) {
          analyzedDishes = result.dishes.map((dish) => ({
            name: dish.name,
            category: dish.category,
            estimated_servings: dish.estimated_servings,
            ai_confidence: dish.ai_confidence,
            source: dish.source,
          }));
        } else {
          analyzedDishes = [];
          setNotice(t("photoAnalysisFallback"));
        }
      } catch {
        analyzedDishes = dishes;
        setNotice(t("analysisError"));
      }
    }

    try {
      const response = await fetch("/api/hubs");
      if (!response.ok) throw new Error(t("noData"));
      const result = (await response.json()) as { hubs?: Hub[] };
      setHubs(result.hubs ?? []);
    } catch {
      setHubs([]);
    }
    setDishes(analyzedDishes);
    setAnalysisBusy(false);
    setStep(3);
  }

  function addDish(dish: DishInput) {
    setDishes((current) => [...current, { ...dish }]);
  }

  function updateDish(index: number, updates: Partial<DishInput>) {
    setDishes((current) =>
      current.map((dish, dishIndex) =>
        dishIndex === index ? { ...dish, ...updates } : dish,
      ),
    );
  }

  async function confirmDispatch() {
    if (triage.overall_verdict === "BLOCKED" || !matchedHub || !location) return;
    setDispatchBusy(true);
    setErrorMessage("");
    try {
      const response = await fetch("/api/batches", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          venue_name: venueName.trim(),
          address_text: addressText.trim(),
          lat: location.lat,
          lng: location.lng,
          thumbnail_base64: photo,
          hours_since_cooked: hours,
          storage_type: storageType,
          hygiene,
          dishes,
        }),
      });
      const result = (await response.json()) as BatchResponse & { error?: string };
      if (!response.ok) {
        if (response.status === 401) {
          setErrorMessage(t("loginFailed"));
          return;
        }
        throw new Error(result.error ?? t("dispatchError"));
      }
      setDispatchedBatch(result.batch);
      setDispatchedHub(result.hub);
      setBatchStatus(result.batch.status);
      setDispatchStatus(result.dispatch.status);
    } catch (error) {
      const message = error instanceof Error ? error.message : "";
      setErrorMessage(
        message === "No dishes pass the safety gate." ||
          message === "No open hub can receive this batch within its safe window."
          ? message
          : t("dispatchError"),
      );
    } finally {
      setDispatchBusy(false);
    }
  }

  function startNewRescue() {
    setStep(1);
    setPhoto(null);
    setVenueName("");
    setAddressText("");
    setAddressQuery("");
    setLocation(null);
    setShowPicker(false);
    setHours(0.5);
    setStorageType("ac_chafing");
    setHygiene(initialHygiene);
    setDishes([]);
    setHubs([]);
    setDispatchedBatch(null);
    setDispatchedHub(null);
    setRealtimeConnected(false);
    setErrorMessage("");
    setNotice("");
  }

  const statusLabel =
    triage.overall_verdict === "SAFE"
      ? t("verdictSafe")
      : triage.overall_verdict === "URGENT"
        ? t("verdictUrgent")
        : t("verdictBlocked");
  const remainingLabel = triage.safe_until_minutes > 0
    ? `${formatNumber(Math.floor(triage.safe_until_minutes / 60), lang)}${t("hourShort")} ${formatNumber(triage.safe_until_minutes % 60, lang)}${t("minuteShort")} ${t("remainingWindow")}`
    : t("noWindow");
  const progressStep =
    batchStatus === "DELIVERED" || dispatchStatus === "DELIVERED"
      ? 3
      : dispatchStatus === "IN_TRANSIT"
        ? 2
        : dispatchStatus === "ASSIGNED"
          ? 1
          : 0;
  const errorText = errorMessage === "No dishes pass the safety gate."
    ? t("blockedNotice")
    : errorMessage === "No open hub can receive this batch within its safe window."
      ? t("chooseHub")
      : errorMessage;

  return (
    <RoleGuard requiredRole="donor">
    <main className="min-h-screen">
      <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6 lg:py-12">
        <div className="mb-7">
          <p className="text-sm font-bold text-emerald-800">{t("navDonor")}</p>
          <h1 className="mt-1 text-3xl font-extrabold tracking-tight text-slate-950">
            {dispatchedBatch ? t("trackerTitle") : t("startDonor")}
          </h1>
        </div>

        {dispatchedBatch ? (
          <section className="mx-auto max-w-3xl rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-8">
            <div className="text-center">
              <p className="text-sm font-bold text-emerald-800">{t("pickupPin")}</p>
              <p className="mt-3 font-mono text-6xl font-black tracking-[0.3em] text-slate-950 sm:text-7xl">
                {dispatchedBatch.pickup_pin}
              </p>
              <p className="mx-auto mt-3 max-w-md text-sm leading-6 text-slate-600">{t("keepPin")}</p>
              {dispatchedHub && (
                <p className="mt-5 inline-flex items-center gap-2 rounded-full bg-emerald-50 px-4 py-2 text-sm font-bold text-emerald-900">
                  <MapPin size={16} /> {dispatchedHub.name}
                </p>
              )}
            </div>
            <div className="mt-9 grid grid-cols-2 gap-2 sm:grid-cols-4">
              {(["progressScanned", "progressAssigned", "progressTransit", "progressDelivered"] as const).map(
                (label, index) => (
                  <div key={label} className="flex flex-col items-center text-center">
                    <span
                      className={`grid size-10 place-items-center rounded-full text-sm font-extrabold ${
                        index <= progressStep
                          ? "bg-emerald-600 text-white"
                          : "bg-slate-100 text-slate-400"
                      }`}
                    >
                      {index <= progressStep ? <Check size={18} /> : index + 1}
                    </span>
                    <span className={`mt-2 text-xs font-bold ${index <= progressStep ? "text-emerald-800" : "text-slate-400"}`}>
                      {t(label)}
                    </span>
                  </div>
                ),
              )}
            </div>
            <div className="mt-6 rounded-2xl bg-slate-50 p-4 text-center text-xs font-semibold text-slate-500">
              {realtimeConnected ? t("liveUpdates") : t("liveUpdatesOff")}
            </div>
            <button
              type="button"
              onClick={startNewRescue}
              className="mt-6 min-h-12 w-full rounded-xl bg-emerald-600 px-4 font-extrabold text-white hover:bg-emerald-700"
            >
              {t("newRescue")}
            </button>
          </section>
        ) : (
          <>
            <div className="mb-7 grid grid-cols-3 gap-2" aria-label="Wizard progress">
              {stepTitles.map((title, index) => {
                const current = step === index + 1;
                const complete = step > index + 1;
                return (
                  <div key={title} className="min-w-0">
                    <div className={`h-1.5 rounded-full ${current || complete ? "bg-emerald-600" : "bg-slate-200"}`} />
                    <p className={`mt-2 truncate text-xs font-bold sm:text-sm ${current ? "text-emerald-800" : "text-slate-500"}`}>
                      {t("step")} {formatNumber(index + 1, lang)} · {title}
                    </p>
                  </div>
                );
              })}
            </div>

            <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-8">
              {step === 1 && (
                <div>
                  <div className="mb-6">
                    <span className="grid size-12 place-items-center rounded-2xl bg-emerald-100 text-emerald-800">
                      <Utensils size={22} />
                    </span>
                    <h2 className="mt-4 text-2xl font-extrabold text-slate-950">{t("foodPhotoHeading")}</h2>
                    <p className="mt-2 leading-7 text-slate-600">{t("foodPhotoBody")}</p>
                  </div>

                  <input
                    ref={cameraInput}
                    className="sr-only"
                    type="file"
                    accept="image/*"
                    capture="environment"
                    onChange={(event) => void handlePhoto(event.target.files?.[0])}
                  />
                  <input
                    ref={uploadInput}
                    className="sr-only"
                    type="file"
                    accept="image/*"
                    onChange={(event) => void handlePhoto(event.target.files?.[0])}
                  />
                  {photo ? (
                    <div className="overflow-hidden rounded-2xl border border-slate-200">
                      <Image
                        src={photo}
                        alt={t("photoReady")}
                        width={800}
                        height={600}
                        unoptimized
                        className="max-h-80 w-full object-contain bg-slate-50"
                      />
                      <div className="flex items-center justify-between p-3 text-sm font-semibold text-emerald-800">
                        <span className="inline-flex items-center gap-2"><Check size={16} /> {t("photoReady")}</span>
                        <button type="button" className="text-slate-500 underline" onClick={() => setPhoto(null)}>
                          {t("uploadPhoto")}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="grid gap-3 sm:grid-cols-2">
                      <button
                        type="button"
                        disabled={photoBusy}
                        onClick={() => cameraInput.current?.click()}
                        className="flex min-h-16 items-center justify-center gap-3 rounded-2xl bg-emerald-600 px-5 font-extrabold text-white transition hover:bg-emerald-700 disabled:opacity-60"
                      >
                        <CloudUpload size={20} /> {photoBusy ? t("compressing") : t("takePhoto")}
                      </button>
                      <button
                        type="button"
                        disabled={photoBusy}
                        onClick={() => uploadInput.current?.click()}
                        className="flex min-h-16 items-center justify-center gap-3 rounded-2xl border border-slate-300 px-5 font-extrabold text-slate-800 transition hover:bg-slate-50 disabled:opacity-60"
                      >
                        <Upload size={20} /> {t("uploadPhoto")}
                      </button>
                    </div>
                  )}

                  <div className="mt-8">
                    <p className="mb-3 text-sm font-bold text-slate-700">{t("presets")}</p>
                    <div className="grid gap-2">
                      {presets.map((preset, index) => (
                        <button
                          type="button"
                          key={preset.label}
                          onClick={() => applyPreset(index)}
                          className="flex min-h-12 items-center justify-between rounded-xl border border-slate-200 px-4 text-start text-sm font-semibold text-slate-700 transition hover:border-emerald-300 hover:bg-emerald-50"
                        >
                          {t(preset.label)} <ArrowRight size={16} className="shrink-0 text-emerald-700" />
                        </button>
                      ))}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setStep(2)}
                    className="mt-6 text-sm font-bold text-emerald-800 underline underline-offset-4"
                  >
                    {t("skipPhoto")}
                  </button>
                </div>
              )}

              {step === 2 && (
                <div className="space-y-7">
                  <div>
                    <h2 className="text-2xl font-extrabold text-slate-950">{t("locationStorage")}</h2>
                    <label className="mt-5 block text-sm font-bold text-slate-700">
                      {t("venue")}
                      <input
                        className="field-control"
                        required
                        value={venueName}
                        onChange={(event) => setVenueName(event.target.value)}
                        placeholder={t("venuePlaceholder")}
                      />
                    </label>
                  </div>

                  <div className="relative">
                    <label className="block text-sm font-bold text-slate-700">
                      {t("address")}
                      <input
                        className="field-control"
                        value={addressText}
                        onChange={(event) => {
                          setAddressText(event.target.value);
                          setAddressQuery(event.target.value);
                          setLocation(null);
                          setErrorMessage("");
                          if (event.target.value.trim().length < 3) setAddressResults([]);
                        }}
                        placeholder={t("addressPlaceholder")}
                        autoComplete="street-address"
                      />
                    </label>
                    {addressBusy && <p className="mt-2 text-xs text-slate-500">{t("loading")}</p>}
                    {addressQuery.trim().length >= 3 && addressResults.length > 0 && (
                      <ul className="absolute z-20 mt-1 max-h-56 w-full overflow-auto rounded-2xl border border-slate-200 bg-white p-1 shadow-xl">
                        {addressResults.map((result) => (
                          <li key={result.place_id}>
                            <button
                              type="button"
                              onClick={() => chooseAddress(result)}
                              className="w-full rounded-xl px-3 py-3 text-start text-sm leading-5 text-slate-700 hover:bg-emerald-50"
                            >
                              {result.display_name}
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                    <div className="mt-3 flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => void locatePickup()}
                        disabled={gpsBusy}
                        className="min-h-11 rounded-xl border border-slate-300 px-4 text-sm font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
                      >
                        <MapPin size={16} className="me-2 inline" />
                        {gpsBusy ? t("locating") : t("useGps")}
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowPicker((visible) => !visible)}
                        className="min-h-11 rounded-xl border border-slate-300 px-4 text-sm font-bold text-slate-700 hover:bg-slate-50"
                      >
                        {t(showPicker ? "hideMap" : "pinOnMap")}
                      </button>
                    </div>
                    {showPicker && (
                      <div className="mt-3 h-72">
                        <KarachiMap
                          mode="picker"
                          pickup={location ?? undefined}
                          onPick={(point) => {
                            if (haversineKm(point, { lat: 24.8607, lng: 67.0011 }) > 55) {
                              setErrorMessage(t("karachiBoundaryError"));
                              return;
                            }
                            setLocation(point);
                            setAddressQuery("");
                            setAddressResults([]);
                            setErrorMessage("");
                            setAddressText(`${point.lat.toFixed(5)}, ${point.lng.toFixed(5)}, Karachi`);
                          }}
                        />
                      </div>
                    )}
                    {location && (
                      <p className="mt-3 text-xs font-semibold text-slate-500">
                        {t("selectedCoordinates")}: {formatNumber(location.lat, lang)}, {formatNumber(location.lng, lang)}
                      </p>
                    )}
                    {!location && <p className="mt-3 text-xs text-slate-500">{t("chooseAddress")}</p>}
                  </div>

                  <div>
                    <p className="text-sm font-bold text-slate-700">{t("cookedTime")}</p>
                    <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-5">
                      {cookingOptions.map((option) => (
                        <button
                          type="button"
                          key={option.hours}
                          aria-pressed={hours === option.hours}
                          onClick={() => setHours(option.hours)}
                          className={`min-h-12 rounded-xl border px-3 text-sm font-bold transition ${
                            hours === option.hours
                              ? "border-emerald-600 bg-emerald-600 text-white"
                              : "border-slate-200 text-slate-700 hover:border-emerald-300"
                          }`}
                        >
                          {t(option.key)}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <p className="text-sm font-bold text-slate-700">{t("storage")}</p>
                    <div className="mt-3 grid gap-2 sm:grid-cols-2">
                      {storageOptions.map(({ value, title, helper, icon: Icon }) => (
                        <button
                          key={value}
                          type="button"
                          aria-pressed={storageType === value}
                          onClick={() => setStorageType(value)}
                          className={`flex min-h-20 items-center gap-3 rounded-2xl border p-3 text-start transition ${
                            storageType === value
                              ? "border-emerald-500 bg-emerald-50 ring-1 ring-emerald-500"
                              : "border-slate-200 hover:bg-slate-50"
                          }`}
                        >
                          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-white text-emerald-700 shadow-sm">
                            <Icon size={20} />
                          </span>
                          <span>
                            <span className="block text-sm font-bold leading-5 text-slate-900">{t(title)}</span>
                            <span className="mt-1 block text-xs text-slate-500">{t(helper)}</span>
                          </span>
                          {storageType === value && <Check size={17} className="ms-auto shrink-0 text-emerald-700" />}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <p className="text-sm font-bold text-slate-700">{t("hygiene")}</p>
                    <div className="mt-2 grid gap-2 sm:grid-cols-3">
                      {([
                        ["hygiene_sealed", "sealed"],
                        ["hygiene_clean_utensils", "utensils"],
                        ["hygiene_dairy_separated", "separated"],
                      ] as const).map(([field, label]) => (
                        <label key={field} className="flex min-h-12 items-center gap-3 rounded-xl border border-slate-200 px-3 text-sm font-semibold text-slate-700">
                          <input
                            type="checkbox"
                            className="size-5 accent-emerald-600"
                            checked={hygiene[field]}
                            onChange={(event) => setHygiene((current) => ({ ...current, [field]: event.target.checked }))}
                          />
                          {t(label)}
                        </label>
                      ))}
                    </div>
                  </div>

                  <div className="flex flex-col-reverse justify-between gap-3 border-t border-slate-100 pt-5 sm:flex-row">
                    <button
                      type="button"
                      onClick={() => setStep(1)}
                      className="min-h-12 rounded-xl border border-slate-300 px-5 font-bold text-slate-700 hover:bg-slate-50"
                    >
                      <ArrowLeft size={17} className="me-2 inline" /> {t("back")}
                    </button>
                    <button
                      type="button"
                      disabled={analysisBusy}
                      onClick={() => void moveToStepThree()}
                      className="min-h-12 rounded-xl bg-emerald-600 px-6 font-extrabold text-white hover:bg-emerald-700 disabled:opacity-60"
                    >
                      {analysisBusy ? t("loading") : t("analyze")} <ArrowRight size={17} className="ms-2 inline" />
                    </button>
                  </div>
                </div>
              )}

              {step === 3 && (
                <div>
                  <div className={`rounded-2xl p-5 ${
                    triage.overall_verdict === "SAFE"
                      ? "bg-emerald-50 text-emerald-950"
                      : triage.overall_verdict === "URGENT"
                        ? "bg-amber-50 text-amber-950"
                        : "bg-rose-50 text-rose-950"
                  }`}>
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <p className="text-xs font-extrabold uppercase tracking-[0.12em]">{t("verdict")}</p>
                        <h2 className="mt-1 text-2xl font-black">{statusLabel}</h2>
                        <p className="mt-1 text-sm font-semibold">
                          {triage.safe_until_minutes > 0 ? remainingLabel : t("noWindow")}
                        </p>
                      </div>
                      <ShieldCheck size={26} />
                    </div>
                  </div>

                  {notice && (
                    <p role="status" className="mt-4 rounded-xl bg-amber-50 p-3 text-sm font-semibold text-amber-900">
                      {notice}
                    </p>
                  )}
                  {triage.discarded_items_count > 0 && triage.overall_verdict !== "BLOCKED" && (
                    <div className="mt-4 rounded-2xl border border-rose-200 bg-rose-50 p-4">
                      <p className="font-extrabold text-rose-900">{t("partialTitle")}</p>
                      <p className="mt-1 text-sm leading-6 text-rose-800">{t("partialBody")}</p>
                    </div>
                  )}

                  <div className="mt-5 rounded-2xl border border-slate-200 bg-slate-50 p-4">
                    <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                      <MapPin size={17} className="text-emerald-700" /> {t("matchedHub")}
                    </div>
                    {matchedHub ? (
                      <div className="mt-3">
                        <p className="font-extrabold text-emerald-900">{matchedHub.hub.name}</p>
                        <p className="mt-1 text-sm text-slate-600">
                          {matchedHub.hub.area} · {formatNumber(matchedHub.distance_km, lang)} {t("kilometerShort")} · {t("eta")} {formatNumber(matchedHub.eta_minutes, lang)} {t("minuteShort")}
                        </p>
                      </div>
                    ) : (
                      <p className="mt-2 text-sm text-slate-500">{t("chooseHub")}</p>
                    )}
                  </div>

                  <div className="mt-7">
                    <div className="mb-3 flex items-center justify-between gap-3">
                      <div>
                        <h3 className="text-lg font-extrabold text-slate-950">{t("dishesTitle")}</h3>
                        <p className="mt-1 text-sm text-slate-500">{t("dishesBody")}</p>
                      </div>
                      <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-bold text-slate-600">
                        {formatNumber(dishes.length, lang)}
                      </span>
                    </div>
                    <div className="grid gap-3">
                      {dishes.map((dish, index) => {
                        const evaluated = triage.dishes[index];
                        const status = evaluated?.safety_status ?? "DISCARD";
                        const badgeClass = status === "SAFE"
                          ? "bg-emerald-100 text-emerald-900"
                          : status === "URGENT"
                            ? "bg-amber-100 text-amber-900"
                            : "bg-rose-100 text-rose-900";
                        const reason = status === "SAFE"
                          ? t("safetyReasonSafe")
                          : status === "URGENT"
                            ? t("safetyReasonUrgent")
                            : t("safetyReasonDiscard");
                        return (
                          <article
                            key={`${dish.name}-${index}`}
                            className={`rounded-2xl border p-4 ${
                              status === "DISCARD" ? "border-rose-200 bg-rose-50/40" : "border-slate-200 bg-white"
                            }`}
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className={`rounded-full px-3 py-1 text-xs font-extrabold ${badgeClass}`}>
                                {statusTranslation(status, t)}
                              </span>
                              <button
                                type="button"
                                aria-label={t("removeDish")}
                                onClick={() => setDishes((current) => current.filter((_, dishIndex) => dishIndex !== index))}
                                className="grid size-9 place-items-center rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-700"
                              >
                                <Trash2 size={17} />
                              </button>
                            </div>
                            <input
                              aria-label={t("customDish")}
                              className="mt-3 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-bold text-slate-900"
                              value={dish.name}
                              onChange={(event) => updateDish(index, { name: event.target.value })}
                            />
                            <div className="mt-3 grid gap-3 sm:grid-cols-[1fr_auto]">
                              <label className="text-xs font-bold text-slate-500">
                                {t("category")}
                                <select
                                  className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-800"
                                  value={dish.category}
                                  onChange={(event) => updateDish(index, { category: event.target.value as DishCategory })}
                                >
                                  {categoryOptions.map((option) => (
                                    <option key={option.value} value={option.value}>{t(option.label)}</option>
                                  ))}
                                </select>
                              </label>
                              <div>
                                <p className="text-xs font-bold text-slate-500">{t("serving")}</p>
                                <div className="mt-1 flex min-h-10 items-center overflow-hidden rounded-lg border border-slate-200">
                                  <button
                                    type="button"
                                    aria-label={t("decreaseServings")}
                                    onClick={() => updateDish(index, { estimated_servings: Math.max(0, dish.estimated_servings - 1) })}
                                    className="grid size-10 place-items-center hover:bg-slate-50"
                                  >
                                    <Minus size={15} />
                                  </button>
                                  <span className="min-w-10 text-center text-sm font-extrabold">{formatNumber(dish.estimated_servings, lang)}</span>
                                  <button
                                    type="button"
                                    aria-label={t("increaseServings")}
                                    onClick={() => updateDish(index, { estimated_servings: dish.estimated_servings + 1 })}
                                    className="grid size-10 place-items-center hover:bg-slate-50"
                                  >
                                    <Plus size={15} />
                                  </button>
                                </div>
                              </div>
                            </div>
                            <p className="mt-3 text-xs leading-5 text-slate-600">
                              {reason}
                              {dish.category === "raw_dairy" && !hygiene.hygiene_dairy_separated
                                ? ` ${t("safetyDairy")}`
                                : ""}
                            </p>
                          </article>
                        );
                      })}
                    </div>
                  </div>

                  <div className="mt-7 rounded-2xl border border-slate-200 p-4">
                    <div className="flex items-center gap-2">
                      <Leaf size={18} className="text-emerald-700" />
                      <h3 className="font-extrabold text-slate-900">{t("addDish")}</h3>
                    </div>
                    <p className="mt-3 text-xs font-bold uppercase tracking-wide text-slate-500">{t("quickDishes")}</p>
                    <div className="mt-2 flex flex-wrap gap-2">
                      {quickDishes.map((dish) => (
                        <button
                          type="button"
                          key={dish.name}
                          onClick={() => addDish({ ...dish, estimated_servings: 20, source: "manual_user" })}
                          className="min-h-10 rounded-full border border-slate-200 px-3 text-xs font-bold text-slate-700 hover:border-emerald-400 hover:bg-emerald-50"
                        >
                          + {t(dish.label)}
                        </button>
                      ))}
                    </div>
                    <form
                      className="mt-4 flex flex-col gap-2 sm:flex-row"
                      onSubmit={(event) => {
                        event.preventDefault();
                        const name = customName.trim();
                        if (!name) return;
                        addDish({
                          name,
                          category: "rice_meat",
                          estimated_servings: 20,
                          source: "manual_user",
                        });
                        setCustomName("");
                      }}
                    >
                      <input
                        className="min-h-11 flex-1 rounded-xl border border-slate-200 px-3 text-sm"
                        value={customName}
                        onChange={(event) => setCustomName(event.target.value)}
                        placeholder={t("customPlaceholder")}
                      />
                      <button
                        type="submit"
                        disabled={!customName.trim()}
                        className="min-h-11 rounded-xl border border-emerald-200 px-4 text-sm font-extrabold text-emerald-800 hover:bg-emerald-50 disabled:opacity-50"
                      >
                        <Plus size={16} className="me-1 inline" /> {t("add")}
                      </button>
                    </form>
                  </div>

                  {triage.overall_verdict === "BLOCKED" && (
                    <p className="mt-4 rounded-xl bg-rose-50 px-4 py-3 text-sm font-bold text-rose-900">
                      {t("blockedNotice")}
                    </p>
                  )}
                  {errorText && (
                    <p role="alert" className="mt-4 rounded-xl bg-rose-50 px-4 py-3 text-sm font-semibold text-rose-800">
                      {errorText}
                      {errorMessage === t("loginFailed") && (
                        <Link className="ms-2 underline" href="/login">{t("login")}</Link>
                      )}
                    </p>
                  )}
                  <div className="mt-6 flex flex-col-reverse justify-between gap-3 border-t border-slate-100 pt-5 sm:flex-row">
                    <button
                      type="button"
                      onClick={() => setStep(2)}
                      className="min-h-12 rounded-xl border border-slate-300 px-5 font-bold text-slate-700 hover:bg-slate-50"
                    >
                      <ArrowLeft size={17} className="me-2 inline" /> {t("back")}
                    </button>
                    <button
                      type="button"
                      disabled={dispatchBusy || triage.overall_verdict === "BLOCKED" || !matchedHub}
                      onClick={() => void confirmDispatch()}
                      className="min-h-12 rounded-xl bg-emerald-600 px-6 font-extrabold text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {dispatchBusy ? t("submitting") : t("confirmDispatch")}
                    </button>
                  </div>
                </div>
              )}

              {errorMessage && step !== 3 && (
                <p role="alert" className="mt-5 rounded-xl bg-rose-50 px-4 py-3 text-sm font-semibold text-rose-800">
                  {errorMessage}
                </p>
              )}
            </section>
          </>
        )}
      </div>
    </main>
    </RoleGuard>
  );
}
