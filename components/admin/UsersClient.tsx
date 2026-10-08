"use client";

import { useEffect, useState } from "react";
import { UserPlus, ShieldCheck, Shield, Power, KeyRound } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Input, Label, Select } from "@/components/ui/Field";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";
import { api } from "@/lib/client-api";

interface UserRow {
  id: string;
  username: string;
  role: "ADMIN" | "VIEWER";
  isActive: boolean;
  mustChangePassword: boolean;
}

export function UsersClient({
  embedded = false,
  canResetPasswords = false,
  canManageRoles = false,
}: {
  embedded?: boolean;
  canResetPasswords?: boolean;
  canManageRoles?: boolean;
}) {
  const toast = useToast();
  const [users, setUsers] = useState<UserRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [createOpen, setCreateOpen] = useState(false);
  const [resetFor, setResetFor] = useState<UserRow | null>(null);

  const [nu, setNu] = useState("");
  const [np, setNp] = useState("");
  const [nr, setNr] = useState<"ADMIN" | "VIEWER">("VIEWER");
  const [busy, setBusy] = useState(false);
  const [resetPw, setResetPw] = useState("");

  async function load() {
    try {
      const res = await api.get<{ users: UserRow[] }>("/api/v1/users");
      setUsers(res.users);
    } catch (err) {
      toast.show((err as Error).message, "error");
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await api.post("/api/v1/users", {
        username: nu,
        password: np,
        role: canManageRoles ? nr : "VIEWER",
      });
      toast.show("تم إنشاء المستخدم", "success");
      setCreateOpen(false);
      setNu("");
      setNp("");
      setNr("VIEWER");
      load();
    } catch (err) {
      toast.show((err as Error).message, "error");
    } finally {
      setBusy(false);
    }
  }

  async function patch(id: string, data: object, msg: string) {
    try {
      await api.patch(`/api/v1/users/${id}`, data);
      toast.show(msg, "success");
      load();
    } catch (err) {
      toast.show((err as Error).message, "error");
    }
  }

  async function doReset(e: React.FormEvent) {
    e.preventDefault();
    if (!resetFor) return;
    setBusy(true);
    try {
      await api.patch(`/api/v1/users/${resetFor.id}`, { newPassword: resetPw });
      toast.show("تم تعيين كلمة مرور جديدة", "success");
      setResetFor(null);
      setResetPw("");
      load();
    } catch (err) {
      toast.show((err as Error).message, "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={embedded ? "" : "mx-auto max-w-3xl p-4"}>
      <div className="mb-4 flex items-center justify-between">
        {!embedded && <h1 className="text-xl font-bold">المستخدمون</h1>}
        {embedded && <div />}
        <Button size="sm" className="[@media(pointer:coarse)]:min-h-11" onClick={() => setCreateOpen(true)}>
          <UserPlus className="h-4 w-4" />
          مستخدم جديد
        </Button>
      </div>

      {loading ? (
        <p className="text-[var(--text-muted)]">جارٍ التحميل...</p>
      ) : (
        <div className="divide-y rounded-2xl border bg-[var(--surface)]">
          {users.map((u) => (
            <div key={u.id} className="flex flex-wrap items-center gap-3 p-3">
              <div className="flex-1">
                <div className="font-medium">
                  {u.username}
                  {!u.isActive && (
                    <span className="mr-2 text-xs text-red-500">(معطّل)</span>
                  )}
                </div>
                <div className="text-xs text-[var(--text-muted)]">
                  {u.role === "ADMIN" ? "مدير" : "مشاهد"}
                </div>
              </div>
              {canManageRoles && <button
                onClick={() =>
                  patch(
                    u.id,
                    { role: u.role === "ADMIN" ? "VIEWER" : "ADMIN" },
                    "تم تغيير الصلاحية",
                  )
                }
                className="inline-flex min-h-9 items-center rounded-lg border px-2.5 py-1.5 text-xs hover:bg-[var(--surface-2)] [@media(pointer:coarse)]:min-h-11"
              >
                {u.role === "ADMIN" ? (
                  <span className="flex items-center gap-1">
                    <Shield className="h-3.5 w-3.5" /> جعله مشاهدًا
                  </span>
                ) : (
                  <span className="flex items-center gap-1">
                    <ShieldCheck className="h-3.5 w-3.5" /> جعله مديرًا
                  </span>
                )}
              </button>}
              <button
                onClick={() =>
                  patch(u.id, { isActive: !u.isActive }, "تم التحديث")
                }
                className="inline-flex min-h-9 items-center rounded-lg border px-2.5 py-1.5 text-xs hover:bg-[var(--surface-2)] [@media(pointer:coarse)]:min-h-11"
              >
                <span className="flex items-center gap-1">
                  <Power className="h-3.5 w-3.5" />
                  {u.isActive ? "تعطيل" : "تفعيل"}
                </span>
              </button>
              {canResetPasswords && (
                <button
                  onClick={() => setResetFor(u)}
                  className="inline-flex min-h-9 items-center rounded-lg border px-2.5 py-1.5 text-xs hover:bg-[var(--surface-2)] [@media(pointer:coarse)]:min-h-11"
                >
                  <span className="flex items-center gap-1">
                    <KeyRound className="h-3.5 w-3.5" /> كلمة مرور
                  </span>
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="مستخدم جديد"
      >
        <form onSubmit={create} className="space-y-4">
          <div>
            <Label htmlFor="nu" required>
              اسم المستخدم
            </Label>
            <Input
              id="nu"
              value={nu}
              onChange={(e) => setNu(e.target.value)}
              autoComplete="off"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              className="ltr-nums"
              required
            />
          </div>
          <div>
            <Label htmlFor="np" required>
              كلمة المرور
            </Label>
            <Input
              id="np"
              type="password"
              autoComplete="new-password"
              value={np}
              onChange={(e) => setNp(e.target.value)}
              className="ltr-nums"
              required
            />
          </div>
          {canManageRoles ? (
            <div>
              <Label htmlFor="nr">الصلاحية</Label>
              <Select id="nr" value={nr} onChange={(e) => setNr(e.target.value as "ADMIN" | "VIEWER")}>
                <option value="VIEWER">مشاهد</option>
                <option value="ADMIN">مدير</option>
              </Select>
            </div>
          ) : (
            <p className="rounded-lg bg-[var(--surface-2)] px-3 py-2 text-sm text-[var(--text-muted)]">
              سيُنشأ المستخدم الجديد بصلاحية مشاهد.
            </p>
          )}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setCreateOpen(false)}>
              إلغاء
            </Button>
            <Button type="submit" loading={busy}>
              إنشاء
            </Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={!!resetFor}
        onClose={() => setResetFor(null)}
        title={`كلمة مرور جديدة: ${resetFor?.username ?? ""}`}
      >
        <form onSubmit={doReset} className="space-y-4">
          <div>
            <Label required>كلمة المرور الجديدة</Label>
            <Input
              type="password"
              autoComplete="new-password"
              value={resetPw}
              onChange={(e) => setResetPw(e.target.value)}
              className="ltr-nums"
              required
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setResetFor(null)}>
              إلغاء
            </Button>
            <Button type="submit" loading={busy}>
              حفظ
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
