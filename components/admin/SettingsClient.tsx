"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Input, Label } from "@/components/ui/Field";
import { Modal } from "@/components/ui/Modal";
import { PersonPicker } from "@/components/PersonPicker";
import { useToast } from "@/components/ui/Toast";
import { api } from "@/lib/client-api";

interface Settings {
  title: string;
  timezone: string;
  rootPersonId: string | null;
}

export function SettingsClient() {
  const toast = useToast();
  const [s, setS] = useState<Settings | null>(null);
  const [busy, setBusy] = useState(false);
  const [pickRoot, setPickRoot] = useState(false);
  const [rootName, setRootName] = useState<string>("");

  async function load() {
    const res = await api.get<Settings>("/api/v1/settings");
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

  if (!s) return <p className="p-4 text-[var(--text-muted)]">جارٍ التحميل...</p>;

  return (
    <div className="mx-auto max-w-xl p-4">
      <h1 className="mb-4 text-xl font-bold">الإعدادات</h1>
      <div className="space-y-4 rounded-2xl border bg-[var(--surface)] p-4">
        <div>
          <Label>عنوان التطبيق</Label>
          <Input
            value={s.title}
            onChange={(e) => setS({ ...s, title: e.target.value })}
          />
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
        <div className="flex justify-end">
          <Button loading={busy} onClick={save}>
            حفظ
          </Button>
        </div>
      </div>

      <Modal open={pickRoot} onClose={() => setPickRoot(false)} title="اختيار الجذر">
        <PersonPicker onPick={(p) => setRoot(p.id, p.fullName)} />
      </Modal>
    </div>
  );
}
