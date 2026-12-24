"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { LogIn, LogOut, Utensils } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { createClient } from "@/lib/supabase/client";
import type { UserRole } from "@/lib/types";

const roleLabels = {
  donor: "accountRoleDonor",
  rider: "accountRoleRider",
  hub_manager: "accountRoleHub",
} as const;

export default function Navbar() {
  const { lang, setLang, t } = useI18n();
  const pathname = usePathname();
  const router = useRouter();
  const [role, setRole] = useState<UserRole | null>(null);
  const [signedIn, setSignedIn] = useState(false);
  const [authError, setAuthError] = useState("");

  useEffect(() => {
    let active = true;
    if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) {
      return () => {
        active = false;
      };
    }
    const supabase = createClient();
    const loadRole = async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (active) setSignedIn(Boolean(user));
      if (!user || !active) {
        if (active) setRole(null);
        return;
      }
      const { data } = await supabase
        .from("profiles")
        .select("role")
        .eq("id", user.id)
        .maybeSingle();
      if (active) setRole((data?.role as UserRole | undefined) ?? null);
    };
    void loadRole();
    const { data: listener } = supabase.auth.onAuthStateChange(() => {
      void loadRole();
    });
    return () => {
      active = false;
      listener.subscription.unsubscribe();
    };
  }, [pathname]);

  async function signOut() {
    setAuthError("");
    try {
      const { error } = await createClient().auth.signOut();
      if (error) throw error;
      setRole(null);
      setSignedIn(false);
      router.replace("/login");
      router.refresh();
    } catch {
      setAuthError(t("requestError"));
    }
  }

  const linkClass = (href: string) =>
    `rounded-full px-3 py-2 text-sm font-semibold transition ${
      pathname === href
        ? "bg-emerald-50 text-emerald-800"
        : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
    }`;

  return (
    <header className="sticky top-0 z-[1000] border-b border-slate-200/80 bg-white/95 backdrop-blur">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6 lg:px-8">
        <Link href="/" className="flex min-w-0 items-center gap-3" aria-label={t("brand")}>
          <span className="grid size-10 shrink-0 place-items-center rounded-2xl bg-emerald-600 text-white">
            <Utensils size={19} strokeWidth={2.5} />
          </span>
          <span className="min-w-0">
            <span className="block text-base font-extrabold leading-5 text-slate-900">
              {t("brand")}
            </span>
            <span className="block truncate text-[11px] font-medium text-slate-500">
              {t("subtitle")}
            </span>
          </span>
        </Link>

        <nav aria-label={t("home")} className="order-3 flex w-full items-center justify-between gap-1 overflow-x-auto sm:order-none sm:w-auto sm:justify-center">
          <Link className={linkClass("/")} href="/" aria-current={pathname === "/" ? "page" : undefined}>{t("home")}</Link>
          <Link className={linkClass("/donor")} href="/donor" aria-current={pathname === "/donor" ? "page" : undefined}>{t("navDonor")}</Link>
          <Link className={linkClass("/rider")} href="/rider" aria-current={pathname === "/rider" ? "page" : undefined}>{t("navRider")}</Link>
          <Link className={linkClass("/hub")} href="/hub" aria-current={pathname === "/hub" ? "page" : undefined}>{t("navHub")}</Link>
          <Link className={linkClass("/impact")} href="/impact" aria-current={pathname === "/impact" ? "page" : undefined}>{t("navImpact")}</Link>
        </nav>

        <div className="flex items-center gap-2">
          <div
            className="flex items-center rounded-full border border-slate-200 bg-slate-50 p-1"
            aria-label={t("languageControl")}
          >
            <button
              type="button"
              onClick={() => setLang("en")}
              aria-pressed={lang === "en"}
              className={`rounded-full px-2.5 py-1 text-xs font-bold ${
                lang === "en" ? "bg-white text-emerald-700 shadow-sm" : "text-slate-500"
              }`}
            >
              EN
            </button>
            <button
              type="button"
              onClick={() => setLang("ur")}
              aria-pressed={lang === "ur"}
              className={`rounded-full px-2.5 py-1 text-xs font-bold ${
                lang === "ur" ? "bg-white text-emerald-700 shadow-sm" : "text-slate-500"
              }`}
            >
              اردو
            </button>
          </div>
          <span className="inline-flex max-w-[84px] truncate rounded-full bg-emerald-50 px-2 py-2 text-[10px] font-bold text-emerald-800 sm:max-w-none sm:px-3 sm:text-xs">
            {role ? t(roleLabels[role]) : t("guestRole")}
          </span>
          {signedIn ? (
            <button
              type="button"
              onClick={() => void signOut()}
              className="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-full bg-slate-900 px-3 py-2 text-xs font-bold text-white transition hover:bg-slate-700 sm:px-4"
            >
              <LogOut size={14} /> {t("signOut")}
            </button>
          ) : (
            <Link
              href="/login"
              className="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-full bg-emerald-600 px-3 py-2 text-xs font-bold text-white transition hover:bg-emerald-700 sm:px-4"
            >
              <LogIn size={14} /> {t("login")}
            </Link>
          )}
        </div>
      </div>
      {authError && (
        <p role="alert" className="mx-auto max-w-7xl px-4 pb-2 text-end text-xs font-semibold text-rose-700 sm:px-6 lg:px-8">
          {authError}
        </p>
      )}
    </header>
  );
}
