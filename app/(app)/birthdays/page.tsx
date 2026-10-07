import Link from "next/link";
import { Cake, CalendarDays, UserRound } from "lucide-react";
import { requirePageUser } from "@/lib/page-auth";
import {
  birthdayDateLabel,
  daysUntilLabel,
  getUpcomingBirthdays,
} from "@/lib/birthdays";

export const dynamic = "force-dynamic";

export default async function BirthdaysPage() {
  await requirePageUser();
  const birthdays = await getUpcomingBirthdays(30);

  return (
    <div className="h-full overflow-y-auto bg-[var(--surface-2)] p-4 sm:p-6">
      <div className="mx-auto max-w-5xl">
        <div className="mb-5 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 shadow-sm">
          <div className="flex items-center gap-3">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-50 text-brand-700">
              <Cake className="h-6 w-6" />
            </div>
            <div>
              <h1 className="text-xl font-bold">أعياد الميلاد القادمة</h1>
              <p className="mt-1 text-sm text-[var(--text-muted)]">
                خلال الثلاثين يومًا القادمة، مرتبة من الأقرب إلى الأبعد
              </p>
            </div>
          </div>
        </div>

        {birthdays.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-[var(--border)] bg-[var(--surface)] p-10 text-center">
            <CalendarDays className="mx-auto h-10 w-10 text-[var(--text-muted)]" />
            <p className="mt-3 font-medium">لا توجد أعياد ميلاد مسجلة خلال الفترة القادمة</p>
            <p className="mt-1 text-sm text-[var(--text-muted)]">تظهر هنا فقط السجلات الحية التي لديها تاريخ ميلاد.</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {birthdays.map((birthday) => (
              <Link
                key={birthday.id}
                href={`/?person=${birthday.id}`}
                className="group flex items-center gap-4 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 shadow-sm transition hover:border-brand-400 hover:shadow-md"
              >
                <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-full bg-brand-50 text-brand-700">
                  {birthday.photoId ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={`/api/v1/photos/${birthday.photoId}`} alt="" className="h-full w-full object-cover" />
                  ) : (
                    <UserRound className="h-6 w-6" />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate font-bold group-hover:text-brand-700">{birthday.fullName}</p>
                  <p className="mt-1 text-sm text-[var(--text-muted)]">{birthdayDateLabel(birthday.nextBirthday)}</p>
                  <p className="mt-1 text-xs text-[var(--text-muted)]">سيبلغ {birthday.turningAge} سنة</p>
                </div>
                <span className="shrink-0 rounded-full bg-brand-50 px-3 py-1.5 text-xs font-semibold text-brand-700">
                  {daysUntilLabel(birthday.daysUntil)}
                </span>
              </Link>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
