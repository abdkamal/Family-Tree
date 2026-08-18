"use client";

import { useEffect, useState } from "react";
import { UserPlus, UserSearch } from "lucide-react";
import { Modal } from "@/components/ui/Modal";
import { PersonForm, type PersonPayload } from "@/components/PersonForm";
import { PersonPicker } from "@/components/PersonPicker";
import { api } from "@/lib/client-api";
import { useToast } from "@/components/ui/Toast";

export interface RelationAnchor {
  id: string;
  fullName: string;
  gender: "MALE" | "FEMALE";
}

type Action = "add-child" | "add-parent" | "add-spouse" | "add-sibling";
interface Option {
  key: string;
  action: Action;
  gender: "MALE" | "FEMALE";
  label: string;
}

interface Props {
  open: boolean;
  anchor: RelationAnchor | null;
  onClose: () => void;
  onDone: (focusId?: string) => void;
}

export function RelationDialog({ open, anchor, onClose, onDone }: Props) {
  const toast = useToast();
  const [step, setStep] = useState<"menu" | "mode" | "new" | "existing">("menu");
  const [option, setOption] = useState<Option | null>(null);

  useEffect(() => {
    if (open) {
      setStep("menu");
      setOption(null);
    }
  }, [open]);

  if (!anchor) return null;

  const spouseLabel = anchor.gender === "MALE" ? "زوجة" : "زوج";
  const spouseGender: "MALE" | "FEMALE" =
    anchor.gender === "MALE" ? "FEMALE" : "MALE";

  const primary: Option[] = [
    { key: "son", action: "add-child", gender: "MALE", label: "ابن" },
    { key: "daughter", action: "add-child", gender: "FEMALE", label: "ابنة" },
    { key: "spouse", action: "add-spouse", gender: spouseGender, label: spouseLabel },
  ];
  const secondary: Option[] = [
    { key: "father", action: "add-parent", gender: "MALE", label: "أب" },
    { key: "mother", action: "add-parent", gender: "FEMALE", label: "أم" },
    { key: "brother", action: "add-sibling", gender: "MALE", label: "أخ" },
    { key: "sister", action: "add-sibling", gender: "FEMALE", label: "أخت" },
  ];

  function choose(opt: Option) {
    setOption(opt);
    setStep("mode");
  }

  async function submitNew(payload: PersonPayload) {
    if (!option || !anchor) return;
    const res = await api.post<{ id: string | null }>("/api/v1/relationships", {
      action: option.action,
      personId: anchor.id,
      mode: "new",
      person: payload,
      ...(option.action === "add-child" ? { setAsTreeParent: true } : {}),
    });
    toast.show("تمت الإضافة", "success");
    onDone(res.id ?? undefined);
  }

  async function submitExisting(relatedId: string) {
    if (!option || !anchor) return;
    try {
      await api.post("/api/v1/relationships", {
        action: option.action,
        personId: anchor.id,
        mode: "existing",
        relatedId,
      });
      toast.show("تمت الإضافة", "success");
      onDone(relatedId);
    } catch (err) {
      toast.show((err as Error).message, "error");
    }
  }

  const title =
    step === "menu"
      ? `إضافة إلى: ${anchor.fullName}`
      : option
        ? `إضافة ${option.label}`
        : "إضافة";

  return (
    <Modal open={open} onClose={onClose} title={title}>
      {step === "menu" && (
        <div className="space-y-4">
          <div>
            <p className="mb-2 text-xs font-medium text-[var(--text-muted)]">
              الأكثر استخدامًا
            </p>
            <div className="grid grid-cols-3 gap-2">
              {primary.map((o) => (
                <button
                  key={o.key}
                  onClick={() => choose(o)}
                  className="rounded-xl border px-3 py-4 text-sm font-medium hover:border-brand-500 hover:bg-brand-50"
                >
                  {o.label}
                </button>
              ))}
            </div>
          </div>
          <div>
            <p className="mb-2 text-xs font-medium text-[var(--text-muted)]">
              علاقات أخرى
            </p>
            <div className="grid grid-cols-4 gap-2">
              {secondary.map((o) => (
                <button
                  key={o.key}
                  onClick={() => choose(o)}
                  className="rounded-xl border px-2 py-3 text-sm hover:border-brand-500 hover:bg-brand-50"
                >
                  {o.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {step === "mode" && option && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <button
            onClick={() => setStep("new")}
            className="flex flex-col items-center gap-2 rounded-xl border p-5 hover:border-brand-500 hover:bg-brand-50"
          >
            <UserPlus className="h-7 w-7 text-brand-600" />
            <span className="text-sm font-medium">شخص جديد</span>
          </button>
          <button
            onClick={() => setStep("existing")}
            className="flex flex-col items-center gap-2 rounded-xl border p-5 hover:border-brand-500 hover:bg-brand-50"
          >
            <UserSearch className="h-7 w-7 text-brand-600" />
            <span className="text-sm font-medium">اختيار شخص موجود</span>
          </button>
        </div>
      )}

      {step === "new" && option && (
        <PersonForm
          genderLocked
          initial={{ gender: option.gender }}
          submitLabel="إضافة"
          onSubmit={submitNew}
          onCancel={() => setStep("mode")}
        />
      )}

      {step === "existing" && option && (
        <PersonPicker excludeId={anchor.id} onPick={(p) => submitExisting(p.id)} />
      )}
    </Modal>
  );
}
