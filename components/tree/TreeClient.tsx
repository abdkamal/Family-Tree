"use client";

import dynamic from "next/dynamic";

const TreeExplorer = dynamic(
  () => import("./TreeExplorer").then((m) => m.TreeExplorer),
  {
    ssr: false,
    loading: () => (
      <div className="flex h-full items-center justify-center text-[var(--text-muted)]">
        جارٍ تحميل الشجرة...
      </div>
    ),
  },
);

export function TreeClient() {
  return <TreeExplorer />;
}
