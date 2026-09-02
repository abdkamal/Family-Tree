import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("@/lib/session", () => ({getCurrentUser: vi.fn()}));
import { getCurrentUser } from "@/lib/session";
import { requireDatabaseAdmin } from "@/lib/database-backup-api";
import { decodeSnapshot } from "@/lib/database-backup-format";
const session = vi.mocked(getCurrentUser);
const request = (headers: HeadersInit = {"x-familytree-backup": "1"}) => new Request("http://localhost:8090/api/v1/database/import", {method: "POST", headers});
beforeEach(() => session.mockReset());
describe("database backup access", () => {
  it("rejects unauthenticated and viewer access", async () => {
    session.mockResolvedValue(null);
    await expect(requireDatabaseAdmin()).rejects.toMatchObject({status: 401});
    session.mockResolvedValue({id:"viewer",username:"viewer",role:"VIEWER",mustChangePassword:false});
    await expect(requireDatabaseAdmin()).rejects.toMatchObject({status: 403});
  });
  it("reserves full database copies for the admin account", async () => {
    session.mockResolvedValue({id:"other",username:"manager",role:"ADMIN",mustChangePassword:false});
    await expect(requireDatabaseAdmin()).rejects.toMatchObject({status: 403});
    session.mockResolvedValue({id:"root",username:"admin",role:"ADMIN",mustChangePassword:false});
    await expect(requireDatabaseAdmin(request())).resolves.toMatchObject({username:"admin"});
  });
  it("rejects cross-site writes and initial passwords", async () => {
    session.mockResolvedValue({id:"root",username:"admin",role:"ADMIN",mustChangePassword:false});
    await expect(requireDatabaseAdmin(request({}))).rejects.toMatchObject({status:403});
    await expect(requireDatabaseAdmin(request({"x-familytree-backup":"1","sec-fetch-site":"cross-site"}))).rejects.toMatchObject({status:403});
    session.mockResolvedValue({id:"root",username:"admin",role:"ADMIN",mustChangePassword:true});
    await expect(requireDatabaseAdmin(request())).rejects.toMatchObject({status:403});
  });
  it("rejects damaged and unrelated backup files before accessing a database", () => {
    expect(() => decodeSnapshot(Buffer.from("not a backup"))).toThrow(/صالح/);
    expect(() => decodeSnapshot(Buffer.alloc(0))).toThrow(/حجم/);
  });
});
