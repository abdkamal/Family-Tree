import { randomBytes, timingSafeEqual, createHash } from "crypto";
import { hash as argonHash, verify as argonVerify } from "@node-rs/argon2";
import { prisma } from "./db";

export { SESSION_COOKIE } from "./cookie-names";
export const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 14; // 14 يومًا
const MAX_FAILED = 8;
const LOCK_MS = 1000 * 60 * 15; // 15 دقيقة

// إعدادات Argon2id قوية ومتوازنة للسيرفر.
// (Argon2id هو الخوارزمية الافتراضية في @node-rs/argon2).
const ARGON_OPTS = {
  memoryCost: 19456, // 19 MiB
  timeCost: 2,
  parallelism: 1,
};

export async function hashPassword(password: string): Promise<string> {
  return argonHash(password, ARGON_OPTS);
}

export async function verifyPassword(
  hashStr: string,
  password: string,
): Promise<boolean> {
  try {
    return await argonVerify(hashStr, password);
  } catch {
    return false;
  }
}

export function generateSessionToken(): string {
  return randomBytes(32).toString("base64url");
}

/** نخزّن هاش الـ token في قاعدة البيانات، لا القيمة الخام. */
export function hashSessionToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export async function createSession(userId: string): Promise<string> {
  const token = generateSessionToken();
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
  await prisma.session.create({
    data: { token: hashSessionToken(token), userId, expiresAt },
  });
  return token;
}

export interface SessionUser {
  id: string;
  username: string;
  role: "ADMIN" | "VIEWER";
  mustChangePassword: boolean;
}

export async function getUserBySessionToken(
  token: string | undefined | null,
): Promise<SessionUser | null> {
  if (!token) return null;
  const session = await prisma.session.findUnique({
    where: { token: hashSessionToken(token) },
    include: { user: true },
  });
  if (!session) return null;
  if (session.expiresAt.getTime() < Date.now()) {
    await prisma.session.delete({ where: { id: session.id } }).catch(() => {});
    return null;
  }
  if (!session.user.isActive) return null;
  return {
    id: session.user.id,
    username: session.user.username,
    role: session.user.role,
    mustChangePassword: session.user.mustChangePassword,
  };
}

export async function destroySession(token: string | undefined | null) {
  if (!token) return;
  await prisma.session
    .delete({ where: { token: hashSessionToken(token) } })
    .catch(() => {});
}

export async function destroyAllSessionsForUser(userId: string) {
  await prisma.session.deleteMany({ where: { userId } });
}

/** نتيجة محاولة تسجيل الدخول مع منطق القفل ضد التخمين. */
export async function attemptLogin(
  username: string,
  password: string,
): Promise<
  | { ok: true; token: string; user: SessionUser }
  | { ok: false; reason: "invalid" | "locked" | "disabled"; userId?: string; lockedNow?: boolean }
> {
  let user = await prisma.user.findUnique({ where: { username } });
  // ثابت الوقت نسبيًا: نتحقّق دائمًا مقابل هاش وهمي عند غياب المستخدم.
  const dummy =
    "$argon2id$v=19$m=19456,t=2,p=1$c29tZXNhbHRzb21lc2FsdA$Zm9vYmFyZm9vYmFyZm9vYmFyZm9vYmFyZm9vYmFy";
  if (!user) {
    await verifyPassword(dummy, password);
    return { ok: false, reason: "invalid" };
  }
  if (!user.isActive) {
    await verifyPassword(dummy, password);
    return { ok: false, reason: "disabled", userId: user.id };
  }
  // انتهى القفل: صفّر العدّاد حتى لا يبقى الحساب على حافة القفل للأبد
  if (user.lockedUntil && user.lockedUntil.getTime() <= Date.now()) {
    await prisma.user.updateMany({
      where: { id: user.id, lockedUntil: { lte: new Date() } },
      data: { failedAttempts: 0, lockedUntil: null },
    });
    user = { ...user, failedAttempts: 0, lockedUntil: null };
  }
  if (user.lockedUntil && user.lockedUntil.getTime() > Date.now()) {
    // نفس كلفة الزمن كي لا يكشف الرد الأسرع وجود الحساب/قفله
    await verifyPassword(dummy, password);
    return { ok: false, reason: "locked", userId: user.id };
  }

  const valid = await verifyPassword(user.passwordHash, password);
  if (!valid) {
    // زيادة ذرّية في قاعدة البيانات: المحاولات المتوازية لا تُفقَد
    const updated = await prisma.user.update({
      where: { id: user.id },
      data: { failedAttempts: { increment: 1 } },
      select: { failedAttempts: true },
    });
    let lockedNow = false;
    if (updated.failedAttempts >= MAX_FAILED) {
      const res = await prisma.user.updateMany({
        where: {
          id: user.id,
          OR: [{ lockedUntil: null }, { lockedUntil: { lte: new Date() } }],
        },
        data: { lockedUntil: new Date(Date.now() + LOCK_MS) },
      });
      lockedNow = res.count > 0;
    }
    return {
      ok: false,
      reason: updated.failedAttempts >= MAX_FAILED ? "locked" : "invalid",
      userId: user.id,
      lockedNow,
    };
  }

  // نجاح: صفّر العدّاد
  if (user.failedAttempts !== 0 || user.lockedUntil) {
    await prisma.user.update({
      where: { id: user.id },
      data: { failedAttempts: 0, lockedUntil: null },
    });
  }
  const token = await createSession(user.id);
  return {
    ok: true,
    token,
    user: {
      id: user.id,
      username: user.username,
      role: user.role,
      mustChangePassword: user.mustChangePassword,
    },
  };
}

/** مقارنة ثابتة الوقت لسلاسل قصيرة (غير مستخدمة للكلمات لكنها مفيدة). */
export function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  if (ab.length !== bb.length) return false;
  return timingSafeEqual(ab, bb);
}
