"use client";

import { memo } from "react";
import { Handle, Position, type NodeProps } from "@xyflow/react";
import { Plus, ChevronDown, ChevronUp } from "lucide-react";
import { Avatar } from "@/components/ui/Avatar";
import { cn } from "@/lib/cn";
import { cardTextColor } from "@/lib/card-colors";
import type { TreeNode } from "@/lib/tree-service";

export interface PersonNodeData extends Record<string, unknown> {
  person: TreeNode;
  matched: boolean;
  dimmed: boolean;
  collapsed: boolean;
  hasChildren: boolean;
  isAdmin: boolean;
  cardColor?: string;
  cardBadge?: string | null;
  simple?: boolean;
  stacked?: boolean;
  onSelect: (id: string) => void;
  onAdd: (id: string) => void;
  onToggleCollapse: (id: string) => void;
}

function PersonNodeImpl({ data, selected }: NodeProps) {
  const d = data as PersonNodeData;
  const p = d.person;
  const kunya = p.kunya?.trim();
  const showKunya = Boolean(kunya && kunya !== "غير معروف" && kunya !== "غير معروفة");

  if (d.simple) {
    return (
      <div
        data-testid="person-node"
        data-person-name={p.fullName}
        title={`${p.fullName}${p.ageLabel ? ` — ${p.ageLabel}` : ""}`}
        style={d.cardColor ? { backgroundColor: d.cardColor, color: cardTextColor(d.cardColor) } : undefined}
        className={cn("group relative min-w-16 rounded-md border bg-[var(--surface)] px-2 py-1 text-center text-sm shadow-sm", selected && "ring-2 ring-brand-500", d.matched && !selected && "ring-2 ring-brand-400", d.dimmed && "opacity-40")}
        onClick={() => d.onSelect(p.id)}
      >
        <Handle type="target" position={d.stacked ? Position.Left : Position.Top} />
        <button type="button" onClick={() => d.onSelect(p.id)} className="relative z-10 w-full max-w-28 truncate font-medium outline-none">{p.fullName.split(" ")[0] || p.fullName}</button>
        {d.hasChildren && <button type="button" data-export-hide onClick={(e)=>{e.stopPropagation();d.onToggleCollapse(p.id)}} aria-label={d.collapsed ? "توسيع" : "طي"} className="absolute -bottom-3 right-1/2 h-6 min-w-6 translate-x-1/2 rounded-full border border-[var(--border)] bg-[var(--surface)] px-1 text-[10px] text-[var(--text)] before:absolute before:-bottom-5 before:-inset-x-3 before:top-0 before:content-['']">{d.collapsed ? `+${p.childCount}` : "−"}</button>}
        {d.isAdmin && <button type="button" data-export-hide onClick={(e)=>{e.stopPropagation();d.onAdd(p.id)}} aria-label="إضافة" data-testid="node-add" className="absolute -left-2 -top-2 flex h-6 w-6 items-center justify-center rounded-full bg-brand-600 text-xs text-white before:absolute before:-left-5 before:-top-5 before:bottom-0 before:right-0 before:content-['']">+</button>}
        <Handle type="source" position={Position.Bottom} />
      </div>
    );
  }

  return (
    <div
      data-testid="person-node"
      data-person-name={p.fullName}
      style={d.cardColor ? { backgroundColor: d.cardColor, color: cardTextColor(d.cardColor) } : undefined}
      className={cn(
        "group relative h-[176px] w-[196px] rounded-2xl border bg-[var(--surface)] px-3 pb-3 pt-4 text-center shadow-card transition",
        selected && "ring-2 ring-brand-500",
        d.matched && !selected && "ring-2 ring-brand-400",
        d.dimmed && "opacity-40",
        p.lifeStatus === "DECEASED" && "border-dashed",
      )}
      onClick={() => d.onSelect(p.id)}
    >
      <Handle type="target" position={Position.Top} />

      {d.cardBadge && (
        <span className={cn("absolute right-2 top-1.5 rounded-full bg-black/10 px-1.5 py-0.5 text-[9px] font-medium text-[var(--text)]", d.cardColor && "text-inherit")}>
          {d.cardBadge}
        </span>
      )}

      <button
        type="button"
        onClick={() => d.onSelect(p.id)}
        className="flex w-full flex-col items-center outline-none"
      >
        <Avatar
          photoId={p.photoId}
          name={p.fullName}
          gender={p.gender}
          size={56}
        />
        <div className="mt-2 line-clamp-2 text-sm font-semibold leading-tight">
          {p.fullName}
        </div>
        {showKunya && (
          <div className={cn("mt-1 text-xs font-medium text-brand-700", d.cardColor && "text-inherit")}>
            {kunya}
          </div>
        )}
        <div className={cn("mt-0.5 text-xs text-[var(--text-muted)]", d.cardColor && "text-inherit")}>
          {p.ageLabel}
        </div>
        {p.childCount > 0 && (
          <div className={cn("mt-1 text-[11px] text-[var(--text-muted)]", d.cardColor && "text-inherit")}>
            الأبناء: {p.childCount}
          </div>
        )}
      </button>

      {/* طيّ/توسيع الفرع */}
      {d.hasChildren && (
        <button
          type="button"
          data-export-hide
          onClick={(e) => {
            e.stopPropagation();
            d.onToggleCollapse(p.id);
          }}
          aria-label={d.collapsed ? "توسيع" : "طي"}
          // مظهر 28px وهدف لمس فعلي 44px عبر عنصر ::before شفاف
          className="absolute -bottom-3.5 right-1/2 flex h-7 w-7 translate-x-1/2 items-center justify-center rounded-full border bg-[var(--surface)] text-[var(--text-muted)] shadow-card before:absolute before:-bottom-4 before:-inset-x-2.5 before:top-0 before:content-[''] hover:text-brand-600"
        >
          {d.collapsed ? (
            <ChevronDown className="h-4 w-4" />
          ) : (
            <ChevronUp className="h-4 w-4" />
          )}
        </button>
      )}

      {/* زر الإضافة (للمدير) */}
      {d.isAdmin && (
        <button
          type="button"
          data-export-hide
          onClick={(e) => {
            e.stopPropagation();
            d.onAdd(p.id);
          }}
          aria-label="إضافة"
          data-testid="node-add"
          className="absolute -bottom-3.5 left-2 flex h-7 w-7 items-center justify-center rounded-full bg-brand-600 text-white shadow-card transition before:absolute before:-bottom-4 before:-inset-x-2.5 before:top-0 before:content-[''] hover:bg-brand-700"
        >
          <Plus className="h-4 w-4" />
        </button>
      )}

      <Handle type="source" position={Position.Bottom} />
    </div>
  );
}

export const PersonNode = memo(PersonNodeImpl);
