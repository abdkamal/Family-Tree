import ExcelJS from "exceljs";
import { Readable } from "node:stream";
import { prisma } from "./db";
import { createPerson, updatePerson } from "./people";
import { AppError } from "./api";
import type { PersonInput } from "./validation";

export const IMPORT_COLUMNS = ["الاسم","الأب","الجد","العائلة","الكنية","الجنس","رقم الهوية","تاريخ الميلاد","الحالة","تاريخ الوفاة","رقم الجوال","رقم الواتساب","الدولة","المقاطعة","المحافظة","المدينة","الحي","ملاحظات"] as const;
const aliases: Record<string,string> = { "رقم الهاتف":"رقم الجوال", "الهاتف":"رقم الجوال" };
const val=(x: unknown)=>String(x??"").trim();
export type Candidate={id:string;fullName:string;birthDate:string|null;nationalId:string|null};
export type ImportRow={_row:number;status:string;candidates:Candidate[];values:Record<string,string>;requiresChoice:boolean};

export async function templateBuffer() { const wb=new ExcelJS.Workbook(); wb.creator="شجرة العائلة"; const ws=wb.addWorksheet("الأشخاص",{views:[{rightToLeft:true,state:"frozen",ySplit:1}]}); ws.addRow(IMPORT_COLUMNS); ws.getRow(1).font={bold:true}; ws.getRow(1).eachCell(c=>c.fill={type:"pattern",pattern:"solid",fgColor:{argb:"FF2A6F53"}}); ws.getColumn(7).numFmt="@"; ws.getColumn(11).numFmt="@"; const info=wb.addWorksheet("تعليمات",{views:[{rightToLeft:true}]}); info.addRows([["template_version","1.2"],["الحقول المطلوبة","الاسم، الجنس"],["التاريخ","YYYY-MM-DD"],["مراجعة المطابقة","الاسم وحده لا يحدّث أي شخص تلقائيًا"]]); return Buffer.from(await wb.xlsx.writeBuffer()); }

export async function parseImport(file: File): Promise<{headers:string[];unknown:string[];missing:string[];rows:ImportRow[]}> {
 const wb=new ExcelJS.Workbook(); const buf=Buffer.from(await file.arrayBuffer()); if(file.name.toLowerCase().endsWith(".csv")) await wb.csv.read(Readable.from(buf) as never); else await wb.xlsx.load(buf as never); const ws=wb.worksheets[0]; if(!ws) throw new AppError("الملف فارغ");
 const headers=(ws.getRow(1).values as unknown[]).slice(1).map(val).map(h=>aliases[h]??h); const unknown=headers.filter(h=>!IMPORT_COLUMNS.includes(h as typeof IMPORT_COLUMNS[number])); const missing=["الاسم","الجنس"].filter(h=>!headers.includes(h)); const rows:ImportRow[]=[];
 ws.eachRow((row,num)=>{if(num===1)return;const values:Record<string,string>={};let any=false;headers.forEach((h,i)=>{const v=val(row.getCell(i+1).text);values[h]=v;if(v)any=true});if(any)rows.push({_row:num,status:"شخص جديد",candidates:[],values,requiresChoice:false})});
 const idRows=new Map<string,ImportRow[]>(); for(const r of rows){const id=r.values["رقم الهوية"];if(id)(idRows.get(id)??idRows.set(id,[]).get(id)!).push(r)}
 for(const duplicate of idRows.values()) if(duplicate.length>1) for(const r of duplicate){r.status="تعارض: هوية مكررة داخل الملف";r.requiresChoice=true}
 for(const r of rows){if(r.status.startsWith("تعارض"))continue;const id=r.values["رقم الهوية"],name=r.values["الاسم"],dob=r.values["تاريخ الميلاد"]; const candidates=await prisma.person.findMany({where:{isArchived:false,OR:[...(id?[{nationalId:id}]:[]),...(name?[{fullName:{equals:name,mode:"insensitive" as const}}]:[])]},select:{id:true,fullName:true,birthDate:true,nationalId:true},take:10}); r.candidates=candidates.map(c=>({...c,birthDate:c.birthDate?.toISOString().slice(0,10)??null})); const idMatches=id?candidates.filter(c=>c.nationalId===id):[];
   if(idMatches.length>1){r.status="تعارض: رقم الهوية مكرر في قاعدة البيانات";r.requiresChoice=true}
   else if(idMatches.length===1){const c=idMatches[0]!; if((name&&c.fullName!==name)||(dob&&c.birthDate?.toISOString().slice(0,10)!==dob)){r.status="تعارض يحتاج مراجعة";r.requiresChoice=true}else{r.status="مطابقة قوية بالهوية";r.requiresChoice=false}}
   else if(candidates.length>1){r.status="عدة مطابقات محتملة";r.requiresChoice=true}
   else if(candidates.length===1){r.status=dob&&candidates[0]!.birthDate?.toISOString().slice(0,10)===dob?"مطابقة محتملة: الاسم وتاريخ الميلاد":"مطابقة محتملة بالاسم";r.requiresChoice=true}
 }
 return {headers,unknown,missing,rows};
}

export function rowInput(r: Record<string,string>): PersonInput { const gender=r["الجنس"]==="أنثى"?"FEMALE":"MALE";const lifeStatus=r["الحالة"]==="متوفى"?"DECEASED":"ALIVE";return {firstName:r["الاسم"]||"",fatherName:r["الأب"]||null,grandfatherName:r["الجد"]||null,familyName:r["العائلة"]||null,kunya:r["الكنية"]||null,gender,nationalId:r["رقم الهوية"]||null,birthDate:r["تاريخ الميلاد"]||null,lifeStatus,deathDate:r["تاريخ الوفاة"]||null,phone:r["رقم الجوال"]||null,whatsapp:r["رقم الواتساب"]||null,residence:null,country:r["الدولة"]||null,districtRegion:r["المقاطعة"]||null,governorate:r["المحافظة"]||null,city:r["المدينة"]||null,neighborhood:r["الحي"]||null,notes:r["ملاحظات"]||null}; }
const fieldNames = ["firstName","fatherName","grandfatherName","familyName","kunya","gender","nationalId","birthDate","lifeStatus","deathDate","phone","country","districtRegion","governorate","city","neighborhood","notes"] as const;
const importFieldByHeader: Record<string, string> = { "الاسم":"firstName", "الأب":"fatherName", "الجد":"grandfatherName", "العائلة":"familyName", "الكنية":"kunya", "الجنس":"gender", "رقم الهوية":"nationalId", "تاريخ الميلاد":"birthDate", "الحالة":"lifeStatus", "تاريخ الوفاة":"deathDate", "رقم الجوال":"phone", "رقم الواتساب":"whatsapp", "الدولة":"country", "المقاطعة":"districtRegion", "المحافظة":"governorate", "المدينة":"city", "الحي":"neighborhood", "ملاحظات":"notes" };
export type Approval={row:Record<string,string>;existingId?:string;approvedFields?:Record<string,boolean>;skip?:boolean};
export async function approveImport(adminId:string,filename:string,rows:Approval[]) { let created=0,updated=0,skipped=0,conflicts=0; await prisma.$transaction(async tx=>{for(const item of rows){if(item.skip){skipped++;continue}try{const input=rowInput(item.row);if(item.existingId){const old=await tx.person.findUnique({where:{id:item.existingId}});if(!old){skipped++;continue}const approved=item.approvedFields??{};const merged={...input} as Record<string,unknown>;const oldValues={...old,birthDate:old.birthDate?.toISOString().slice(0,10)??null,deathDate:old.deathDate?.toISOString().slice(0,10)??null};for(const key of fieldNames){const incoming=Object.entries(importFieldByHeader).find(([,field])=>field===key)?.[0];if(!approved[key] || !incoming || !item.row[incoming]) merged[key]=(oldValues as unknown as Record<string,unknown>)[key]??null;}await updatePerson(item.existingId,merged as PersonInput,tx);updated++}else{await createPerson(input,{isBranchRoot:true},tx);created++}}catch{conflicts++}}await tx.importBatch.create({data:{filename,adminUserId:adminId,rowCount:rows.length,newPeople:created,updatedPeople:updated,skipped,conflicts,status:conflicts?"COMPLETED_WITH_CONFLICTS":"COMPLETED"}})});return {created,updated,skipped,conflicts}; }
