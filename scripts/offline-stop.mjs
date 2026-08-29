import { existsSync, readFileSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const appRoot = dirname(dirname(fileURLToPath(import.meta.url)));
const dataRoot = join(appRoot, "data");
const statePath = join(dataRoot, "offline-state.json");
const pgCtl = join(appRoot, "runtime", "postgres", "bin", "pg_ctl.exe");
const pgData = join(dataRoot, "postgres");
let runnerPid;
try { runnerPid = JSON.parse(readFileSync(statePath, "utf8")).runnerPid; } catch { /* لا توجد جلسة محفوظة */ }
if (existsSync(pgCtl) && existsSync(pgData)) spawnSync(pgCtl, ["-D", pgData, "stop", "-m", "fast"], { stdio: "ignore" });
if (Number.isInteger(runnerPid) && runnerPid > 0) spawnSync("taskkill", ["/PID", String(runnerPid), "/T", "/F"], { stdio: "ignore" });
rmSync(statePath, { force: true });
console.log("تم إيقاف النسخة المحلية.");
