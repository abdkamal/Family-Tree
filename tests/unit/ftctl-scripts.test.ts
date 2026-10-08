import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const ftctl = path.join(repo, "scripts", "ftctl");

function run(args: string[], env: Record<string, string>, binDir?: string) {
  const pathEnv = binDir ? `${binDir}${path.delimiter}${process.env.PATH ?? ""}` : (process.env.PATH ?? "");
  return spawnSync("bash", [ftctl, ...args], {
    encoding: "utf8",
    env: { ...process.env, PATH: pathEnv, ...env },
  });
}

function text(result: ReturnType<typeof run>): string {
  return `${result.stdout ?? ""}${result.stderr ?? ""}`;
}

describe("ftctl", () => {
  it("يرفض الاستعمال الناقص والأسماء المحجوزة دون لمس docker", () => {
    const bin = mkdtempSync(path.join(tmpdir(), "ftctl-bin-"));
    const log = path.join(bin, "docker.log");
    writeFileSync(path.join(bin, "docker"), `#!/bin/sh\nprintf '%s\\n' "$*" >> "${log}"\nexit 99\n`);
    chmodSync(path.join(bin, "docker"), 0o755);
    expect(run([], {}, bin).status).toBe(2);
    expect(run(["create", "A", "--domain", "a.test", "--image", "img", "--from", "/tmp"], {}, bin).status).toBe(2);
    const reserved = run(["create", "family", "--domain", "family.test", "--image", "img", "--from", "/tmp"], {}, bin);
    expect(reserved.status).toBe(2);
    expect(text(reserved)).toContain("adopt");
    expect(run(["destroy", "Bad Name"], {}, bin).status).toBe(2);
    expect(run(["nope"], {}, bin).status).toBe(2);
    expect(existsSync(log)).toBe(false);
    rmSync(bin, { recursive: true, force: true });
  });

  it("dry-run create يطبع استدعاء compose الحرفي ولا ينشئ المجلد ولا يستدعي docker", () => {
    const work = mkdtempSync(path.join(tmpdir(), "ftctl-work-"));
    const bin = mkdtempSync(path.join(tmpdir(), "ftctl-bin-"));
    const source = path.join(work, "src");
    const root = path.join(work, "instances");
    const log = path.join(bin, "docker.log");
    writeFileSync(path.join(bin, "docker"), `#!/bin/sh\nprintf '%s\\n' "$*" >> "${log}"\nexit 99\n`);
    chmodSync(path.join(bin, "docker"), 0o755);
    mkdirSync(source, { recursive: true });
    writeFileSync(path.join(source, "compose.yaml"), "name: family-tree\n");
    const dest = path.join(root, "fttry");
    const result = run(
      ["create", "fttry", "--domain", "fttry.test", "--image", "family-tree-web:test", "--from", source, "--dry-run"],
      {
        FTCTL_REGISTRY: path.join(work, "missing.json"),
        FTCTL_ROOT: root,
        FTCTL_EDGE_CADDYFILE: path.join(work, "Caddyfile"),
      },
      bin,
    );
    const out = text(result);
    expect({ status: result.status, out }).toEqual({ status: 0, out });
    expect(out).toContain(
      `docker compose --project-directory ${dest} --env-file ${dest}/.env -p fttry-tree -f ${dest}/compose.yaml -f ${dest}/compose.instance.yaml up -d`,
    );
    expect(existsSync(dest)).toBe(false);
    expect(existsSync(path.join(work, "Caddyfile"))).toBe(false);
    expect(existsSync(log)).toBe(false);
    rmSync(work, { recursive: true, force: true });
    rmSync(bin, { recursive: true, force: true });
  });

  it("نسخة غير مسجّلة لا تُمس، وadopt يرفض حجمًا غير موجود دون طباعة أسرار", () => {
    const work = mkdtempSync(path.join(tmpdir(), "ftctl-adopt-"));
    const bin = mkdtempSync(path.join(tmpdir(), "ftctl-bin-"));
    const dir = path.join(work, "fttry");
    const log = path.join(bin, "docker.log");
    writeFileSync(path.join(bin, "docker"), `#!/bin/sh\nprintf '%s\\n' "$*" >> "${log}"\nexit 1\n`);
    chmodSync(path.join(bin, "docker"), 0o755);
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, "compose.yaml"), "name: family-tree\n");
    writeFileSync(path.join(dir, "compose.instance.yaml"), "name: fttry-tree\n");
    writeFileSync(path.join(dir, ".env"), "INSTANCE_NAME=fttry\nAPP_IMAGE=family-tree-web:test\nPOSTGRES_PASSWORD=supersecretshouldnotprint\n");
    const env = {
      FTCTL_REGISTRY: path.join(work, "missing.json"),
      FTCTL_EDGE_CADDYFILE: path.join(work, "Caddyfile"),
    };
    const missing = run(["destroy", "fttry", "--dry-run"], env, bin);
    expect(missing.status).toBe(3);
    expect(text(missing)).toContain("غير مسجّلة");
    const adopt = run(["adopt", "fttry", "--dir", dir, "--domain", "fttry.test"], env, bin);
    const out = text(adopt);
    expect({ status: adopt.status, secret: out.includes("supersecretshouldnotprint") }).toEqual({ status: 5, secret: false });
    expect(out).not.toContain("supersecretshouldnotprint");
    expect(existsSync(log)).toBe(true);
    expect(readFileSync(log, "utf8")).toContain("volume inspect fttry_db_data");
    expect(existsSync(env.FTCTL_REGISTRY)).toBe(false);
    rmSync(work, { recursive: true, force: true });
    rmSync(bin, { recursive: true, force: true });
  });
});

describe("backup scripts", () => {
  it("يرفض مستلم age غير صالح قبل إنشاء مجلد النسخ", () => {
    const root = path.join(tmpdir(), `ft-backup-should-not-exist-${process.pid}`);
    const result = spawnSync("bash", [path.join(repo, "scripts", "backup.sh")], {
      encoding: "utf8",
      env: { ...process.env, BACKUP_AGE_RECIPIENTS: "not-a-key", BACKUP_ROOT: root },
    });
    expect(result.status).not.toBe(0);
    expect(`${result.stdout ?? ""}${result.stderr ?? ""}`).toContain("age");
    expect(existsSync(root)).toBe(false);
  });
});
