import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const ftctl = path.join(repo, "scripts", "ftctl");

function run(args: string[], env: Record<string, string>, binDir?: string, input?: string) {
  const pathEnv = binDir ? `${binDir}${path.delimiter}${process.env.PATH ?? ""}` : (process.env.PATH ?? "");
  return spawnSync("bash", [ftctl, ...args], {
    encoding: "utf8",
    input,
    timeout: 20000,
    env: { ...process.env, PATH: pathEnv, ...env },
  });
}

function shQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

function writeExe(dir: string, name: string, body: string) {
  const file = path.join(dir, name);
  writeFileSync(file, body);
  chmodSync(file, 0o755);
}

function purgeDocker(bin: string, log: string) {
  writeExe(bin, "docker", `#!/bin/sh
printf '%s\\n' "$*" >> ${shQuote(log)}
case "$*" in
  *backup.sh*)
    printf '%s\\n' "[backup] done: /data/backups/family-tree-fttry-2026.tar.gz"
    exit 0
    ;;
  *ps\\ -q\\ family-db*)
    printf '%s\\n' cid-db
    exit 0
    ;;
  *inspect*)
    printf '%s\\n' healthy
    exit 0
    ;;
esac
exit 0
`);
}

function registryDoc(name: string, dir: string, image = "registry-image:old") {
  return {
    instances: [{
      name,
      instanceId: `ft-${name}`,
      dir,
      domain: `${name}.test`,
      project: `${name}-tree`,
      image,
      status: "active",
      createdAt: "2026-01-01T00:00:00Z",
      lastBackup: "",
      previousImage: "reg-prev:9",
    }],
  };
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
    expect(out).toContain("docker image inspect family-tree-web:test");
    expect(out).not.toContain("docker_env");
    expect(out).toContain(
      `docker compose --project-directory ${dest} --env-file ${dest}/.env -p fttry-tree -f ${dest}/compose.yaml -f ${dest}/compose.instance.yaml up -d --no-build`,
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

  it("يرفض إنشاءً بلا صورة محلية قبل نسخ الأسرار، ويرفض وجهة داخل المصدر", () => {
    const work = mkdtempSync(path.join(tmpdir(), "ftctl-img-"));
    const bin = mkdtempSync(path.join(tmpdir(), "ftctl-bin-"));
    const source = path.join(work, "src");
    const root = path.join(work, "instances");
    const log = path.join(bin, "docker.log");
    writeExe(bin, "docker", `#!/bin/sh\nprintf '%s\\n' "$*" >> ${shQuote(log)}\nexit 1\n`);
    mkdirSync(source, { recursive: true });
    writeFileSync(path.join(source, "keep.txt"), "ok\n");
    writeFileSync(path.join(source, ".admin-initial-password"), "secret-must-not-copy\n");
    const env = {
      FTCTL_REGISTRY: path.join(work, "missing.json"),
      FTCTL_ROOT: root,
      FTCTL_EDGE_CADDYFILE: path.join(work, "Caddyfile"),
    };
    const missing = run(["create", "fttry", "--domain", "fttry.test", "--image", "missing:1", "--from", source], env, bin);
    expect(missing.status).toBe(5);
    expect(text(missing)).toContain("image inspect");
    expect(existsSync(path.join(root, "fttry"))).toBe(false);
    expect(readFileSync(log, "utf8")).toContain("image inspect missing:1");

    const insideRoot = path.join(source, "nested");
    const inside = run(
      ["create", "fttry", "--domain", "fttry.test", "--image", "missing:1", "--from", source, "--dry-run"],
      { ...env, FTCTL_ROOT: insideRoot },
      bin,
    );
    expect(inside.status).toBe(2);
    expect(text(inside)).toContain("الوجهة داخل المصدر");
    expect(existsSync(path.join(insideRoot, "fttry"))).toBe(false);
    rmSync(work, { recursive: true, force: true });
    rmSync(bin, { recursive: true, force: true });
  });

  it("ينسخ الشجرة بلا أسرار وملفات الإدارة", () => {
    const work = mkdtempSync(path.join(tmpdir(), "ftctl-copy-"));
    const source = path.join(work, "src");
    const dest = path.join(work, "dest");
    mkdirSync(path.join(source, "instances"), { recursive: true });
    mkdirSync(path.join(source, "storage"), { recursive: true });
    writeFileSync(path.join(source, "keep.txt"), "kept\n");
    writeFileSync(path.join(source, ".env"), "SECRET=1\n");
    writeFileSync(path.join(source, ".env.local"), "SECRET=2\n");
    writeFileSync(path.join(source, ".admin-initial-password"), "SECRET=3\n");
    writeFileSync(path.join(source, "instances.json"), "{}\n");
    writeFileSync(path.join(source, ".ftctl-managed"), "1\n");
    writeFileSync(path.join(source, "instances", "hidden.txt"), "no\n");
    writeFileSync(path.join(source, "storage", "hidden.txt"), "no\n");
    const result = run(["__test", "copy-tree", source, dest], { FTCTL_TEST_HOOK: "1" });
    expect(result.status).toBe(0);
    expect(readFileSync(path.join(dest, "keep.txt"), "utf8")).toBe("kept\n");
    for (const rel of [".env", ".env.local", ".admin-initial-password", "instances.json", ".ftctl-managed", "instances/hidden.txt", "storage/hidden.txt"]) {
      expect(existsSync(path.join(dest, rel))).toBe(false);
    }
    rmSync(work, { recursive: true, force: true });
  });

  it("يرفض الحذف النهائي للمسارات الخطرة قبل أي حذف ودون docker", () => {
    const bin = mkdtempSync(path.join(tmpdir(), "ftctl-bin-"));
    const log = path.join(bin, "docker.log");
    writeExe(bin, "docker", `#!/bin/sh\nprintf '%s\\n' "$*" >> ${shQuote(log)}\nexit 99\n`);
    const base = mkdtempSync(path.join(tmpdir(), "ftctl-refuse-"));
    const root = path.join(base, "instances");
    mkdirSync(root, { recursive: true });
    const outside = path.join(base, "outside");
    mkdirSync(outside, { recursive: true });
    const parent = base;
    const holdsRegistry = path.join(root, "fttry");
    mkdirSync(path.join(holdsRegistry, "storage"), { recursive: true });
    writeFileSync(path.join(holdsRegistry, ".ftctl-managed"), "1\n");
    writeFileSync(path.join(holdsRegistry, ".env"), "INSTANCE_NAME=fttry\nAPP_IMAGE=env-image:old\n");

    function refuse(name: string, dir: string, needle: string, registryDir: string, envName = name) {
      const work = mkdtempSync(path.join(tmpdir(), "ftctl-one-"));
      const reg = path.join(work, "reg.json");
      if (dir && dir !== "/" && !existsSync(dir)) mkdirSync(dir, { recursive: true });
      if (dir && dir !== "/" && envName) {
        if (!existsSync(path.join(dir, ".env"))) {
          writeFileSync(path.join(dir, ".env"), `INSTANCE_NAME=${envName}\nAPP_IMAGE=env-image:old\n`);
        }
      }
      writeFileSync(reg, JSON.stringify(registryDoc(name, registryDir)));
      const result = run(["destroy", name, "--purge", "--dry-run"], {
        FTCTL_REGISTRY: reg,
        FTCTL_ROOT: root,
        FTCTL_EDGE_CADDYFILE: path.join(work, "Caddyfile"),
        FTCTL_ARCHIVE_DIR: path.join(work, "archive"),
      }, bin);
      const out = text(result);
      expect({ name, status: result.status, out }).toMatchObject({ name, status: 3 });
      expect(out).toContain(needle);
      expect(out).not.toContain("حذف المجلد");
      rmSync(work, { recursive: true, force: true });
    }

    refuse("fttry", "/", "المسار المحجوز", "/");
    refuse("fttry", "", "فارغ", "");
    refuse("family", path.join(root, "family"), "محجوز", path.join(root, "family"));
    refuse("family2", path.join(root, "family2"), "محجوز", path.join(root, "family2"));
    refuse("familydemo", path.join(root, "familydemo"), "محجوز", path.join(root, "familydemo"));
    const adopted = path.join(root, "adopted");
    mkdirSync(adopted, { recursive: true });
    writeFileSync(path.join(adopted, ".env"), "INSTANCE_NAME=adopted\nAPP_IMAGE=env-image:old\n");
    refuse("adopted", adopted, ".ftctl-managed", adopted);
    refuse("fttry", outside, "ليس تحت", outside);
    writeFileSync(path.join(root, ".env"), "INSTANCE_NAME=fttry\nAPP_IMAGE=env-image:old\n");
    refuse("fttry", root, "جذر النسخ نفسه", root);
    refuse("fttry", parent, "يحتوي جذر النسخ", parent);
    const regInside = path.join(holdsRegistry, "instances.json");
    writeFileSync(regInside, JSON.stringify(registryDoc("fttry", holdsRegistry)));
    const inside = run(["destroy", "fttry", "--purge", "--dry-run"], {
      FTCTL_REGISTRY: regInside,
      FTCTL_ROOT: root,
      FTCTL_EDGE_CADDYFILE: path.join(base, "Caddyfile"),
      FTCTL_ARCHIVE_DIR: path.join(base, "archive"),
    }, bin);
    expect(inside.status).toBe(3);
    expect(text(inside)).toContain("سجل");
    expect(text(inside)).not.toContain("حذف المجلد");
    expect(existsSync(log)).toBe(false);
    expect(existsSync(holdsRegistry)).toBe(true);
    rmSync(base, { recursive: true, force: true });
    rmSync(bin, { recursive: true, force: true });
  });

  it("يوقف النسخة دون حذف المجلد ويرفض اختلاف INSTANCE_NAME", () => {
    const work = mkdtempSync(path.join(tmpdir(), "ftctl-stop-"));
    const root = path.join(work, "instances");
    const dir = path.join(root, "fttry");
    const bin = mkdtempSync(path.join(tmpdir(), "ftctl-bin-"));
    const log = path.join(bin, "docker.log");
    writeExe(bin, "docker", `#!/bin/sh\nprintf '%s\\n' "$*" >> ${shQuote(log)}\nexit 0\n`);
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, ".ftctl-managed"), "1\n");
    writeFileSync(path.join(dir, ".env"), "INSTANCE_NAME=other\nAPP_IMAGE=env-image:old\nPOSTGRES_PASSWORD=supersecretshouldnotprint\n");
    writeFileSync(path.join(dir, "compose.yaml"), "name: family-tree\n");
    const reg = path.join(work, "reg.json");
    writeFileSync(reg, JSON.stringify(registryDoc("fttry", dir)));
    const env = {
      FTCTL_REGISTRY: reg,
      FTCTL_ROOT: root,
      FTCTL_EDGE_CADDYFILE: path.join(work, "Caddyfile"),
    };
    const mismatch = run(["destroy", "fttry", "--dry-run"], env, bin);
    expect(mismatch.status).toBe(3);
    expect(text(mismatch)).toContain("INSTANCE_NAME");
    expect(existsSync(log)).toBe(false);
    expect(existsSync(dir)).toBe(true);

    writeFileSync(path.join(dir, ".env"), "INSTANCE_NAME=fttry\nAPP_IMAGE=env-image:old\nPOSTGRES_PASSWORD=supersecretshouldnotprint\n");
    const stopped = run(["destroy", "fttry"], env, bin, "fttry\n");
    const out = text(stopped);
    expect(stopped.status).toBe(0);
    expect(out).not.toContain("supersecretshouldnotprint");
    expect(out).not.toContain("حذف المجلد");
    expect(existsSync(dir)).toBe(true);
    expect(readFileSync(log, "utf8")).toContain(" stop");
    expect(JSON.parse(readFileSync(reg, "utf8")).instances[0].status).toBe("archived");
    rmSync(work, { recursive: true, force: true });
    rmSync(bin, { recursive: true, force: true });
  });

  it("ينسخ أرشيف الحذف النهائي ويتحقق من البصمة ثم يحذف المجلد فقط", () => {
    const work = mkdtempSync(path.join(tmpdir(), "ftctl-purge-"));
    const root = path.join(work, "instances");
    const dir = path.join(root, "fttry");
    const backups = path.join(dir, "storage", "backups");
    const bin = mkdtempSync(path.join(tmpdir(), "ftctl-bin-"));
    const log = path.join(bin, "docker.log");
    purgeDocker(bin, log);
    mkdirSync(backups, { recursive: true });
    writeFileSync(path.join(root, "sentinel"), "keep-root\n");
    writeFileSync(path.join(dir, ".ftctl-managed"), "1\n");
    writeFileSync(path.join(dir, ".env"), "INSTANCE_NAME=fttry\nAPP_IMAGE=env-image:old\nPOSTGRES_PASSWORD=supersecretshouldnotprint\n");
    writeFileSync(path.join(dir, "compose.yaml"), "name: family-tree\n");
    const body = "archive-bytes\n";
    const archive = path.join(backups, "family-tree-fttry-2026.tar.gz");
    const hash = createHash("sha256").update(body).digest("hex");
    writeFileSync(archive, body);
    writeFileSync(`${archive}.sha256`, `${hash}  family-tree-fttry-2026.tar.gz\n`);
    const reg = path.join(work, "reg.json");
    writeFileSync(reg, JSON.stringify(registryDoc("fttry", dir)));
    const archiveRoot = path.join(work, "archive");
    const env = {
      FTCTL_REGISTRY: reg,
      FTCTL_ROOT: root,
      FTCTL_ARCHIVE_DIR: archiveRoot,
      FTCTL_EDGE_CADDYFILE: path.join(work, "Caddyfile"),
    };
    const result = run(["destroy", "fttry", "--purge"], env, bin, "fttry\nfttry\n");
    const out = text(result);
    expect(result.status).toBe(0);
    expect(out).not.toContain("supersecretshouldnotprint");
    expect(existsSync(dir)).toBe(false);
    expect(readFileSync(path.join(root, "sentinel"), "utf8")).toBe("keep-root\n");
    const copied = path.join(archiveRoot, "fttry", "family-tree-fttry-2026.tar.gz");
    expect(readFileSync(copied, "utf8")).toBe(body);
    expect(readFileSync(`${copied}.sha256`, "utf8")).toContain(hash);
    expect(JSON.parse(readFileSync(reg, "utf8")).instances[0].status).toBe("purged");
    const dockerLog = readFileSync(log, "utf8");
    const stopAt = dockerLog.indexOf("stop family-web");
    const backupAt = dockerLog.indexOf("backup.sh");
    expect(stopAt).toBeGreaterThanOrEqual(0);
    expect(backupAt).toBeGreaterThan(stopAt);
    expect(dockerLog).toContain("up -d family-db");
    expect(dockerLog).toContain("exec -T family-backup bash /usr/local/bin/backup.sh");
    expect(dockerLog).not.toContain("--no-deps");
    rmSync(work, { recursive: true, force: true });
    rmSync(bin, { recursive: true, force: true });
  });

  it("لا يحذف المجلد إذا خالفت بصمة الأرشيف المنسوخ", () => {
    const work = mkdtempSync(path.join(tmpdir(), "ftctl-badsha-"));
    const root = path.join(work, "instances");
    const dir = path.join(root, "fttry");
    const backups = path.join(dir, "storage", "backups");
    const bin = mkdtempSync(path.join(tmpdir(), "ftctl-bin-"));
    const log = path.join(bin, "docker.log");
    purgeDocker(bin, log);
    mkdirSync(backups, { recursive: true });
    writeFileSync(path.join(dir, ".ftctl-managed"), "1\n");
    writeFileSync(path.join(dir, ".env"), "INSTANCE_NAME=fttry\nAPP_IMAGE=env-image:old\n");
    const archive = path.join(backups, "family-tree-fttry-2026.tar.gz");
    writeFileSync(archive, "archive-bytes\n");
    writeFileSync(`${archive}.sha256`, `${"ab".repeat(32)}  family-tree-fttry-2026.tar.gz\n`);
    const reg = path.join(work, "reg.json");
    writeFileSync(reg, JSON.stringify(registryDoc("fttry", dir)));
    const result = run(["destroy", "fttry", "--purge"], {
      FTCTL_REGISTRY: reg,
      FTCTL_ROOT: root,
      FTCTL_ARCHIVE_DIR: path.join(work, "archive"),
      FTCTL_EDGE_CADDYFILE: path.join(work, "Caddyfile"),
    }, bin, "fttry\nfttry\n");
    expect(result.status).toBe(5);
    expect(text(result)).toContain("بصمة");
    expect(existsSync(dir)).toBe(true);
    expect(readFileSync(log, "utf8")).not.toContain("down -v");
    rmSync(work, { recursive: true, force: true });
    rmSync(bin, { recursive: true, force: true });
  });

  it("يقرأ صورة الترقية والتراجع من .env ويطبع inspect و --no-build", () => {
    const work = mkdtempSync(path.join(tmpdir(), "ftctl-up-"));
    const root = path.join(work, "instances");
    const dir = path.join(root, "fttry");
    const bin = mkdtempSync(path.join(tmpdir(), "ftctl-bin-"));
    const log = path.join(bin, "docker.log");
    writeExe(bin, "docker", `#!/bin/sh\nprintf '%s\\n' "$*" >> ${shQuote(log)}\nexit 99\n`);
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, ".env"), "INSTANCE_NAME=fttry\nAPP_IMAGE=env-image:old\nAPP_IMAGE_PREVIOUS=env-prev:1\n");
    const reg = path.join(work, "reg.json");
    writeFileSync(reg, JSON.stringify(registryDoc("fttry", dir)));
    const env = {
      FTCTL_REGISTRY: reg,
      FTCTL_ROOT: root,
      FTCTL_EDGE_CADDYFILE: path.join(work, "Caddyfile"),
    };
    const upgrade = run(["upgrade", "fttry", "--image", "env-image:new", "--dry-run"], env, bin);
    const up = text(upgrade);
    expect(upgrade.status).toBe(0);
    expect(up).toContain("env-image:old → env-image:new");
    expect(up).not.toContain("registry-image:old →");
    expect(up).toContain("docker image inspect env-image:new");
    expect(up).toContain("up -d --no-build family-web family-backup");
    expect(up).toContain("الهجرات لا تُرجَع");
    const rollback = run(["rollback", "fttry", "--dry-run"], env, bin);
    const back = text(rollback);
    expect(rollback.status).toBe(0);
    expect(back).toContain("env-prev:1");
    expect(back).not.toContain("reg-prev:9");
    expect(back).toContain("up -d --no-build family-web family-backup");
    expect(back).toContain("الهجرات لا تُرجَع");
    expect(existsSync(log)).toBe(false);
    rmSync(work, { recursive: true, force: true });
    rmSync(bin, { recursive: true, force: true });
  });

  it("يميز السجل التالف عن النسخة غير المسجّلة", () => {
    const work = mkdtempSync(path.join(tmpdir(), "ftctl-badreg-"));
    const reg = path.join(work, "reg.json");
    writeFileSync(reg, "{");
    const result = run(["destroy", "fttry", "--dry-run"], {
      FTCTL_REGISTRY: reg,
      FTCTL_REGISTRY_TOOL: "node",
      FTCTL_ROOT: path.join(work, "instances"),
    });
    expect(result.status).toBe(5);
    expect(text(result)).toContain("تالف");
    expect(text(result)).toContain("ليس");
    rmSync(work, { recursive: true, force: true });
  });

  it("يكتب Caddy في المكان نفسه بعد التحقق ويحافظ على كتلة الخيارات", () => {
    const work = mkdtempSync(path.join(tmpdir(), "ftctl-caddy-"));
    const bin = mkdtempSync(path.join(tmpdir(), "ftctl-bin-"));
    const regFile = path.join(work, "instances.json");
    const file = path.join(work, "Caddyfile");
    const log = path.join(bin, "docker.log");
    const capture = path.join(work, "validated");
    const original = "# note\n\n{\n\tadmin off\n}\n\nkeep-sentinel\n";
    writeFileSync(file, original);
    const before = statSync(file).ino;
    writeExe(bin, "docker", `#!/bin/sh
printf '%s\\n' "$*" >> ${shQuote(log)}
case "$*" in
  *validate*)
    cat > ${shQuote(capture)}
    exit 0
    ;;
  *reload*)
    exit 0
    ;;
  *inspect*-f*)
    printf '%s\\n' ${shQuote(file)}
    exit 0
    ;;
  *inspect*)
    exit 0
    ;;
esac
exit 0
`);
    const added = run(["__test", "caddy-add", "fttry", "fttry.test"], {
      FTCTL_TEST_HOOK: "1",
      FTCTL_REGISTRY: regFile,
      FTCTL_EDGE_CADDYFILE: file,
      FTCTL_EDGE_CONTAINER: "family-edge-caddy",
    }, bin);
    expect(added.status).toBe(0);
    const next = readFileSync(file, "utf8");
    expect(statSync(file).ino).toBe(before);
    const close = next.indexOf("\n}\n");
    const site = next.indexOf("(family_site)");
    const keep = next.indexOf("keep-sentinel");
    const domain = next.indexOf("fttry.test");
    expect(site).toBeGreaterThan(close);
    expect(keep).toBeGreaterThan(site);
    expect(domain).toBeGreaterThan(keep);
    expect(readFileSync(capture, "utf8")).toContain("(family_site)");
    const dockerLog = readFileSync(log, "utf8");
    expect(dockerLog).toContain("caddy validate --adapter caddyfile --config /dev/stdin");
    expect(dockerLog).toContain("caddy reload");

    writeFileSync(file, original);
    writeExe(bin, "docker", `#!/bin/sh
printf '%s\\n' "$*" >> ${shQuote(log)}
case "$*" in
  *validate*) exit 1 ;;
  *reload*) exit 0 ;;
  *inspect*-f*) printf '%s\\n' ${shQuote(file)}; exit 0 ;;
  *inspect*) exit 0 ;;
esac
exit 0
`);
    const rejected = run(["__test", "caddy-add", "fttry", "fttry.test"], {
      FTCTL_TEST_HOOK: "1",
      FTCTL_REGISTRY: regFile,
      FTCTL_EDGE_CADDYFILE: file,
    }, bin);
    expect(rejected.status).toBe(5);
    expect(readFileSync(file, "utf8")).toBe(original);

    writeFileSync(file, original);
    writeExe(bin, "docker", `#!/bin/sh
printf '%s\\n' "$*" >> ${shQuote(log)}
case "$*" in
  *validate*) cat >/dev/null; exit 0 ;;
  *reload*) exit 1 ;;
  *inspect*-f*) printf '%s\\n' ${shQuote(file)}; exit 0 ;;
  *inspect*) exit 0 ;;
esac
exit 0
`);
    const ino = statSync(file).ino;
    const reloaded = run(["__test", "caddy-add", "fttry", "fttry.test"], {
      FTCTL_TEST_HOOK: "1",
      FTCTL_REGISTRY: regFile,
      FTCTL_EDGE_CADDYFILE: file,
    }, bin);
    expect(reloaded.status).toBe(5);
    expect(readFileSync(file, "utf8")).toBe(original);
    expect(statSync(file).ino).toBe(ino);

    const broken = "# BEGIN ftctl fttry\npartial\nkeep-this-line\n";
    writeFileSync(file, broken);
    const removed = run(["__test", "caddy-remove", "fttry"], {
      FTCTL_TEST_HOOK: "1",
      FTCTL_EDGE_CADDYFILE: file,
    }, bin);
    expect(removed.status).not.toBe(0);
    expect(readFileSync(file, "utf8")).toBe(broken);
    expect(text(removed)).toContain("END");
    rmSync(work, { recursive: true, force: true });
    rmSync(bin, { recursive: true, force: true });
  });

  it("يرفض علامات Caddy المقلوبة ويحذف الكتلة السليمة فقط", () => {
    const work = mkdtempSync(path.join(tmpdir(), "ftctl-mark-"));
    const bin = mkdtempSync(path.join(tmpdir(), "ftctl-mark-bin-"));
    const file = path.join(work, "Caddyfile");
    const reg = path.join(work, "reg.json");
    writeExe(bin, "docker", "#!/bin/sh\nexit 1\n");
    const reversed = "# END ftctl fttry\n# BEGIN ftctl fttry\nkeep-me\n";
    writeFileSync(file, reversed);
    const bad = run(["--no-validate-caddy", "__test", "caddy-remove", "fttry"], {
      FTCTL_TEST_HOOK: "1",
      FTCTL_REGISTRY: reg,
      FTCTL_EDGE_CADDYFILE: file,
    }, bin);
    expect(bad.status).not.toBe(0);
    expect(readFileSync(file, "utf8")).toBe(reversed);
    const full = [
      "keep-before",
      "# BEGIN ftctl other",
      "other.test {",
      "}",
      "# END ftctl other",
      "# BEGIN ftctl fttry",
      "fttry.test {",
      "}",
      "# END ftctl fttry",
      "# BEGIN ftctl later",
      "later.test {",
      "}",
      "# END ftctl later",
      "keep-after",
      "",
    ].join("\n");
    writeFileSync(file, full);
    const removed = run(["--no-validate-caddy", "__test", "caddy-remove", "fttry"], {
      FTCTL_TEST_HOOK: "1",
      FTCTL_REGISTRY: reg,
      FTCTL_EDGE_CADDYFILE: file,
    }, bin);
    expect(removed.status).toBe(0);
    const next = readFileSync(file, "utf8");
    expect(next).not.toContain("# BEGIN ftctl fttry");
    expect(next).not.toContain("fttry.test");
    expect(next).toContain("# BEGIN ftctl other");
    expect(next).toContain("# BEGIN ftctl later");
    expect(next).toContain("keep-before");
    expect(next).toContain("keep-after");
    rmSync(work, { recursive: true, force: true });
    rmSync(bin, { recursive: true, force: true });
  });

  it("يحذف نسخة مؤرشفة بعد تشغيل القاعدة ويحسب البصمة إن غاب ملفها", () => {
    const work = mkdtempSync(path.join(tmpdir(), "ftctl-arch-"));
    const root = path.join(work, "instances");
    const dir = path.join(root, "fttry");
    const backups = path.join(dir, "storage", "backups");
    const bin = mkdtempSync(path.join(tmpdir(), "ftctl-bin-"));
    const log = path.join(bin, "docker.log");
    purgeDocker(bin, log);
    mkdirSync(backups, { recursive: true });
    writeFileSync(path.join(dir, ".ftctl-managed"), "1\n");
    writeFileSync(path.join(dir, ".env"), "INSTANCE_NAME=fttry\nAPP_IMAGE=env-image:old\n");
    writeFileSync(path.join(dir, "compose.yaml"), "name: family-tree\n");
    const body = "plain-archive\n";
    const archive = path.join(backups, "family-tree-fttry-2026.tar.gz");
    writeFileSync(archive, body);
    const reg = path.join(work, "reg.json");
    writeFileSync(reg, JSON.stringify(registryDoc("fttry", dir)));
    const env = {
      FTCTL_REGISTRY: reg,
      FTCTL_ROOT: root,
      FTCTL_ARCHIVE_DIR: path.join(work, "archive"),
      FTCTL_EDGE_CADDYFILE: path.join(work, "Caddyfile"),
    };
    const stopped = run(["destroy", "fttry"], env, bin, "fttry\n");
    expect(stopped.status).toBe(0);
    expect(existsSync(dir)).toBe(true);
    expect(JSON.parse(readFileSync(reg, "utf8")).instances[0].status).toBe("archived");
    const purged = run(["destroy", "fttry", "--purge"], env, bin, "fttry\nfttry\n");
    expect(purged.status).toBe(0);
    expect(existsSync(dir)).toBe(false);
    const copied = path.join(work, "archive", "fttry", "family-tree-fttry-2026.tar.gz");
    expect(readFileSync(copied, "utf8")).toBe(body);
    const hash = createHash("sha256").update(body).digest("hex");
    expect(readFileSync(`${copied}.sha256`, "utf8")).toContain(hash);
    const dockerLog = readFileSync(log, "utf8");
    expect(dockerLog.indexOf("backup.sh")).toBeGreaterThan(dockerLog.indexOf("stop family-web"));
    expect(dockerLog).not.toContain("--no-deps");
    rmSync(work, { recursive: true, force: true });
    rmSync(bin, { recursive: true, force: true });
  });

  it("يرفض الحذف إن طابق المجلد الأرشيف أو هرب عبر رابط", () => {
    const work = mkdtempSync(path.join(tmpdir(), "ftctl-esc-"));
    const root = path.join(work, "ftctl");
    const dir = path.join(root, "archive");
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, ".ftctl-managed"), "1\n");
    writeFileSync(path.join(dir, ".env"), "INSTANCE_NAME=archive\nAPP_IMAGE=env-image:old\n");
    const reg = path.join(work, "reg.json");
    writeFileSync(reg, JSON.stringify(registryDoc("archive", dir)));
    const overlap = run(["destroy", "archive", "--purge", "--dry-run"], {
      FTCTL_REGISTRY: reg,
      FTCTL_ROOT: root,
      FTCTL_ARCHIVE_DIR: dir,
      FTCTL_EDGE_CADDYFILE: path.join(work, "Caddyfile"),
    });
    expect(overlap.status).toBe(3);
    expect(text(overlap)).toContain("الأرشيف");
    expect(existsSync(dir)).toBe(true);

    const outside = path.join(work, "outside");
    mkdirSync(outside, { recursive: true });
    writeFileSync(path.join(outside, "keep.txt"), "stay\n");
    const linkRoot = path.join(work, "linked");
    mkdirSync(linkRoot, { recursive: true });
    const link = path.join(linkRoot, "fttry");
    symlinkSync(outside, link);
    const reg2 = path.join(work, "reg2.json");
    writeFileSync(reg2, JSON.stringify(registryDoc("fttry", link)));
    const escaped = run(["destroy", "fttry", "--purge", "--dry-run"], {
      FTCTL_REGISTRY: reg2,
      FTCTL_ROOT: linkRoot,
      FTCTL_ARCHIVE_DIR: path.join(work, "safe-archive"),
      FTCTL_EDGE_CADDYFILE: path.join(work, "Caddyfile"),
    });
    expect(escaped.status).toBe(3);
    expect(text(escaped)).toContain("ليس تحت");
    expect(readFileSync(path.join(outside, "keep.txt"), "utf8")).toBe("stay\n");
    rmSync(work, { recursive: true, force: true });
  });

  it("لا يمرر INSTANCE_NAME من بيئة المشغّل إلى docker", () => {
    const work = mkdtempSync(path.join(tmpdir(), "ftctl-env-"));
    const root = path.join(work, "instances");
    const dir = path.join(root, "fttry");
    const bin = mkdtempSync(path.join(tmpdir(), "ftctl-bin-"));
    const log = path.join(bin, "docker.log");
    writeExe(bin, "docker", `#!/bin/sh\nenv >> ${shQuote(log)}\nprintf '%s\\n' "$*" >> ${shQuote(log)}\nexit 0\n`);
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, ".env"), "INSTANCE_NAME=fttry\nAPP_IMAGE=env-image:old\n");
    writeFileSync(path.join(dir, "compose.yaml"), "name: family-tree\n");
    const reg = path.join(work, "reg.json");
    writeFileSync(reg, JSON.stringify(registryDoc("fttry", dir)));
    const result = run(["destroy", "fttry"], {
      FTCTL_REGISTRY: reg,
      FTCTL_ROOT: root,
      FTCTL_EDGE_CADDYFILE: path.join(work, "Caddyfile"),
      INSTANCE_NAME: "family",
    }, bin, "fttry\n");
    expect(result.status).toBe(0);
    expect(readFileSync(log, "utf8")).not.toContain("INSTANCE_NAME=");
    expect(existsSync(dir)).toBe(true);
    rmSync(work, { recursive: true, force: true });
    rmSync(bin, { recursive: true, force: true });
  });

  it("يرفض الترقية قبل النسخ إذا غابت الصورة", () => {
    const work = mkdtempSync(path.join(tmpdir(), "ftctl-noimg-"));
    const root = path.join(work, "instances");
    const dir = path.join(root, "fttry");
    const bin = mkdtempSync(path.join(tmpdir(), "ftctl-bin-"));
    const log = path.join(bin, "docker.log");
    writeExe(bin, "docker", `#!/bin/sh\nprintf '%s\\n' "$*" >> ${shQuote(log)}\nexit 1\n`);
    mkdirSync(dir, { recursive: true });
    const envFile = path.join(dir, ".env");
    const envBody = "INSTANCE_NAME=fttry\nAPP_IMAGE=env-image:old\n";
    writeFileSync(envFile, envBody);
    const reg = path.join(work, "reg.json");
    const regBody = JSON.stringify(registryDoc("fttry", dir));
    writeFileSync(reg, regBody);
    const result = run(["upgrade", "fttry", "--image", "missing:1"], {
      FTCTL_REGISTRY: reg,
      FTCTL_ROOT: root,
      FTCTL_EDGE_CADDYFILE: path.join(work, "Caddyfile"),
    }, bin);
    expect(result.status).not.toBe(0);
    const dockerLog = readFileSync(log, "utf8");
    expect(dockerLog).toContain("image inspect missing:1");
    expect(dockerLog).not.toContain("backup.sh");
    expect(readFileSync(envFile, "utf8")).toBe(envBody);
    expect(JSON.parse(readFileSync(reg, "utf8")).instances[0].image).toBe("registry-image:old");
    rmSync(work, { recursive: true, force: true });
    rmSync(bin, { recursive: true, force: true });
  });

  it("يسجّل التبنّي ويرفض حذفه، ويرفض Caddy بلا حاوية ما لم يُطلب ذلك", () => {
    const work = mkdtempSync(path.join(tmpdir(), "ftctl-adopt-"));
    const dir = path.join(work, "family-copy");
    const bin = mkdtempSync(path.join(tmpdir(), "ftctl-bin-"));
    writeExe(bin, "docker", "#!/bin/sh\nexit 0\n");
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, "compose.yaml"), "name: family-tree\n");
    writeFileSync(path.join(dir, "compose.instance.yaml"), "name: fttry\n");
    writeFileSync(path.join(dir, ".env"), "INSTANCE_NAME=fttry\nAPP_IMAGE=img:1\nAPP_DOMAIN=fttry.test\nPOSTGRES_PASSWORD=supersecretshouldnotprint\n");
    const reg = path.join(work, "reg.json");
    const adopted = run(["adopt", "fttry", "--dir", dir, "--domain", "fttry.test"], {
      FTCTL_REGISTRY: reg,
      FTCTL_ROOT: path.join(work, "instances"),
    }, bin);
    expect(adopted.status).toBe(0);
    expect(text(adopted)).not.toContain("supersecretshouldnotprint");
    expect(JSON.parse(readFileSync(reg, "utf8")).instances[0].origin).toBe("adopted");
    const stamped = JSON.parse(readFileSync(reg, "utf8"));
    delete stamped.instances[0].origin;
    writeFileSync(reg, JSON.stringify(stamped));
    const restamp = run(["adopt", "fttry", "--dir", dir, "--domain", "fttry.test"], {
      FTCTL_REGISTRY: reg,
      FTCTL_ROOT: path.join(work, "instances"),
    }, bin);
    expect(restamp.status).toBe(0);
    expect(JSON.parse(readFileSync(reg, "utf8")).instances[0].origin).toBe("adopted");
    const purge = run(["destroy", "fttry", "--purge", "--dry-run"], {
      FTCTL_REGISTRY: reg,
      FTCTL_ROOT: path.join(work, "instances"),
      FTCTL_EDGE_CADDYFILE: path.join(work, "Caddyfile"),
    }, bin);
    expect(purge.status).toBe(3);
    expect(text(purge)).toContain("detach manually");
    expect(existsSync(dir)).toBe(true);

    const file = path.join(work, "Caddyfile");
    writeFileSync(file, "original\n");
    writeExe(bin, "docker", "#!/bin/sh\nexit 1\n");
    const refused = run(["__test", "caddy-add", "fttry", "fttry.test"], {
      FTCTL_TEST_HOOK: "1",
      FTCTL_REGISTRY: reg,
      FTCTL_EDGE_CADDYFILE: file,
    }, bin);
    expect(refused.status).toBe(5);
    expect(readFileSync(file, "utf8")).toBe("original\n");
    const forced = run(["--no-validate-caddy", "__test", "caddy-add", "fttry", "fttry.test"], {
      FTCTL_TEST_HOOK: "1",
      FTCTL_REGISTRY: reg,
      FTCTL_EDGE_CADDYFILE: file,
    }, bin);
    expect(forced.status).toBe(0);
    expect(readFileSync(file, "utf8")).toContain("(family_site)");
    expect(existsSync(path.join(work, "caddy.lock"))).toBe(true);
    const kept = "locked-original\n";
    writeFileSync(file, kept);
    const calls = path.join(bin, "cat-calls");
    writeExe(bin, "cat", `#!/bin/sh
n=0
if [ -f ${shQuote(calls)} ]; then n=$(/bin/cat ${shQuote(calls)}); fi
n=$((n + 1))
printf '%s\\n' "$n" > ${shQuote(calls)}
if [ "$n" -eq 1 ]; then
  /bin/cat "$@" | head -c 3
  exit 1
fi
exec /bin/cat "$@"
`);
    const unwritable = run(["--no-validate-caddy", "__test", "caddy-add", "fttry", "fttry.test"], {
      FTCTL_TEST_HOOK: "1",
      FTCTL_REGISTRY: reg,
      FTCTL_EDGE_CADDYFILE: file,
    }, bin);
    expect(unwritable.status).toBe(5);
    expect(readFileSync(file, "utf8")).toBe(kept);
    expect(readFileSync(calls, "utf8").trim()).toBe("2");
    const parsed = run(["__test", "integrity", "{\"status\":\"ok\",\"dataIntegrity\":{\"errors\":2}}"], {
      FTCTL_TEST_HOOK: "1",
      FTCTL_REGISTRY_TOOL: "node",
    }, bin);
    expect(parsed.status).toBe(0);
    expect(parsed.stdout).toContain("2");
    expect(parsed.stdout).toContain("ok");
    rmSync(work, { recursive: true, force: true });
    rmSync(bin, { recursive: true, force: true });
  });

  it("يرفض الحذف النهائي إن غابت حاوية الحافة قبل إيقاف الحجم", () => {
    const work = mkdtempSync(path.join(tmpdir(), "ftctl-edge-"));
    const root = path.join(work, "instances");
    const dir = path.join(root, "fttry");
    const bin = mkdtempSync(path.join(tmpdir(), "ftctl-bin-"));
    const log = path.join(bin, "docker.log");
    writeExe(bin, "docker", `#!/bin/sh\nprintf '%s\\n' "$*" >> ${shQuote(log)}\nexit 1\n`);
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, ".ftctl-managed"), "1\n");
    writeFileSync(path.join(dir, ".env"), "INSTANCE_NAME=fttry\nAPP_IMAGE=env-image:old\n");
    const reg = path.join(work, "reg.json");
    writeFileSync(reg, JSON.stringify(registryDoc("fttry", dir)));
    const result = run(["destroy", "fttry", "--purge"], {
      FTCTL_REGISTRY: reg,
      FTCTL_ROOT: root,
      FTCTL_ARCHIVE_DIR: path.join(work, "archive"),
      FTCTL_EDGE_CADDYFILE: path.join(work, "Caddyfile"),
    }, bin, "fttry\nfttry\n");
    expect(result.status).toBe(5);
    expect(text(result)).toContain("--no-validate-caddy");
    expect(existsSync(dir)).toBe(true);
    expect(readFileSync(log, "utf8")).not.toContain("down -v");
    rmSync(work, { recursive: true, force: true });
    rmSync(bin, { recursive: true, force: true });
  });

  it("يعيد تشغيل family-web إذا فشلت النسخة الأخيرة بعد إيقافها", () => {
    const work = mkdtempSync(path.join(tmpdir(), "ftctl-webrestart-"));
    const root = path.join(work, "instances");
    const dir = path.join(root, "fttry");
    const bin = mkdtempSync(path.join(tmpdir(), "ftctl-bin-"));
    const log = path.join(bin, "docker.log");
    writeExe(bin, "docker", `#!/bin/sh
printf '%s\\n' "$*" >> ${shQuote(log)}
case "$*" in
  *backup.sh*) exit 1 ;;
  *ps\\ -q\\ family-web*) printf '%s\\n' cid-web; exit 0 ;;
  *ps\\ -q\\ family-db*) printf '%s\\n' cid-db; exit 0 ;;
  *inspect*) printf '%s\\n' healthy; exit 0 ;;
esac
exit 0
`);
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, ".ftctl-managed"), "1\n");
    writeFileSync(path.join(dir, ".env"), "INSTANCE_NAME=fttry\nAPP_IMAGE=env-image:old\n");
    const reg = path.join(work, "reg.json");
    writeFileSync(reg, JSON.stringify(registryDoc("fttry", dir)));
    const result = run(["destroy", "fttry", "--purge"], {
      FTCTL_REGISTRY: reg,
      FTCTL_ROOT: root,
      FTCTL_ARCHIVE_DIR: path.join(work, "archive"),
      FTCTL_EDGE_CADDYFILE: path.join(work, "Caddyfile"),
    }, bin, "fttry\nfttry\n");
    expect(result.status).toBe(5);
    expect(text(result)).toContain("أُعيد تشغيل family-web");
    expect(existsSync(dir)).toBe(true);
    const dockerLog = readFileSync(log, "utf8");
    const stopAt = dockerLog.indexOf("stop family-web");
    const backupAt = dockerLog.indexOf("backup.sh");
    const startAt = dockerLog.indexOf("start family-web");
    expect(stopAt).toBeGreaterThanOrEqual(0);
    expect(backupAt).toBeGreaterThan(stopAt);
    expect(startAt).toBeGreaterThan(backupAt);
    expect(dockerLog).not.toContain("down -v");
    rmSync(work, { recursive: true, force: true });
    rmSync(bin, { recursive: true, force: true });
  });
});

describe("backup scripts", () => {
  it("ينجح النسخ الواضح ويرفض فشل pg_dump ومفاتيح age الفارغة", () => {
    const bin = mkdtempSync(path.join(tmpdir(), "ft-backup-bin-"));
    writeExe(bin, "pg_dump", `#!/bin/sh
prev=""
out=""
for a in "$@"; do
  if [ "$prev" = "-f" ]; then out="$a"; fi
  prev="$a"
done
mkdir -p "$(dirname "$out")"
printf 'dump\\n' > "$out"
exit 0
`);
    writeExe(bin, "psql", "#!/bin/sh\nprintf '1\\n'\nexit 0\n");
    const root = mkdtempSync(path.join(tmpdir(), "ft-backup-ok-"));
    const uploads = path.join(root, "uploads");
    mkdirSync(uploads, { recursive: true });
    const ok = spawnSync("bash", [path.join(repo, "scripts", "backup.sh")], {
      encoding: "utf8",
      timeout: 20000,
      env: {
        ...process.env,
        PATH: `${bin}${path.delimiter}${process.env.PATH ?? ""}`,
        BACKUP_ROOT: path.join(root, "backups"),
        UPLOADS_DIR: uploads,
        INSTANCE_NAME: "fttry",
        BACKUP_AGE_RECIPIENTS: "",
        BACKUP_AGE_RECIPIENTS_FILE: "",
      },
    });
    expect(ok.status).toBe(0);
    expect(`${ok.stdout ?? ""}${ok.stderr ?? ""}`).toContain("[backup] done:");
    const names = readdirSync(path.join(root, "backups"));
    expect(names.some((name) => name.endsWith(".tar.gz"))).toBe(true);
    expect(names.some((name) => name.includes(".tmp"))).toBe(false);

    writeExe(bin, "pg_dump", "#!/bin/sh\nexit 1\n");
    const badRoot = path.join(root, "bad");
    const bad = spawnSync("bash", [path.join(repo, "scripts", "backup.sh")], {
      encoding: "utf8",
      timeout: 20000,
      env: {
        ...process.env,
        PATH: `${bin}${path.delimiter}${process.env.PATH ?? ""}`,
        BACKUP_ROOT: badRoot,
        UPLOADS_DIR: uploads,
        BACKUP_AGE_RECIPIENTS: "",
        BACKUP_AGE_RECIPIENTS_FILE: "",
      },
    });
    expect(bad.status).not.toBe(0);
    const leftover = existsSync(badRoot) ? readdirSync(badRoot) : [];
    expect(leftover.some((name) => name.endsWith(".tar.gz") || name.includes(".tmp"))).toBe(false);

    const emptyRoot = path.join(root, "empty-keys");
    const empty = spawnSync("bash", [path.join(repo, "scripts", "backup.sh")], {
      encoding: "utf8",
      timeout: 20000,
      env: {
        ...process.env,
        PATH: `${bin}${path.delimiter}${process.env.PATH ?? ""}`,
        BACKUP_ROOT: emptyRoot,
        BACKUP_AGE_RECIPIENTS: " , ",
        BACKUP_AGE_RECIPIENTS_FILE: "",
      },
    });
    expect(empty.status).toBe(1);
    expect(`${empty.stdout ?? ""}${empty.stderr ?? ""}`).toContain("age");
    expect(existsSync(emptyRoot)).toBe(false);

    const comments = path.join(root, "recipients.txt");
    writeFileSync(comments, "# only a comment\n\n");
    const commented = spawnSync("bash", [path.join(repo, "scripts", "backup.sh")], {
      encoding: "utf8",
      timeout: 20000,
      env: {
        ...process.env,
        PATH: `${bin}${path.delimiter}${process.env.PATH ?? ""}`,
        BACKUP_ROOT: path.join(root, "comment-keys"),
        BACKUP_AGE_RECIPIENTS: "",
        BACKUP_AGE_RECIPIENTS_FILE: comments,
      },
    });
    expect(commented.status).toBe(1);
    expect(existsSync(path.join(root, "comment-keys"))).toBe(false);
    rmSync(bin, { recursive: true, force: true });
    rmSync(root, { recursive: true, force: true });
  });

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

  it("يبقي صورة النسخ الافتراضية postgres ويستثني مجلدات الإدارة من صورة البناء", () => {
    const compose = readFileSync(path.join(repo, "compose.yaml"), "utf8");
    const backup = compose.slice(compose.indexOf("\n  family-backup:"));
    expect(backup).toContain("image: ${BACKUP_IMAGE:-postgres:17-bookworm}");
    expect(backup).not.toContain("\n    build:");
    const ignore = readFileSync(path.join(repo, ".dockerignore"), "utf8");
    expect(ignore).toContain("instances/");
    expect(ignore).toContain("**/.admin-initial-password");
    expect(ignore).toContain("\nstorage/\n");
    expect(ignore).toContain(".next/standalone/storage/");
    expect(ignore).not.toContain("**/storage/");
    expect(ignore).toContain("!.env.example");
    const lib = readFileSync(path.join(repo, "scripts", "lib-compose.sh"), "utf8");
    expect(lib).toContain("ensure_age_backup_image");
    expect(lib).toContain("family-tree-backup:17");
    expect(lib).toContain("Dockerfile.backup");
    expect(readFileSync(path.join(repo, "scripts", "install.sh"), "utf8")).toContain("ensure_age_backup_image");
    expect(readFileSync(path.join(repo, "scripts", "update.sh"), "utf8")).toContain("ensure_age_backup_image");
    const restore = readFileSync(path.join(repo, "scripts", "restore.sh"), "utf8");
    expect(restore).toContain('ident="$(realpath "${ident}")"');
    expect(restore).toContain('-v "${ident}:/run/age/key:ro"');
    const getenvAt = restore.indexOf('image="$(getenv BACKUP_IMAGE)"');
    const fallbackAt = restore.indexOf('image="${BACKUP_IMAGE:-family-tree-backup:17}"');
    expect(getenvAt).toBeGreaterThan(-1);
    expect(fallbackAt).toBeGreaterThan(getenvAt);
    const runtimeIgnore = readFileSync(path.join(repo, "Dockerfile.runtime.dockerignore"), "utf8");
    expect(runtimeIgnore).toContain("instances/");
    expect(runtimeIgnore).toContain("\n.admin-initial-password\n");
    expect(runtimeIgnore).not.toContain("**/.admin-initial-password");
    expect(runtimeIgnore).toContain("\nstorage/\n");
    expect(runtimeIgnore).toContain(".next/standalone/storage/");
    expect(runtimeIgnore).not.toContain("**/storage/");
    const ops = readFileSync(path.join(repo, "docs", "OPERATIONS.md"), "utf8");
    expect(ops).toContain("/opt/ftctl/instances");
    expect(ops).toContain("pull-offsite-backups.sh");
    expect(ops).toContain("./secrets/age-recipients.txt:/run/age-recipients.txt:ro");
    expect(ops).toContain("BACKUP_AGE_RECIPIENTS_FILE=/run/age-recipients.txt");
  });

  it("يبقي أرشيف age وبصمته فقط ويمسح مجلدات التجهيز القديمة", () => {
    const bin = mkdtempSync(path.join(tmpdir(), "ft-age-bin-"));
    writeExe(bin, "pg_dump", `#!/bin/sh
prev=""
out=""
for a in "$@"; do
  if [ "$prev" = "-f" ]; then out="$a"; fi
  prev="$a"
done
mkdir -p "$(dirname "$out")"
printf 'dump\\n' > "$out"
exit 0
`);
    writeExe(bin, "psql", "#!/bin/sh\nprintf '1\\n'\nexit 0\n");
    writeExe(bin, "age", `#!/bin/sh
out=""
prev=""
for a in "$@"; do
  if [ "$prev" = "-o" ]; then out="$a"; fi
  prev="$a"
done
if [ -n "$out" ]; then cat > "$out"; else cat >/dev/null; fi
exit 0
`);
    const root = mkdtempSync(path.join(tmpdir(), "ft-age-ok-"));
    const stage = path.join(root, "stage");
    const backups = path.join(root, "backups");
    const uploads = path.join(root, "uploads");
    mkdirSync(stage, { recursive: true });
    mkdirSync(uploads, { recursive: true });
    const stale = path.join(stage, "ftbackup.stale");
    const fresh = path.join(stage, "ftbackup.fresh");
    mkdirSync(stale, { recursive: true });
    mkdirSync(fresh, { recursive: true });
    writeFileSync(path.join(stale, "left.txt"), "old\n");
    writeFileSync(path.join(fresh, "keep.txt"), "new\n");
    const old = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000);
    utimesSync(stale, old, old);
    const ok = spawnSync("bash", [path.join(repo, "scripts", "backup.sh")], {
      encoding: "utf8",
      timeout: 20000,
      env: {
        ...process.env,
        PATH: `${bin}${path.delimiter}${process.env.PATH ?? ""}`,
        BACKUP_ROOT: backups,
        BACKUP_STAGE_ROOT: stage,
        UPLOADS_DIR: uploads,
        INSTANCE_NAME: "fttry",
        BACKUP_AGE_RECIPIENTS: "age1qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq",
        BACKUP_AGE_RECIPIENTS_FILE: "",
      },
    });
    expect(ok.status, `${ok.stdout ?? ""}\n${ok.stderr ?? ""}`).toBe(0);
    const names = readdirSync(backups);
    expect(names.some((name) => name.endsWith(".tar.gz.age"))).toBe(true);
    expect(names.some((name) => name.endsWith(".sha256"))).toBe(true);
    expect(names.every((name) => name.endsWith(".tar.gz.age") || name.endsWith(".sha256"))).toBe(true);
    expect(names.some((name) => name.includes(".tmp"))).toBe(false);
    expect(existsSync(stale)).toBe(false);
    expect(existsSync(fresh)).toBe(true);
    expect(readdirSync(stage).some((name) => name.startsWith("ftbackup.") && name !== "ftbackup.fresh")).toBe(false);

    writeExe(bin, "age", "#!/bin/sh\ncat >/dev/null\nexit 1\n");
    const failRoot = path.join(root, "fail");
    const failStage = path.join(root, "fail-stage");
    mkdirSync(failStage, { recursive: true });
    const failed = spawnSync("bash", [path.join(repo, "scripts", "backup.sh")], {
      encoding: "utf8",
      timeout: 20000,
      env: {
        ...process.env,
        PATH: `${bin}${path.delimiter}${process.env.PATH ?? ""}`,
        BACKUP_ROOT: failRoot,
        BACKUP_STAGE_ROOT: failStage,
        UPLOADS_DIR: uploads,
        INSTANCE_NAME: "fttry",
        BACKUP_AGE_RECIPIENTS: "age1qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq",
        BACKUP_AGE_RECIPIENTS_FILE: "",
      },
    });
    expect(failed.status).not.toBe(0);
    const leftover = existsSync(failRoot) ? readdirSync(failRoot) : [];
    expect(leftover.some((name) => name.endsWith(".age") || name.endsWith(".tar.gz") || name.includes(".tmp"))).toBe(false);
    expect(readdirSync(failStage).some((name) => name.startsWith("ftbackup."))).toBe(false);
    rmSync(bin, { recursive: true, force: true });
    rmSync(root, { recursive: true, force: true });
  });
});
