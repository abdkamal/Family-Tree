import { describe, expect, it } from "vitest";
import {
  ACCEPTED_PREVIOUS_SCHEMAS,
  BACKUP_SCHEMA,
  previousBackupModels,
  validateSnapshot,
  DatabaseBackupError,
} from "@/lib/database-backup-format";

const NOW = "2020-01-01T00:00:00.000Z";
const ADMIN_ID = "11111111-1111-4111-8111-111111111111";

const ENUM_DEFAULT: Record<string, string> = {
  Gender: "MALE",
  LifeStatus: "ALIVE",
  ParentRole: "FATHER",
  UserRole: "ADMIN",
  KunyaMode: "AUTO",
  EducationLevel: "BACHELOR",
  EditRequestStatus: "PENDING",
};

function blank(modelName: string, id: string) {
  const model = previousBackupModels.find((item) => item.name === modelName);
  if (!model) throw new Error(modelName);
  const row: Record<string, unknown> = {};
  for (const field of model.fields) {
    if (field.isList) {
      row[field.name] = [];
      continue;
    }
    if (!field.isRequired) {
      row[field.name] = null;
      continue;
    }
    if (field.kind === "enum") row[field.name] = ENUM_DEFAULT[field.type] ?? "ADMIN";
    else if (field.type === "String") row[field.name] = field.name === "id" ? id : "x";
    else if (field.type === "Boolean") row[field.name] = false;
    else if (field.type === "Int") row[field.name] = field.name === "id" ? 1 : 0;
    else if (field.type === "Float") row[field.name] = 0;
    else if (field.type === "DateTime") row[field.name] = NOW;
    else row[field.name] = null;
  }
  return row;
}

describe("نسخ ما قبل نموذج العائلة", () => {
  it("تستعيد الملف القديم وتغلق النموذج وتفرّغ الطلبات", () => {
    expect(ACCEPTED_PREVIOUS_SCHEMAS[0]).toBeTruthy();
    expect(ACCEPTED_PREVIOUS_SCHEMAS[0]).not.toBe(BACKUP_SCHEMA);
    const data: Record<string, Record<string, unknown>[]> = {};
    for (const model of previousBackupModels) data[model.name] = [];
    const user = blank("User", ADMIN_ID);
    user.username = "admin";
    user.role = "ADMIN";
    user.isActive = true;
    data.User = [user];
    const settings = blank("AppSettings", "1");
    settings.id = 1;
    data.AppSettings = [settings];
    expect(settings).not.toHaveProperty("publicFormEnabled");

    const upgraded = validateSnapshot({
      format: "family-tree-backup",
      formatVersion: 1,
      schema: ACCEPTED_PREVIOUS_SCHEMAS[0],
      createdAt: NOW,
      appVersion: "1.4.0",
      data,
      photos: [],
    });
    expect(upgraded.schema).toBe(BACKUP_SCHEMA);
    expect(upgraded.data.AppSettings[0]?.publicFormEnabled).toBe(false);
    expect(upgraded.data.AppSettings[0]?.publicFormMessage).toBeNull();
    expect(upgraded.data.EditRequest).toEqual([]);
    expect(() => validateSnapshot({ ...upgraded, schema: "0".repeat(64) })).toThrow(DatabaseBackupError);
  });
});
