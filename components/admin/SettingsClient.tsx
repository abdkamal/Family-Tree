"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Input, Label } from "@/components/ui/Field";
import { Modal } from "@/components/ui/Modal";
import { PersonPicker } from "@/components/PersonPicker";
import { useToast } from "@/components/ui/Toast";
import { api } from "@/lib/client-api";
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
}

const COLOR_ROWS: {
  key: keyof Pick<CardColorConfig, "deceased" | "child" | "female" | "default">;
  enableKey?: keyof CardColorConfig;
  label: string;
}[] = [
  { key: "deceased", enableKey: "deceasedEnabled", label: "المتوفى" },
  { key: "child", enableKey: "childEnabled", label: "أقل من 18" },
  { key: "female", enableKey: "femaleEnabled", label: "الأنثى" },
  { key: "default", label: "الافتراضي" },
];

export function SettingsClient() {
  const toast = useToast();
  const [s, setS] = useState<Settings | null>(null);
  const [busy, setBusy] = useState(false);
  const [pickRoot, setPickRoot] = useState(false);
  const [rootName, setRootName] = useState<string>("");

  async function load() {
    const res = await api.get<Settings>("/api/v1/settings");
    res.cardColors = resolveCardColors(res.cardColors);
    setS(res);
    if (res.rootPersonId) {
      try {
        const d = await api.get<{ fullName: string }>(
          `/api/v1/people/${res.rootPersonId}`,
        );
        setRootName(d.fullName);
      } catch {
        setRootName("");
      }
    }
  }
  useEffect(() => {
    load().catch((e) => toast.show((e as Error).message, "error"));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function save() {
    if (!s) return;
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

  if (!s) return <p className="p-4 text-[var(--text-muted)]">جارٍ التحميل...</p>;

  return (
    <div className="mx-auto max-w-xl overflow-y-auto p-4" style={{ maxHeight: "100%" }}>
      <div className="mb-4 flex items-center justify-between">
        <h1 className="text-xl font-bold">الإعدادات</h1>
        <span className="rounded-full bg-[var(--surface-2)] px-2 py-1 text-xs num-ltr">
          الإصدار v{s.version}
        </span>
      </div>

      <div className="space-y-4 rounded-2xl border bg-[var(--surface)] p-4">
        <div>
          <Label>عنوان التطبيق</Label>
          <Input value={s.title} onChange={(e) => setS({ ...s, title: e.target.value })} />
        </div>
        <div>
          <Label>اسم العائلة</Label>
          <Input
            value={s.familyName ?? ""}
            onChange={(e) => setS({ ...s, familyName: e.target.value })}
            placeholder="مثال: أبو عون"
          />
          <p className="mt-1 text-xs text-[var(--text-muted)]">
            يظهر في الشريط العلوي، وهو القيمة الافتراضية لحقل العائلة عند إضافة شخص (قابل للتعديل لكل شخص).
          </p>
        </div>
        <div>
          <Label>الدولة الأساسية للعائلة</Label>
          <Input
            value={s.baseCountry}
            onChange={(e) => setS({ ...s, baseCountry: e.target.value })}
          />
          <p className="mt-1 text-xs text-[var(--text-muted)]">
            يُبنى عليها فلتر «داخل/خارج البلد».
          </p>
        </div>
        <div>
          <Label>المنطقة الزمنية</Label>
          <Input
            value={s.timezone}
            onChange={(e) => setS({ ...s, timezone: e.target.value })}
            className="ltr-nums"
          />
        </div>
        <div>
          <Label>الجد الأكبر (جذر الشجرة)</Label>
          <div className="flex items-center gap-2">
            <div className="flex-1 rounded-xl border px-3 py-2.5 text-sm">
              {rootName || "غير محدّد"}
            </div>
            <Button variant="secondary" onClick={() => setPickRoot(true)}>
              تغيير
            </Button>
          </div>
        </div>
      </div>

      {/* ألوان بطاقات الشجرة */}
      <div className="mt-4 space-y-3 rounded-2xl border bg-[var(--surface)] p-4">
        <div className="flex items-center justify-between">
          <h2 className="font-semibold">ألوان بطاقات الشجرة</h2>
          <button
            className="text-xs text-brand-700 hover:underline"
            onClick={() => setS({ ...s, cardColors: { ...DEFAULT_CARD_COLORS } })}
          >
            إعادة الافتراضي
          </button>
        </div>
        <p className="text-xs text-[var(--text-muted)]">
          الأولوية: متوفى ← أقل من 18 ← أنثى ← افتراضي.
        </p>
        {COLOR_ROWS.map((row) => (
          <div key={row.key} className="flex items-center gap-3">
            <span
              className="h-8 w-8 shrink-0 rounded-lg border"
              style={{ backgroundColor: s.cardColors[row.key] }}
            />
            <span className="w-24 text-sm">{row.label}</span>
            <input
              type="color"
              value={s.cardColors[row.key]}
              onChange={(e) => setColor(row.key, e.target.value)}
              className="h-8 w-12 cursor-pointer rounded border bg-transparent"
              aria-label={`لون ${row.label}`}
            />
            <Input
              value={s.cardColors[row.key]}
              onChange={(e) => setColor(row.key, e.target.value)}
              className="ltr-nums max-w-[120px]"
            />
            {row.enableKey && (
              <label className="mr-auto flex items-center gap-1.5 text-xs text-[var(--text-muted)]">
                <input
                  type="checkbox"
                  checked={s.cardColors[row.enableKey] !== false}
                  onChange={(e) => setColor(row.enableKey!, e.target.checked)}
                />
                مفعّل
              </label>
            )}
          </div>
        ))}
      </div>

      <div className="mt-4 flex justify-end">
        <Button loading={busy} onClick={save}>
          حفظ الإعدادات
        </Button>
      </div>

      <Modal open={pickRoot} onClose={() => setPickRoot(false)} title="اختيار الجذر">
        <PersonPicker onPick={(p) => setRoot(p.id, p.fullName)} />
      </Modal>
    </div>
  );
}
