// منطق تلوين بطاقات الأشخاص في الشجرة — نقي وقابل للاختبار.
// الأولوية الإلزامية: متوفى > أقل من 18 > أنثى > افتراضي.

export type CardCategory = "deceased" | "child" | "female" | "default";

export interface CardColorConfig {
  deceased: string;
  child: string;
  female: string;
  default: string;
  // تفعيل/تعطيل كل قاعدة (الافتراضي مفعّل)
  deceasedEnabled?: boolean;
  childEnabled?: boolean;
  femaleEnabled?: boolean;
}

export const DEFAULT_CARD_COLORS: CardColorConfig = {
  deceased: "#f6dede", // أحمر فاتح/باهت
  child: "#dbeefe", // أزرق سماوي فاتح
  female: "#fbe0ec", // زهري فاتح
  default: "#ffffff", // لون البطاقة الافتراضي
  deceasedEnabled: true,
  childEnabled: true,
  femaleEnabled: true,
};

export interface CardPerson {
  gender: "MALE" | "FEMALE";
  lifeStatus: "ALIVE" | "DECEASED";
  /** العمر الفعّال (أو null إن كان مجهولًا). */
  age: number | null;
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

  if (deceasedOn && p.lifeStatus === "DECEASED") return "deceased";
  if (childOn && p.lifeStatus === "ALIVE" && p.age != null && p.age < 18)
    return "child";
  if (femaleOn && p.lifeStatus === "ALIVE" && p.gender === "FEMALE")
    return "female";
  return "default";
}

export function categoryColor(
  cat: CardCategory,
  config: CardColorConfig = DEFAULT_CARD_COLORS,
): string {
  return config[cat];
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
