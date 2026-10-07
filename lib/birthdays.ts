import { prisma } from "./db";
import { getAppToday } from "./settings";

export interface BirthdaySource {
  id: string;
  fullName: string;
  birthDate: Date;
  photoId?: string | null;
}

export interface UpcomingBirthday {
  id: string;
  fullName: string;
  birthDate: Date;
  nextBirthday: Date;
  daysUntil: number;
  turningAge: number;
  photoId: string | null;
}

const DAY_MS = 24 * 60 * 60 * 1000;

function isLeapYear(year: number) {
  return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
}

function birthdayInYear(birthDate: Date, year: number) {
  const month = birthDate.getUTCMonth();
  const originalDay = birthDate.getUTCDate();
  const day = month === 1 && originalDay === 29 && !isLeapYear(year) ? 28 : originalDay;
  return new Date(Date.UTC(year, month, day));
}

function utcDateOnly(date: Date) {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

/** أعياد الميلاد من اليوم وحتى عدد الأيام المحدد، مرتبة حسب الأقرب. */
export function calculateUpcomingBirthdays(
  people: BirthdaySource[],
  from = new Date(),
  days = 30,
): UpcomingBirthday[] {
  const today = utcDateOnly(from);
  const end = new Date(today.getTime() + days * DAY_MS);

  return people
    .map((person) => {
      let nextBirthday = birthdayInYear(person.birthDate, today.getUTCFullYear());
      if (nextBirthday < today) {
        nextBirthday = birthdayInYear(person.birthDate, today.getUTCFullYear() + 1);
      }
      return {
        ...person,
        nextBirthday,
        daysUntil: Math.round((nextBirthday.getTime() - today.getTime()) / DAY_MS),
        turningAge: nextBirthday.getUTCFullYear() - person.birthDate.getUTCFullYear(),
        photoId: person.photoId ?? null,
      };
    })
    .filter((person) => person.nextBirthday <= end)
    .sort((a, b) =>
      a.daysUntil - b.daysUntil ||
      a.fullName.localeCompare(b.fullName, "ar"),
    );
}

export async function getUpcomingBirthdays(days = 30, from?: Date) {
  const today = from ?? (await getAppToday());
  const people = await prisma.person.findMany({
    where: {
      isArchived: false,
      lifeStatus: "ALIVE",
      birthDate: { not: null },
    },
    select: { id: true, fullName: true, birthDate: true, photoId: true },
  });

  return calculateUpcomingBirthdays(
    people.filter((person): person is typeof person & { birthDate: Date } => Boolean(person.birthDate)),
    today,
    days,
  );
}

export function birthdayDateLabel(date: Date) {
  const months = [
    "يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو",
    "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر",
  ];
  const weekday = new Intl.DateTimeFormat("ar", {
    weekday: "long",
    timeZone: "UTC",
  }).format(date);
  const day = date.getUTCDate().toLocaleString("ar");
  return `${weekday}، ${day} ${months[date.getUTCMonth()]}`;
}

export function daysUntilLabel(days: number) {
  if (days === 0) return "اليوم";
  if (days === 1) return "غدًا";
  if (days === 2) return "بعد يومين";
  if (days <= 10) return `بعد ${days} أيام`;
  return `بعد ${days} يومًا`;
}
