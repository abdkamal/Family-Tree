import { randomBytes } from "crypto";
import { mkdirSync, writeFileSync } from "fs";
import { dirname } from "path";
import { PrismaClient } from "@prisma/client";
import { hash as argonHash } from "@node-rs/argon2";

const prisma = new PrismaClient();

async function main() {
  // 1) تأكيد وجود صف الإعدادات
  await prisma.appSettings.upsert({
    where: { id: 1 },
    update: {},
    create: {
      id: 1,
      title: process.env.APP_TITLE || "شجرة العائلة",
      timezone: process.env.APP_TIMEZONE || "Asia/Gaza",
    },
  });

  // 2) إنشاء المدير الأولي إن لم يوجد أي مدير
  const username = process.env.ADMIN_USERNAME || "admin";
  const existing = await prisma.user.findFirst({ where: { role: "ADMIN" } });
  if (existing) {
    console.log("[seed] يوجد مدير بالفعل — تخطّي إنشاء الحساب الأولي.");
    return;
  }

  const provided = process.env.ADMIN_INITIAL_PASSWORD?.trim();
  const password =
    provided && provided.length >= 10
      ? provided
      : randomBytes(18).toString("base64url");

  const passwordHash = await argonHash(password, {
    memoryCost: 19456,
    timeCost: 2,
    parallelism: 1,
  });

  // في بيئة الاختبار فقط يمكن تعطيل إجبار تغيير كلمة المرور
  const forceChange = process.env.ADMIN_FORCE_CHANGE !== "false";

  await prisma.user.create({
    data: {
      username,
      passwordHash,
      role: "ADMIN",
      mustChangePassword: forceChange,
    },
  });

  const offlineCredentialsFile = process.env.OFFLINE_INITIAL_CREDENTIALS_FILE;
  if (offlineCredentialsFile) {
    mkdirSync(dirname(offlineCredentialsFile), { recursive: true });
    writeFileSync(
      offlineCredentialsFile,
      `اسم المستخدم: ${username}\nكلمة المرور الأولية: ${password}\n\nغيّر كلمة المرور بعد أول دخول، ثم احذف هذا الملف.\n`,
      { encoding: "utf8", mode: 0o600 },
    );
    console.log(`[seed] بيانات المدير الأولي محفوظة محليًا في: ${offlineCredentialsFile}`);
  } else {
    console.log("==================================================");
    console.log(" تم إنشاء حساب المدير الأولي");
    console.log(` اسم المستخدم: ${username}`);
    console.log(` كلمة المرور الأولية: ${password}`);
    console.log(" (تظهر مرة واحدة فقط — سيُطلب تغييرها عند أول دخول)");
    console.log("==================================================");
  }
}

main()
  .then(async () => {
    await prisma.$disconnect();
  })
  .catch(async (e) => {
    console.error("[seed] خطأ:", e);
    await prisma.$disconnect();
    process.exit(1);
  });
