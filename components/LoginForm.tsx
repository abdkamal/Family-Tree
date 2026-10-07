"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { api, ApiError } from "@/lib/client-api";
import { Button } from "@/components/ui/Button";
import { Input, Label } from "@/components/ui/Field";

export function LoginForm() {
  const router = useRouter();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await api.post<{
        user: { mustChangePassword: boolean };
      }>("/api/auth/login", { username, password });
      router.replace(res.user.mustChangePassword ? "/change-password" : "/");
      router.refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "تعذّر تسجيل الدخول");
    } finally {
      setLoading(false);
    }
  }

  return (
    <form
      action="/api/auth/login-form"
      method="post"
      onSubmit={onSubmit}
      className="space-y-4"
      noValidate
    >
      <div>
        <Label htmlFor="username" required>
          اسم المستخدم
        </Label>
        <Input
          id="username"
          name="username"
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          autoComplete="username"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          className="ltr-nums"
          required
        />
      </div>
      <div>
        <Label htmlFor="password" required>
          كلمة المرور
        </Label>
        <Input
          id="password"
          name="password"
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete="current-password"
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
        تسجيل الدخول
      </Button>
    </form>
  );
}
