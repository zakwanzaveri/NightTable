"use client";

import type { ReactNode } from "react";
import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, ShieldCheck } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { createClient } from "@/lib/supabase/client";
import type { UserRole } from "@/lib/types";

export default function RoleGuard({
  requiredRole,
  children,
}: {
  requiredRole: UserRole;
  children: ReactNode;
}) {
  const { t } = useI18n();
  const [profileState, setProfileState] = useState<{
    loading: boolean;
    role: UserRole | null;
  }>({ loading: true, role: null });

  useEffect(() => {
    let active = true;
    if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) {
      void Promise.resolve().then(() => {
        if (active) setProfileState({ loading: false, role: null });
      });
      return () => {
        active = false;
      };
    }

    const supabase = createClient();
    const checkRole = async () => {
      const { data: { user }, error: authError } = await supabase.auth.getUser();
      if (!active) return;
      if (authError || !user) {
        setProfileState({ loading: false, role: null });
        return;
      }
      const metadataRole = normalizeRole(user.user_metadata?.role);
      setProfileState({ loading: true, role: metadataRole });
      const { data: profile, error: profileError } = await supabase
        .from("profiles")
        .select("role")
        .eq("id", user.id)
        .maybeSingle();
      if (active) {
        setProfileState({
          loading: false,
          role: profileError ? null : normalizeRole(profile?.role),
        });
      }
    };

    void checkRole();
    const { data: { subscription } } = supabase.auth.onAuthStateChange(() => {
      if (active) {
        setProfileState((current) => ({ loading: true, role: current.role }));
      }
      void checkRole();
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, [requiredRole]);

  if (!profileState.loading && profileState.role === requiredRole) return children;

  if (profileState.loading) {
    return (
      <main className="grid min-h-[65vh] place-items-center bg-slate-50 px-4 py-12">
        <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
          <span className="mx-auto grid size-12 place-items-center rounded-2xl bg-emerald-50 text-emerald-700">
            <ShieldCheck size={23} />
          </span>
          <p className="mt-4 font-semibold text-slate-600">{t("roleGuardLoading")}</p>
        </div>
      </main>
    );
  }

  const messageKey = requiredRole === "donor"
    ? "roleGuardDonor"
    : requiredRole === "rider"
      ? "roleGuardRider"
      : "roleGuardHub";

  return (
    <main className="grid min-h-[70vh] place-items-center bg-slate-50 px-4 py-12">
      <section className="w-full max-w-xl rounded-2xl border border-slate-200 bg-white p-7 text-center shadow-sm sm:p-10">
        <span className="mx-auto grid size-14 place-items-center rounded-2xl bg-emerald-50 text-emerald-700">
          <ShieldCheck size={26} />
        </span>
        <h1 className="mt-5 text-2xl font-extrabold text-slate-950">{t("roleGuardTitle")}</h1>
        <p className="mx-auto mt-3 max-w-md leading-7 text-slate-600">{t(messageKey)}</p>
        <Link
          href={`/login?role=${requiredRole}`}
          className="mt-7 inline-flex min-h-14 w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-5 font-extrabold text-white shadow-sm transition hover:bg-emerald-700 sm:w-auto"
        >
          {t("roleGuardLogin")} <ArrowRight size={18} />
        </Link>
      </section>
    </main>
  );
}

function normalizeRole(value: unknown): UserRole | null {
  if (typeof value !== "string") return null;
  const role = value.trim().toLowerCase();
  return role === "donor" || role === "rider" || role === "hub_manager" ? role : null;
}
