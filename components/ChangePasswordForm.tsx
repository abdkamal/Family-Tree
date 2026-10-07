"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { api, ApiError } from "@/lib/client-api";
import { Button } from "@/components/ui/Button";
import { Input, Label } from "@/components/ui/Field";
import { useToast } from "@/components/ui/Toast";

export function ChangePasswordForm({
  forced,
  redirectTo = "/",
}: {
  forced?: boolean;
  redirectTo?: string;
}) {
  const router = useRouter();
  const toast = useToast();
  const [currentPassword, setCurrent] = useState("");
  const [newPassword, setNew] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (newPassword !== confirm) {
      setError("كلمتا المرور غير متطابقتين");
      return;
    }
    setLoading(true);
    try {
      await api.post("/api/auth/change-password", {
        currentPassword,
        newPassword,
      });
      toast.show("تم تغيير كلمة المرور", "success");
      router.replace(redirectTo);
      router.refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "تعذّر التغيير");
    } finally {
      setLoading(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4" noValidate>
      {forced && (
        <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-700">
          لأمان حسابك، يجب تغيير كلمة المرور الأولية قبل المتابعة.
        </p>
      )}
      <div>
        <Label htmlFor="cur" required>
          كلمة المرور الحالية
        </Label>
        <Input
          id="cur"
          type="password"
          value={currentPassword}
          onChange={(e) => setCurrent(e.target.value)}
          className="ltr-nums"
          required
        />
      </div>
      <div>
        <Label htmlFor="new" required>
          كلمة المرور الجديدة
        </Label>
        <Input
          id="new"
          type="password"
          autoComplete="new-password"
          value={newPassword}
          onChange={(e) => setNew(e.target.value)}
          className="ltr-nums"
          required
        />
        <p className="mt-1 text-xs text-[var(--text-muted)]">
          10 أحرف على الأقل.
        </p>
      </div>
      <div>
        <Label htmlFor="confirm" required>
          تأكيد كلمة المرور
        </Label>
        <Input
          id="confirm"
          type="password"
          autoComplete="new-password"
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
          className="ltr-nums"
          required
        />
      </div>
      {error && (
        <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-600">
          {error}
        </p>
      )}
      <Button type="submit" loading={loading} className="w-full">
        حفظ
      </Button>
    </form>
  );
}
