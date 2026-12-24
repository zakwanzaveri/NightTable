"use client";

import "leaflet/dist/leaflet.css";
import L, { type LatLngBoundsExpression, type LatLngExpression } from "leaflet";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  MapContainer,
  Marker,
  Polyline,
  TileLayer,
  Tooltip,
  useMap,
  useMapEvents,
} from "react-leaflet";
import { useI18n } from "@/lib/i18n";
import { haversineKm } from "@/lib/dispatchMatcher";
import type { Hub } from "@/lib/types";
import type { MapPoint } from "@/components/KarachiMap";

interface KarachiMapClientProps {
  mode: "picker" | "dispatch";
  onPick?: (point: MapPoint) => void;
  pickup?: MapPoint;
  destination?: Hub | null;
  hubs?: Hub[];
  className?: string;
}

const karachiCenter: LatLngExpression = [24.8607, 67.0011];
const karachiBounds: LatLngBoundsExpression = [
  [24.62, 66.65],
  [25.13, 67.43],
];

function pinIcon(color: string, symbol: string) {
  return L.divIcon({
    className: "",
    html: `<span class="nt-map-pin" style="--pin-color:${color}"><i>${symbol}</i></span>`,
    iconSize: [36, 44],
    iconAnchor: [18, 38],
  });
}

const pickupIcon = pinIcon("#059669", "●");
const hubIcon = pinIcon("#0f172a", "◆");
const otherHubIcon = pinIcon("#64748b", "•");

function PickerClick({ onPick }: { onPick?: (point: MapPoint) => void }) {
  useMapEvents({
    click(event) {
      onPick?.({ lat: event.latlng.lat, lng: event.latlng.lng });
    },
  });
  return null;
}

function FitPoints({ points }: { points: LatLngExpression[] }) {
  const map = useMap();
  useEffect(() => {
    if (points.length > 1) {
      map.fitBounds(points as LatLngBoundsExpression, { padding: [48, 48], maxZoom: 14 });
    } else if (points.length === 1) {
      map.setView(points[0], 14);
    }
  }, [map, points]);
  return null;
}

export default function KarachiMapClient({
  mode,
  onPick,
  pickup,
  destination,
  hubs = [],
  className,
}: KarachiMapClientProps) {
  const { t } = useI18n();
  const [showAllHubs, setShowAllHubs] = useState(false);
  const [routeState, setRouteState] = useState<{
    key: string;
    route: [number, number][];
    summary: { km: number; eta: number };
    fallback: boolean;
  } | null>(null);
  const routeKey = pickup && destination
    ? `${pickup.lat},${pickup.lng}:${destination.lat},${destination.lng}`
    : "";
  const currentRoute = routeState?.key === routeKey ? routeState : null;

  useEffect(() => {
    if (!pickup || !destination) return;
    const controller = new AbortController();
    const key = `${pickup.lat},${pickup.lng}:${destination.lat},${destination.lng}`;
    const fallbackKm = haversineKm(pickup, { lat: destination.lat, lng: destination.lng });
    const fallback = () => {
      setRouteState({
        key,
        route: [
          [pickup.lat, pickup.lng],
          [destination.lat, destination.lng],
        ],
        summary: {
          km: Number(fallbackKm.toFixed(2)),
          eta: Math.ceil((fallbackKm / 30) * 60) + 5,
        },
        fallback: true,
      });
    };
    const loadRoute = async () => {
      try {
        const url =
          `https://router.project-osrm.org/route/v1/driving/` +
          `${pickup.lng},${pickup.lat};${destination.lng},${destination.lat}` +
          "?overview=full&geometries=geojson";
        const response = await fetch(url, { signal: controller.signal });
        if (!response.ok) throw new Error("Road routing request failed.");
        const result = (await response.json()) as {
          routes?: Array<{
            distance: number;
            duration: number;
            geometry: { coordinates: [number, number][] };
          }>;
        };
        const selected = result.routes?.[0];
        if (!selected || selected.geometry.coordinates.length < 2) {
          throw new Error("No road route was returned.");
        }
        setRouteState({
          key,
          route: selected.geometry.coordinates.map(([lng, lat]) => [lat, lng]),
          summary: {
            km: Number((selected.distance / 1000).toFixed(2)),
            eta: Math.ceil(selected.duration / 60),
          },
          fallback: false,
        });
      } catch {
        if (!controller.signal.aborted) fallback();
      }
    };
    void loadRoute();
    return () => controller.abort();
  }, [destination, pickup]);

  const fitPoints = useMemo<LatLngExpression[]>(() => {
    const points: LatLngExpression[] = [];
    if (pickup) points.push([pickup.lat, pickup.lng]);
    if (mode === "dispatch" && destination) points.push([destination.lat, destination.lng]);
    if (mode === "dispatch" && showAllHubs) {
      hubs.forEach((hub) => points.push([hub.lat, hub.lng]));
    }
    return points;
  }, [destination, hubs, mode, pickup, showAllHubs]);

  const handlePick = useCallback(
    (point: MapPoint) => onPick?.(point),
    [onPick],
  );

  return (
    <div className={`relative isolate overflow-hidden rounded-2xl border border-slate-200 ${className ?? ""}`}>
      <MapContainer
        center={pickup ? [pickup.lat, pickup.lng] : karachiCenter}
        zoom={12}
        maxBounds={karachiBounds}
        maxBoundsViscosity={1}
        scrollWheelZoom={false}
        className="h-full min-h-72 w-full"
      >
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
          url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
          maxZoom={19}
        />
        <FitPoints points={fitPoints} />
        {mode === "picker" && <PickerClick onPick={handlePick} />}
        {pickup && (
          <Marker position={[pickup.lat, pickup.lng]} icon={pickupIcon}>
            <Tooltip permanent direction="top" offset={[0, -32]}>{t("pickupPoint")}</Tooltip>
          </Marker>
        )}
        {mode === "dispatch" && destination && (
          <Marker position={[destination.lat, destination.lng]} icon={hubIcon}>
            <Tooltip permanent direction="top" offset={[0, -32]}>{t("destinationHub")}</Tooltip>
          </Marker>
        )}
        {mode === "dispatch" && showAllHubs && hubs
          .filter((hub) => hub.id !== destination?.id)
          .map((hub) => (
            <Marker
              key={hub.id}
              position={[hub.lat, hub.lng]}
              icon={otherHubIcon}
              title={hub.name}
            />
          ))}
        {mode === "dispatch" && currentRoute && currentRoute.route.length > 1 && (
          <Polyline positions={currentRoute.route} pathOptions={{ color: "#059669", weight: 5, opacity: 0.85 }} />
        )}
      </MapContainer>

      {mode === "dispatch" && (
        <button
          type="button"
          onClick={() => setShowAllHubs((visible) => !visible)}
          className="absolute right-3 top-3 z-[500] rounded-full border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-800 shadow-md"
        >
          {showAllHubs ? t("hideAllHubs") : t("showAllHubs")}
        </button>
      )}
      {mode === "dispatch" && currentRoute && (
        <div className="absolute bottom-3 left-1/2 z-[500] flex -translate-x-1/2 items-center gap-3 whitespace-nowrap rounded-full bg-white px-4 py-2 text-xs font-bold text-slate-800 shadow-lg">
          <span>{t("eta")}: {currentRoute.summary.eta} {t("minuteShort")}</span>
          <span className="size-1 rounded-full bg-emerald-500" />
          <span>{t("distance")}: {currentRoute.summary.km} {t("kilometerShort")}</span>
        </div>
      )}
      {currentRoute?.fallback && (
        <div className="absolute bottom-14 left-1/2 z-[500] -translate-x-1/2 rounded-full bg-amber-50 px-3 py-1.5 text-center text-[11px] font-semibold text-amber-900 shadow">
          {t("routeUnavailable")}
        </div>
      )}
    </div>
  );
}
