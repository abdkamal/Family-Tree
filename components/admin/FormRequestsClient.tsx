"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Input, Label } from "@/components/ui/Field";
import { useToast } from "@/components/ui/Toast";
import { api } from "@/lib/client-api";
import { newPersonLines, type NewPersonInput } from "@/lib/public-form-match";

function NewPersonDetails({ lines }: { lines: { label: string; value: string }[] }) {
  return (
    <ul className="ms-12 -mt-1 mb-2 space-y-0.5 text-xs text-[var(--text-muted)]">
      {lines.map((l) => (
        <li key={l.label}>{l.label}: {l.value}</li>
      ))}
    </ul>
  );
}

interface Row {
  id: string;
  reference: string;
  status: string;
  submittedAt: string;
  personId: string;
  fullName: string;
}

interface FieldRow {
  field: string;
  label: string;
  before: string | null;
  after: string | null;
  current: string | null;
  stale: boolean;
}

interface NewMemberDetail {
  lines: { label: string; value: string }[];
  fatherMatched: boolean;
  father: { id: string; fullName: string } | null;
  spouses: { id: string; fullName: string }[];
  suggestedMotherId: string | null;
  nameMismatch?: boolean;
}

interface Detail {
  id: string;
  kind?: "UPDATE" | "NEW_MEMBER";
  reference: string;
  status: string;
  submittedAt: string;
  reviewNote: string | null;
  person: { id: string; fullName: string; gender?: string | null };
  stale: boolean;
  self: FieldRow[];
  relatives: { personId: string; fullName: string; missing: boolean; fields: FieldRow[] }[];
  newChildren: (NewPersonInput & { firstName: string; gender: string; motherName?: string | null })[];
  newSpouses: (NewPersonInput & { firstName: string })[];
  hasPhoto: boolean;
  newMember?: NewMemberDetail | null;
}

const STATUS_LABEL: Record<string, string> = {
  PENDING: "قيد المراجعة",
  APPROVED: "مقبول",
  REJECTED: "مرفوض",
  PARTIAL: "مقبول جزئيًا",
};

export function FormRequestsClient() {
  const toast = useToast();
  const [rows, setRows] = useState<Row[]>([]);
  const [status, setStatus] = useState("PENDING");
  const [q, setQ] = useState("");
  const [detail, setDetail] = useState<Detail | null>(null);
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  const [note, setNote] = useState("");
  const [motherId, setMotherId] = useState("");
  const [busy, setBusy] = useState(false);
  const loadSeq = useRef(0);

  async function load(nextStatus = status, nextQ = q) {
    const seq = ++loadSeq.current;
    const params = new URLSearchParams();
    if (nextStatus) params.set("status", nextStatus);
    if (nextQ.trim()) params.set("q", nextQ.trim());
    const res = await api.get<{ requests: Row[] }>(`/api/v1/form-requests?${params.toString()}`);
    if (seq !== loadSeq.current) return;
    setRows(res.requests);
  }

  useEffect(() => {
    load().catch((e) => toast.show((e as Error).message, "error"));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status]);

  const groups = useMemo(() => {
    const map = new Map<string, { name: string; rows: Row[] }>();
    for (const row of rows) {
      const g = map.get(row.personId) ?? { name: row.fullName, rows: [] };
      g.rows.push(row);
      map.set(row.personId, g);
    }
    return [...map.values()];
  }, [rows]);

  function keyOf(scope: string, field: string) {
    return `${scope}:${field}`;
  }

  async function open(id: string) {
    const data = await api.get<Detail>(`/api/v1/form-requests/${id}`);
    const next: Record<string, boolean> = {};
    for (const field of data.self) next[keyOf("self", field.field)] = true;
    for (const rel of data.relatives) for (const field of rel.fields) next[keyOf(rel.personId, field.field)] = true;
    data.newChildren.forEach((_, i) => { next[keyOf("child", String(i))] = true; });
    data.newSpouses.forEach((_, i) => { next[keyOf("spouse", String(i))] = true; });
    if (data.hasPhoto) next[keyOf("photo", "photo")] = true;
    setChecked(next);
    setNote("");
    setMotherId(data.newMember?.suggestedMotherId ?? "");
    setDetail(data);
  }

  function selectionBody() {
    if (!detail) return { action: "approve" as const };
    const selfFields = detail.self.filter((f) => checked[keyOf("self", f.field)]).map((f) => f.field);
    const relatives = detail.relatives.map((rel) => ({
      personId: rel.personId,
      fields: rel.fields.filter((f) => checked[keyOf(rel.personId, f.field)]).map((f) => f.field),
    }));
    const newChildIndexes = detail.newChildren.map((_, i) => i).filter((i) => checked[keyOf("child", String(i))]);
    const newSpouseIndexes = detail.newSpouses.map((_, i) => i).filter((i) => checked[keyOf("spouse", String(i))]);
    return {
      action: "approve" as const,
      note: note || null,
      selfFields,
      relatives,
      newChildIndexes,
      newSpouseIndexes,
      photo: !!checked[keyOf("photo", "photo")],
    };
  }

  async function review(body: unknown) {
    if (!detail) return;
    setBusy(true);
    try {
      await api.post(`/api/v1/form-requests/${detail.id}/review`, body);
      toast.show("تم حفظ المراجعة", "success");
      setDetail(null);
      await load();
    } catch (err) {
      toast.show((err as Error).message, "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="h-full overflow-y-auto bg-[var(--surface-2)] p-3 sm:p-6">
      <div className="mx-auto max-w-3xl space-y-4">
        <header className="rounded-2xl border bg-[var(--surface)] p-4">
          <h1 className="text-xl font-bold">طلبات التحديث</h1>
          <p className="mt-1 text-sm text-[var(--text-muted)]">مراجعة ما أرسله أفراد العائلة قبل اعتماده في الشجرة.</p>
        </header>
        <div className="flex flex-wrap gap-2">
          {[
            ["PENDING", "قيد المراجعة"],
            ["APPROVED", "مقبول"],
            ["PARTIAL", "جزئي"],
            ["REJECTED", "مرفوض"],
            ["", "الكل"],
          ].map(([id, label]) => (
            <button key={label} type="button" className={`min-h-11 rounded-xl px-3 text-sm ${status === id ? "bg-brand-600 text-white" : "border bg-[var(--surface)]"}`} onClick={() => setStatus(id ?? "")}>
              {label}
            </button>
          ))}
        </div>
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); void load().catch((err) => toast.show((err as Error).message, "error")); }}>
          <Input aria-label="بحث بالاسم" className="min-h-11" placeholder="بحث بالاسم" value={q} onChange={(e) => setQ(e.target.value)} />
          <Button type="submit" variant="secondary" className="min-h-11">بحث</Button>
        </form>

        {groups.length === 0 && <p className="rounded-2xl border bg-[var(--surface)] p-4 text-sm text-[var(--text-muted)]">لا طلبات في هذا العرض.</p>}
        {groups.map((group) => (
          <section key={group.name} className="rounded-2xl border bg-[var(--surface)] p-4">
            <h2 className="font-semibold">{group.name}</h2>
            <ul className="mt-2 space-y-2">
              {group.rows.map((row) => (
                <li key={row.id} className="flex items-center justify-between gap-2 rounded-xl bg-[var(--surface-2)] px-3 py-2">
                  <div>
                    <p className="text-sm font-medium num-ltr">{row.reference}</p>
                    <p className="text-xs text-[var(--text-muted)]">{STATUS_LABEL[row.status] ?? row.status}</p>
                  </div>
                  <button type="button" className="min-h-11 rounded-xl px-3 text-sm font-medium text-brand-800 dark:text-brand-200" onClick={() => void open(row.id).catch((e) => toast.show((e as Error).message, "error"))}>
                    عرض
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ))}

        {detail && (
          <section className="space-y-4 rounded-2xl border bg-[var(--surface)] p-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="font-semibold">{detail.person.fullName}</h2>
                <p className="text-sm text-[var(--text-muted)] num-ltr">{detail.reference} · {STATUS_LABEL[detail.status]}</p>
              </div>
              <button type="button" className="min-h-11 px-3 text-sm" onClick={() => setDetail(null)}>إغلاق</button>
            </div>
            {detail.stale && (
              <p className="rounded-xl bg-amber-100 p-3 text-sm text-amber-950">تغيّر السجل بعد إرسال الطلب. القيمة الحالية ظاهرة بجانب القديمة.</p>
            )}
            {detail.kind === "NEW_MEMBER" && detail.newMember && (
              <div className="space-y-3 rounded-xl bg-[var(--surface-2)] p-3">
                <h3 className="text-sm font-semibold">تسجيل فرد جديد</h3>
                <ul className="space-y-1 text-sm">
                  {detail.newMember.lines.map((line) => (
                    <li key={line.label}>{line.label}: {line.value}</li>
                  ))}
                </ul>
                {detail.newMember.father ? (
                  <p className="text-sm">
                    الأب:{" "}
                    <a className="font-medium text-brand-800 underline dark:text-brand-200" href={`/?person=${detail.newMember.father.id}`}>
                      {detail.newMember.father.fullName}
                    </a>
                    {detail.newMember.nameMismatch && (
                      <span className="mt-1 block text-amber-900">اسم الأب المكتوب لا يطابق السجل</span>
                    )}
                  </p>
                ) : (
                  <p className="text-sm text-amber-900">لم يُعثر على الأب برقم الهوية</p>
                )}
                {detail.newMember.fatherMatched && (
                  <div>
                    <Label htmlFor="memberMotherPick">الأم</Label>
                    <select
                      id="memberMotherPick"
                      aria-label="اختيار الأم"
                      className="min-h-11 w-full rounded-xl border bg-[var(--surface)] px-3 text-base"
                      value={motherId}
                      onChange={(e) => setMotherId(e.target.value)}
                    >
                      <option value="">بدون تحديد</option>
                      {detail.newMember.spouses.map((spouse) => (
                        <option key={spouse.id} value={spouse.id}>{spouse.fullName}</option>
                      ))}
                    </select>
                  </div>
                )}
              </div>
            )}
            {detail.kind !== "NEW_MEMBER" && detail.self.map((field) => (
              <FieldCheck key={field.field} field={field} checked={!!checked[keyOf("self", field.field)]} onChange={(v) => setChecked({ ...checked, [keyOf("self", field.field)]: v })} disabled={detail.status !== "PENDING"} />
            ))}
            {detail.kind !== "NEW_MEMBER" && detail.relatives.map((rel) => (
              <div key={rel.personId} className="space-y-2">
                <h3 className="text-sm font-semibold">{rel.fullName}</h3>
                {rel.fields.map((field) => (
                  <FieldCheck key={field.field} field={field} checked={!!checked[keyOf(rel.personId, field.field)]} onChange={(v) => setChecked({ ...checked, [keyOf(rel.personId, field.field)]: v })} disabled={detail.status !== "PENDING"} />
                ))}
              </div>
            ))}
            {detail.newChildren.map((child, i) => (
              <div key={`c${i}`}>
              <label className="relative flex min-h-11 items-center gap-2 ps-12 text-sm">
                <input type="checkbox" className="peer absolute inset-y-0 start-0 w-11 opacity-0" checked={!!checked[keyOf("child", String(i))]} disabled={detail.status !== "PENDING"} onChange={(e) => setChecked({ ...checked, [keyOf("child", String(i))]: e.target.checked })} />
                <span aria-hidden className="pointer-events-none absolute start-3 h-4 w-4 rounded border border-[var(--border)] bg-[var(--surface)] peer-checked:bg-brand-700" />
                {child.gender === "FEMALE" ? "ابنة جديدة" : "ابن جديد"}: {child.firstName}
              </label>
              <NewPersonDetails lines={newPersonLines(child, child.motherName)} />
              </div>
            ))}
            {detail.newSpouses.map((spouse, i) => (
              <div key={`s${i}`}>
              <label className="relative flex min-h-11 items-center gap-2 ps-12 text-sm">
                <input type="checkbox" className="peer absolute inset-y-0 start-0 w-11 opacity-0" checked={!!checked[keyOf("spouse", String(i))]} disabled={detail.status !== "PENDING"} onChange={(e) => setChecked({ ...checked, [keyOf("spouse", String(i))]: e.target.checked })} />
                <span aria-hidden className="pointer-events-none absolute start-3 h-4 w-4 rounded border border-[var(--border)] bg-[var(--surface)] peer-checked:bg-brand-700" />
                {detail.person.gender === "MALE" ? "زوجة جديدة" : detail.person.gender === "FEMALE" ? "زوج جديد" : "زوج/زوجة جديدة"}: {spouse.firstName}
              </label>
              <NewPersonDetails lines={newPersonLines(spouse)} />
              </div>
            ))}
            {detail.hasPhoto && (
              <div>
                <label className="relative flex min-h-11 items-center gap-2 ps-12 text-sm">
                  <input type="checkbox" className="peer absolute inset-y-0 start-0 w-11 opacity-0" checked={!!checked[keyOf("photo", "photo")]} disabled={detail.status !== "PENDING"} onChange={(e) => setChecked({ ...checked, [keyOf("photo", "photo")]: e.target.checked })} />
                  <span aria-hidden className="pointer-events-none absolute start-3 h-4 w-4 rounded border border-[var(--border)] bg-[var(--surface)] peer-checked:bg-brand-700" />
                  اعتماد الصورة
                </label>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={`/api/v1/form-requests/${detail.id}/photo`} alt="صورة مقترحة" className="mt-2 h-32 w-32 rounded-xl object-cover" />
              </div>
            )}
            {detail.status === "PENDING" && (
              <>
                <div>
                  <Label htmlFor="reviewNote">ملاحظة للمراجعة (اختياري)</Label>
                  <Input id="reviewNote" className="min-h-11" value={note} onChange={(e) => setNote(e.target.value)} />
                </div>
                <div className="flex flex-col gap-2 sm:flex-row">
                  {detail.kind === "NEW_MEMBER" ? (
                    <Button
                      className="min-h-11 flex-1"
                      loading={busy}
                      disabled={!detail.newMember?.fatherMatched}
                      onClick={() => void review({ action: "approve", note: note || null, motherId: motherId || null })}
                    >
                      اعتماد
                    </Button>
                  ) : (
                  <>
                  <Button className="min-h-11 flex-1" loading={busy} onClick={() => void review(detail.hasPhoto ? {
                    action: "approve",
                    note: note || null,
                    selfFields: detail.self.map((f) => f.field),
                    relatives: detail.relatives.map((rel) => ({ personId: rel.personId, fields: rel.fields.map((f) => f.field) })),
                    newChildIndexes: detail.newChildren.map((_, i) => i),
                    newSpouseIndexes: detail.newSpouses.map((_, i) => i),
                    photo: true,
                  } : { action: "approve", note: note || null })}>اعتماد الكل</Button>
                  <Button variant="secondary" className="min-h-11 flex-1" loading={busy} onClick={() => void review(selectionBody())}>اعتماد المحدد</Button>
                  </>
                  )}
                  <Button variant="danger" className="min-h-11 flex-1" loading={busy} onClick={() => void review({ action: "reject", note: note || null })}>رفض</Button>
                </div>
              </>
            )}
            {detail.reviewNote && <p className="text-sm text-[var(--text-muted)]">ملاحظة: {detail.reviewNote}</p>}
          </section>
        )}
      </div>
    </div>
  );
}

function FieldCheck({
  field,
  checked,
  onChange,
  disabled,
}: {
  field: FieldRow;
  checked: boolean;
  onChange: (value: boolean) => void;
  disabled: boolean;
}) {
  return (
    <label className={`relative flex min-h-11 items-start gap-2 rounded-xl border p-2 ps-12 text-sm ${field.stale ? "border-amber-400" : ""}`}>
      <input type="checkbox" className="peer absolute inset-y-0 start-0 w-11 opacity-0" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span aria-hidden className="pointer-events-none absolute start-3 top-3 h-4 w-4 rounded border border-[var(--border)] bg-[var(--surface)] peer-checked:bg-brand-700" />
      <span>
        <span className="font-medium">{field.label}: </span>
        {field.before || "فارغ"} ← {field.after || "فارغ"}
        {field.stale && <span className="mt-0.5 block text-amber-800">القيمة الحالية: {field.current || "فارغ"}</span>}
      </span>
    </label>
  );
}
