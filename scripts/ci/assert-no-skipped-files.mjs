// يفشل المهمة إذا تخطى Vitest ملف تكامل (الحارس أو describe.skipIf).
import { readFileSync } from "node:fs";

const path = process.argv[2];
if (!path) {
  console.error("usage: node scripts/ci/assert-no-skipped-files.mjs <vitest-json>");
  process.exit(2);
}

const report = JSON.parse(readFileSync(path, "utf8"));
const suites = Array.isArray(report.testResults) ? report.testResults : [];
const skipped = [];

for (const suite of suites) {
  const tests = Array.isArray(suite.assertionResults) ? suite.assertionResults : [];
  const suiteSkipped = suite.status === "skipped" || suite.status === "pending";
  const testSkipped = tests.some((test) =>
    test.status === "skipped" || test.status === "pending" || test.status === "todo",
  );
  if (suiteSkipped || tests.length === 0 || testSkipped) skipped.push(suite.name || "(unknown)");
}

const pending = Number(report.numPendingTests || 0) + Number(report.numTodoTests || 0);
if (suites.length === 0 || skipped.length > 0 || pending > 0) {
  console.error(`integration skipped files: ${skipped.length ? skipped.join(", ") : "(no suites)"}`);
  console.error(`pending+todo tests: ${pending}`);
  process.exit(1);
}

console.log(`integration files ${suites.length}, skipped 0, passed ${report.numPassedTests ?? "?"}`);
