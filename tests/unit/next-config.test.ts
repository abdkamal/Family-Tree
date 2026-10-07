import { describe, it, expect } from "vitest";
import nextConfig from "../../next.config.mjs";
import { MAX_BACKUP_BYTES } from "@/lib/database-backup-format";

describe("next.config", () => {
  it("حد جسم الطلب عبر middleware يغطي أكبر نسخة احتياطية مسموحة", () => {
    const limit = (nextConfig.experimental as { middlewareClientMaxBodySize?: string }).middlewareClientMaxBodySize;
    expect(limit).toMatch(/^\d+mb$/i);
    expect(parseInt(limit as string, 10) * 1024 * 1024).toBeGreaterThanOrEqual(MAX_BACKUP_BYTES + 64 * 1024);
  });
  it("Referrer-Policy يسمح بـ Origin صحيح لنماذج نفس الأصل", async () => {
    const rules = await nextConfig.headers!();
    const rp = rules[0]!.headers.find((x: { key: string }) => x.key === "Referrer-Policy");
    expect(rp?.value).toBe("same-origin");
  });
});
