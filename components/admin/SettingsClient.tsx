"use client";

import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Palette, Settings2, ShieldCheck, KeyRound, Info, Database, ClipboardList } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Input, Label } from "@/components/ui/Field";
import { Modal } from "@/components/ui/Modal";
import { PersonPicker } from "@/components/PersonPicker";
import { ChangePasswordForm } from "@/components/ChangePasswordForm";
import { UsersClient } from "@/components/admin/UsersClient";
import { AuditLogClient } from "@/components/admin/AuditLogClient";
import { DatabaseBackupClient } from "@/components/admin/DatabaseBackupClient";
import { useToast } from "@/components/ui/Toast";
import { api } from "@/lib/client-api";
import { copyText } from "@/lib/copy-text";
import {
  DEFAULT_CARD_COLORS,
  resolveCardColors,
  type CardColorConfig,
} from "@/lib/card-colors";

interface Settings {
  title: string;
  timezone: string;
  rootPersonId: string | null;
  familyName: string | null;
  baseCountry: string;
  cardColors: CardColorConfig;
  version: string;
  publicFormEnabled?: boolean;
  publicFormMessage?: string | null;
}

interface FormSummary {
  pending: number;
  ineligible: number;
  enabled: boolean;
}

type TabId = "general" | "colors" | "users" | "password" | "audit" | "database" | "form" | "about";

const COLOR_ROWS: {
  key: keyof Pick<CardColorConfig, "deceased" | "child" | "female" | "insidePalestine" | "default">;
  enableKey?: keyof CardColorConfig;
  label: string;
}[] = [
  { key: "deceased", enableKey: "deceasedEnabled", label: "المتوفى" },
  { key: "child", enableKey: "childEnabled", label: "أقل من 18" },
  { key: "female", enableKey: "femaleEnabled", label: "الأنثى" },
  { key: "insidePalestine", enableKey: "insidePalestineEnabled", label: "داخل فلسطين" },
  { key: "default", label: "الافتراضي" },
];

export function SettingsClient({
  isAdmin,
  canResetOtherPasswords,
  canManageRoles,
  canViewAudit,
  canManageDatabase,
}: {
  isAdmin: boolean;
  canResetOtherPasswords: boolean;
  canManageRoles: boolean;
  canViewAudit: boolean;
  canManageDatabase: boolean;
}) {
  const toast = useToast();
  const searchParams = useSearchParams();
  const [s, setS] = useState<Settings | null>(null);
  const [busy, setBusy] = useState(false);
  const [pickRoot, setPickRoot] = useState(false);
  const [rootName, setRootName] = useState("");
  const [tab, setTab] = useState<TabId>(isAdmin ? "general" : "password");
  const [formSummary, setFormSummary] = useState<FormSummary | null>(null);
  const [formMessage, setFormMessage] = useState("");
  const [formLink, setFormLink] = useState("/update");
  const formLinkRef = useRef<HTMLInputElement>(null);

  const tabs: { id: TabId; label: string; icon: typeof Settings2 }[] = [
    ...(isAdmin
      ? [
          { id: "general" as const, label: "عام", icon: Settings2 },
          { id: "colors" as const, label: "ألوان البطاقات", icon: Palette },
          { id: "form" as const, label: "نموذج العائلة", icon: ClipboardList },
          { id: "users" as const, label: "المستخدمون", icon: ShieldCheck },
          ...(canViewAudit ? [{ id: "audit" as const, label: "السجلات", icon: Info }] : []),
          ...(canManageDatabase ? [{ id: "database" as const, label: "قاعدة البيانات", icon: Database }] : []),
        ]
      : []),
    { id: "password", label: "كلمة المرور", icon: KeyRound },
    { id: "about", label: "حول النظام", icon: Info },
  ];

  useEffect(() => {
    const requested = searchParams.get("tab") as TabId | null;
    const adminTabs: TabId[] = [
      "general",
      "colors",
      "form",
      "users",
      ...(canViewAudit ? (["audit"] as TabId[]) : []),
      ...(canManageDatabase ? (["database"] as TabId[]) : []),
      "password",
      "about",
    ];
    const allowed: TabId[] = isAdmin ? adminTabs : ["password", "about"];
    if (requested && allowed.includes(requested)) setTab(requested);
  }, [searchParams, isAdmin, canViewAudit, canManageDatabase]);

  async function load() {
    const res = await api.get<Settings>("/api/v1/settings");
    res.cardColors = resolveCardColors(res.cardColors);
    setS(res);
    setFormMessage(res.publicFormMessage ?? "");
    if (isAdmin && res.rootPersonId) {
      try {
        const d = await api.get<{ fullName: string }>(`/api/v1/people/${res.rootPersonId}`);
        setRootName(d.fullName);
      } catch {
        setRootName("");
      }
    }
  }

  useEffect(() => {
    load().catch((e) => toast.show((e as Error).message, "error"));
    if (isAdmin) {
      setFormLink(`${window.location.origin}/update`);
      api.get<FormSummary>("/api/v1/form-requests/summary").then(setFormSummary).catch(() => {});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAdmin]);

  async function toggleForm(enabled: boolean) {
    setBusy(true);
    try {
      await api.patch("/api/v1/settings", { publicFormEnabled: enabled });
      setS((prev) => (prev ? { ...prev, publicFormEnabled: enabled } : prev));
      setFormSummary((prev) => (prev ? { ...prev, enabled } : prev));
      toast.show(enabled ? "تم فتح النموذج" : "تم إغلاق النموذج", "success");
    } catch (err) {
      toast.show((err as Error).message, "error");
    } finally {
      setBusy(false);
    }
  }

  async function saveFormMessage() {
    setBusy(true);
    try {
      await api.patch("/api/v1/settings", { publicFormMessage: formMessage });
      toast.show("تم حفظ رسالة النموذج", "success");
    } catch (err) {
      toast.show((err as Error).message, "error");
    } finally {
      setBusy(false);
    }
  }

  async function copyFormLink() {
    const link = formLink.startsWith("http") ? formLink : `${window.location.origin}/update`;
    const result = await copyText(link);
    if (result === "copied") {
      toast.show("تم نسخ الرابط", "success");
      return;
    }
    formLinkRef.current?.focus();
    formLinkRef.current?.select();
    toast.show("حدّد الرابط وانسخه يدويًا", "error");
  }

  async function save() {
    if (!s || !isAdmin) return;
    setBusy(true);
    try {
      await api.patch("/api/v1/settings", {
        title: s.title,
        timezone: s.timezone,
        familyName: s.familyName,
        baseCountry: s.baseCountry,
        cardColors: s.cardColors,
      });
      toast.show("تم الحفظ", "success");
    } catch (err) {
      toast.show((err as Error).message, "error");
    } finally {
      setBusy(false);
    }
  }

  async function setRoot(id: string, name: string) {
    if (!isAdmin) return;
    try {
      await api.patch("/api/v1/settings", { rootPersonId: id });
      setRootName(name);
      setS((prev) => (prev ? { ...prev, rootPersonId: id } : prev));
      setPickRoot(false);
      toast.show("تم تعيين الجذر", "success");
    } catch (err) {
      toast.show((err as Error).message, "error");
    }
  }

  function setColor(key: keyof CardColorConfig, value: string | boolean) {
    setS((prev) =>
      prev ? { ...prev, cardColors: { ...prev.cardColors, [key]: value } } : prev,
    );
  }

  return (
    <div className="h-full overflow-y-auto bg-[var(--surface-2)] p-4 sm:p-6">
      <div className="mx-auto max-w-4xl">
        <div className="mb-5 rounded-2xl border bg-[var(--surface)] p-5 shadow-sm">
          <h1 className="text-xl font-bold">الإعدادات</h1>
          <p className="mt-1 text-sm text-[var(--text-muted)]">إدارة إعدادات الشجرة والحساب من مكان واحد.</p>
        </div>

        <div className="mb-4 flex gap-2 overflow-x-auto border-b border-[var(--border)] pb-2">
          {tabs.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setTab(item.id)}
                className={`flex min-h-11 shrink-0 items-center gap-2 rounded-xl px-3 text-sm ${active ? "bg-brand-800 text-white shadow-sm" : "border bg-[var(--surface)] text-[var(--text)] hover:bg-[var(--surface-2)]"}`}
              >
                <Icon className="h-4 w-4" />
                {item.label}
              </button>
            );
          })}
        </div>

        {!s && tab !== "password" && tab !== "database" ? (
          <div className="rounded-2xl border bg-[var(--surface)] p-6 text-[var(--text-muted)]">جارٍ التحميل...</div>
        ) : (
          <>
            {tab === "general" && s && isAdmin && (
              <section className="space-y-4 rounded-2xl border bg-[var(--surface)] p-5 shadow-sm">
                <div>
                  <h2 className="font-semibold">الإعدادات العامة</h2>
                  <p className="mt-1 text-sm text-[var(--text-muted)]">الهوية الأساسية للشجرة وبياناتها الافتراضية.</p>
                </div>
                <div>
                  <Label>عنوان التطبيق</Label>
                  <Input value={s.title} onChange={(e) => setS({ ...s, title: e.target.value })} />
                </div>
                <div>
                  <Label>اسم العائلة</Label>
                  <Input value={s.familyName ?? ""} onChange={(e) => setS({ ...s, familyName: e.target.value })} placeholder="مثال: أبو عون" />
                  <p className="mt-1 text-xs text-[var(--text-muted)]">يظهر في الشريط العلوي، وهو القيمة الافتراضية لحقل العائلة عند إضافة شخص.</p>
                </div>
                <div>
                  <Label>الدولة الأساسية للعائلة</Label>
                  <Input value={s.baseCountry} onChange={(e) => setS({ ...s, baseCountry: e.target.value })} />
                  <p className="mt-1 text-xs text-[var(--text-muted)]">يُبنى عليها فلتر «داخل/خارج البلد».</p>
                </div>
                <div>
                  <Label>المنطقة الزمنية</Label>
                  <Input value={s.timezone} onChange={(e) => setS({ ...s, timezone: e.target.value })} className="ltr-nums" />
                </div>
                <div>
                  <Label>الجد الأكبر (جذر الشجرة)</Label>
                  <div className="flex items-center gap-2">
                    <div className="flex-1 rounded-xl border px-3 py-2.5 text-sm">{rootName || "غير محدّد"}</div>
                    <Button variant="secondary" onClick={() => setPickRoot(true)}>تغيير</Button>
                  </div>
                </div>
                <div className="flex justify-end"><Button loading={busy} onClick={save}>حفظ الإعدادات العامة</Button></div>
              </section>
            )}

            {tab === "colors" && s && isAdmin && (
              <section className="space-y-4 rounded-2xl border bg-[var(--surface)] p-5 shadow-sm">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 className="font-semibold">ألوان بطاقات الشجرة</h2>
                    <p className="mt-1 text-sm text-[var(--text-muted)]">الأولوية: متوفى ← أقل من 18 ← أنثى ← داخل فلسطين ← افتراضي.</p>
                  </div>
                  <button className="min-h-11 text-sm font-medium text-brand-800 hover:underline dark:text-brand-200" onClick={() => setS({ ...s, cardColors: { ...DEFAULT_CARD_COLORS } })}>إعادة الألوان الافتراضية</button>
                </div>
                <div className="space-y-3">
                  {COLOR_ROWS.map((row) => (
                    <div key={row.key} className="flex flex-wrap items-center gap-3 rounded-xl border border-[var(--border)] p-3">
                      <span className="h-8 w-8 shrink-0 rounded-lg border" style={{ backgroundColor: s.cardColors[row.key] }} />
                      <span className="w-24 text-sm font-medium">{row.label}</span>
                      <input type="color" value={s.cardColors[row.key]} onChange={(e) => setColor(row.key, e.target.value)} className="h-9 w-12 cursor-pointer rounded border bg-transparent" aria-label={`لون ${row.label}`} />
                      <Input value={s.cardColors[row.key]} onChange={(e) => setColor(row.key, e.target.value)} className="ltr-nums max-w-[130px]" />
                      <button type="button" onClick={() => setColor(row.key, DEFAULT_CARD_COLORS[row.key])} className="min-h-11 rounded-lg border px-3 text-sm font-medium text-brand-800 hover:bg-[var(--surface-2)] dark:text-brand-200">افتراضي</button>
                      {row.enableKey && (
                        <label className="mr-auto flex items-center gap-1.5 text-xs text-[var(--text-muted)]">
                          <input type="checkbox" checked={s.cardColors[row.enableKey] !== false} onChange={(e) => setColor(row.enableKey!, e.target.checked)} />
                          مفعّل
                        </label>
                      )}
                    </div>
                  ))}
                </div>
                <div className="flex justify-end"><Button loading={busy} onClick={save}>حفظ ألوان البطاقات</Button></div>
              </section>
            )}

            {tab === "form" && s && isAdmin && (
              <section className="space-y-4 rounded-2xl border bg-[var(--surface)] p-5 shadow-sm">
                <div>
                  <h2 className="font-semibold">نموذج العائلة</h2>
                  <p className="mt-1 text-sm text-[var(--text-muted)]">
                    رابط عام بلا دخول. كل إرسال يبقى قيد المراجعة حتى تعتمده من «طلبات التحديث».
                  </p>
                </div>
                <p className="text-sm font-medium">{s.publicFormEnabled ? "النموذج مفتوح" : "النموذج مغلق"}</p>
                <Button className="min-h-11" loading={busy} onClick={() => void toggleForm(!s.publicFormEnabled)}>
                  {s.publicFormEnabled ? "إغلاق النموذج" : "فتح النموذج"}
                </Button>
                <div>
                  <Label htmlFor="formMessage">رسالة تظهر في صفحة النموذج (اختياري)</Label>
                  <Input id="formMessage" className="min-h-11" value={formMessage} onChange={(e) => setFormMessage(e.target.value)} />
                </div>
                <Button variant="secondary" className="min-h-11" loading={busy} onClick={() => void saveFormMessage()}>حفظ الرسالة</Button>
                <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
                  <div className="min-w-0 flex-1">
                    <Label htmlFor="formLink">رابط النموذج</Label>
                    <Input ref={formLinkRef} id="formLink" className="min-h-11 ltr-nums" readOnly value={formLink} dir="ltr" />
                  </div>
                  <Button variant="secondary" className="min-h-11" onClick={() => void copyFormLink()}>نسخ الرابط</Button>
                </div>
                <p className="text-sm text-[var(--text-muted)]">
                  طلبات قيد المراجعة: {formSummary?.pending ?? "…"}
                </p>
                <p className="text-sm text-[var(--text-muted)]">
                  سجلات لا تستطيع استخدام النموذج (ناقصة الهوية أو تاريخ الميلاد أو اسم الأم): {formSummary?.ineligible ?? "…"}
                </p>
              </section>
            )}

            {tab === "users" && isAdmin && (
              <section className="rounded-2xl border bg-[var(--surface)] p-5 shadow-sm">
                <div className="mb-4"><h2 className="font-semibold">المستخدمون والصلاحيات</h2><p className="mt-1 text-sm text-[var(--text-muted)]">إضافة المستخدمين وإدارة صلاحياتهم وكلمات مرورهم.</p></div>
                <UsersClient
                  embedded
                  canResetPasswords={canResetOtherPasswords}
                  canManageRoles={canManageRoles}
                />
              </section>
            )}

            {tab === "password" && (
              <section className="mx-auto max-w-lg rounded-2xl border bg-[var(--surface)] p-5 shadow-sm">
                <h2 className="font-semibold">تغيير كلمة المرور</h2>
                <p className="mt-1 text-sm text-[var(--text-muted)]">غيّر كلمة مرور حسابك الحالي.</p>
                <div className="mt-5"><ChangePasswordForm redirectTo="/settings?tab=password" /></div>
              </section>
            )}

            {tab === "audit" && canViewAudit && <AuditLogClient />}
            {tab === "database" && canManageDatabase && <DatabaseBackupClient />}

            {tab === "about" && (
              <section className="mx-auto max-w-lg rounded-2xl border bg-[var(--surface)] p-5 shadow-sm">
                <h2 className="font-semibold">حول النظام</h2>
                <p className="mt-1 text-sm text-[var(--text-muted)]">معلومات نظام شجرة العائلة.</p>
                <div className="mt-4 grid gap-3 sm:grid-cols-2">
                  <div className="rounded-xl bg-[var(--surface-2)] p-4">
                    <p className="text-sm text-[var(--text-muted)]">الإصدار</p>
                    <p className="mt-1 text-2xl font-bold num-ltr">v{s?.version ?? "…"}</p>
                  </div>
                  <div className="rounded-xl bg-[var(--surface-2)] p-4">
                    <p className="text-sm text-[var(--text-muted)]">مبرمج النظام</p>
                    <p className="mt-1 font-semibold">عبدالرحمن كمال أبوعون</p>
                  </div>
                </div>
              </section>
            )}
          </>
        )}
      </div>

      <Modal open={pickRoot} onClose={() => setPickRoot(false)} title="اختيار الجذر">
        <PersonPicker autoFocus onPick={(p) => setRoot(p.id, p.fullName)} />
      </Modal>
    </div>
  );
}
