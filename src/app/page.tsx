"use client";

import Link from "next/link";
import {
  ArrowRight,
  Camera,
  HandHeart,
  MapPinned,
  QrCode,
} from "lucide-react";
import { useI18n } from "@/lib/i18n";

export default function Home() {
  const { t } = useI18n();
  const steps = [
    { icon: Camera, title: t("stepOneTitle"), body: t("stepOneBody") },
    { icon: MapPinned, title: t("stepTwoTitle"), body: t("stepTwoBody") },
    { icon: QrCode, title: t("stepThreeTitle"), body: t("stepThreeBody") },
  ];
  const roles = [
    {
      icon: HandHeart,
      title: t("donorCardTitle"),
      body: t("donorCardBody"),
      href: "/donor",
    },
    {
      icon: MapPinned,
      title: t("riderCardTitle"),
      body: t("riderCardBody"),
      href: "/rider",
    },
    {
      icon: QrCode,
      title: t("hubCardTitle"),
      body: t("hubCardBody"),
      href: "/hub",
    },
  ];

  return (
    <main className="min-h-screen bg-slate-50">
      <section className="mx-auto max-w-7xl px-4 pb-14 pt-12 sm:px-6 sm:pb-20 sm:pt-16 lg:px-8 lg:pt-24">
        <div className="mx-auto max-w-4xl text-center">
          <span className="inline-flex items-center gap-2 rounded-full border border-emerald-200 bg-white px-4 py-2 text-xs font-extrabold tracking-wide text-emerald-800 shadow-sm sm:text-sm">
            <span className="size-2 rounded-full bg-emerald-500" />
            {t("liveNetworkBadge")}
          </span>
          <h1 className="mt-7 text-4xl font-black leading-tight tracking-tight text-slate-950 sm:text-5xl lg:text-6xl">
            {t("missionTitle")}
          </h1>
          <p className="mx-auto mt-5 max-w-2xl text-base leading-7 text-slate-600 sm:text-lg sm:leading-8">
            {t("missionSubtitle")}
          </p>
          <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row">
            <Link
              href="/donor"
              className="inline-flex min-h-14 items-center justify-center gap-2 rounded-2xl bg-emerald-600 px-6 text-base font-extrabold text-white shadow-lg shadow-emerald-900/10 transition hover:bg-emerald-700"
            >
              {t("startFoodRescue")} <ArrowRight size={19} />
            </Link>
            <Link
              href="/login"
              className="inline-flex min-h-14 items-center justify-center rounded-2xl border border-slate-200 bg-white px-6 text-base font-extrabold text-slate-800 shadow-sm transition hover:border-emerald-200 hover:bg-emerald-50"
            >
              {t("launchDemoLogin")}
            </Link>
          </div>
        </div>

        <section className="mt-16 sm:mt-20" aria-labelledby="how-it-works">
          <div className="text-center">
            <p className="text-xs font-extrabold uppercase tracking-[0.18em] text-emerald-700">
              {t("brand")} · Karachi
            </p>
            <h2 id="how-it-works" className="mt-2 text-2xl font-extrabold text-slate-950 sm:text-3xl">
              {t("missionHow")}
            </h2>
          </div>
          <div className="mt-7 grid gap-4 md:grid-cols-3">
            {steps.map(({ icon: Icon, title, body }, index) => (
              <article
                key={title}
                className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-7"
              >
                <div className="flex items-center justify-between">
                  <span className="grid size-12 place-items-center rounded-2xl bg-emerald-50 text-emerald-700">
                    <Icon size={22} />
                  </span>
                  <span className="text-sm font-extrabold tracking-widest text-slate-300">
                    0{index + 1}
                  </span>
                </div>
                <h3 className="mt-5 text-lg font-extrabold text-slate-950">{title}</h3>
                <p className="mt-2 leading-7 text-slate-600">{body}</p>
              </article>
            ))}
          </div>
        </section>

        <section className="mt-16 sm:mt-20" aria-labelledby="choose-role">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <p className="text-sm font-bold text-emerald-800">{t("roleChoose")}</p>
              <h2 id="choose-role" className="mt-1 text-2xl font-extrabold text-slate-950 sm:text-3xl">
                {t("roleMissionHeading")}
              </h2>
            </div>
          </div>
          <div className="mt-6 grid gap-4 md:grid-cols-3">
            {roles.map(({ icon: Icon, title, body, href }) => (
              <Link
                key={href}
                href={href}
                className="group rounded-2xl border border-slate-200 bg-white p-6 shadow-sm transition hover:-translate-y-0.5 hover:border-emerald-300 hover:shadow-md sm:p-7"
              >
                <span className="grid size-12 place-items-center rounded-2xl bg-emerald-50 text-emerald-700 transition group-hover:bg-emerald-100">
                  <Icon size={22} />
                </span>
                <h3 className="mt-5 text-lg font-extrabold text-slate-950">{title}</h3>
                <p className="mt-2 min-h-14 leading-7 text-slate-600">{body}</p>
                <span className="mt-5 inline-flex items-center gap-2 text-sm font-extrabold text-emerald-800">
                  {t("openWorkspace")} <ArrowRight size={16} />
                </span>
              </Link>
            ))}
          </div>
        </section>
      </section>
      <footer className="border-t border-slate-200 bg-white">
        <p className="mx-auto max-w-7xl px-4 py-6 text-center text-sm font-medium text-slate-500 sm:px-6 lg:px-8">
          {t("subtitle")}
        </p>
      </footer>
    </main>
  );
}
