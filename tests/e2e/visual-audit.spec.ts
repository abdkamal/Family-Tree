import { test, devices, type Browser, type BrowserContext, type Page } from "@playwright/test";
import ExcelJS from "exceljs";
import fs from "fs";
import path from "path";
import { closeOverlays } from "./helpers";

const OUT = path.join(process.cwd(), "visual-audit");
const SHOTS = path.join(OUT, "screenshots");
const BASE = process.env.E2E_BASE_URL || "http://127.0.0.1:3100";
const ADMIN_STATE = path.join(process.cwd(), "tests/e2e/.auth/admin.json");
const VIEWER_STATE = path.join(process.cwd(), "tests/e2e/.auth/viewer.json");
const PIXEL = devices["Pixel 7"];

interface Finding {
  kind: string;
  detail: string;
}

interface Shot {
  file: string;
  viewport: string;
  theme: string;
  slug: string;
  findings: Finding[];
}

interface Bag {
  http: string[];
  console: string[];
  pageerror: string[];
  steps: string[];
}

interface Seed {
  count: number;
  rootId: string;
  branchId: string;
  leafId: string;
  form: { nationalId: string; birthDate: string; motherName: string };
}

interface Pass {
  id: string;
  theme: "light" | "dark";
  viewport: { width: number; height: number };
  phone: boolean;
  userAgent: string;
  scale: number;
}

const report: { generatedAt: string; shots: Shot[] } = {
  generatedAt: new Date().toISOString(),
  shots: [],
};

let shotNo = 0;

function attach(page: Page): Bag {
  const bag: Bag = { http: [], console: [], pageerror: [], steps: [] };
  page.on("response", (res) => {
    if (res.status() < 400) return;
    const url = res.url();
    if (/favicon|chrome-extension/.test(url)) return;
    bag.http.push(`${res.status()} ${url}`.slice(0, 240));
  });
  page.on("console", (msg) => {
    if (msg.type() !== "error") return;
    const text = msg.text();
    if (/favicon|ResizeObserver/i.test(text)) return;
    bag.console.push(text.slice(0, 240));
  });
  page.on("pageerror", (err) => bag.pageerror.push(String(err).slice(0, 240)));
  return bag;
}

function drain(bag: Bag): Finding[] {
  const out: Finding[] = [];
  for (const item of bag.http.splice(0)) out.push({ kind: "http", detail: item });
  for (const item of bag.console.splice(0)) out.push({ kind: "console", detail: item });
  for (const item of bag.pageerror.splice(0)) out.push({ kind: "pageerror", detail: item });
  for (const item of bag.steps.splice(0)) out.push({ kind: "step", detail: item });
  return out;
}

async function step(bag: Bag, label: string, fn: () => Promise<void>) {
  try {
    await fn();
  } catch (error) {
    bag.steps.push(`${label}: ${(error as Error).message}`.slice(0, 300));
  }
}

async function domFindings(page: Page, phone: boolean): Promise<Finding[]> {
  return page.evaluate((isPhone) => {
    const findings: { kind: string; detail: string }[] = [];
    const doc = document.documentElement;
    if (doc.scrollWidth > window.innerWidth + 1) {
      findings.push({
        kind: "overflow-x",
        detail: `عرض الصفحة ${doc.scrollWidth}px أكبر من النافذة ${window.innerWidth}px`,
      });
    }

    function visible(el: Element): boolean {
      const box = el.getBoundingClientRect();
      if (box.width < 1 || box.height < 1) return false;
      const style = getComputedStyle(el);
      return style.visibility !== "hidden" && style.display !== "none";
    }

    // أزرار «طي» و«إضافة» على العقد مظهرها صغير وامتداد ::before الشفاف هو هدف اللمس.
    function hitBox(el: Element): { width: number; height: number } {
      const box = el.getBoundingClientRect();
      let top = box.top;
      let right = box.right;
      let bottom = box.bottom;
      let left = box.left;
      const before = getComputedStyle(el, "::before");
      if (before.content !== "none" && before.content !== "normal" && before.position === "absolute") {
        const edge = (value: string) => (value === "auto" ? null : parseFloat(value));
        const t = edge(before.top);
        const r = edge(before.right);
        const b = edge(before.bottom);
        const l = edge(before.left);
        if (t !== null && !Number.isNaN(t)) top = Math.min(top, box.top + t);
        if (l !== null && !Number.isNaN(l)) left = Math.min(left, box.left + l);
        if (r !== null && !Number.isNaN(r)) right = Math.max(right, box.right - r);
        if (b !== null && !Number.isNaN(b)) bottom = Math.max(bottom, box.bottom - b);
      }
      return { width: right - left, height: bottom - top };
    }

    function nameOf(el: Element): string {
      const labelled = el.getAttribute("aria-labelledby");
      if (labelled) {
        const text = labelled
          .split(/\s+/)
          .map((id) => document.getElementById(id)?.textContent ?? "")
          .join(" ")
          .trim();
        if (text) return text;
      }
      return (el.getAttribute("aria-label") || el.getAttribute("title") || el.textContent || "").replace(/\s+/g, " ").trim();
    }

    if (isPhone) {
      const controls = [...document.querySelectorAll("button, a, input, select, textarea, [role='button']")];
      const small: string[] = [];
      for (const el of controls) {
        if (!visible(el)) continue;
        if (el.tagName === "A" && el.closest("p")) continue;
        const box = hitBox(el);
        const w = Math.round(box.width);
        const h = Math.round(box.height);
        // أزرار العقد «طي»/«إضافة» هدفها الممتد يُقاس 44×40 ويُعد كافيًا.
        const aria = el.getAttribute("aria-label") || "";
        const nodeOk = !!el.closest(".react-flow") && w >= 44 && h >= 40 && /^(طي|توسيع|إضافة)$/.test(aria);
        if ((box.width < 40 || box.height < 40) && !nodeOk) {
          small.push(`${el.tagName} ${w}×${h} «${nameOf(el).slice(0, 40)}»`);
        }
      }
      if (small.length) {
        findings.push({
          kind: "touch-target",
          detail: `${small.length} عنصر أصغر من 40×40. ${small.slice(0, 12).join(" | ")}`,
        });
      }
      const tinyType: string[] = [];
      for (const el of document.querySelectorAll("input, select, textarea")) {
        if (!visible(el)) continue;
        if (el instanceof HTMLInputElement) {
          const type = (el.type || "text").toLowerCase();
          if (["checkbox", "radio", "color", "file", "hidden", "button", "submit", "reset", "image"].includes(type)) continue;
        }
        const box = el.getBoundingClientRect();
        if (box.width <= 2 && box.height <= 2) continue;
        const size = parseFloat(getComputedStyle(el).fontSize);
        if (size < 16) tinyType.push(`${el.tagName}#${(el as HTMLElement).id || el.getAttribute("aria-label") || ""} ${size}px`);
      }
      if (tinyType.length) {
        findings.push({ kind: "font-size", detail: tinyType.slice(0, 12).join(" | ") });
      }
    }

    function iconOnlyButton(el: Element): boolean {
      if (el.tagName !== "BUTTON") return false;
      const named = !!(el.getAttribute("aria-label") || el.querySelector(".sr-only"));
      if (!named) return false;
      let text = "";
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      let node: Node | null;
      while ((node = walker.nextNode())) {
        const parent = node.parentElement;
        if (parent?.closest(".sr-only")) continue;
        text += node.textContent || "";
      }
      // أيقونة أو رمز واحد (+/−) مع اسم مخفي: القص الظاهر من ::before ليس قص نص.
      return text.replace(/\s+/g, "").length <= 1;
    }

    const clipped: string[] = [];
    for (const el of document.querySelectorAll("button, h1, h2, h3")) {
      if (!visible(el)) continue;
      if (iconOnlyButton(el)) continue;
      if (el.scrollWidth > el.clientWidth + 1) {
        clipped.push(`${el.tagName} «${nameOf(el).slice(0, 40)}»`);
      }
    }
    if (clipped.length) findings.push({ kind: "text-clip", detail: clipped.slice(0, 12).join(" | ") });

    const missingAlt: string[] = [];
    for (const img of document.querySelectorAll("img")) {
      if (!img.hasAttribute("alt")) missingAlt.push(img.getAttribute("src")?.slice(0, 80) || "img");
    }
    if (missingAlt.length) findings.push({ kind: "img-alt", detail: missingAlt.slice(0, 8).join(" | ") });

    const unnamed: string[] = [];
    for (const el of document.querySelectorAll("button, [role='button']")) {
      if (!visible(el) || el.getAttribute("aria-hidden") === "true") continue;
      if (!nameOf(el)) unnamed.push(el.tagName);
    }
    if (unnamed.length) findings.push({ kind: "button-name", detail: `${unnamed.length} زر بلا اسم` });

    for (const dialog of document.querySelectorAll("[role='dialog']")) {
      const box = dialog.getBoundingClientRect();
      if (box.height <= window.innerHeight + 8) continue;
      const scrollers = [dialog, ...dialog.querySelectorAll("*")].filter((el) => {
        const style = getComputedStyle(el);
        return /auto|scroll/.test(style.overflowY) && el.scrollHeight > el.clientHeight + 4;
      });
      if (!scrollers.length) {
        findings.push({
          kind: "dialog-scroll",
          detail: `حوار أطول من النافذة (${Math.round(box.height)}px) بلا تمرير داخلي`,
        });
      }
    }

    function channel(value: number): number {
      const x = value / 255;
      return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
    }
    function parse(color: string): { r: number; g: number; b: number; a: number } | null {
      const match = color.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/);
      if (!match) return null;
      return { r: Number(match[1]), g: Number(match[2]), b: Number(match[3]), a: match[4] === undefined ? 1 : Number(match[4]) };
    }
    function over(fg: { r: number; g: number; b: number; a: number }, bg: { r: number; g: number; b: number; a: number }) {
      return {
        r: fg.r * fg.a + bg.r * (1 - fg.a),
        g: fg.g * fg.a + bg.g * (1 - fg.a),
        b: fg.b * fg.a + bg.b * (1 - fg.a),
      };
    }
    function backdrop(el: Element): { r: number; g: number; b: number } {
      const layers: { r: number; g: number; b: number; a: number }[] = [];
      let node: Element | null = el;
      while (node) {
        const parsed = parse(getComputedStyle(node).backgroundColor);
        if (parsed && parsed.a > 0.01) layers.push(parsed);
        node = node.parentElement;
      }
      let acc = { r: 255, g: 255, b: 255 };
      for (let i = layers.length - 1; i >= 0; i--) acc = over(layers[i]!, acc);
      return acc;
    }
    const contrast: string[] = [];
    for (const el of document.querySelectorAll("h1, h2, p, button, label")) {
      if (contrast.length >= 8 || !visible(el)) continue;
      const style = getComputedStyle(el);
      const size = parseFloat(style.fontSize);
      const fg = parse(style.color);
      if (!fg || size >= 24) continue;
      const bg = backdrop(el);
      const fgLum = 0.2126 * channel(fg.r) + 0.7152 * channel(fg.g) + 0.0722 * channel(fg.b);
      const bgLum = 0.2126 * channel(bg.r) + 0.7152 * channel(bg.g) + 0.0722 * channel(bg.b);
      const ratio = (Math.max(fgLum, bgLum) + 0.05) / (Math.min(fgLum, bgLum) + 0.05);
      if (ratio < 4.5) contrast.push(`${el.tagName} «${nameOf(el).slice(0, 24)}» ${ratio.toFixed(2)}`);
    }
    if (contrast.length) findings.push({ kind: "contrast", detail: contrast.join(" | ") });
    return findings;
  }, phone);
}

function writeReport() {
  fs.mkdirSync(OUT, { recursive: true });
  const counts: Record<string, number> = {};
  let total = 0;
  for (const shot of report.shots) {
    for (const finding of shot.findings) {
      counts[finding.kind] = (counts[finding.kind] ?? 0) + 1;
      total += 1;
    }
  }
  fs.writeFileSync(path.join(OUT, "audit-report.json"), JSON.stringify({ ...report, summary: { shots: report.shots.length, findings: total, byKind: counts } }, null, 2));
  const lines = [
    "# التدقيق البصري",
    "",
    `- اللقطات: ${report.shots.length}`,
    `- الملاحظات: ${total}`,
    `- حسب النوع: ${Object.entries(counts).map(([kind, n]) => `${kind}=${n}`).join("، ") || "لا شيء"}`,
    "",
  ];
  for (const shot of report.shots) {
    lines.push(`## ${shot.file}`);
    if (!shot.findings.length) lines.push("- لا ملاحظات");
    for (const finding of shot.findings) lines.push(`- **${finding.kind}:** ${finding.detail}`);
    lines.push("");
  }
  fs.writeFileSync(path.join(OUT, "audit-report.md"), lines.join("\n"));
}

async function capture(page: Page, bag: Bag, pass: Pass, slug: string) {
  shotNo += 1;
  const file = `${pass.id}-${pass.theme}-${String(shotNo).padStart(2, "0")}-${slug}.png`;
  // القياس أثناء transition يقرأ لونًا بين الحالتين (ألسنة الإعدادات 1.0–4.4 لنفس اللسان).
  await page.evaluate(() => {
    if (document.getElementById("audit-no-motion")) return;
    const style = document.createElement("style");
    style.id = "audit-no-motion";
    style.textContent = "*{transition:none!important;animation:none!important}";
    document.head.appendChild(style);
  }).catch(() => undefined);
  await page.evaluate(() => document.fonts?.ready).catch(() => undefined);
  const findings = [...drain(bag), ...(await domFindings(page, pass.phone).catch((error) => [{ kind: "step", detail: `فحص الصفحة: ${(error as Error).message}` }]))];
  await page.screenshot({ path: path.join(SHOTS, file), fullPage: true }).catch((error) => {
    findings.push({ kind: "step", detail: `لقطة: ${(error as Error).message}` });
  });
  report.shots.push({ file, viewport: pass.id, theme: pass.theme, slug, findings });
  writeReport();
}

async function contextFor(browser: Browser, pass: Pass, storageState?: string): Promise<BrowserContext> {
  const context = await browser.newContext({
    baseURL: BASE,
    locale: "ar",
    colorScheme: pass.theme,
    viewport: pass.viewport,
    isMobile: pass.phone,
    hasTouch: pass.phone,
    userAgent: pass.userAgent,
    deviceScaleFactor: pass.scale,
    storageState,
  });
  await context.addInitScript((theme) => {
    try {
      localStorage.setItem("ft-theme", theme);
    } catch {
      /* الجلسة خاصة */
    }
  }, pass.theme);
  return context;
}

async function fitTree(page: Page) {
  const direct = page.getByRole("button", { name: "ملاءمة العرض" });
  if (await direct.isVisible().catch(() => false)) {
    await direct.click();
    return;
  }
  await page.getByRole("button", { name: "المزيد من الأدوات" }).click();
  await page.getByRole("dialog", { name: "المزيد من الأدوات" }).getByRole("button", { name: "ملاءمة العرض" }).click();
}

async function chooseView(page: Page, mode: "full" | "simple") {
  let select = page.getByRole("combobox", { name: "طريقة العرض" });
  if (!(await select.isVisible().catch(() => false))) {
    await page.getByRole("button", { name: "المزيد من الأدوات" }).click();
    select = page.getByRole("dialog", { name: "المزيد من الأدوات" }).getByRole("combobox", { name: "طريقة العرض" });
  }
  await select.selectOption(mode);
  await page.keyboard.press("Escape").catch(() => undefined);
}

async function tool(page: Page, name: string) {
  const direct = page.getByRole("button", { name, exact: true });
  if (await direct.isVisible().catch(() => false)) {
    await direct.click();
    return;
  }
  await page.getByRole("button", { name: "المزيد من الأدوات" }).click();
  await page.getByRole("dialog", { name: "المزيد من الأدوات" }).getByRole("button", { name, exact: true }).click();
}

async function seedFamily(page: Page): Promise<Seed> {
  // fetch النسبي يفشل على about:blank، وكعكات الجلسة لا تُرسل قبل أول انتقال.
  await page.goto("/");
  return page.evaluate(async () => {
    async function api(path: string, method: string, body?: unknown) {
      const init: RequestInit = { method, credentials: "same-origin" };
      if (typeof FormData !== "undefined" && body instanceof FormData) init.body = body;
      else if (body !== undefined) {
        init.headers = { "content-type": "application/json" };
        init.body = JSON.stringify(body);
      }
      const res = await fetch(path, init);
      const text = await res.text();
      let json: { id?: string; error?: string } = {};
      try {
        json = text ? JSON.parse(text) : {};
      } catch {
        json = {};
      }
      if (!res.ok) throw new Error(`${method} ${path} ${res.status} ${json.error || text.slice(0, 160)}`);
      return json;
    }

    const males = ["إبراهيم", "إسماعيل", "أحمد", "آدم", "أيوب", "بلال", "تميم", "ثامر", "جابر", "حاتم", "خالد", "رامي", "زيد", "سالم", "شادي", "صالح", "طارق", "عامر", "عمر", "فارس", "قاسم", "كريم", "لؤي", "مازن", "ناصر", "هشام", "وليد", "ياسر", "يحيى", "يوسف"];
    const females = ["آمنة", "أسماء", "أمل", "إيمان", "بتول", "تالا", "جنى", "حنان", "خديجة", "دينا", "رنا", "سارة", "شذى", "صفاء", "عبير", "فاطمة", "قمر", "كوثر", "لمى", "مريم", "ندى", "هدى", "وفاء", "ياسمين", "ليلى", "رغد", "سمر", "هند", "منى", "نور"];
    let maleN = 0;
    let femaleN = 0;
    const birthOf = (gen: number) => ["1942-04-12", "1968-04-12", "1992-04-12", "2012-04-12", "2016-04-12"][Math.min(gen, 4)]!;
    function nextName(gender: "MALE" | "FEMALE") {
      const list = gender === "MALE" ? males : females;
      const n = gender === "MALE" ? maleN++ : femaleN++;
      const base = list[n % list.length]!;
      return n < list.length ? base : `${base}${n}`;
    }

    interface Node {
      id: string;
      gender: "MALE" | "FEMALE";
      gen: number;
      first: string;
      fatherName: string;
      kids: number;
      alive: boolean;
      birthDate: string;
    }
    const people: Node[] = [];

    async function childOf(parent: Node, gender: "MALE" | "FEMALE", gen: number, first: string, deceased: boolean) {
      const birthDate = birthOf(gen);
      const deathYear = Number(birthDate.slice(0, 4)) + 25;
      const created = await api("/api/v1/relationships", "POST", {
        action: "add-child",
        personId: parent.id,
        mode: "new",
        setAsTreeParent: true,
        person: {
          firstName: first,
          fatherName: parent.first,
          grandfatherName: parent.fatherName,
          familyName: "النجار",
          gender,
          lifeStatus: deceased ? "DECEASED" : "ALIVE",
          birthDate,
          motherName: "فاطمة",
          ...(deceased ? { deathDate: `${deathYear}-05-01` } : {}),
        },
      });
      if (!created.id) throw new Error("ابن بلا معرّف");
      const node: Node = { id: created.id, gender, gen, first, fatherName: parent.first, kids: 0, alive: !deceased, birthDate };
      people.push(node);
      parent.kids += 1;
      return node;
    }

    async function marry(husband: Node) {
      const first = nextName("FEMALE");
      const created = await api("/api/v1/relationships", "POST", {
        action: "add-spouse",
        personId: husband.id,
        mode: "new",
        person: {
          firstName: first,
          familyName: "النجار",
          gender: "FEMALE",
          lifeStatus: "ALIVE",
          birthDate: birthOf(husband.gen),
          motherName: "فاطمة",
        },
      });
      if (!created.id) throw new Error("زوجة بلا معرّف");
      people.push({ id: created.id, gender: "FEMALE", gen: husband.gen, first, fatherName: "", kids: 0, alive: true, birthDate: birthOf(husband.gen) });
    }

    const rootFirst = nextName("MALE");
    const rootCreated = await api("/api/v1/people", "POST", {
      firstName: rootFirst,
      fatherName: "محمود",
      grandfatherName: "أحمد",
      familyName: "النجار",
      gender: "MALE",
      lifeStatus: "ALIVE",
      birthDate: birthOf(0),
      motherName: "آمنة",
    });
    if (!rootCreated.id) throw new Error("الجذر بلا معرّف");
    const root: Node = { id: rootCreated.id, gender: "MALE", gen: 0, first: rootFirst, fatherName: "محمود", kids: 0, alive: true, birthDate: birthOf(0) };
    people.push(root);
    await marry(root);

    const limits = [8, 5, 4, 3];
    const queue = [root];
    while (people.length < 120 && queue.length) {
      const parent = queue[0]!;
      const limit = limits[parent.gen] ?? 0;
      if (parent.gen >= 4 || parent.kids >= limit) {
        queue.shift();
        continue;
      }
      const gender: "MALE" | "FEMALE" = parent.kids % 2 === 0 ? "MALE" : "FEMALE";
      const gen = parent.gen + 1;
      const first = people.length === 36 ? "عبدالرحمن عبدالرحيم الاسم الطويل للتجربة البصرية" : nextName(gender);
      const deceased = people.length % 11 === 0 && gen < 3;
      const node = await childOf(parent, gender, gen, first, deceased);
      if (gender === "MALE" && node.alive && gen < 4 && people.length < 120) {
        await marry(node);
        queue.push(node);
      }
    }
    if (people.length < 110) throw new Error(`العائلة الاصطناعية ${people.length} أقل من المتوقع`);

    const forms = people.filter((person) => person.alive && person.gender === "MALE" && person.gen >= 1).slice(0, 3);
    if (forms.length < 3) throw new Error("لا يكفي ذكور أحياء لنموذج العائلة");
    for (let i = 0; i < forms.length; i++) {
      const person = forms[i]!;
      await api(`/api/v1/people/${person.id}`, "PATCH", {
        firstName: person.first,
        fatherName: person.fatherName,
        familyName: "النجار",
        gender: "MALE",
        lifeStatus: "ALIVE",
        birthDate: person.birthDate,
        motherName: "فاطمة",
        nationalId: `80100000${i + 1}`,
      });
    }

    const detailed = people.find((person) => person.alive && person.gender === "FEMALE" && person.gen === 2);
    if (detailed) {
      await api(`/api/v1/people/${detailed.id}`, "PATCH", {
        firstName: detailed.first,
        fatherName: detailed.fatherName,
        grandfatherName: "محمود",
        motherName: "فاطمة",
        familyName: "النجار",
        gender: "FEMALE",
        lifeStatus: "ALIVE",
        birthDate: detailed.birthDate,
        nationalId: "809999001",
        phone: "0597000000",
        whatsapp: "0597000001",
        residence: "بيت العائلة القديم",
        country: "فلسطين",
        districtRegion: "الساحل",
        governorate: "غزة",
        city: "غزة",
        neighborhood: "الرمال",
        kunya: "أم ليلى",
        kunyaMode: "MANUAL",
        educationLevel: "BACHELOR",
        universitySpecialization: "لغة عربية",
        skills: "خياطة وتدبير",
        hobbies: "قراءة",
        notes: "سجل اصطناعي للتدقيق البصري فقط.",
      });
    }

    for (const [index, person] of people.slice(0, 3).entries()) {
      const canvas = document.createElement("canvas");
      canvas.width = 16;
      canvas.height = 16;
      const ctx = canvas.getContext("2d");
      if (!ctx) continue;
      ctx.fillStyle = ["#3d6b4f", "#8c4a3a", "#2f4f6b"][index] || "#3d6b4f";
      ctx.fillRect(0, 0, 16, 16);
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
      if (!blob) continue;
      const form = new FormData();
      form.append("photo", blob, "portrait.png");
      await api(`/api/v1/people/${person.id}/photo`, "POST", form);
    }

    const archived = [...people].reverse().find((person) => person.alive && person.gender === "FEMALE" && person.kids === 0 && person.gen >= 2);
    if (!archived) throw new Error("لا شخص للأرشفة");
    await api(`/api/v1/people/${archived.id}`, "DELETE");

    const leaf = [...people].reverse().find((person) => person.alive && person.id !== archived.id && person.kids === 0 && person.gender === "MALE" && person.gen >= 3);
    if (!leaf) throw new Error("لا شخص لحوار الحذف");

    const branch = await api("/api/v1/people", "POST", {
      firstName: "ظافر",
      fatherName: "كامل",
      grandfatherName: "سعيد",
      familyName: "النجار",
      gender: "MALE",
      lifeStatus: "ALIVE",
      birthDate: "1980-04-12",
      motherName: "هدى",
    });
    if (!branch.id) throw new Error("الفرع المستقل بلا معرّف");

    await api("/api/v1/settings", "PATCH", {
      familyName: "النجار",
      publicFormEnabled: true,
      publicFormMessage: "نموذج تجريبي للمراجعة البصرية.",
    });

    for (const person of forms.slice(0, 2)) {
      await api("/api/public/form/verify", "POST", {
        nationalId: `80100000${forms.indexOf(person) + 1}`,
        birthDate: person.birthDate,
        motherName: "فاطمة",
      });
      await api("/api/public/form/submit", "POST", { self: { phone: "0598111000" } });
    }

    const visual = forms[2]!;
    return {
      count: people.length + 1,
      rootId: root.id,
      branchId: branch.id,
      leafId: leaf.id,
      form: { nationalId: "801000003", birthDate: visual.birthDate, motherName: "فاطمة" },
    };
  });
}

test("تدقيق بصري ووظيفي على عائلة اصطناعية", async ({ browser }) => {
  test.setTimeout(45 * 60 * 1000);
  fs.mkdirSync(SHOTS, { recursive: true });
  const setupPass: Pass = {
    id: "desktop",
    theme: "light",
    viewport: { width: 1366, height: 900 },
    phone: false,
    userAgent: devices["Desktop Chrome"].userAgent,
    scale: 1,
  };
  const setupContext = await contextFor(browser, setupPass, ADMIN_STATE);
  const setupPage = await setupContext.newPage();
  const seeded = await seedFamily(setupPage);
  await setupContext.close();
  if (!seeded.rootId) throw new Error("فشل تجهيز العائلة");

  const sample = path.join(OUT, "sample-import.xlsx");
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("عائلة");
  sheet.addRow(["الاسم", "الجنس", "اسم الأم", "العائلة"]);
  sheet.addRow(["تجريبي", "ذكر", "فاطمة", "النجار"]);
  await workbook.xlsx.writeFile(sample);

  const passes: Pass[] = [
    { id: "desktop", theme: "light", viewport: { width: 1366, height: 900 }, phone: false, userAgent: devices["Desktop Chrome"].userAgent, scale: 1 },
    { id: "desktop", theme: "dark", viewport: { width: 1366, height: 900 }, phone: false, userAgent: devices["Desktop Chrome"].userAgent, scale: 1 },
    { id: "pixel7", theme: "light", viewport: PIXEL.viewport, phone: true, userAgent: PIXEL.userAgent, scale: PIXEL.deviceScaleFactor },
    { id: "pixel7", theme: "dark", viewport: PIXEL.viewport, phone: true, userAgent: PIXEL.userAgent, scale: PIXEL.deviceScaleFactor },
    { id: "phone360", theme: "light", viewport: { width: 360, height: 740 }, phone: true, userAgent: PIXEL.userAgent, scale: 2 },
  ];

  for (const pass of passes) {
    const context = await contextFor(browser, pass, ADMIN_STATE);
    const page = await context.newPage();
    const bag = attach(page);

    await step(bag, "login", async () => {
      const guest = await contextFor(browser, pass);
      const login = await guest.newPage();
      const loginBag = attach(login);
      await login.goto("/login");
      await login.getByRole("button", { name: "تسجيل الدخول" }).waitFor();
      await capture(login, loginBag, pass, "login");
      await guest.close();
    });

    await step(bag, "change-password", async () => {
      await page.goto("/change-password");
      await page.getByLabel("كلمة المرور الحالية").waitFor({ timeout: 15000 });
      await capture(page, bag, pass, "change-password");
    });

    await step(bag, "tree", async () => {
      await page.goto("/");
      await page.locator('[data-testid="person-node"]').first().waitFor({ timeout: 60000 });
      await fitTree(page);
      await capture(page, bag, pass, "tree-full");
      await chooseView(page, "simple");
      await fitTree(page);
      await capture(page, bag, pass, "tree-simple");
      await chooseView(page, "full");
    });

    await step(bag, "filters", async () => {
      await page.getByRole("button", { name: "الفلاتر" }).click();
      await page.getByRole("button", { name: "إعادة تعيين الفلاتر" }).waitFor();
      await capture(page, bag, pass, "filters");
      await page.getByRole("button", { name: "إغلاق", exact: true }).click();
    });

    await step(bag, "search", async () => {
      await page.getByRole("searchbox", { name: "ابحث عن شخص" }).fill("إبراهيم");
      await page.getByTestId("tree-search").getByRole("button", { name: /إبراهيم/ }).first().waitFor({ timeout: 10000 });
      await capture(page, bag, pass, "search");
      await page.keyboard.press("Escape");
    });

    await step(bag, "drawer", async () => {
      await page.goto(`/?drawer=${seeded.rootId}`);
      await page.getByRole("heading", { name: /إبراهيم/ }).waitFor({ timeout: 15000 });
      await capture(page, bag, pass, "person-drawer");
      await page.getByRole("button", { name: "تعديل" }).click();
      await page.locator("#firstName").waitFor();
      await capture(page, bag, pass, "person-edit-top");
      await page.locator("#notes").scrollIntoViewIfNeeded();
      await capture(page, bag, pass, "person-edit-bottom");
      await page.getByRole("button", { name: "إلغاء" }).click();
      await page.locator("aside").getByRole("button", { name: "إضافة", exact: true }).click();
      await page.getByRole("button", { name: "ابن", exact: true }).waitFor();
      await capture(page, bag, pass, "add-child-menu");
      await page.getByRole("button", { name: /إضافة عدة أبناء/ }).click();
      await page.locator("#sh-family").waitFor();
      await capture(page, bag, pass, "bulk-add");
      await closeOverlays(page);
    });

    await step(bag, "link-father", async () => {
      await page.goto(`/?drawer=${seeded.branchId}`);
      await page.getByRole("button", { name: "ربط الفرع بأب" }).waitFor({ timeout: 15000 });
      await page.getByRole("button", { name: "ربط الفرع بأب" }).click();
      const dialog = page.getByRole("dialog", { name: "ربط الفرع بأب" });
      await dialog.getByPlaceholder("ابحث بالاسم...").fill("إبراهيم");
      await dialog.getByRole("button", { name: /إبراهيم/ }).first().waitFor({ timeout: 10000 });
      await capture(page, bag, pass, "link-father");
      await closeOverlays(page);
    });

    await step(bag, "delete", async () => {
      await page.goto(`/?drawer=${seeded.leafId}`);
      await page.getByRole("button", { name: "حذف الشخص نهائيًا" }).click();
      await page.getByRole("dialog", { name: "حذف الشخص" }).waitFor();
      await capture(page, bag, pass, "delete-dialog");
      await closeOverlays(page);
    });

    await step(bag, "export", async () => {
      await page.goto("/");
      await page.locator('[data-testid="person-node"]').first().waitFor({ timeout: 60000 });
      await tool(page, "تصدير النتائج");
      await page.getByRole("dialog", { name: "تصدير النتائج" }).waitFor();
      await capture(page, bag, pass, "export-dialog");
      await closeOverlays(page);
      await tool(page, "حفظ صورة");
      const huge = page.getByRole("dialog", { name: "الشجرة كبيرة جدًا" });
      const opened = await huge.waitFor({ state: "visible", timeout: 2500 }).then(() => true).catch(() => false);
      if (opened) {
        await capture(page, bag, pass, "tree-image-export");
        await huge.getByRole("button", { name: "إلغاء" }).click();
      } else {
        await page.goto("/");
        await capture(page, bag, pass, "tree-image-export");
      }
    });

    await step(bag, "grid", async () => {
      await page.goto("/data");
      await page.getByRole("button", { name: "تعديل", exact: true }).first().waitFor({ timeout: 20000 });
      await capture(page, bag, pass, "data-grid");
      if (pass.phone) {
        await page.getByRole("button", { name: "تعديل", exact: true }).first().click();
        await page.locator("#firstName").waitFor();
        await capture(page, bag, pass, "grid-row-editor");
        await page.getByRole("button", { name: "إلغاء" }).click();
      }
    });

    await step(bag, "import", async () => {
      await page.goto("/import");
      await page.locator('input[type="file"]').setInputFiles(sample);
      await page.getByRole("button", { name: "تحقق ومعاينة" }).click();
      await page.getByText(/جدد|شخص جديد|أعمدة مطلوبة/).first().waitFor({ timeout: 20000 });
      await capture(page, bag, pass, "import-preview");
    });

    await step(bag, "users", async () => {
      await page.goto("/users");
      await page.getByRole("button", { name: "مستخدم جديد" }).waitFor();
      await capture(page, bag, pass, "users");
      await page.getByRole("button", { name: "مستخدم جديد" }).click();
      await page.getByRole("dialog", { name: "مستخدم جديد" }).waitFor();
      await capture(page, bag, pass, "users-create");
      await page.keyboard.press("Escape");
    });

    const tabs: { slug: string; tab: string; marker: string }[] = [
      { slug: "settings-general", tab: "general", marker: "اسم العائلة" },
      { slug: "settings-colors", tab: "colors", marker: "المتوفى" },
      { slug: "settings-form", tab: "form", marker: "النموذج مفتوح" },
      { slug: "settings-users", tab: "users", marker: "مستخدم جديد" },
      { slug: "settings-audit", tab: "audit", marker: "سجل التدقيق" },
      { slug: "settings-database", tab: "database", marker: "تصدير النسخة" },
      { slug: "settings-password", tab: "password", marker: "كلمة المرور الحالية" },
      { slug: "settings-about", tab: "about", marker: "الإصدار" },
    ];
    for (const tab of tabs) {
      await step(bag, tab.slug, async () => {
        await page.goto(`/settings?tab=${tab.tab}`);
        await page.getByText(tab.marker).first().waitFor({ timeout: 15000 });
        await capture(page, bag, pass, tab.slug);
      });
    }

    await step(bag, "archive", async () => {
      await page.goto("/archive");
      await page.getByRole("heading", { name: "الأرشيف" }).waitFor();
      await capture(page, bag, pass, "archive");
    });

    await step(bag, "birthdays", async () => {
      await page.goto("/birthdays");
      await page.getByRole("heading", { name: "أعياد الميلاد" }).waitFor();
      await capture(page, bag, pass, "birthdays");
    });

    await step(bag, "data-health", async () => {
      await page.goto("/data-health");
      await page.getByRole("heading", { name: "صحة البيانات" }).waitFor();
      await page.getByText("جارٍ الفحص...").waitFor({ state: "hidden", timeout: 30000 }).catch(() => undefined);
      await capture(page, bag, pass, "data-health");
    });

    await step(bag, "form-requests", async () => {
      await page.goto("/form-requests");
      await page.getByRole("button", { name: "عرض" }).first().waitFor({ timeout: 15000 });
      await capture(page, bag, pass, "form-requests");
      await page.getByRole("button", { name: "عرض" }).first().click();
      await page.getByRole("button", { name: "اعتماد الكل" }).waitFor();
      await capture(page, bag, pass, "form-request-detail");
    });

    await step(bag, "public-form", async () => {
      const guest = await contextFor(browser, pass);
      const form = await guest.newPage();
      const formBag = attach(form);
      await form.goto("/update");
      await form.getByLabel("رقم الهوية").waitFor();
      await capture(form, formBag, pass, "update-landing");
      await form.getByLabel("رقم الهوية").fill(seeded.form.nationalId);
      await form.getByLabel("يوم تاريخ الميلاد").selectOption(String(Number(seeded.form.birthDate.slice(8, 10))));
      await form.getByLabel("شهر تاريخ الميلاد").selectOption(String(Number(seeded.form.birthDate.slice(5, 7))));
      await form.getByLabel("سنة تاريخ الميلاد").selectOption(seeded.form.birthDate.slice(0, 4));
      await form.getByLabel("اسم الأم").fill(seeded.form.motherName);
      await capture(form, formBag, pass, "update-verify");
      await form.getByRole("button", { name: "تحقق" }).click();
      await form.getByRole("heading", { name: "بياناتي" }).waitFor({ timeout: 15000 });
      await capture(form, formBag, pass, "update-self");
      await form.getByRole("button", { name: "إضافة ابن أو ابنة" }).click();
      await form.locator("#childFirstName").waitFor();
      await capture(form, formBag, pass, "update-relatives");
      await form.locator("#childFirstName").fill("وليد");
      await form.getByRole("button", { name: "مراجعة التغييرات" }).click();
      await form.getByRole("heading", { name: "راجع التغييرات" }).waitFor();
      await capture(form, formBag, pass, "update-review");
      await form.getByRole("button", { name: "إرسال الطلب" }).click();
      await form.getByText("وصل طلبك").waitFor({ timeout: 15000 });
      await capture(form, formBag, pass, "update-success");
      await page.evaluate(() =>
        fetch("/api/v1/settings", {
          method: "PATCH",
          credentials: "same-origin",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ publicFormEnabled: false }),
        }),
      );
      await form.goto("/update");
      await form.getByText("التحديثات مغلقة حاليًا").waitFor();
      await capture(form, formBag, pass, "update-closed");
      await page.evaluate(() =>
        fetch("/api/v1/settings", {
          method: "PATCH",
          credentials: "same-origin",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ publicFormEnabled: true }),
        }),
      );
      await guest.close();
    });

    await step(bag, "viewer", async () => {
      const viewerContext = await contextFor(browser, pass, VIEWER_STATE);
      const viewer = await viewerContext.newPage();
      const viewerBag = attach(viewer);
      await viewer.goto("/");
      await viewer.locator('[data-testid="person-node"]').first().waitFor({ timeout: 60000 });
      await capture(viewer, viewerBag, pass, "viewer-tree");
      await viewer.goto(`/?drawer=${seeded.rootId}`);
      await viewer.getByRole("heading", { name: /إبراهيم/ }).waitFor({ timeout: 15000 });
      await capture(viewer, viewerBag, pass, "viewer-drawer");
      await viewerContext.close();
    });

    await context.close();
  }

  writeReport();
});
