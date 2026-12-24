"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { KeyRound } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { createClient } from "@/lib/supabase/client";
import type { UserRole } from "@/lib/types";

const accounts: Array<{
  role: UserRole;
  email: string;
  label: "loginDonor" | "loginRider" | "loginHub";
}> = [
  { role: "donor", email: "donor@nighttable.pk", label: "loginDonor" },
  { role: "rider", email: "rider@nighttable.pk", label: "loginRider" },
  { role: "hub_manager", email: "hub@nighttable.pk", label: "loginHub" },
];
const demoPassword = "NightTable123!";

function workspace(role: UserRole) {
  if (role === "donor") return "/donor";
  if (role === "rider") return "/rider";
  return "/hub";
}

export default function DemoQuickLogin({ className = "" }: { className?: string }) {
  const { t } = useI18n();
  const router = useRouter();
  const [ready, setReady] = useState(false);
  const [setupBusy, setSetupBusy] = useState(false);
  const [activeRole, setActiveRole] = useState<UserRole | null>(null);
  const [errorMessage, setErrorMessage] = useState("");

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      setReady(window.localStorage.getItem("nighttable-demo-ready") === "true");
    });
    return () => window.cancelAnimationFrame(frame);
  }, []);

  async function initialize(force = false) {
    if (ready && !force) return;
    setSetupBusy(true);
    setErrorMessage("");
    try {
      const response = await fetch("/api/setup-demo", { method: "POST" });
      const result = (await response.json()) as { ok?: boolean };
      if (!response.ok || !result.ok) throw new Error(t("demoFailed"));
      window.localStorage.setItem("nighttable-demo-ready", "true");
      setReady(true);
    } finally {
      setSetupBusy(false);
    }
  }

  async function login(role: UserRole, email: string) {
    const supabase = createClient();
    const { data, error } = await supabase.auth.signInWithPassword({
      email,
      password: demoPassword,
    });
    if (error) throw error;
    const { data: profile } = await supabase
      .from("profiles")
      .select("role")
      .eq("id", data.user.id)
      .maybeSingle();
    const resolvedRole = (profile?.role as UserRole | undefined) ?? role;
    router.replace(workspace(resolvedRole));
    router.refresh();
  }

  async function handleLogin(account: (typeof accounts)[number]) {
    setActiveRole(account.role);
    setErrorMessage("");
    try {
      if (!ready) await initialize();
      try {
        await login(account.role, account.email);
      } catch {
        window.localStorage.removeItem("nighttable-demo-ready");
        setReady(false);
        await initialize(true);
        await login(account.role, account.email);
      }
    } catch {
      setErrorMessage(t("demoFailed"));
    } finally {
      setActiveRole(null);
    }
  }

  return (
    <section className={`rounded-3xl border border-emerald-200 bg-emerald-50/60 p-5 sm:p-7 ${className}`}>
      <div>
        <p className="text-xs font-extrabold uppercase tracking-[0.15em] text-emerald-800">
          {t("stageTag")}
        </p>
        <h2 className="mt-2 text-xl font-extrabold text-slate-950">{t("stageTitle")}</h2>
        <p className="mt-2 leading-6 text-slate-600">{t("stageBody")}</p>
      </div>
      <div className="mt-5 rounded-2xl border border-emerald-200 bg-white p-4 sm:flex sm:items-center sm:justify-between sm:gap-4">
        <div>
          <p role={ready ? "status" : undefined} aria-live={ready ? "polite" : undefined} className="font-bold text-slate-900">
            {ready ? t("demoReady") : t("initializeDemo")}
          </p>
          <p className="mt-1 text-xs leading-5 text-slate-500">{t("demoNetworkName")}</p>
        </div>
        <button
          type="button"
          disabled={setupBusy || ready || activeRole !== null}
          onClick={() => void initialize().catch(() => setErrorMessage(t("demoFailed")))}
          className="mt-3 min-h-11 w-full rounded-xl border border-emerald-200 px-4 text-sm font-extrabold text-emerald-800 transition hover:bg-emerald-50 disabled:cursor-default disabled:opacity-60 sm:mt-0 sm:w-auto"
        >
          {setupBusy ? t("loading") : ready ? t("demoReady") : t("initializeDemo")}
        </button>
      </div>
      <div className="mt-4 grid gap-2">
        {accounts.map((account) => (
          <button
            key={account.role}
            type="button"
            disabled={setupBusy || activeRole !== null}
            onClick={() => void handleLogin(account)}
            className="flex min-h-14 w-full items-center justify-between gap-2 rounded-xl border border-emerald-100 bg-white px-4 text-start text-sm font-bold text-slate-800 shadow-sm transition hover:border-emerald-300 hover:bg-emerald-50 disabled:cursor-wait disabled:opacity-60"
          >
            <span>{activeRole === account.role ? t("loading") : t(account.label)}</span>
            <KeyRound size={16} className="shrink-0 text-emerald-700" />
          </button>
        ))}
      </div>
      {errorMessage && (
        <p role="alert" className="mt-4 rounded-xl bg-rose-50 px-4 py-3 text-sm font-semibold text-rose-800">
          {errorMessage}
        </p>
      )}
    </section>
  );
}
