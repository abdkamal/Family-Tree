import { redirect } from "next/navigation";
import { getCurrentUser } from "./session";
import type { SessionUser } from "./auth";

/**
 * حارس الصفحات الخادمة: يجب استدعاؤه في كل صفحة تقرأ بيانات أو تعرض واجهة محمية.
 * لا نعتمد على layout وحده — Next قد يتخطّى الـ layout في العرض الجزئي.
 */
export async function requirePageUser(
  opts: { admin?: boolean } = {},
): Promise<SessionUser> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (user.mustChangePassword) redirect("/change-password");
  if (opts.admin && user.role !== "ADMIN") redirect("/");
  return user;
}
