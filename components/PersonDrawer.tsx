"use client";

import { useEffect, useRef, useState, useCallback } from "react";
import {
  X,
  Pencil,
  Plus,
  Archive,
  GitBranch,
  Camera,
  Trash2,
  Link2,
  Unlink,
  ChevronsDownUp,
  ChevronsUpDown,
} from "lucide-react";
import { PersonPicker } from "@/components/PersonPicker";
import { Avatar } from "@/components/ui/Avatar";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { PersonForm } from "@/components/PersonForm";
import { maritalStatusLabel } from "@/lib/marital";
import { shownMotherName } from "@/lib/names";
import { DeletePersonDialog } from "@/components/DeletePersonDialog";
import { useToast } from "@/components/ui/Toast";
import { api } from "@/lib/client-api";
import { prepareImageForUpload } from "@/lib/client-image";
import { cn } from "@/lib/cn";
import type { PersonDetails, PersonRef } from "@/lib/person-details";
import { educationLabel } from "@/lib/education";
import type { ArchiveImpact } from "@/lib/archive";

interface Props {
  personId: string | null;
  isAdmin: boolean;
  reloadKey: number;
  onClose: () => void;
  onNavigate: (id: string) => void;
  onAdd: (anchor: { id: string; fullName: string; gender: "MALE" | "FEMALE" }) => void;
  onFocusDescendants: (id: string) => void;
  onChanged: () => void;
  /** طيّ/توسيع فرع الشخص من اللوحة (بديل لأزرار البطاقة الصغيرة على الهاتف). */
  /** حد حجم الصورة (MB) من الخادم؛ الافتراضي 5. */
  maxUploadMb?: number;
  onToggleCollapse?: (id: string) => void;
  collapsed?: boolean;
  canCollapse?: boolean;
}

function InfoRow({
  label,
  value,
  ltr,
}: {
  label: string;
  value?: string | null;
  ltr?: boolean;
}) {
  if (!value) return null;
  return (
    <div className="flex justify-between gap-3 py-1.5 text-sm">
      <span className="text-[var(--text-muted)]">{label}</span>
      <span className={ltr ? "num-ltr font-medium" : "font-medium"}>{value}</span>
    </div>
  );
}

function RelChips({
  label,
  people,
  onNavigate,
}: {
  label: string;
  people: PersonRef[];
  onNavigate: (id: string) => void;
}) {
  if (people.length === 0) return null;
  return (
    <div className="py-1.5">
      <span className="text-sm text-[var(--text-muted)]">{label}</span>
      <div className="mt-1 flex flex-wrap gap-1.5">
        {people.map((p) => (
          <button
            key={p.id}
            onClick={() => onNavigate(p.id)}
            className="inline-flex min-h-7 items-center rounded-full bg-[var(--surface-2)] px-3 py-1 text-sm hover:bg-brand-100 hover:text-brand-700 [@media(pointer:coarse)]:min-h-11"
          >
            {p.fullName}
          </button>
        ))}
      </div>
    </div>
  );
}

export function PersonDrawer({
  personId,
  isAdmin,
  reloadKey,
  onClose,
  onNavigate,
  onAdd,
  onFocusDescendants,
  onChanged,
  maxUploadMb = 5,
  onToggleCollapse,
  collapsed,
  canCollapse,
}: Props) {
  const toast = useToast();
  const [data, setData] = useState<PersonDetails | null>(null);
  const [loading, setLoading] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [merging, setMerging] = useState(false);
  const [editing, setEditing] = useState(false);
  const [impact, setImpact] = useState<ArchiveImpact | null>(null);
  const [archiving, setArchiving] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  // رقم الطلب الأحدث: أي استجابة لطلب أقدم (شخص آخر) تُهمل
  const loadSeq = useRef(0);

  const load = useCallback(async () => {
    if (!personId) return;
    const seq = ++loadSeq.current;
    setLoading(true);
    try {
      const d = await api.get<PersonDetails>(`/api/v1/people/${personId}`);
      if (seq !== loadSeq.current) return;
      setData(d);
    } catch (err) {
      if (seq !== loadSeq.current) return;
      toast.show((err as Error).message, "error");
      onCloseRef.current();
    } finally {
      if (seq === loadSeq.current) setLoading(false);
    }
  }, [personId, toast]);

  // تغيّر الشخص: امسح بيانات الشخص السابق فورًا حتى لا تُنفَّذ إجراءات عليه
  useEffect(() => {
    loadSeq.current++;
    setData(null);
    setEditing(false);
  }, [personId]);

  useEffect(() => {
    if (personId) load();
  }, [personId, reloadKey, load]);

  // إغلاق اللوحة بمفتاح Escape (لا يغلق أثناء فتح نافذة تعديل/أرشفة/ربط/حذف)
  useEffect(() => {
    if (!personId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !editing && !impact && !merging && !deleting) onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [personId, editing, impact, merging, deleting, onClose]);

  // الإجراءات تُنفَّذ فقط على الشخص الذي تعرضه اللوحة فعلًا (data.id) لا على personId العابر
  const targetId = data && data.id === personId ? data.id : null;

  async function uploadPhoto(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file || !targetId) return;
    try {
      // تصغير/تحويل في المتصفح وفق حد الخادم (MAX_UPLOAD_MB)
      const prepared = await prepareImageForUpload(file, maxUploadMb * 1024 * 1024);
      const form = new FormData();
      form.append("photo", prepared);
      await api.post(`/api/v1/people/${targetId}/photo`, form);
      toast.show("تم تحديث الصورة", "success");
      await load();
      onChanged();
    } catch (err) {
      toast.show((err as Error).message, "error");
    } finally {
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  async function removePhoto() {
    if (!targetId) return;
    try {
      await api.del(`/api/v1/people/${targetId}/photo`);
    } catch (err) {
      toast.show((err as Error).message, "error");
      return;
    }
    await load();
    onChanged();
  }

  async function saveEdit(payload: unknown) {
    if (!targetId) return;
    await api.patch(`/api/v1/people/${targetId}`, payload);
    toast.show("تم حفظ التعديلات", "success");
    setEditing(false);
    await load();
    onChanged();
  }

  async function doDetach() {
    if (!targetId) return;
    if (!window.confirm("سيصبح هذا الشخص فرعًا مستقلًا بلا أب في الشجرة (تبقى ذريته معه). متابعة؟")) return;
    try {
      await api.post(`/api/v1/people/${targetId}/detach`);
      toast.show("تم فك الفرع — أصبح فرعًا مستقلًا", "success");
      await load();
      onChanged();
    } catch (err) {
      toast.show((err as Error).message, "error");
    }
  }

  async function doMerge(parentId: string) {
    if (!targetId) return;
    try {
      // دور الأب صريح: المسار يرفض غير الذكور (لا تُربط امرأة كأم فتُحذف الأم الحقيقية)
      await api.patch(`/api/v1/people/${targetId}/parent`, {
        parentId,
        role: "FATHER",
        // يستبدل الأب الحالي إن وُجد (لتصحيح ربط خاطئ)
        replace: true,
        setAsTreeParent: true,
      });
      toast.show("تم تحديث الأب", "success");
      setMerging(false);
      await load();
      onChanged();
    } catch (err) {
      toast.show((err as Error).message, "error");
    }
  }

  async function openArchive() {
    if (!targetId) return;
    try {
      const imp = await api.get<ArchiveImpact>(
        `/api/v1/people/${targetId}/impact`,
      );
      setImpact(imp);
    } catch (err) {
      toast.show((err as Error).message, "error");
    }
  }

  async function confirmArchive() {
    if (!targetId) return;
    setArchiving(true);
    try {
      await api.del(`/api/v1/people/${targetId}`);
      toast.show("تمت الأرشفة", "success");
      setImpact(null);
      onChanged();
      onClose();
    } catch (err) {
      toast.show((err as Error).message, "error");
    } finally {
      setArchiving(false);
    }
  }

  const open = !!personId;

  return (
    <>
      {open && (
        <div
          className="fixed inset-0 z-40"
          role="dialog"
          aria-modal="true"
          aria-label={data?.fullName ?? "بيانات الشخص"}
        >
          <div className="absolute inset-0 bg-black/30" onClick={onClose} />
          <aside
            aria-label="تفاصيل الشخص"
            className={cn(
              "absolute bg-[var(--surface)] shadow-soft",
              "inset-x-0 bottom-0 max-h-[88vh] max-h-[88dvh] rounded-t-2xl",
              "sm:inset-y-0 sm:left-0 sm:right-auto sm:max-h-none sm:w-[380px] sm:rounded-none",
              "flex flex-col",
            )}
          >
            {loading && !targetId ? (
              <div className="p-8 text-center text-[var(--text-muted)]">
                جارٍ التحميل...
              </div>
            ) : data && targetId ? (
              <>
                <div className="flex items-start justify-between border-b p-4">
                  <div className="flex items-center gap-3">
                    <div className="relative">
                      <Avatar
                        photoId={data.photoId}
                        name={data.fullName}
                        gender={data.gender}
                        size={56}
                      />
                      {isAdmin && (
                        <button
                          onClick={() => fileRef.current?.click()}
                          aria-label="تغيير الصورة"
                          className="absolute -bottom-1.5 -left-1.5 flex h-8 w-8 items-center justify-center rounded-full bg-brand-600 text-white [@media(pointer:coarse)]:h-11 [@media(pointer:coarse)]:w-11"
                        >
                          <Camera className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                    <div>
                      <h2 className="text-lg font-bold leading-tight">
                        {data.fullName}
                      </h2>
                      <p className="text-sm text-[var(--text-muted)]">
                        {data.ageLabel}
                        {data.lifeStatus === "DECEASED" && " • متوفى"}
                      </p>
                    </div>
                  </div>
                  <button
                    onClick={onClose}
                    aria-label="إغلاق"
                    className="rounded-lg p-2.5 text-[var(--text-muted)] hover:bg-[var(--surface-2)]"
                  >
                    <X className="h-5 w-5" />
                  </button>
                </div>

                <input
                  ref={fileRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={uploadPhoto}
                />

                <div className="flex-1 overflow-y-auto overscroll-contain p-4">
                  {data.firstName && (
                    <div className="mb-2 rounded-xl bg-[var(--surface-2)] p-2">
                      <InfoRow label="الاسم" value={data.firstName} />
                      <InfoRow label="الأب" value={data.fatherName} />
                      <InfoRow label="الجد" value={data.grandfatherName} />
                      <InfoRow label="اسم الأم" value={shownMotherName(data.motherName, data.mother?.fullName)} />
                      <InfoRow label="العائلة" value={data.familyName} />
                    </div>
                  )}
                  <InfoRow label="الكنية" value={data.kunya} />
                  <InfoRow label="رقم الهوية" value={data.nationalId} ltr />
                  <InfoRow label="تاريخ الميلاد" value={data.birthDate} ltr />
                  <InfoRow label="العمر" value={data.ageLabel} />
                  <InfoRow label="الحالة الاجتماعية" value={maritalStatusLabel(data.maritalStatus, data.gender)} />
                  <div className="py-1.5 text-sm" title={`الشخص: ${data.household.self}، الأزواج: ${data.household.spouses}، الأبناء: ${data.household.children}`}>
                    <div className="flex justify-between gap-3">
                      <span className="text-[var(--text-muted)]">عدد أفراد الأسرة</span>
                      <span className="num-ltr font-medium">{data.household.total}</span>
                    </div>
                    <p className="text-xs text-[var(--text-muted)]">الشخص {data.household.self} · الأزواج {data.household.spouses} · الأبناء {data.household.children}</p>
                  </div>
                  <InfoRow label="تاريخ الوفاة" value={data.deathDate} ltr />
                  <InfoRow label="الهاتف" value={data.phone} ltr />
                  <InfoRow label="رقم الواتساب" value={data.whatsapp} ltr />
                  <InfoRow label="الدولة" value={data.country} />
                  <InfoRow label="المقاطعة" value={data.districtRegion} />
                  <InfoRow label="المحافظة" value={data.governorate} />
                  <InfoRow label="المدينة" value={data.city} />
                  <InfoRow label="الحي" value={data.neighborhood} />
                  <InfoRow label="مكان الإقامة (قديم)" value={data.residence} />
                  <InfoRow label="آخر شهادة" value={educationLabel(data.educationLevel)} />
                  <InfoRow label="التخصص الجامعي" value={data.universitySpecialization} />

                  {(data.skills || data.hobbies) && (
                    <div className="my-2 rounded-xl bg-[var(--surface-2)] p-2">
                      {data.skills && <InfoRow label="المهارات" value={data.skills} />}
                      {data.hobbies && <InfoRow label="الهوايات" value={data.hobbies} />}
                    </div>
                  )}

                  <div className="my-2 border-t" />

                  {data.father && (
                    <RelChips
                      label="الأب"
                      people={[data.father]}
                      onNavigate={onNavigate}
                    />
                  )}
                  {data.mother && (
                    <RelChips
                      label="الأم"
                      people={[data.mother]}
                      onNavigate={onNavigate}
                    />
                  )}
                  {data.spouses.length > 0 && (
                    <RelChips
                      label={data.gender === "MALE" ? "الزوجة" : "الزوج"}
                      people={data.spouses}
                      onNavigate={onNavigate}
                    />
                  )}
                  <div className="py-1.5 text-sm">
                    <span className="text-[var(--text-muted)]">
                      الأبناء: {data.childrenCount}
                    </span>
                  </div>
                  {data.children.length > 0 && (
                    <RelChips
                      label="قائمة الأبناء"
                      people={data.children}
                      onNavigate={onNavigate}
                    />
                  )}
                  <RelChips
                    label="الإخوة"
                    people={data.brothers}
                    onNavigate={onNavigate}
                  />
                  <RelChips
                    label="الأخوات"
                    people={data.sisters}
                    onNavigate={onNavigate}
                  />

                  {data.notes && (
                    <>
                      <div className="my-2 border-t" />
                      <div className="py-1.5">
                        <span className="text-sm text-[var(--text-muted)]">
                          ملاحظات
                        </span>
                        <p className="mt-1 whitespace-pre-wrap text-sm">
                          {data.notes}
                        </p>
                      </div>
                    </>
                  )}

                  <div className="mt-3 flex flex-wrap gap-2">
                    <Button
                      size="sm"
                      variant="secondary"
                      className="[@media(pointer:coarse)]:min-h-11"
                      onClick={() => onFocusDescendants(data.id)}
                    >
                      <GitBranch className="h-4 w-4" />
                      عرض ذريته
                    </Button>
                    {canCollapse && onToggleCollapse && (
                      <Button
                        size="sm"
                        variant="secondary"
                        className="[@media(pointer:coarse)]:min-h-11"
                        onClick={() => onToggleCollapse(data.id)}
                      >
                        {collapsed ? <ChevronsUpDown className="h-4 w-4" /> : <ChevronsDownUp className="h-4 w-4" />}
                        {collapsed ? "توسيع الفرع" : "طي الفرع"}
                      </Button>
                    )}
                    {isAdmin && data.photoId && (
                      <Button size="sm" variant="ghost" className="[@media(pointer:coarse)]:min-h-11" onClick={removePhoto}>
                        <Trash2 className="h-4 w-4" />
                        حذف الصورة
                      </Button>
                    )}
                    {isAdmin && data.isBranchRoot && (
                      <Button size="sm" variant="secondary" className="[@media(pointer:coarse)]:min-h-11" onClick={() => setMerging(true)}>
                        <Link2 className="h-4 w-4" />
                        ربط الفرع بأب
                      </Button>
                    )}
                    {isAdmin && data.treeParentId && (
                      <>
                        <Button size="sm" variant="secondary" onClick={() => setMerging(true)}>
                          <Link2 className="h-4 w-4" />
                          تغيير الأب
                        </Button>
                        <Button size="sm" variant="ghost" onClick={doDetach}>
                          <Unlink className="h-4 w-4" />
                          فك من الشجرة
                        </Button>
                      </>
                    )}
                  </div>
                </div>

                {isAdmin && (
                  <div className="border-t p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
                    <div className="grid grid-cols-3 gap-2">
                      <Button size="sm" variant="secondary" className="[@media(pointer:coarse)]:min-h-11" onClick={() => setEditing(true)}>
                        <Pencil className="h-4 w-4" />
                        تعديل
                      </Button>
                      <Button
                        size="sm"
                        className="[@media(pointer:coarse)]:min-h-11"
                        onClick={() =>
                          onAdd({
                            id: data.id,
                            fullName: data.fullName,
                            gender: data.gender,
                          })
                        }
                      >
                        <Plus className="h-4 w-4" />
                        إضافة
                      </Button>
                      <Button size="sm" variant="ghost" className="[@media(pointer:coarse)]:min-h-11" onClick={openArchive}>
                        <Archive className="h-4 w-4" />
                        أرشفة
                      </Button>
                    </div>
                    {/* الحذف النهائي في منطقة منفصلة بعيدًا عن الحفظ لتفادي الضغط بالخطأ */}
                    <button
                      onClick={() => setDeleting(true)}
                      className="mt-3 flex min-h-11 w-full items-center justify-center gap-1.5 rounded-xl border border-red-300 py-2.5 text-sm font-medium text-red-800 hover:bg-red-50 dark:border-red-700 dark:text-red-200 dark:hover:bg-red-950/30"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      حذف الشخص نهائيًا
                    </button>
                  </div>
                )}
              </>
            ) : null}
          </aside>
        </div>
      )}

      {/* تعديل */}
      <Modal
        open={editing && !!targetId}
        onClose={() => setEditing(false)}
        title="تعديل البيانات"
      >
        {data && (
          <PersonForm
            initial={{
              firstName: data.firstName ?? "",
              fatherName: data.fatherName ?? "",
              grandfatherName: data.grandfatherName ?? "",
              motherName: shownMotherName(data.motherName, data.mother?.fullName) ?? "",
              familyName: data.familyName ?? "",
              gender: data.gender,
              nationalId: data.nationalId ?? "",
              birthDate: data.birthDateISO ?? "",
              lifeStatus: data.lifeStatus,
              maritalStatus: data.maritalStatus ?? "",
              deathDate: data.deathDateISO ?? "",
              phone: data.phone ?? "",
              whatsapp: data.whatsapp ?? "",
              residence: data.residence ?? "",
              country: data.country ?? "",
              districtRegion: data.districtRegion ?? "",
              governorate: data.governorate ?? "",
              city: data.city ?? "",
              neighborhood: data.neighborhood ?? "",
              kunya: data.kunya ?? "",
              kunyaMode: data.kunyaMode,
              educationLevel: data.educationLevel ?? "",
              universitySpecialization: data.universitySpecialization ?? "",
              skills: data.skills ?? "",
              hobbies: data.hobbies ?? "",
              notes: data.notes ?? "",
            }}
            hint={
              !data.firstName && data.legacyFullName ? (
                <>
                  الاسم الحالي: <b>{data.legacyFullName}</b> — يرجى تقسيمه إلى
                  الحقول أدناه (لن يتم التقسيم تلقائيًا).
                </>
              ) : undefined
            }
            autofilledKeys={!data.motherName && data.mother ? ["motherName"] : []}
            dropUntouchedAuto
            submitLabel="حفظ التعديلات"
            onSubmit={saveEdit}
            onCancel={() => setEditing(false)}
          />
        )}
      </Modal>

      {/* تأكيد الأرشفة */}
      <Modal
        open={!!impact}
        onClose={() => setImpact(null)}
        title="أرشفة الشخص"
        footer={
          <>
            <Button variant="secondary" onClick={() => setImpact(null)}>
              إلغاء
            </Button>
            <Button variant="danger" loading={archiving} onClick={confirmArchive}>
              تأكيد الأرشفة
            </Button>
          </>
        }
      >
        {impact && (
          <div className="space-y-2 text-sm">
            <p>سيتم إخفاء هذا الشخص من الشجرة والبحث. يمكنك استعادته لاحقًا من الأرشيف.</p>
            <ul className="list-inside list-disc text-[var(--text-muted)]">
              <li>الأبناء المرتبطون: {impact.childrenCount}</li>
              <li>الوالدان: {impact.parentsCount}</li>
              <li>الأزواج: {impact.spousesCount}</li>
              <li>علاقات الإخوة: {impact.siblingsCount}</li>
            </ul>
            {impact.visibleTreeChildren > 0 && (
              <p className="rounded-lg bg-amber-50 px-3 py-2 text-amber-700">
                لا يمكن الأرشفة: لهذا الشخص أبناء ظاهرون في الشجرة.
              </p>
            )}
          </div>
        )}
      </Modal>

      {/* ربط الفرع بأب (دمج) */}
      <Modal
        open={merging}
        onClose={() => setMerging(false)}
        title="ربط الفرع بأب"
      >
        <p className="mb-3 text-sm text-[var(--text-muted)]">
          اختر الشخص الذي سيصبح أبًا لهذا الفرع؛ سينتقل هذا الشخص وكل ذريّته تحته.
        </p>
        <PersonPicker
          autoFocus
          excludeId={targetId ?? undefined}
          gender="MALE"
          onPick={(p) => doMerge(p.id)}
        />
      </Modal>

      {/* حذف نهائي */}
      <DeletePersonDialog
        personId={deleting ? personId : null}
        open={deleting}
        onClose={() => setDeleting(false)}
        onDeleted={() => {
          setDeleting(false);
          onChanged();
          onClose();
        }}
      />
    </>
  );
}
