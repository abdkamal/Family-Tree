import { handle, ok, requireUser } from "@/lib/api";
import {
  birthdayDateLabel,
  daysUntilLabel,
  getUpcomingBirthdays,
} from "@/lib/birthdays";

export async function GET() {
  return handle(async () => {
    await requireUser();
    const birthdays = await getUpcomingBirthdays(30);
    return ok({
      birthdays: birthdays.map((birthday) => ({
        id: birthday.id,
        fullName: birthday.fullName,
        photoId: birthday.photoId,
        daysUntil: birthday.daysUntil,
        daysLabel: daysUntilLabel(birthday.daysUntil),
        dateLabel: birthdayDateLabel(birthday.nextBirthday),
        turningAge: birthday.turningAge,
      })),
    });
  });
}
