export type CopyResult = "copied" | "manual";

interface CopyTextarea {
  value: string;
  style: { position?: string; left?: string };
  setAttribute(name: string, value: string): void;
  select(): void;
  remove(): void;
}

export interface CopyEnv {
  isSecureContext: boolean;
  writeText?: (text: string) => Promise<void>;
  document: {
    execCommand(command: string): boolean;
    createElement(tag: "textarea"): CopyTextarea;
    body: { appendChild(node: CopyTextarea): void };
  };
}

function browserEnv(): CopyEnv {
  const clipboard = typeof navigator !== "undefined" ? navigator.clipboard : undefined;
  return {
    isSecureContext: typeof window !== "undefined" && window.isSecureContext === true,
    writeText: clipboard?.writeText ? (text) => clipboard.writeText(text) : undefined,
    document: document as unknown as CopyEnv["document"],
  };
}

/** ينسخ نصًا. على http لا يوجد clipboard، فيُستخدم execCommand ثم التحديد اليدوي. */
export async function copyText(text: string, env: CopyEnv = browserEnv()): Promise<CopyResult> {
  if (env.isSecureContext && env.writeText) {
    try {
      await env.writeText(text);
      return "copied";
    } catch {
      // السياق الآمن قد يرفض النسخ؛ نكمل بالمساحة المخفية.
    }
  }
  try {
    const area = env.document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.left = "-9999px";
    env.document.body.appendChild(area);
    area.select();
    const ok = env.document.execCommand("copy");
    area.remove();
    if (ok) return "copied";
  } catch {
    // المتصفح منع الأمر.
  }
  return "manual";
}
