import { describe, expect, it } from "vitest";
import {
  ACCEPTED_PREVIOUS_SCHEMAS,
  BACKUP_SCHEMA,
  backupModels,
  previousBackupModels,
  v15BackupModels,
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
  EditRequestKind: "UPDATE",
};

function blank(
  models: { name: string; fields: { name: string; isList: boolean; isRequired: boolean; kind: string; type: string }[] }[],
  modelName: string,
  id: string,
) {
  const model = models.find((item) => item.name === modelName);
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
    const user = blank(previousBackupModels, "User", ADMIN_ID);
    user.username = "admin";
    user.role = "ADMIN";
    user.isActive = true;
    data.User = [user];
    const settings = blank(previousBackupModels, "AppSettings", "1");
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

  it("تستعيد نسخة v1.5.0 وتملأ النوع والحالة الاجتماعية", () => {
    expect(ACCEPTED_PREVIOUS_SCHEMAS[2]).toBeTruthy();
    expect(new Set(ACCEPTED_PREVIOUS_SCHEMAS).size).toBe(3);
    expect(ACCEPTED_PREVIOUS_SCHEMAS).not.toContain(BACKUP_SCHEMA);
    const father = "22222222-2222-4222-8222-222222222222";
    const child = "33333333-3333-4333-8333-333333333333";
    const wife = "44444444-4444-4444-8444-444444444444";
    const alone = "55555555-5555-4555-8555-555555555555";
    const data: Record<string, Record<string, unknown>[]> = {};
    for (const model of v15BackupModels) data[model.name] = [];
    const user = blank(v15BackupModels, "User", ADMIN_ID);
    user.username = "admin";
    user.role = "ADMIN";
    user.isActive = true;
    data.User = [user];
    const settings = blank(v15BackupModels, "AppSettings", "1");
    settings.id = 1;
    data.AppSettings = [settings];
    data.Person = [father, child, wife, alone].map((id) => blank(v15BackupModels, "Person", id));
    const parentLink = blank(v15BackupModels, "ParentChild", "66666666-6666-4666-8666-666666666666");
    parentLink.parentId = father;
    parentLink.childId = child;
    parentLink.parentRole = "FATHER";
    data.ParentChild = [parentLink];
    const spouse = blank(v15BackupModels, "SpouseRelation", "77777777-7777-4777-8777-777777777777");
    spouse.personAId = father;
    spouse.personBId = wife;
    data.SpouseRelation = [spouse];
    const request = blank(v15BackupModels, "EditRequest", "88888888-8888-4888-8888-888888888888");
    request.personId = father;
    request.payload = {};
    expect(request).not.toHaveProperty("kind");
    data.EditRequest = [request];

    const upgraded = validateSnapshot({
      format: "family-tree-backup",
      formatVersion: 1,
      schema: ACCEPTED_PREVIOUS_SCHEMAS[2],
      createdAt: NOW,
      appVersion: "1.5.0",
      data,
      photos: [],
    });
    const byId = new Map(upgraded.data.Person.map((row) => [row.id, row]));
    expect(byId.get(father)?.maritalStatus).toBe("MARRIED");
    expect(byId.get(wife)?.maritalStatus).toBe("MARRIED");
    expect(byId.get(child)?.maritalStatus).toBeNull();
    expect(byId.get(alone)?.maritalStatus).toBeNull();
    expect(byId.get(father)?.maritalStatusManual).toBe(false);
    expect(upgraded.data.EditRequest[0]?.kind).toBe("UPDATE");
    expect(upgraded.data.EditRequest[0]?.personId).toBe(father);
  });

  it("يبقي حقول المخطط الحالي كما هي", () => {
    const personId = "99999999-9999-4999-8999-999999999999";
    const data: Record<string, Record<string, unknown>[]> = {};
    for (const model of backupModels) data[model.name] = [];
    const user = blank(backupModels, "User", ADMIN_ID);
    user.username = "admin";
    user.role = "ADMIN";
    user.isActive = true;
    data.User = [user];
    const settings = blank(backupModels, "AppSettings", "1");
    settings.id = 1;
    data.AppSettings = [settings];
    const person = blank(backupModels, "Person", personId);
    person.maritalStatus = "SINGLE";
    person.maritalStatusManual = true;
    data.Person = [person];
    const request = blank(backupModels, "EditRequest", "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa");
    request.kind = "NEW_MEMBER";
    request.personId = null;
    request.payload = {};
    data.EditRequest = [request];
    const upgraded = validateSnapshot({
      format: "family-tree-backup",
      formatVersion: 1,
      schema: BACKUP_SCHEMA,
      createdAt: NOW,
      appVersion: "1.6.0",
      data,
      photos: [],
    });
    expect(upgraded.data.Person[0]?.maritalStatus).toBe("SINGLE");
    expect(upgraded.data.Person[0]?.maritalStatusManual).toBe(true);
    expect(upgraded.data.EditRequest[0]?.kind).toBe("NEW_MEMBER");
    expect(upgraded.data.EditRequest[0]?.personId).toBeNull();
  });
});
