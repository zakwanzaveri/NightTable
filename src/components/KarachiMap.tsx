"use client";

import dynamic from "next/dynamic";
import { useI18n } from "@/lib/i18n";
import type { Hub } from "@/lib/types";

export interface MapPoint {
  lat: number;
  lng: number;
  label?: string;
}

interface KarachiMapProps {
  mode: "picker" | "dispatch";
  onPick?: (point: MapPoint) => void;
  pickup?: MapPoint;
  destination?: Hub | null;
  hubs?: Hub[];
  className?: string;
}

function MapLoading() {
  const { t } = useI18n();
  return (
    <div className="grid h-full min-h-72 place-items-center rounded-2xl bg-slate-100 text-sm font-semibold text-slate-500">
      {t("mapLoading")}
    </div>
  );
}

const KarachiMapClient = dynamic(() => import("./KarachiMapClient"), {
  ssr: false,
  loading: () => <MapLoading />,
});

export default function KarachiMap(props: KarachiMapProps) {
  return <KarachiMapClient {...props} />;
}
