"use client";

import { useState } from "react";
import { Download, FileSpreadsheet } from "lucide-react";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { useToast } from "@/components/ui/Toast";
import { EXPORT_COLUMNS } from "@/lib/export-columns";
import type { TreeFilters } from "@/components/FiltersPanel";

interface Props {
  open: boolean;
  onClose: () => void;
  filters: TreeFilters;
  count: number;
}

function toExportFilters(f: TreeFilters) {
  return {
    gender: f.gender || null,
    minAge: f.minAge === "" ? null : Number(f.minAge),
    maxAge: f.maxAge === "" ? null : Number(f.maxAge),
    lifeStatus: f.lifeStatus || null,
    maritalStatus: f.maritalStatus || null,
    residence: f.residence || null,
    country: f.country,
    districtRegion: f.districtRegion,
    governorate: f.governorate,
    city: f.city,
    neighborhood: f.neighborhood,
    countryScope: f.countryScope,
    includeUnknownAge: f.includeUnknownAge,
    asOf: f.asOf || null,
  };
}

export function ExportDialog({ open, onClose, filters, count }: Props) {
  const toast = useToast();
  const [format, setFormat] = useState<"xlsx" | "csv">("xlsx");
  const [selected, setSelected] = useState<Set<string>>(
    new Set(EXPORT_COLUMNS.filter((c) => c.default).map((c) => c.key)),
  );
  const [busy, setBusy] = useState(false);
  const [includeOutsideTree, setIncludeOutsideTree] = useState(false);

  function toggle(key: string) {
    setSelected((prev) => {
      const n = new Set(prev);
      if (n.has(key)) n.delete(key);
      else n.add(key);
      return n;
    });
  }

  const allSelected = selected.size === EXPORT_COLUMNS.length;
  function toggleAll() {
    setSelected(
      allSelected ? new Set() : new Set(EXPORT_COLUMNS.map((c) => c.key)),
    );
  }

  async function doExport() {
    const columns = EXPORT_COLUMNS.map((c) => c.key).filter((k) => selected.has(k));
    if (columns.length === 0) {
      toast.show("اختر عمودًا واحدًا على الأقل", "error");
      return;
    }
    setBusy(true);
    try {
      const res = await fetch("/api/v1/export", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({
          format,
          columns,
          filters: { ...toExportFilters(filters), includeOutsideTree },
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || "تعذّر التصدير");
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      const date = new Date().toISOString().slice(0, 10);
      a.download = `family-tree-export-${date}.${format}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      // iOS يقرأ الملف بعد النقر بلحظات: لا نُبطل الرابط فورًا
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
      toast.show("تم إنشاء الملف", "success");
      onClose();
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
      title="تصدير النتائج"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            إلغاء
          </Button>
          <Button loading={busy} onClick={doExport}>
            <Download className="h-4 w-4" />
            تصدير
          </Button>
        </>
      }
    >
      <div className="space-y-4 text-sm">
        <div className="flex items-center gap-2 rounded-lg bg-[var(--surface-2)] px-3 py-2">
          <FileSpreadsheet className="h-4 w-4 text-brand-600" />
          <span>
            {includeOutsideTree ? (
              <>
                سيتم تصدير <b>{count}</b> شخصًا من الشجرة، مع الأشخاص خارجها (الأزواج والأصهار) المطابقين للفلاتر.
              </>
            ) : (
              <>
                سيتم تصدير <b>{count}</b> شخصًا من الشجرة كاملة المطابقين للفلاتر (بغض النظر عن الفرع المعروض).
              </>
            )}
          </span>
        </div>

        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={includeOutsideTree}
            onChange={(e) => setIncludeOutsideTree(e.target.checked)}
          />
          تضمين الأشخاص خارج الشجرة (الأزواج والأصهار)
        </label>

        <div>
          <p className="mb-1.5 font-medium">صيغة الملف</p>
          <div className="flex gap-2">
            {(["xlsx", "csv"] as const).map((fmt) => (
              <button
                key={fmt}
                onClick={() => setFormat(fmt)}
                className={
                  "flex-1 rounded-xl border px-3 py-2 " +
                  (format === fmt
                    ? "border-brand-500 bg-brand-50 text-brand-700"
                    : "hover:bg-[var(--surface-2)]")
                }
              >
                {fmt === "xlsx" ? "Excel (.xlsx)" : "CSV"}
              </button>
            ))}
          </div>
        </div>

        <div>
          <div className="mb-1.5 flex items-center justify-between">
            <p className="font-medium">الأعمدة</p>
            <button
              onClick={toggleAll}
              className="min-h-11 text-sm font-medium text-brand-800 hover:underline dark:text-brand-200"
            >
              {allSelected ? "إلغاء تحديد الكل" : "تحديد الكل"}
            </button>
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            {EXPORT_COLUMNS.map((c) => (
              <label key={c.key} className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={selected.has(c.key)}
                  onChange={() => toggle(c.key)}
                />
                {c.label}
              </label>
            ))}
          </div>
        </div>
      </div>
    </Modal>
  );
}
