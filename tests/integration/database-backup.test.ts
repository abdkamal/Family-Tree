import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { prisma } from "@/lib/db";
import { exportDatabase, importDatabase, listDatabaseBackups, readDatabaseBackup } from "@/lib/database-backup";
import { ACCEPTED_PREVIOUS_SCHEMAS, backupHash, decodeSnapshot, encodeSnapshot } from "@/lib/database-backup-format";
import { dbTestsAllowed } from "./guard";

let storage = "";
let previousStorage: string | undefined;
let photoId = "";
let rootId = "";
let originalPhoto: Buffer;
describe.skipIf(!dbTestsAllowed)("portable database backup on an isolated PostgreSQL database", () => {
  beforeAll(async () => {
    previousStorage = process.env.STORAGE_DIR;
    storage = await fs.mkdtemp(path.join(os.tmpdir(), "database-backup-test-"));
    process.env.STORAGE_DIR = storage;
  });
  beforeEach(async () => {
    await prisma.auditLog.deleteMany(); await prisma.importBatch.deleteMany(); await prisma.session.deleteMany();
    await prisma.parentChild.deleteMany(); await prisma.spouseRelation.deleteMany(); await prisma.explicitSiblingRelation.deleteMany();
    await prisma.appSettings.deleteMany(); await prisma.person.deleteMany(); await prisma.user.deleteMany();
    await fs.rm(storage, {recursive: true, force: true});
    await fs.mkdir(path.join(storage, "uploads"), {recursive: true});
    const user = await prisma.user.create({data:{username:"admin",passwordHash:"test-hash-for-roundtrip",role:"ADMIN"}});
    photoId = randomUUID();
    originalPhoto = await sharp({create:{width:2,height:2,channels:3,background:"red"}}).webp().toBuffer();
    await fs.writeFile(path.join(storage,"uploads",photoId+".webp"),originalPhoto);
    const root=await prisma.person.create({data:{firstName:"أحمد",fullName:"أحمد أبوعون",fullNameSearch:"احمد ابوعون",fullNameCompactSearch:"احمدابوعون",gender:"MALE",nationalId:"test-id",photoId,birthDate:new Date("1960-01-02T00:00:00Z")}});
    rootId=root.id;
    const child=await prisma.person.create({data:{firstName:"محمد",fullName:"محمد أحمد أبوعون",fullNameSearch:"محمد احمد ابوعون",fullNameCompactSearch:"محمداحمدابوعون",gender:"MALE",treeParentId:root.id}});
    await prisma.parentChild.create({data:{parentId:root.id,childId:child.id,parentRole:"FATHER"}});
    await prisma.appSettings.create({data:{id:1,rootPersonId:root.id,title:"شجرة الاختبار",cardColors:{deceased:"#ff0000"}}});
    await prisma.importBatch.create({data:{filename:"fixture.xlsx",adminUserId:user.id,rowCount:2}});
    await prisma.auditLog.create({data:{actorUserId:user.id,action:"تهيئة",entityType:"test",summary:"fixture"}});
    await prisma.session.create({data:{userId:user.id,token:"not-restorable",expiresAt:new Date(Date.now()+100000)}});
  });
  afterAll(async () => {
    if (previousStorage === undefined) delete process.env.STORAGE_DIR;
    else process.env.STORAGE_DIR = previousStorage;
    if (storage) await fs.rm(storage, { recursive: true, force: true });
    await prisma.$disconnect();
  });
  it("round-trips people, links, settings, accounts, history and images; invalidates sessions", async () => {
    const exported=await exportDatabase();
    const snapshot=decodeSnapshot(exported.bytes);
    expect(snapshot.data.Person).toHaveLength(2);
    expect(snapshot.photos).toHaveLength(1);
    await prisma.person.update({where:{id:rootId},data:{firstName:"اسم بعد التصدير"}});
    const result=await importDatabase(exported.bytes,backupHash(exported.bytes),{username:"admin"});
    expect((await prisma.person.findUniqueOrThrow({where:{id:rootId}})).firstName).toBe("أحمد");
    expect(await prisma.parentChild.count()).toBe(1);
    expect(await prisma.person.count({where:{treeParentId:rootId}})).toBe(1);
    expect((await prisma.appSettings.findUniqueOrThrow({where:{id:1}})).cardColors).toEqual({deceased:"#ff0000"});
    expect(await prisma.importBatch.count()).toBe(1);
    expect(await prisma.auditLog.count()).toBe(2);
    expect(await prisma.session.count()).toBe(0);
    const safety=decodeSnapshot(await readDatabaseBackup(result.safetyBackup));
    expect(safety.data.Person.find((p)=>p.id===rootId)?.firstName).toBe("اسم بعد التصدير");
    expect(await fs.readFile(path.join(storage,"uploads",photoId+".webp"))).toEqual(originalPhoto);
  });
  it("round-trips marital status and restores an older backup without the columns", async () => {
    await prisma.person.update({ where: { id: rootId }, data: { maritalStatus: "WIDOWED", maritalStatusManual: true } });
    const exported = await exportDatabase();
    const snapshot = decodeSnapshot(exported.bytes);
    const stored = snapshot.data.Person.find((person) => person.id === rootId);
    expect(stored?.maritalStatus).toBe("WIDOWED");
    expect(stored?.maritalStatusManual).toBe(true);
    await prisma.person.update({ where: { id: rootId }, data: { maritalStatus: "SINGLE", maritalStatusManual: false } });
    await importDatabase(exported.bytes, backupHash(exported.bytes), { username: "admin" });
    const restored = await prisma.person.findUniqueOrThrow({ where: { id: rootId } });
    expect(restored.maritalStatus).toBe("WIDOWED");
    expect(restored.maritalStatusManual).toBe(true);

    const people = snapshot.data.Person.map((person) => {
      const copy = { ...person };
      delete copy.maritalStatus;
      delete copy.maritalStatusManual;
      return copy;
    });
    const bytes = encodeSnapshot({
      ...snapshot,
      schema: ACCEPTED_PREVIOUS_SCHEMAS[1]!,
      data: { ...snapshot.data, Person: people },
    });
    await importDatabase(bytes, backupHash(bytes), { username: "admin" });
    const legacy = await prisma.person.findUniqueOrThrow({ where: { id: rootId } });
    expect(legacy.maritalStatus).toBe("MARRIED");
    expect(legacy.maritalStatusManual).toBe(false);
  });

  it("يعيد تعبئة المتزوج بعد إدراج نسخة حالية بلا حالة", async () => {
    const exported = await exportDatabase();
    const snapshot = decodeSnapshot(exported.bytes);
    const people = snapshot.data.Person.map((person) => ({
      ...person,
      maritalStatus: null,
      maritalStatusManual: false,
    }));
    const bytes = encodeSnapshot({
      ...snapshot,
      data: { ...snapshot.data, Person: people },
    });
    await importDatabase(bytes, backupHash(bytes), { username: "admin" });
    const parent = await prisma.person.findUniqueOrThrow({ where: { id: rootId } });
    const child = await prisma.person.findFirstOrThrow({ where: { treeParentId: rootId } });
    expect(parent.maritalStatus).toBe("MARRIED");
    expect(parent.maritalStatusManual).toBe(false);
    expect(child.maritalStatus).toBeNull();
    expect(child.maritalStatusManual).toBe(false);
  });

  it("preserves existing image bytes when an imported image reuses the same identifier", async () => {
    const exported=await exportDatabase();
    const currentPhoto=await sharp({create:{width:2,height:2,channels:3,background:"blue"}}).webp().toBuffer();
    await fs.writeFile(path.join(storage,"uploads",photoId+".webp"),currentPhoto);
    await importDatabase(exported.bytes,backupHash(exported.bytes),{username:"admin"});
    const imported=await prisma.person.findUniqueOrThrow({where:{id:rootId}});
    expect(imported.photoId).not.toBe(photoId);
    expect(await fs.readFile(path.join(storage,"uploads",imported.photoId+".webp"))).toEqual(originalPhoto);
    expect(await fs.readFile(path.join(storage,"uploads",photoId+".webp"))).toEqual(currentPhoto);
  });
  it("rolls back all deletes after a database constraint failure and retains the safety copy", async () => {
    const exported=await exportDatabase();
    const bad=decodeSnapshot(exported.bytes);
    bad.data.Person.push({...bad.data.Person.find((p)=>p.id===rootId)!,id:randomUUID()});
    const bytes=encodeSnapshot(bad);
    await prisma.person.update({where:{id:rootId},data:{firstName:"لا تحذفني"}});
    await expect(importDatabase(bytes,backupHash(bytes),{username:"admin"})).rejects.toThrow(/بقيت البيانات/);
    expect(await prisma.person.count()).toBe(2);
    expect((await prisma.person.findUniqueOrThrow({where:{id:rootId}})).firstName).toBe("لا تحذفني");
    expect(await prisma.session.count()).toBe(1);
    expect((await listDatabaseBackups()).filter((b)=>b.safetyCopy)).toHaveLength(1);
  });
  it("refuses damaged, changed, cyclic and path-traversal backups before changing records", async () => {
    const exported=await exportDatabase();
    await expect(importDatabase(exported.bytes,"0".repeat(64),{username:"admin"})).rejects.toThrow(/تغير/);
    const bad=decodeSnapshot(exported.bytes);
    bad.photos[0]!.name="../../outside.webp";
    let bytes=encodeSnapshot(bad);
    await expect(importDatabase(bytes,backupHash(bytes),{username:"admin"})).rejects.toThrow(/غير صالح/);
    const cyclic=decodeSnapshot(exported.bytes);
    cyclic.data.Person.find((p)=>p.id===rootId)!.treeParentId=cyclic.data.Person.find((p)=>p.id!==rootId)!.id;
    bytes=encodeSnapshot(cyclic);
    await expect(importDatabase(bytes,backupHash(bytes),{username:"admin"})).rejects.toThrow(/دورة/);
    expect(await prisma.person.count()).toBe(2);
    expect((await listDatabaseBackups()).filter((b)=>b.safetyCopy)).toHaveLength(0);
  });
  it("does not begin replacement if a safety backup cannot be saved", async () => {
    const exported=await exportDatabase();
    await fs.rm(path.join(storage,"backups"),{recursive:true,force:true});
    await fs.writeFile(path.join(storage,"backups"),"simulate an unwritable backup destination");
    await expect(importDatabase(exported.bytes,backupHash(exported.bytes),{username:"admin"})).rejects.toThrow();
    expect(await prisma.person.count()).toBe(2);
    expect(await prisma.session.count()).toBe(1);
  });
});
