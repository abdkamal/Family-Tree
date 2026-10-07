"use client";

import { useEffect, useRef, useState } from "react";
import { Trash2, AlertTriangle } from "lucide-react";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { Input, Label } from "@/components/ui/Field";
import { PersonPicker } from "@/components/PersonPicker";
import { useToast } from "@/components/ui/Toast";
import { api } from "@/lib/client-api";
import type { DeleteImpact } from "@/lib/delete";

interface Props {
  personId: string | null;
  open: boolean;
  onClose: () => void;
  onDeleted: () => void;
}

export function DeletePersonDialog({ personId, open, onClose, onDeleted }: Props) {
  const toast = useToast();
  const [impact, setImpact] = useState<DeleteImpact | null>(null);
  const [confirmText, setConfirmText] = useState("");
  const [childMode, setChildMode] = useState<"independent" | "reparent">("independent");
  const [reparentTo, setReparentTo] = useState<{ id: string; name: string } | null>(null);
  const [newRoot, setNewRoot] = useState<{ id: string; name: string } | null>(null);
  const [busy, setBusy] = useState(false);

  // toast/onClose قد تتغيّر هويتهما كل رسم؛ نحفظهما في ref كي لا نعيد تحميل الأثر ونصفّر ما كُتب
  const toastRef = useRef(toast);
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    toastRef.current = toast;
    onCloseRef.current = onClose;
  });

  useEffect(() => {
    if (!open || !personId) return;
    // تجاهل استجابة طلب أُلغي (إغلاق أو تغيّر الشخص)
    let cancelled = false;
    setImpact(null);
    setConfirmText("");
    setChildMode("independent");
    setReparentTo(null);
    setNewRoot(null);
    api
      .get<DeleteImpact>(`/api/v1/people/${personId}/delete-impact`)
      .then((d) => {
        if (cancelled) return;
        setImpact(d);
        if (d.suggestedTreeParentId && d.suggestedTreeParentName) {
          setChildMode("reparent");
          setReparentTo({ id: d.suggestedTreeParentId, name: d.suggestedTreeParentName });
        }
      })
      .catch((e) => {
        if (cancelled) return;
        toastRef.current.show((e as Error).message, "error");
        onCloseRef.current();
      });
    return () => {
      cancelled = true;
    };
  }, [open, personId]);

  if (!impact) {
    return (
      <Modal open={open} onClose={onClose} title="حذف الشخص">
        <p className="py-6 text-center text-[var(--text-muted)]">جارٍ التحضير...</p>
      </Modal>
    );
  }

  const needsNewRoot = impact.isRoot && !impact.isLastPerson;
  const nameMatches =
    confirmText.replace(/\s+/g, " ").trim() ===
    impact.fullName.replace(/\s+/g, " ").trim();
  const canDelete =
    nameMatches &&
    (!needsNewRoot || !!newRoot) &&
    (impact.treeChildren.length === 0 ||
      childMode === "independent" ||
      !!reparentTo);

  async function doDelete() {
    if (!personId || !impact) return;
    setBusy(true);
    try {
      await api.post(`/api/v1/people/${personId}/delete`, {
        confirmName: confirmText,
        newRootId: needsNewRoot ? newRoot?.id : undefined,
        reparentTo:
          impact.treeChildren.length > 0 && childMode === "reparent"
            ? reparentTo?.id
            : null,
      });
      toast.show("تم حذف الشخص", "success");
      onDeleted();
    } catch (err) {
      toast.show((err as Error).message, "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="حذف الشخص نهائيًا"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            إلغاء
          </Button>
          <Button variant="danger" loading={busy} disabled={!canDelete} onClick={doDelete}>
            <Trash2 className="h-4 w-4" />
            حذف نهائي
          </Button>
        </>
      }
    >
      <div className="space-y-4 text-sm">
        <div className="flex items-start gap-2 rounded-lg bg-red-50 px-3 py-2 text-red-700">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            حذف <b>{impact.fullName}</b> نهائي ولا يمكن التراجع عنه. لن يتم حذف أي شخص آخر.
          </span>
        </div>

        <div>
          <p className="mb-1 text-xs font-medium text-[var(--text-muted)]">
            العلاقات المرتبطة (ستُزال روابطها فقط):
          </p>
          <ul className="list-inside list-disc text-[var(--text-muted)]">
            <li>الأبناء: {impact.childrenCount}</li>
            <li>الوالدان: {impact.parentsCount}</li>
            <li>الأزواج: {impact.spousesCount}</li>
            <li>علاقات الإخوة الصريحة: {impact.siblingsCount}</li>
          </ul>
        </div>

        {needsNewRoot && (
          <div className="rounded-lg border p-3">
            <p className="mb-2 font-medium text-amber-700">
              هذا الشخص هو الجد الأكبر المعروض. اختر شخصًا آخر ليصبح نقطة بداية الشجرة:
            </p>
            {newRoot ? (
              <div className="flex items-center justify-between">
                <span>{newRoot.name}</span>
                <Button size="sm" variant="ghost" onClick={() => setNewRoot(null)}>
                  تغيير
                </Button>
              </div>
            ) : (
              <PersonPicker
                autoFocus
                excludeId={impact.id}
                onPick={(p) => setNewRoot({ id: p.id, name: p.fullName })}
              />
            )}
          </div>
        )}

        {impact.treeChildren.length > 0 && (
          <div className="rounded-lg border p-3">
            <p className="mb-2 font-medium">
              لهذا الشخص {impact.treeChildren.length} أبناء يظهرون تحته. بعد الحذف:
            </p>
            <label className="mb-1.5 flex items-center gap-2">
              <input
                type="radio"
                checked={childMode === "independent"}
                onChange={() => setChildMode("independent")}
              />
              جعل الأبناء فروعًا مستقلة مؤقتًا
            </label>
            <label className="flex items-center gap-2">
              <input
                type="radio"
                checked={childMode === "reparent"}
                onChange={() => setChildMode("reparent")}
              />
              اختيار شخص ليظهر الأبناء تحته
            </label>
            {childMode === "reparent" && (
              <div className="mt-2">
                {reparentTo ? (
                  <div className="flex items-center justify-between">
                    <span>{reparentTo.name}</span>
                    <Button size="sm" variant="ghost" onClick={() => setReparentTo(null)}>
                      تغيير
                    </Button>
                  </div>
                ) : (
                  <PersonPicker
                    autoFocus
                    excludeId={impact.id}
                    onPick={(p) => setReparentTo({ id: p.id, name: p.fullName })}
                  />
                )}
              </div>
            )}
          </div>
        )}

        <div>
          <Label htmlFor="confirmName" required>
            اكتب اسم الشخص للتأكيد: {impact.fullName}
          </Label>
          <Input
            id="confirmName"
            value={confirmText}
            onChange={(e) => setConfirmText(e.target.value)}
            placeholder={impact.fullName}
          />
        </div>
      </div>
    </Modal>
  );
}
