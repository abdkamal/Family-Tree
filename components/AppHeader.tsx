"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { LogOut, Menu, TreePine, Archive, Settings, Table2, Cake, ClipboardList, HeartPulse } from "lucide-react";
import { useUser } from "@/components/UserProvider";
import { ThemeToggle } from "@/components/ThemeToggle";
import { api } from "@/lib/client-api";
import { cn } from "@/lib/cn";

export function AppHeader({
  title,
  familyName,
}: {
  title: string;
  familyName?: string | null;
}) {
  const user = useUser();
  const router = useRouter();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [pendingForms, setPendingForms] = useState(0);
  const [healthErrors, setHealthErrors] = useState(0);
  const isAdmin = user.role === "ADMIN";
  const isDevelopment = process.env.NEXT_PUBLIC_APP_MODE === "development";

  async function logout() {
    // تأكيد: زر الخروج بجوار القائمة ويُضغط بالخطأ على الجوال
    if (!window.confirm("هل تريد تسجيل الخروج؟")) return;
    await api.post("/api/auth/logout").catch(() => {});
    router.replace("/login");
    router.refresh();
  }

  useEffect(() => {
    if (!isAdmin || (pathname !== "/settings" && pathname !== "/form-requests")) return;
    api.get<{ pending: number }>("/api/v1/form-requests/summary")
      .then((res) => setPendingForms(res.pending))
      .catch(() => {});
  }, [isAdmin, pathname]);

  useEffect(() => {
    if (!isAdmin) return;
    api.get<{ errors: number }>("/api/v1/data-health?counts=1")
      .then((res) => setHealthErrors(res.errors))
      .catch(() => {});
  }, [isAdmin, pathname]);

  const links = [
    { href: "/", label: "الشجرة", icon: TreePine, show: true, badge: 0 },
    { href: "/birthdays", label: "أعياد الميلاد", icon: Cake, show: true, badge: 0 },
    { href: "/archive", label: "الأرشيف", icon: Archive, show: isAdmin, badge: 0 },
    { href: "/data", label: "إدارة البيانات", icon: Table2, show: isAdmin, badge: 0 },
    { href: "/data-health", label: "صحة البيانات", icon: HeartPulse, show: isAdmin, badge: healthErrors },
    { href: "/form-requests", label: "طلبات التحديث", icon: ClipboardList, show: isAdmin, badge: pendingForms },
    { href: "/settings", label: "الإعدادات", icon: Settings, show: true, badge: 0 },
  ].filter((l) => l.show);

  return (
    <header className="z-30 flex h-14 shrink-0 items-center justify-between gap-2 border-b bg-[var(--surface)] px-3 pt-[env(safe-area-inset-top)] sm:px-4 box-content">
      <div className="flex min-w-0 items-center gap-2">
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-brand-600 text-white">
          <TreePine className="h-5 w-5" />
        </div>
        <span className="min-w-0 truncate font-bold">
          {familyName ? `${title} ${familyName}` : title}
        </span>
      </div>

      <nav className="hidden items-center gap-1 md:flex">
        {links.map((l) => (
          <Link
            key={l.href}
            href={l.href}
            className={cn(
              "flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm transition-colors",
              pathname === l.href
                ? "bg-brand-50 text-brand-700"
                : "text-[var(--text-muted)] hover:bg-[var(--surface-2)]",
            )}
          >
            <l.icon className="h-4 w-4" />
            {l.label}
            {l.badge > 0 && (
              <span className="rounded-full bg-brand-600 px-1.5 text-xs text-white">{l.badge}</span>
            )}
          </Link>
        ))}
      </nav>

      <div className="flex shrink-0 items-center gap-1">
        <ThemeToggle />
        <span className="hidden text-sm text-[var(--text-muted)] sm:inline">
          {user.username}
          {isAdmin && <span className="mr-1 text-brand-600"> (مدير)</span>}
        </span>
        {isAdmin && isDevelopment && (
          <span className="rounded bg-amber-100 px-1.5 py-0.5 text-xs font-semibold text-amber-900">DEV</span>
        )}
        <button
          onClick={logout}
          aria-label="تسجيل الخروج"
          className="rounded-lg p-2.5 text-[var(--text-muted)] hover:bg-[var(--surface-2)]"
        >
          <LogOut className="h-5 w-5" />
        </button>
        <button
          onClick={() => setOpen((o) => !o)}
          aria-label="القائمة"
          aria-expanded={open}
          className="rounded-lg p-2.5 text-[var(--text-muted)] hover:bg-[var(--surface-2)] md:hidden"
        >
          <Menu className="h-5 w-5" />
        </button>
      </div>

      {open && (
        <>
          {/* خلفية تغلق القائمة عند اللمس خارجها */}
          <div
            className="fixed inset-0 top-[calc(3.5rem+env(safe-area-inset-top))] z-30 bg-black/20 md:hidden"
            onClick={() => setOpen(false)}
            aria-hidden="true"
          />
          <div className="absolute inset-x-0 top-[calc(3.5rem+env(safe-area-inset-top))] z-40 border-b bg-[var(--surface)] p-2 shadow-soft md:hidden">
            {links.map((l) => (
              <Link
                key={l.href}
                href={l.href}
                onClick={() => setOpen(false)}
                className={cn(
                  "flex items-center gap-2 rounded-lg px-3 py-3 text-sm",
                  pathname === l.href
                    ? "bg-brand-50 text-brand-700"
                    : "hover:bg-[var(--surface-2)]",
                )}
              >
                <l.icon className="h-4 w-4" />
                {l.label}
                {l.badge > 0 && (
                  <span className="rounded-full bg-brand-600 px-1.5 text-xs text-white">{l.badge}</span>
                )}
              </Link>
            ))}
          </div>
        </>
      )}
    </header>
  );
}
