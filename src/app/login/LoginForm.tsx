"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { FormEvent, useEffect, useState } from "react";
import {
  ArrowLeft,
  HandHeart,
  KeyRound,
  UserRoundPlus,
} from "lucide-react";
import DemoQuickLogin from "@/components/DemoQuickLogin";
import { useI18n } from "@/lib/i18n";
import { createClient } from "@/lib/supabase/client";
import type { UserRole } from "@/lib/types";

function normalizeRole(value: unknown): UserRole | null {
  if (typeof value !== "string") return null;
  const normalized = value.trim().toLowerCase();
  return normalized === "donor" || normalized === "rider" || normalized === "hub_manager"
    ? normalized
    : null;
}

function workspaceForRole(role: UserRole) {
  if (role === "donor") return "/donor";
  if (role === "rider") return "/rider";
  return "/hub";
}

export default function LoginPage() {
  const { t } = useI18n();
  const router = useRouter();
  const searchParams = useSearchParams();
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [role, setRole] = useState<UserRole>(() =>
    searchParams.get("role") === "rider"
      ? "rider"
      : searchParams.get("role") === "hub_manager"
        ? "hub_manager"
        : "donor",
  );
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState(() =>
    searchParams.get("role") === "rider"
      ? "rider@nighttable.pk"
      : searchParams.get("role") === "hub_manager"
        ? "hub@nighttable.pk"
        : "",
  );
  const [password, setPassword] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const isSwitching = searchParams.get("switch") === "1";

  useEffect(() => {
    if (
      isSwitching &&
      process.env.NEXT_PUBLIC_SUPABASE_URL &&
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
    ) {
      const supabase = createClient();
      void supabase.auth.signOut();
    }
  }, [isSwitching]);

  async function signInWith(
    emailAddress: string,
    passwordValue: string,
    expectedRole?: UserRole,
  ) {
    const supabase = createClient();
    const { error } = await supabase.auth.signInWithPassword({
      email: emailAddress,
      password: passwordValue,
    });
    if (error) throw error;
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();
    if (userError || !user) throw userError ?? new Error("The new session could not be loaded.");
    const { data: profile, error: profileError } = await supabase
      .from("profiles")
      .select("role")
      .eq("id", user.id)
      .single();
    if (profileError) throw profileError;
    const resolvedRole = normalizeRole(profile.role);
    if (!resolvedRole || (expectedRole && resolvedRole !== expectedRole)) {
      throw new Error("The account profile role does not match the requested workspace.");
    }
    router.refresh();
    router.replace(workspaceForRole(resolvedRole));
    router.refresh();
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage("");
    setBusy(true);
    try {
      if (mode === "login") {
        await signInWith(email, password);
        return;
      }
      const response = await fetch("/api/auth/signup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email,
          password,
          fullName: fullName.trim(),
          role: normalizeRole(role),
        }),
      });
      if (!response.ok) {
        const result = (await response.json()) as { error?: string };
        throw new Error(result.error ?? t("signupFailed"));
      }
      await signInWith(email, password, role);
    } catch {
      setErrorMessage(mode === "signup" ? t("signupFailed") : t("loginFailed"));
    } finally {
      setBusy(false);
    }
  }

  const loginError =
    errorMessage.includes("Invalid login credentials") ||
    errorMessage.includes("Email not confirmed")
      ? t("loginFailed")
      : errorMessage;

  return (
    <main className="min-h-screen">
      <div className="mx-auto grid max-w-6xl gap-8 px-5 py-10 lg:grid-cols-[0.85fr_1.15fr] lg:gap-10 lg:px-8 lg:py-16">
        <section className="self-start rounded-3xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
          <Link
            href="/"
            className="inline-flex items-center gap-2 text-sm font-semibold text-slate-500 hover:text-emerald-800"
          >
            <ArrowLeft size={16} /> {t("home")}
          </Link>
          <div className="mt-7 grid size-12 place-items-center rounded-2xl bg-emerald-100 text-emerald-800">
            <HandHeart size={22} />
          </div>
          <h1 className="mt-5 text-3xl font-extrabold text-slate-950">{t("loginTitle")}</h1>
          <p className="mt-2 leading-7 text-slate-600">{t("loginBody")}</p>

          <div className="mt-6 grid grid-cols-2 rounded-xl bg-slate-100 p-1" role="tablist" aria-label={t("loginTitle")}>
            {(["login", "signup"] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                role="tab"
                aria-selected={mode === tab}
                onClick={() => {
                  setMode(tab);
                  setErrorMessage("");
                }}
                className={`min-h-11 rounded-lg px-3 text-sm font-extrabold transition ${
                  mode === tab ? "bg-white text-emerald-800 shadow-sm" : "text-slate-500 hover:text-slate-800"
                }`}
              >
                {t(tab === "login" ? "loginTab" : "signupTab")}
              </button>
            ))}
          </div>

          <form className="mt-7 space-y-4" onSubmit={handleSubmit}>
            {mode === "signup" && (
              <label className="block text-sm font-bold text-slate-700">
                {t("fullName")}
                <input
                  autoComplete="name"
                  className="field-control"
                  required
                  value={fullName}
                  onChange={(event) => setFullName(event.target.value)}
                />
              </label>
            )}
            <label className="block text-sm font-bold text-slate-700">
              {t("email")}
              <input
                autoComplete="username"
                className="field-control"
                type="email"
                required
                value={email}
                onChange={(event) => setEmail(event.target.value)}
              />
            </label>
            <label className="block text-sm font-bold text-slate-700">
              {t("password")}
              <input
                autoComplete={mode === "login" ? "current-password" : "new-password"}
                className="field-control"
                type="password"
                minLength={8}
                required
                value={password}
                onChange={(event) => setPassword(event.target.value)}
              />
            </label>
            {mode === "signup" && (
              <label className="block text-sm font-bold text-slate-700">
                {t("role")}
                <select
                  className="field-control"
                  value={role}
                  onChange={(event) => setRole(event.target.value as UserRole)}
                >
                  <option value="donor">{t("roleDonor")}</option>
                  <option value="rider">{t("roleRider")}</option>
                  <option value="hub_manager">{t("roleHub")}</option>
                </select>
              </label>
            )}
            {loginError && (
              <p role="alert" className="rounded-2xl bg-rose-50 px-4 py-3 text-sm font-medium text-rose-800">
                {mode === "signup" ? t("signupFailed") : loginError}
              </p>
            )}
            <button
              className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 font-extrabold text-white transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-60"
              type="submit"
              disabled={busy}
            >
              {mode === "login" ? <KeyRound size={17} /> : <UserRoundPlus size={17} />}
              {busy ? t("loading") : mode === "login" ? t("login") : t("signup")}
            </button>
          </form>

        </section>

        <DemoQuickLogin />
      </div>
    </main>
  );
}
