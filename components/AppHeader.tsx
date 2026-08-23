"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { LogOut, Menu, TreePine, Users, Archive, Settings, KeyRound, Table2, Upload, Cake } from "lucide-react";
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
  const isAdmin = user.role === "ADMIN";
  const isDevelopment = process.env.NEXT_PUBLIC_APP_MODE === "development";

  async function logout() {
    await api.post("/api/auth/logout").catch(() => {});
    router.replace("/login");
    router.refresh();
  }

  const links = [
    { href: "/", label: "الشجرة", icon: TreePine, show: true },
    { href: "/?birthdays=1", label: "أعياد الميلاد", icon: Cake, show: true },
    { href: "/users", label: "المستخدمون", icon: Users, show: isAdmin },
    { href: "/archive", label: "الأرشيف", icon: Archive, show: isAdmin },
    { href: "/data", label: "إدارة البيانات", icon: Table2, show: isAdmin },
    { href: "/import", label: "استيراد البيانات", icon: Upload, show: isAdmin },
    { href: "/settings", label: "الإعدادات", icon: Settings, show: isAdmin },
    { href: "/change-password", label: "كلمة المرور", icon: KeyRound, show: true },
  ].filter((l) => l.show);

  return (
    <header className="z-30 flex h-14 shrink-0 items-center justify-between border-b bg-[var(--surface)] px-3 sm:px-4">
      <div className="flex items-center gap-2">
        <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand-600 text-white">
          <TreePine className="h-5 w-5" />
        </div>
        <span className="font-bold">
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
          </Link>
        ))}
      </nav>

      <div className="flex items-center gap-1">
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
          className="rounded-lg p-2 text-[var(--text-muted)] hover:bg-[var(--surface-2)]"
        >
          <LogOut className="h-5 w-5" />
        </button>
        <button
          onClick={() => setOpen((o) => !o)}
          aria-label="القائمة"
          className="rounded-lg p-2 text-[var(--text-muted)] hover:bg-[var(--surface-2)] md:hidden"
        >
          <Menu className="h-5 w-5" />
        </button>
      </div>

      {open && (
        <div className="absolute inset-x-0 top-14 z-40 border-b bg-[var(--surface)] p-2 shadow-soft md:hidden">
          {links.map((l) => (
            <Link
              key={l.href}
              href={l.href}
              onClick={() => setOpen(false)}
              className={cn(
                "flex items-center gap-2 rounded-lg px-3 py-2.5 text-sm",
                pathname === l.href
                  ? "bg-brand-50 text-brand-700"
                  : "hover:bg-[var(--surface-2)]",
              )}
            >
              <l.icon className="h-4 w-4" />
              {l.label}
            </Link>
          ))}
        </div>
      )}
    </header>
  );
}
