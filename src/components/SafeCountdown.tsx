"use client";

import { useEffect, useState } from "react";
import { Clock3 } from "lucide-react";
import { useI18n } from "@/lib/i18n";

export default function SafeCountdown({
  safeUntil,
  compact = false,
}: {
  safeUntil: string | null;
  compact?: boolean;
}) {
  const { lang, t } = useI18n();
  const [now, setNow] = useState<number | null>(null);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const deadline = safeUntil ? new Date(safeUntil).getTime() : Number.NaN;
  const remaining = now === null ? null : Math.max(0, Math.ceil((deadline - now) / 1000));
  const formatDigits = (value: string) =>
    lang === "ur" ? value.replace(/\d/g, (digit) => "۰۱۲۳۴۵۶۷۸۹"[Number(digit)]) : value;
  const clock = remaining === null
    ? "--:--"
    : `${String(Math.floor(remaining / 60)).padStart(2, "0")}:${String(remaining % 60).padStart(2, "0")}`;
  const expired = !safeUntil || !Number.isFinite(deadline) || remaining === 0;

  return (
    <span
      className={`inline-flex items-center gap-2 font-bold tabular-nums ${
        expired ? "text-rose-700" : "text-emerald-800"
      }`}
      aria-live="off"
    >
      <Clock3 size={compact ? 14 : 18} aria-hidden="true" />
      {!compact && <span>{expired ? t("timeExpired") : t("safeCountdown")}</span>}
      <time dateTime={safeUntil ?? undefined}>{expired && remaining !== null ? "00:00" : formatDigits(clock)}</time>
    </span>
  );
}
