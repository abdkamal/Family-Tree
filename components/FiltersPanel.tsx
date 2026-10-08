"use client";

import { X, RotateCcw } from "lucide-react";
import { Input, Label, Select } from "@/components/ui/Field";
import { Button } from "@/components/ui/Button";

export interface TreeFilters {
  gender: "" | "MALE" | "FEMALE";
  minAge: string;
  maxAge: string;
  lifeStatus: "" | "ALIVE" | "DECEASED";
  maritalStatus: "" | "SINGLE" | "MARRIED" | "DIVORCED" | "WIDOWED";
  residence: string;
  country: string[];
  districtRegion: string[];
  governorate: string[];
  city: string[];
  neighborhood: string[];
  countryScope: "all" | "inside" | "outside" | "unknown";
  baseCountry: string;
  includeUnknownAge: boolean;
  /** حساب العمر في هذا التاريخ (YYYY-MM-DD)، فارغ = اليوم. */
  asOf: string;
  mode: "lineage" | "matches";
}

export const emptyFilters: TreeFilters = {
  gender: "",
  minAge: "",
  maxAge: "",
  lifeStatus: "",
  maritalStatus: "",
  residence: "",
  country: [], districtRegion: [], governorate: [], city: [], neighborhood: [],
  countryScope: "all",
  baseCountry: "فلسطين",
  includeUnknownAge: false,
  asOf: "",
  mode: "lineage",
};

export function filtersActive(f: TreeFilters): boolean {
  return (
    f.gender !== "" ||
    f.minAge !== "" ||
    f.maxAge !== "" ||
    f.lifeStatus !== "" ||
    f.maritalStatus !== "" ||
    f.residence !== "" || f.country.length > 0 || f.districtRegion.length > 0 ||
    f.governorate.length > 0 || f.city.length > 0 || f.neighborhood.length > 0 || f.countryScope !== "all"
  );
}

interface Props {
  value: TreeFilters;
  onChange: (f: TreeFilters) => void;
  residences: string[];
  locations: { country: string[]; districtRegion: string[]; governorate: string[]; city: string[]; neighborhood: string[] };
  baseCountry: string;
  branches: { id: string; fullName: string }[];
  branchId: string | null;
  onBranchChange: (id: string | null) => void;
  onClose: () => void;
  matchCount: number;
}

export function FiltersPanel({
  value,
  onChange,
  residences,
  locations,
  baseCountry,
  branches,
  branchId,
  onBranchChange,
  onClose,
  matchCount,
}: Props) {
  const set = <K extends keyof TreeFilters>(k: K, v: TreeFilters[K]) =>
    onChange({ ...value, [k]: v });
  const setMulti = (k: "country" | "districtRegion" | "governorate" | "city" | "neighborhood", e: React.ChangeEvent<HTMLSelectElement>) =>
    set(k, Array.from(e.target.selectedOptions, (o) => o.value));

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between border-b p-3">
        <h3 className="font-semibold">الفلاتر</h3>
        <button
          onClick={onClose}
          aria-label="إغلاق"
          className="rounded-lg p-2.5 text-[var(--text-muted)] hover:bg-[var(--surface-2)]"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      <div className="flex-1 space-y-4 overflow-y-auto p-4">
        {branches.length > 1 && (
          <div>
            <Label htmlFor="branch">الفرع</Label>
            <Select
              id="branch"
              value={branchId ?? ""}
              onChange={(event) => onBranchChange(event.target.value || null)}
            >
              <option value="">جميع الفروع</option>
              {branches.map((branch) => (
                <option key={branch.id} value={branch.id}>
                  فرع - {branch.fullName}
                </option>
              ))}
            </Select>
          </div>
        )}

        <div>
          <Label>الجنس</Label>
          <div className="flex gap-2">
            {[
              { v: "", l: "الجميع" },
              { v: "MALE", l: "ذكر" },
              { v: "FEMALE", l: "أنثى" },
            ].map((o) => (
              <button
                key={o.v}
                onClick={() => set("gender", o.v as TreeFilters["gender"])}
                className={
                  "flex-1 rounded-lg border px-2 py-2 text-sm [@media(pointer:coarse)]:min-h-11 " +
                  (value.gender === o.v
                    ? "border-brand-500 bg-brand-50 text-brand-800 dark:bg-brand-900 dark:text-brand-100"
                    : "hover:bg-[var(--surface-2)]")
                }
              >
                {o.l}
              </button>
            ))}
          </div>
        </div>

        {([
          ["country", "الدولة"], ["districtRegion", "المقاطعة"], ["governorate", "المحافظة"], ["city", "المدينة"], ["neighborhood", "الحي"],
        ] as const).map(([key, label]) => {
          const options = key === "country"
            ? [baseCountry, ...locations.country.filter((country) => country !== baseCountry)]
            : locations[key];
          return (
            <div key={key}>
              <Label>{label} <span className="text-xs font-normal">(اختيار متعدد)</span></Label>
              <Select multiple size={Math.min(4, Math.max(2, options.length || 2))} value={value[key]} onChange={(e) => setMulti(key, e)}>
                {options.map((v) => <option key={v} value={v}>{v}</option>)}
              </Select>
            </div>
          );
        })}

        <div>
          <Label>الدولة الأساسية</Label>
          <Select value={value.countryScope} onChange={(e) => set("countryScope", e.target.value as TreeFilters["countryScope"])}>
            <option value="all">الجميع</option><option value="inside">داخل {baseCountry}</option><option value="outside">خارج {baseCountry}</option><option value="unknown">غير معروف</option>
          </Select>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <Label htmlFor="minAge">العمر من</Label>
            <Input
              id="minAge"
              type="number"
              min={0}
              value={value.minAge}
              onChange={(e) => set("minAge", e.target.value)}
              className="ltr-nums"
            />
          </div>
          <div>
            <Label htmlFor="maxAge">إلى</Label>
            <Input
              id="maxAge"
              type="number"
              min={0}
              value={value.maxAge}
              onChange={(e) => set("maxAge", e.target.value)}
              className="ltr-nums"
            />
          </div>
        </div>

        <div>
          <Label>الحالة</Label>
          <div className="flex gap-2">
            {[
              { v: "", l: "الجميع" },
              { v: "ALIVE", l: "حي" },
              { v: "DECEASED", l: "متوفى" },
            ].map((o) => (
              <button
                key={o.v}
                onClick={() =>
                  set("lifeStatus", o.v as TreeFilters["lifeStatus"])
                }
                className={
                  "flex-1 rounded-lg border px-2 py-2 text-sm [@media(pointer:coarse)]:min-h-11 " +
                  (value.lifeStatus === o.v
                    ? "border-brand-500 bg-brand-50 text-brand-800 dark:bg-brand-900 dark:text-brand-100"
                    : "hover:bg-[var(--surface-2)]")
                }
              >
                {o.l}
              </button>
            ))}
          </div>
          <label className="relative mt-2 flex min-h-11 items-center gap-2 ps-12 text-sm">
            <input
              type="checkbox"
              className="peer absolute inset-y-0 start-0 w-11 opacity-0"
              checked={value.lifeStatus === "ALIVE"}
              onChange={(e) => set("lifeStatus", e.target.checked ? "ALIVE" : "")}
            />
            <span className="pointer-events-none absolute start-3.5 top-1/2 h-4 w-4 -translate-y-1/2 rounded border border-[var(--border)] bg-[var(--surface)] peer-checked:border-brand-700 peer-checked:bg-brand-700" />
            إخفاء المتوفين
          </label>
        </div>

        <div>
          <Label htmlFor="maritalStatus">الحالة الاجتماعية</Label>
          <Select
            id="maritalStatus"
            className="min-h-11"
            value={value.maritalStatus}
            onChange={(e) => set("maritalStatus", e.target.value as TreeFilters["maritalStatus"])}
          >
            <option value="">الجميع</option>
            <option value="SINGLE">أعزب / عزباء</option>
            <option value="MARRIED">متزوج / متزوجة</option>
            <option value="DIVORCED">مطلق / مطلقة</option>
            <option value="WIDOWED">أرمل / أرملة</option>
          </Select>
        </div>

        <div>
          <Label htmlFor="residence">مكان الإقامة</Label>
          <Select
            id="residence"
            value={value.residence}
            onChange={(e) => set("residence", e.target.value)}
          >
            <option value="">الجميع</option>
            {residences.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </Select>
        </div>

        <label className="relative flex min-h-11 items-center gap-2 ps-12 text-sm">
          <input
            type="checkbox"
            className="peer absolute inset-y-0 start-0 w-11 opacity-0"
            checked={value.includeUnknownAge}
            onChange={(e) => set("includeUnknownAge", e.target.checked)}
          />
          <span className="pointer-events-none absolute start-3.5 top-1/2 h-4 w-4 -translate-y-1/2 rounded border border-[var(--border)] bg-[var(--surface)] peer-checked:border-brand-700 peer-checked:bg-brand-700" />
          تضمين من أعمارهم غير معروفة
        </label>

        <div>
          <Label htmlFor="asOf">العمر في تاريخ (اختياري)</Label>
          <Input
            id="asOf"
            type="date"
            value={value.asOf}
            onChange={(e) => set("asOf", e.target.value)}
            className="ltr-nums"
          />
          <p className="mt-1 text-xs text-[var(--text-muted)]">
            يُحسب العمر في هذا التاريخ بدل اليوم (مثل قوائم أهلية بتاريخ محدّد).
          </p>
        </div>

        <div>
          <Label>طريقة العرض</Label>
          <div className="flex gap-2">
            {[
              { v: "lineage", l: "إبقاء مسار النسب" },
              { v: "matches", l: "المطابقون فقط" },
            ].map((o) => (
              <button
                key={o.v}
                onClick={() => set("mode", o.v as TreeFilters["mode"])}
                className={
                  "flex-1 rounded-lg border px-2 py-2 text-xs [@media(pointer:coarse)]:min-h-11 [@media(pointer:coarse)]:text-sm " +
                  (value.mode === o.v
                    ? "border-brand-500 bg-brand-50 text-brand-800 dark:bg-brand-900 dark:text-brand-100"
                    : "hover:bg-[var(--surface-2)]")
                }
              >
                {o.l}
              </button>
            ))}
          </div>
        </div>

        <p className="text-sm text-[var(--text-muted)]">
          عدد المطابقين: <span className="font-semibold">{matchCount}</span>
        </p>
      </div>

      <div className="border-t p-3">
        <Button
          variant="secondary"
          className="w-full"
          onClick={() => {
            onChange({ ...emptyFilters, baseCountry });
            onBranchChange(null);
          }}
        >
          <RotateCcw className="h-4 w-4" />
          إعادة تعيين الفلاتر
        </Button>
      </div>
    </div>
  );
}
