import type { Db } from "./people";

type Life = "ALIVE" | "DECEASED";

export interface HouseholdPerson {
  id: string;
  lifeStatus: Life;
}

export interface HouseholdSize {
  total: number;
  self: number;
  spouses: number;
  children: number;
}

/**
 * الأحياء فقط: الشخص إن كان حيًا، ثم الأزواج الأحياء، ثم الأبناء الأحياء.
 * كل شخص يُحسب مرة واحدة. المتوفى لا يُحسب. القيمة غير مخزّنة.
 */
export function householdSize(input: {
  self: HouseholdPerson;
  spouses: HouseholdPerson[];
  children: HouseholdPerson[];
}): HouseholdSize {
  const seen = new Set<string>();
  let self = 0;
  let spouses = 0;
  let children = 0;
  if (input.self.lifeStatus === "ALIVE") {
    seen.add(input.self.id);
    self = 1;
  }
  for (const person of input.spouses) {
    if (person.lifeStatus !== "ALIVE" || seen.has(person.id)) continue;
    seen.add(person.id);
    spouses += 1;
  }
  for (const person of input.children) {
    if (person.lifeStatus !== "ALIVE" || seen.has(person.id)) continue;
    seen.add(person.id);
    children += 1;
  }
  return { total: seen.size, self, spouses, children };
}

const empty: HouseholdSize = { total: 0, self: 0, spouses: 0, children: 0 };
const ID_CHUNK = 5000;

function chunkIds(ids: string[]) {
  const parts: string[][] = [];
  for (let i = 0; i < ids.length; i += ID_CHUNK) parts.push(ids.slice(i, i + ID_CHUNK));
  return parts;
}

/** يحسب الحجم لعدة أشخاص بثلاثة استعلامات لكل دفعة، بلا استعلام لكل شخص. */
export async function householdSizesFor(db: Db, personIds: string[]): Promise<Map<string, HouseholdSize>> {
  const ids = [...new Set(personIds.filter(Boolean))];
  const out = new Map<string, HouseholdSize>();
  if (!ids.length) return out;
  const people: { id: string; lifeStatus: Life }[] = [];
  const spouseLinks: {
    personAId: string;
    personBId: string;
    personA: HouseholdPerson & { isArchived: boolean };
    personB: HouseholdPerson & { isArchived: boolean };
  }[] = [];
  const childLinks: { parentId: string; child: HouseholdPerson & { isArchived: boolean } }[] = [];
  for (const part of chunkIds(ids)) {
    const [peoplePart, spousePart, childPart] = await Promise.all([
      db.person.findMany({
        where: { id: { in: part } },
        select: { id: true, lifeStatus: true },
      }),
      db.spouseRelation.findMany({
        where: { OR: [{ personAId: { in: part } }, { personBId: { in: part } }] },
        select: {
          personAId: true,
          personBId: true,
          personA: { select: { id: true, lifeStatus: true, isArchived: true } },
          personB: { select: { id: true, lifeStatus: true, isArchived: true } },
        },
      }),
      db.parentChild.findMany({
        where: { parentId: { in: part } },
        select: {
          parentId: true,
          child: { select: { id: true, lifeStatus: true, isArchived: true } },
        },
      }),
    ]);
    people.push(...peoplePart);
    spouseLinks.push(...spousePart);
    childLinks.push(...childPart);
  }
  const spouses = new Map<string, HouseholdPerson[]>();
  const children = new Map<string, HouseholdPerson[]>();
  for (const id of ids) {
    spouses.set(id, []);
    children.set(id, []);
  }
  for (const link of spouseLinks) {
    const otherA = link.personAId;
    const otherB = link.personBId;
    if (spouses.has(otherA) && !link.personB.isArchived) spouses.get(otherA)!.push(link.personB);
    if (spouses.has(otherB) && !link.personA.isArchived) spouses.get(otherB)!.push(link.personA);
  }
  for (const link of childLinks) {
    if (!children.has(link.parentId) || link.child.isArchived) continue;
    children.get(link.parentId)!.push(link.child);
  }
  for (const person of people) {
    out.set(person.id, householdSize({
      self: person,
      spouses: spouses.get(person.id) ?? [],
      children: children.get(person.id) ?? [],
    }));
  }
  for (const id of ids) if (!out.has(id)) out.set(id, empty);
  return out;
}
