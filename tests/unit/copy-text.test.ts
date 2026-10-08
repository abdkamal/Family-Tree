import { describe, expect, it, vi } from "vitest";
import { copyText, type CopyEnv } from "@/lib/copy-text";

function fakeDocument(exec: boolean | (() => boolean)): CopyEnv["document"] & { area?: { value: string; selected: boolean } } {
  const area = { value: "", selected: false, style: {}, setAttribute() {}, select() { area.selected = true; }, remove() {} };
  return {
    area,
    createElement: () => area,
    body: { appendChild() {} },
    execCommand: () => (typeof exec === "function" ? exec() : exec),
  };
}

describe("نسخ النص", () => {
  it("يستخدم clipboard في السياق الآمن", async () => {
    const writeText = vi.fn(async () => {});
    const document = fakeDocument(false);
    await expect(copyText("رابط", { isSecureContext: true, writeText, document })).resolves.toBe("copied");
    expect(writeText).toHaveBeenCalledWith("رابط");
    expect(document.area?.selected).toBe(false);
  });

  it("يعود إلى textarea حين يفشل clipboard أو السياق غير آمن", async () => {
    const document = fakeDocument(true);
    await expect(copyText("رابط", {
      isSecureContext: true,
      writeText: async () => { throw new Error("denied"); },
      document,
    })).resolves.toBe("copied");
    expect(document.area?.value).toBe("رابط");
    expect(document.area?.selected).toBe(true);

    const insecure = fakeDocument(true);
    await expect(copyText("آخر", { isSecureContext: false, writeText: vi.fn(), document: insecure })).resolves.toBe("copied");
    expect(insecure.area?.value).toBe("آخر");
  });

  it("يطلب النسخ اليدوي إذا فشل الأمران", async () => {
    const document = fakeDocument(false);
    await expect(copyText("رابط", { isSecureContext: false, document })).resolves.toBe("manual");
    await expect(copyText("رابط", {
      isSecureContext: false,
      document: { ...fakeDocument(false), execCommand: () => { throw new Error("blocked"); } },
    })).resolves.toBe("manual");
  });
});
