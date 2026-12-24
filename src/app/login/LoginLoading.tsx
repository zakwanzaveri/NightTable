"use client";

import { useI18n } from "@/lib/i18n";

export default function LoginLoading() {
  const { t } = useI18n();
  return (
    <main className="grid min-h-[70vh] place-items-center bg-slate-50 px-4 py-10">
      <section className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
        <span className="mx-auto block size-12 animate-pulse rounded-2xl bg-emerald-100" />
        <p className="mt-4 font-semibold text-slate-600">{t("loading")}</p>
        <div className="mx-auto mt-5 h-2 max-w-48 animate-pulse rounded-full bg-slate-100" />
      </section>
    </main>
  );
}
