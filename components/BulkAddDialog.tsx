"use client";

import { useEffect, useState } from "react";
import { Trash2, Plus, ClipboardPaste } from "lucide-react";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { Input, Label } from "@/components/ui/Field";
import { useToast } from "@/components/ui/Toast";
import { api } from "@/lib/client-api";
import { deriveChildNameDefaults } from "@/lib/names";
import type { RelationAnchor } from "@/components/RelationDialog";
import type { PersonDetails } from "@/lib/person-details";

interface Row {
  id: number;
  firstName: string;
  gender: "MALE" | "FEMALE";
  birthDate: string;
  nationalId: string;
}

interface Props {
  anchor: RelationAnchor | null;
  onClose: () => void;
  onDone: (focusId?: string) => void;
}

let rowCounter = 0;
const newRow = (gender: "MALE" | "FEMALE" = "MALE"): Row => ({
  id: ++rowCounter,
  firstName: "",
  gender,
  birthDate: "",
  nationalId: "",
});

export function BulkAddDialog({ anchor, onClose, onDone }: Props) {
  const toast = useToast();
  const open = !!anchor;

  const [shared, setShared] = useState({
    fatherName: "",
    grandfatherName: "",
    familyName: "",
  });
  const [rows, setRows] = useState<Row[]>([]);
  const [secondary, setSecondary] = useState<{ id: string; name: string } | null>(null);
  const [useSecondary, setUseSecondary] = useState(true);
  const [pasteText, setPasteText] = useState("");
  const [showPaste, setShowPaste] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open || !anchor) return;
    setShared({ fatherName: "", grandfatherName: "", familyName: "" });
    setRows([newRow(), newRow(), newRow()]);
    setSecondary(null);
    setUseSecondary(true);
    setPasteText("");
    setShowPaste(false);

    // نتجاهل نتائج طلب أُغلقت نافذته أو تغيّر الوالد قبل وصوله
    let cancelled = false;
    (async () => {
      try {
        const parent = await api.get<PersonDetails>(`/api/v1/people/${anchor.id}`);
        if (cancelled) return;
        if (anchor.gender === "MALE") {
          const d = deriveChildNameDefaults(parent);
          setShared({
            fatherName: d.fatherName ?? "",
            grandfatherName: d.grandfatherName ?? "",
            familyName: d.familyName ?? "",
          });
          // الأم المقترحة = الزوجة الوحيدة
          if (parent.spouses.length === 1) {
            setSecondary({ id: parent.spouses[0]!.id, name: parent.spouses[0]!.fullName });
          }
        } else {
          // امرأة: نرث من الزوج الوحيد إن وُجد
          if (parent.spouses.length === 1) {
            const sp = await api.get<PersonDetails>(
              `/api/v1/people/${parent.spouses[0]!.id}`,
            );
            if (cancelled) return;
            const d = deriveChildNameDefaults(sp);
            setShared({
              fatherName: d.fatherName ?? "",
              grandfatherName: d.grandfatherName ?? "",
              familyName: d.familyName ?? "",
            });
            setSecondary({ id: sp.id, name: sp.fullName });
          }
        }
      } catch {
        /* نموذج فارغ */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, anchor]);

  if (!anchor) return null;

  function setRow(id: number, patch: Partial<Row>) {
    setRows((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  }
  function addRow() {
    setRows((prev) => [...prev, newRow()]);
  }
  function removeRow(id: number) {
    setRows((prev) => (prev.length > 1 ? prev.filter((r) => r.id !== id) : prev));
  }
  function applyPaste() {
    const names = pasteText
      .split(/\r?\n/)
      .map((s) => s.replace(/\s+/g, " ").trim())
      .filter(Boolean);
    if (names.length === 0) return;
    setRows(names.map((n) => ({ ...newRow(), firstName: n })));
    setShowPaste(false);
    setPasteText("");
  }

  async function save() {
    if (!anchor) return;
    const valid = rows.filter((r) => r.firstName.trim().length > 0);
    if (valid.length === 0) {
      toast.show("أدخل اسم طفل واحد على الأقل", "error");
      return;
    }
    setBusy(true);
    try {
      const res = await api.post<{ ids: string[]; count: number }>(
        "/api/v1/people/bulk-children",
        {
          parentId: anchor.id,
          secondaryParentId: useSecondary && secondary ? secondary.id : null,
          shared: {
            fatherName: shared.fatherName.trim() || null,
            grandfatherName: shared.grandfatherName.trim() || null,
            familyName: shared.familyName.trim() || null,
          },
          children: valid.map((r) => ({
            firstName: r.firstName.trim(),
            gender: r.gender,
            birthDate: r.birthDate || null,
            nationalId: r.nationalId.trim() || null,
            lifeStatus: "ALIVE",
          })),
        },
      );
      toast.show(`تمت إضافة ${res.count} أبناء بنجاح`, "success");
      onDone(res.ids[0]);
    } catch (err) {
      toast.show((err as Error).message, "error");
    } finally {
      setBusy(false);
    }
  }

  const validCount = rows.filter((r) => r.firstName.trim().length > 0).length;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`إضافة عدة أبناء إلى: ${anchor.fullName}`}
      className="sm:max-w-2xl"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            إلغاء
          </Button>
          <Button loading={busy} onClick={save} disabled={validCount === 0}>
            حفظ {validCount} أبناء
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {/* الأجزاء الموروثة المشتركة */}
        <div className="rounded-xl bg-[var(--surface-2)] p-3">
          <p className="mb-2 text-xs font-medium text-[var(--text-muted)]">
            الأجزاء المشتركة (تُطبَّق على الجميع، تلقائية من الأب):
          </p>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <div>
              <Label htmlFor="sh-father">الأب</Label>
              <Input
                id="sh-father"
                value={shared.fatherName}
                onChange={(e) => setShared((s) => ({ ...s, fatherName: e.target.value }))}
              />
            </div>
            <div>
              <Label htmlFor="sh-grand">الجد</Label>
              <Input
                id="sh-grand"
                value={shared.grandfatherName}
                onChange={(e) =>
                  setShared((s) => ({ ...s, grandfatherName: e.target.value }))
                }
              />
            </div>
            <div>
              <Label htmlFor="sh-family">العائلة</Label>
              <Input
                id="sh-family"
                value={shared.familyName}
                onChange={(e) => setShared((s) => ({ ...s, familyName: e.target.value }))}
              />
            </div>
          </div>
          {secondary && (
            <label className="mt-2 flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={useSecondary}
                onChange={(e) => setUseSecondary(e.target.checked)}
              />
              {anchor.gender === "MALE" ? "الأم" : "الأب"} المقترح: {secondary.name} — ربطه لجميع الأبناء
            </label>
          )}
        </div>

        {/* الصفوف */}
        <div className="space-y-2">
          {rows.map((r, idx) => (
            <div
              key={r.id}
              className="grid grid-cols-1 items-end gap-2 rounded-xl border p-2 sm:grid-cols-[1.6fr_auto_1.2fr_1.2fr_auto]"
            >
              <div>
                <div className={idx === 0 ? "" : "sm:hidden"}><Label>الاسم</Label></div>
                <Input
                  value={r.firstName}
                  onChange={(e) => setRow(r.id, { firstName: e.target.value })}
                  placeholder={`الابن ${idx + 1}`}
                  aria-label={`اسم الابن ${idx + 1}`}
                />
              </div>
              <div>
                <div className={idx === 0 ? "" : "sm:hidden"}><Label>الجنس</Label></div>
                <div className="flex overflow-hidden rounded-xl border">
                  <button
                    type="button"
                    aria-pressed={r.gender === "MALE"}
                    aria-label={`ذكر — الابن ${idx + 1}`}
                    onClick={() => setRow(r.id, { gender: "MALE" })}
                    className={
                      "px-3 py-2.5 text-sm " +
                      (r.gender === "MALE" ? "bg-brand-600 text-white" : "")
                    }
                  >
                    ذكر
                  </button>
                  <button
                    type="button"
                    aria-pressed={r.gender === "FEMALE"}
                    aria-label={`أنثى — الابن ${idx + 1}`}
                    onClick={() => setRow(r.id, { gender: "FEMALE" })}
                    className={
                      "px-3 py-2.5 text-sm " +
                      (r.gender === "FEMALE" ? "bg-rose-500 text-white" : "")
                    }
                  >
                    أنثى
                  </button>
                </div>
              </div>
              <div>
                <div className={idx === 0 ? "" : "sm:hidden"}><Label>الميلاد</Label></div>
                <Input
                  type="date"
                  value={r.birthDate}
                  aria-label={`ميلاد الابن ${idx + 1}`}
                  onChange={(e) => setRow(r.id, { birthDate: e.target.value })}
                  className="ltr-nums"
                />
              </div>
              <div>
                <div className={idx === 0 ? "" : "sm:hidden"}><Label>رقم الهوية</Label></div>
                <Input
                  value={r.nationalId}
                  aria-label={`رقم هوية الابن ${idx + 1}`}
                  onChange={(e) => setRow(r.id, { nationalId: e.target.value })}
                  className="ltr-nums"
                  inputMode="numeric"
                />
              </div>
              <button
                type="button"
                onClick={() => removeRow(r.id)}
                aria-label="حذف الصف"
                className="mb-0.5 rounded-lg p-3 text-[var(--text-muted)] hover:bg-red-50 hover:text-red-600"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          ))}
        </div>

        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="secondary" onClick={addRow}>
            <Plus className="h-4 w-4" />
            إضافة صف
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setShowPaste((s) => !s)}>
            <ClipboardPaste className="h-4 w-4" />
            لصق أسماء متعددة
          </Button>
        </div>

        {showPaste && (
          <div className="rounded-xl border p-2">
            <p className="mb-1 text-xs text-[var(--text-muted)]">
              اكتب/الصق اسمًا في كل سطر، ثم حدّد الجنس لكل صف بعد التطبيق.
            </p>
            <textarea
              value={pasteText}
              onChange={(e) => setPasteText(e.target.value)}
              rows={4}
              className="w-full rounded-lg border bg-[var(--surface)] p-2 text-base sm:text-sm outline-none focus:border-brand-500"
              placeholder={"محمد\nمحمود\nفاطمة"}
            />
            <div className="mt-2 flex justify-end">
              <Button size="sm" onClick={applyPaste}>
                تطبيق
              </Button>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
