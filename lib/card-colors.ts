// منطق تلوين بطاقات الأشخاص في الشجرة — نقي وقابل للاختبار.
// الأولوية الإلزامية: متوفى > أقل من 18 > أنثى > داخل فلسطين > افتراضي.

export type CardCategory =
  | "deceased"
  | "child"
  | "female"
  | "insidePalestine"
  | "default";

export interface CardColorConfig {
  deceased: string;
  child: string;
  female: string;
  insidePalestine: string;
  default: string;
  // تفعيل/تعطيل كل قاعدة (الافتراضي مفعّل)
  deceasedEnabled?: boolean;
  childEnabled?: boolean;
  femaleEnabled?: boolean;
  insidePalestineEnabled?: boolean;
}

export const DEFAULT_CARD_COLORS: CardColorConfig = {
  deceased: "#f6dede", // أحمر فاتح/باهت
  child: "#dbeefe", // أزرق سماوي فاتح
  female: "#fbe0ec", // زهري فاتح
  insidePalestine: "#dff3e4", // أخضر فاتح
  default: "#ffffff", // لون البطاقة الافتراضي
  deceasedEnabled: true,
  childEnabled: true,
  femaleEnabled: true,
  insidePalestineEnabled: true,
};

export interface CardPerson {
  gender: "MALE" | "FEMALE";
  lifeStatus: "ALIVE" | "DECEASED";
  /** العمر الفعّال (أو null إن كان مجهولًا). */
  age: number | null;
  country?: string | null;
}

/**
 * يحدّد فئة لون البطاقة حسب الأولوية الإلزامية.
 * config يسمح بتعطيل قواعد فردية؛ عند التعطيل تُتخطّى الفئة إلى ما بعدها.
 */
export function pickCardCategory(
  p: CardPerson,
  config: CardColorConfig = DEFAULT_CARD_COLORS,
): CardCategory {
  const deceasedOn = config.deceasedEnabled !== false;
  const childOn = config.childEnabled !== false;
  const femaleOn = config.femaleEnabled !== false;
  const insidePalestineOn = config.insidePalestineEnabled !== false;

  if (deceasedOn && p.lifeStatus === "DECEASED") return "deceased";
  if (childOn && p.lifeStatus === "ALIVE" && p.age != null && p.age < 18)
    return "child";
  if (femaleOn && p.lifeStatus === "ALIVE" && p.gender === "FEMALE")
    return "female";
  if (insidePalestineOn && p.lifeStatus === "ALIVE" && p.country === "فلسطين")
    return "insidePalestine";
  return "default";
}

export function categoryColor(
  cat: CardCategory,
  config: CardColorConfig = DEFAULT_CARD_COLORS,
): string {
  return config[cat];
}

/** لون نص محايد عالي التباين لبطاقة ملوّنة، مع دعم ألوان الإعدادات المخصصة. */
export function cardTextColor(background: string): "#17211d" | "#f8fafc" {
  const hex = background.trim().replace(/^#/, "");
  const normalized = hex.length === 3
    ? hex.split("").map((part) => part + part).join("")
    : hex;
  if (!/^[0-9a-fA-F]{6}$/.test(normalized)) return "#17211d";

  const channels = [0, 2, 4].map((offset) => Number.parseInt(normalized.slice(offset, offset + 2), 16) / 255);
  const linear = channels.map((channel) => channel <= 0.04045
    ? channel / 12.92
    : ((channel + 0.055) / 1.055) ** 2.4);
  const luminance = 0.2126 * linear[0]! + 0.7152 * linear[1]! + 0.0722 * linear[2]!;
  return luminance < 0.42 ? "#f8fafc" : "#17211d";
}

/** مؤشّر نصّي مختصر للوصولية (لا يعتمد على اللون وحده). */
export function categoryBadge(cat: CardCategory): string | null {
  switch (cat) {
    case "deceased":
      return "متوفى";
    case "child":
      return "طفل";
    case "female":
      return "أنثى";
    case "insidePalestine":
      return "داخل فلسطين";
    default:
      return null;
  }
}

/** يدمج إعدادات مخزّنة (قد تكون null/جزئية) مع الافتراضيات. */
export function resolveCardColors(
  stored: Partial<CardColorConfig> | null | undefined,
): CardColorConfig {
  return { ...DEFAULT_CARD_COLORS, ...(stored ?? {}) };
}
