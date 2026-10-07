/**
 * مشغّل الحزمة المحلية لويندوز. يبقي PostgreSQL وNext.js محليين على الجهاز
 * ولا يتصل بالإنترنت أو بالخادم. هذا الملف يُشغّل من داخل الحزمة فقط.
 */
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, openSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const appRoot = dirname(dirname(fileURLToPath(import.meta.url)));
const runtimeRoot = join(appRoot, "runtime");
const nodeExe = join(runtimeRoot, "node", "node.exe");
const pgBin = join(runtimeRoot, "postgres", "bin");
const dataRoot = join(appRoot, "data");
const postgresData = join(dataRoot, "postgres");
const logsRoot = join(dataRoot, "logs");
const statePath = join(dataRoot, "offline-state.json");
const configPath = join(dataRoot, "offline-config.json");
const credentialsPath = join(dataRoot, "بيانات-المدير-الأولية.txt");
const databaseName = "familytree";
const databaseUser = "familytree";
const databasePort = "5433";

function fail(message) {
  console.error(`[offline] ${message}`);
  process.exit(1);
}

function command(file, args, options = {}) {
  const result = spawnSync(file, args, {
    cwd: appRoot,
    env: process.env,
    encoding: "utf8",
    ...options,
  });
  if (result.error || result.status !== 0) {
    fail(`${file} ${args.join(" ")} فشل. راجع ${join(logsRoot, "offline.log")}`);
  }
}

function loadConfig() {
  if (existsSync(configPath)) return JSON.parse(readFileSync(configPath, "utf8"));
  const config = { sessionSecret: randomBytes(48).toString("base64url") };
  writeFileSync(configPath, JSON.stringify(config, null, 2), { encoding: "utf8", mode: 0o600 });
  return config;
}

function hasLiveProcess(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  return spawnSync("tasklist", ["/FI", `PID eq ${pid}`], { encoding: "utf8" }).stdout.includes(String(pid));
}

function waitForPostgres() {
  const pgIsReady = join(pgBin, "pg_isready.exe");
  for (let attempt = 0; attempt < 30; attempt += 1) {
    const check = spawnSync(pgIsReady, ["-h", "127.0.0.1", "-p", databasePort, "-U", databaseUser, "-d", "postgres"]);
    if (check.status === 0) return;
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 500);
  }
  fail("لم تبدأ قاعدة البيانات المحلية خلال 15 ثانية.");
}

mkdirSync(dataRoot, { recursive: true });
mkdirSync(logsRoot, { recursive: true });
mkdirSync(join(appRoot, "storage", "uploads"), { recursive: true });
mkdirSync(join(appRoot, "storage", "backups"), { recursive: true });

for (const required of [nodeExe, join(pgBin, "initdb.exe"), join(pgBin, "pg_ctl.exe"), join(pgBin, "createdb.exe")]) {
  if (!existsSync(required)) fail(`ملف التشغيل المطلوب غير موجود: ${required}`);
}

if (existsSync(statePath)) {
  try {
    const state = JSON.parse(readFileSync(statePath, "utf8"));
    if (hasLiveProcess(state.runnerPid)) {
      console.log("[offline] التطبيق المحلي يعمل بالفعل: http://localhost:8090");
      process.exit(0);
    }
  } catch {
    // تجاهل ملف الحالة التالف وأعد التشغيل النظيفة.
  }
  rmSync(statePath, { force: true });
}

const pgLog = join(logsRoot, "postgres.log");
if (!existsSync(join(postgresData, "PG_VERSION"))) {
  console.log("[offline] تهيئة قاعدة بيانات فارغة مستقلة...");
  command(join(pgBin, "initdb.exe"), ["-D", postgresData, "-U", databaseUser, "-A", "trust", "-E", "UTF8"]);
}

// pg_ctl في Windows قد يبقى منتظرًا رغم أن PostgreSQL صار جاهزًا؛ ابدأه
// بصورة غير حاجبة ثم تحقّق فعليًا عبر pg_isready أدناه.
const pgStart = spawn(
  join(pgBin, "pg_ctl.exe"),
  ["-D", postgresData, "-l", pgLog, "-o", `-h 127.0.0.1 -p ${databasePort}`, "start"],
  { windowsHide: true, stdio: "ignore" },
);
pgStart.unref();
waitForPostgres();

const databaseUrl = `postgresql://${databaseUser}@127.0.0.1:${databasePort}/${databaseName}?schema=public`;
const env = {
  ...process.env,
  PATH: `${pgBin};${process.env.PATH ?? ""}`,
  NODE_ENV: "production",
  NEXT_TELEMETRY_DISABLED: "1",
  // الربط على 127.0.0.1 فقط: لا يُكشف التطبيق لبقية الشبكة (كان "::" يستمع على كل الواجهات).
  // المتصفحات تعود إلى IPv4 تلقائيًا إن حلّ localhost إلى ::1.
  HOSTNAME: "127.0.0.1",
  PORT: "8090",
  STORAGE_DIR: join(appRoot, "storage"),
  DATABASE_URL: databaseUrl,
  APP_VERSION: "1.4.0-local",
  APP_MODE: "offline",
  NEXT_PUBLIC_APP_MODE: "offline",
  APP_BUILD_COMMIT: "local-package",
  APP_BUILD_DATE: new Date().toISOString(),
  APP_TITLE: "شجرة العائلة",
  APP_TIMEZONE: "Asia/Gaza",
  SESSION_SECRET: loadConfig().sessionSecret,
  ADMIN_USERNAME: "admin",
  ADMIN_INITIAL_PASSWORD: randomBytes(18).toString("base64url"),
  OFFLINE_INITIAL_CREDENTIALS_FILE: credentialsPath,
};

const dbCheck = spawnSync(join(pgBin, "psql.exe"), ["-h", "127.0.0.1", "-p", databasePort, "-U", databaseUser, "-d", "postgres", "-At", "-c", `SELECT 1 FROM pg_database WHERE datname = '${databaseName}'`], { env, encoding: "utf8" });
if (dbCheck.status !== 0) fail("تعذر فحص قاعدة البيانات المحلية.");
if (dbCheck.stdout.trim() !== "1") command(join(pgBin, "createdb.exe"), ["-h", "127.0.0.1", "-p", databasePort, "-U", databaseUser, databaseName], { env });

console.log("[offline] تطبيق migrations وتهيئة الحساب الأولي عند الحاجة...");
command(nodeExe, [join(appRoot, "node_modules", "prisma", "build", "index.js"), "migrate", "deploy"], { env });
command(nodeExe, ["--import", "tsx", join(appRoot, "prisma", "seed.ts")], { env });

const appLog = openSync(join(logsRoot, "app.log"), "a");
const runnerLog = openSync(join(logsRoot, "offline.log"), "a");
writeFileSync(statePath, JSON.stringify({ runnerPid: process.pid, startedAt: new Date().toISOString(), databasePort }, null, 2));
const standaloneServer = join(appRoot, ".next", "standalone", "server.js");
const appArgs = existsSync(standaloneServer)
  ? [standaloneServer]
  : [
      join(appRoot, "node_modules", "next", "dist", "bin", "next"),
      "start",
      "--hostname",
      "127.0.0.1",
      "--port",
      "8090",
    ];

const app = spawn(nodeExe, appArgs, {
  cwd: appRoot,
  env,
  stdio: ["ignore", appLog, appLog],
});

const shutdown = () => {
  if (!app.killed) app.kill();
  spawnSync(join(pgBin, "pg_ctl.exe"), ["-D", postgresData, "stop", "-m", "fast"], { env, stdio: "ignore" });
  rmSync(statePath, { force: true });
  process.exit(0);
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
app.on("exit", (code) => {
  writeFileSync(runnerLog, `[${new Date().toISOString()}] Next.js exited: ${code}\n`, { flag: "a" });
  shutdown();
});
console.log("[offline] شجرة العائلة جاهزة محليًا على http://localhost:8090");
process.stdin.resume();
