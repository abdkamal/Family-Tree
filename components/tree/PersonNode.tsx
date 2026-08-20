"use client";

import { memo } from "react";
import { Handle, Position, type NodeProps } from "@xyflow/react";
import { Plus, ChevronDown, ChevronUp } from "lucide-react";
import { Avatar } from "@/components/ui/Avatar";
import { cn } from "@/lib/cn";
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
  onSelect: (id: string) => void;
  onAdd: (id: string) => void;
  onToggleCollapse: (id: string) => void;
}

function PersonNodeImpl({ data, selected }: NodeProps) {
  const d = data as PersonNodeData;
  const p = d.person;

  return (
    <div
      data-testid="person-node"
      data-person-name={p.fullName}
      style={d.cardColor ? { backgroundColor: d.cardColor } : undefined}
      className={cn(
        "group relative w-[196px] rounded-2xl border bg-[var(--surface)] px-3 pb-3 pt-4 text-center shadow-card transition",
        selected && "ring-2 ring-brand-500",
        d.matched && !selected && "ring-2 ring-brand-400",
        d.dimmed && "opacity-40",
        p.lifeStatus === "DECEASED" && "border-dashed",
      )}
    >
      <Handle type="target" position={Position.Top} />

      {d.cardBadge && (
        <span className="absolute right-2 top-1.5 rounded-full bg-black/10 px-1.5 py-0.5 text-[9px] font-medium text-[var(--text)]">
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
        {p.kunya && (
          <div className="mt-1 text-xs font-medium text-brand-700">
            {p.kunya}
          </div>
        )}
        <div className="mt-0.5 text-xs text-[var(--text-muted)]">
          {p.ageLabel}
        </div>
        {p.childCount > 0 && (
          <div className="mt-1 text-[11px] text-[var(--text-muted)]">
            الأبناء: {p.childCount}
          </div>
        )}
      </button>

      {/* طيّ/توسيع الفرع */}
      {d.hasChildren && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            d.onToggleCollapse(p.id);
          }}
          aria-label={d.collapsed ? "توسيع" : "طي"}
          className="absolute -bottom-3 right-1/2 flex h-6 w-6 translate-x-1/2 items-center justify-center rounded-full border bg-[var(--surface)] text-[var(--text-muted)] shadow-card hover:text-brand-600"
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
          onClick={(e) => {
            e.stopPropagation();
            d.onAdd(p.id);
          }}
          aria-label="إضافة"
          data-testid="node-add"
          className="absolute -bottom-3 left-2 flex h-6 w-6 items-center justify-center rounded-full bg-brand-600 text-white shadow-card transition hover:bg-brand-700"
        >
          <Plus className="h-4 w-4" />
        </button>
      )}

      <Handle type="source" position={Position.Bottom} />
    </div>
  );
}

export const PersonNode = memo(PersonNodeImpl);
