// يولّد أيقونات PWA (PNG) من app/icon.svg باستخدام sharp (موجود ضمن الاعتماديات).
// التشغيل: node scripts/gen-icons.mjs  — المخرجات تُلتزم في المستودع (public/icons، app/apple-icon.png).
import { mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const source = readFileSync(join(root, "app", "icon.svg"), "utf8");
const BG = "#2a6f53";

// محتوى الرمز (بلا الخلفية المدوّرة) لإعادة تركيبه بهامش آمن في الأيقونات القابلة للقص
const glyph = source
  .replace(/<\/?svg[^>]*>/g, "")
  .replace(/<rect width="32" height="32"[^>]*\/>/, "");

// maskable/apple: خلفية كاملة بلا زوايا مدوّرة، والرمز داخل المنطقة الآمنة (~62%)
const fullBleed = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">
  <rect width="32" height="32" fill="${BG}"/>
  <g transform="translate(16 16) scale(0.62) translate(-16 -16)">${glyph}</g>
</svg>`;

const outDir = join(root, "public", "icons");
mkdirSync(outDir, { recursive: true });

const png = (svg, size, file) =>
  sharp(Buffer.from(svg), { density: 384 }).resize(size, size).png().toFile(file);

await Promise.all([
  png(source, 192, join(outDir, "icon-192.png")),
  png(source, 512, join(outDir, "icon-512.png")),
  png(fullBleed, 512, join(outDir, "icon-maskable-512.png")),
  png(fullBleed, 180, join(root, "app", "apple-icon.png")),
]);
console.log("[gen-icons] تم: public/icons/*.png و app/apple-icon.png");
