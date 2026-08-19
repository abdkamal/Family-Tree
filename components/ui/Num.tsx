import type { ReactNode } from "react";

/** يعرض تاريخًا/رقمًا بترتيب LTR صحيح ومعزول داخل سياق RTL. */
export function Num({ children }: { children: ReactNode }) {
  return <span className="num-ltr">{children}</span>;
}
