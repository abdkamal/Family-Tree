"use client";

import { useEffect, useState } from "react";
import { UserPlus, UserSearch } from "lucide-react";
import { Modal } from "@/components/ui/Modal";
import {
  PersonForm,
  type PersonPayload,
  type PersonFormValues,
} from "@/components/PersonForm";
import { PersonPicker } from "@/components/PersonPicker";
import { api } from "@/lib/client-api";
import { deriveChildNameDefaults } from "@/lib/names";
import { useToast } from "@/components/ui/Toast";
import type { PersonDetails } from "@/lib/person-details";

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
  onBulk?: (anchor: RelationAnchor) => void;
}

export function RelationDialog({ open, anchor, onClose, onDone, onBulk }: Props) {
  const toast = useToast();
  const [step, setStep] = useState<"menu" | "mode" | "new" | "existing">("menu");
  const [option, setOption] = useState<Option | null>(null);
  const [preparing, setPreparing] = useState(false);
  const [childInitial, setChildInitial] = useState<Partial<PersonFormValues>>({});
  const [autoKeys, setAutoKeys] = useState<Array<keyof PersonFormValues>>([]);
  const [hint, setHint] = useState<React.ReactNode>(null);

  useEffect(() => {
    if (open) {
      setStep("menu");
      setOption(null);
      setChildInitial({});
      setAutoKeys([]);
      setHint(null);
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

  /** يحسب قيم اسم الطفل الافتراضية من الأب (أو زوج الأم) قبل فتح النموذج. */
  async function startNew() {
    if (!option || !anchor) return;
    setChildInitial(option.gender ? { gender: option.gender } : {});
    setAutoKeys([]);
    setHint(null);

    if (option.action === "add-child") {
      setPreparing(true);
      try {
        let source: {
          firstName: string | null;
          fatherName: string | null;
          familyName: string | null;
        } | null = null;
        let suggestHint: React.ReactNode = null;

        if (anchor.gender === "MALE") {
          const p = await api.get<PersonDetails>(`/api/v1/people/${anchor.id}`);
          source = p;
        } else {
          // امرأة: لا نستخدم اسمها كأب — نقترح من الزوج إن وُجد زوج واحد
          const mother = await api.get<PersonDetails>(
            `/api/v1/people/${anchor.id}`,
          );
          if (mother.spouses.length === 1) {
            const sp = await api.get<PersonDetails>(
              `/api/v1/people/${mother.spouses[0]!.id}`,
            );
            source = sp;
            suggestHint = `الأب المقترح: ${sp.fullName}`;
          } else if (mother.spouses.length > 1) {
            suggestHint = "لهذا الشخص أكثر من زوج — أدخل بيانات الأب يدويًا.";
          }
        }

        if (source) {
          const d = deriveChildNameDefaults(source);
          const init: Partial<PersonFormValues> = { gender: option.gender };
          const keys: Array<keyof PersonFormValues> = [];
          if (d.fatherName) {
            init.fatherName = d.fatherName;
            keys.push("fatherName");
          }
          if (d.grandfatherName) {
            init.grandfatherName = d.grandfatherName;
            keys.push("grandfatherName");
          }
          if (d.familyName) {
            init.familyName = d.familyName;
            keys.push("familyName");
          }
          setChildInitial(init);
          setAutoKeys(keys);
        }
        setHint(suggestHint);
      } catch {
        /* في حال الفشل نفتح نموذجًا فارغًا */
      } finally {
        setPreparing(false);
      }
    }
    setStep("new");
  }

  async function submitNew(payload: PersonPayload) {
    if (!option || !anchor) return;
    const res = await api.post<{ id: string | null; message?: string }>("/api/v1/relationships", {
      action: option.action,
      personId: anchor.id,
      mode: "new",
      person: payload,
      ...(option.action === "add-child" ? { setAsTreeParent: true } : {}),
    });
    toast.show(res.message ?? "تمت الإضافة", "success");
    onDone(res.id ?? undefined);
  }

  async function submitExisting(relatedId: string) {
    if (!option || !anchor) return;
    try {
      const res = await api.post<{ message?: string }>("/api/v1/relationships", {
        action: option.action,
        personId: anchor.id,
        mode: "existing",
        relatedId,
      });
      toast.show(res.message ?? "تمت الإضافة", "success");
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
      {option?.action === "add-spouse" && (
        <p className="mb-4 rounded-lg border bg-[var(--surface)] p-3 text-sm text-[var(--text)]">
          عند حفظ الزوجة الوحيدة تُربط كأم للأبناء الذين ليس لديهم أم مسجلة.
          لن تُستبدل أي أم موجودة، وعند تعدد الزوجات يجب اختيار الأم يدويًا.
        </p>
      )}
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
            {onBulk && (
              <button
                onClick={() => onBulk(anchor)}
                className="mt-2 w-full rounded-xl border border-brand-200 bg-brand-50 px-3 py-2.5 text-sm font-medium text-brand-800 hover:bg-brand-100 dark:border-brand-700 dark:bg-brand-900 dark:text-brand-100 dark:hover:bg-brand-800"
              >
                + إضافة عدة أبناء دفعة واحدة
              </button>
            )}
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
            onClick={startNew}
            disabled={preparing}
            className="flex flex-col items-center gap-2 rounded-xl border p-5 hover:border-brand-500 hover:bg-brand-50 disabled:opacity-60"
          >
            <UserPlus className="h-7 w-7 text-brand-600" />
            <span className="text-sm font-medium">
              {preparing ? "جارٍ التحضير..." : "شخص جديد"}
            </span>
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
          initial={childInitial}
          autofilledKeys={autoKeys}
          hint={hint}
          submitLabel="إضافة"
          onSubmit={submitNew}
          onCancel={() => setStep("mode")}
        />
      )}

      {step === "existing" && option && (
        <PersonPicker
          autoFocus
          excludeId={anchor.id}
          gender={option.gender}
          onPick={(p) => submitExisting(p.id)}
        />
      )}
    </Modal>
  );
}
