import ExcelJS from "exceljs";
import { Readable } from "node:stream";
import { prisma } from "./db";
import { createPerson, updatePerson } from "./people";
import type { PersonInput } from "./validation";

export const IMPORT_COLUMNS = ["الاسم","الأب","الجد","العائلة","الكنية","الجنس","رقم الهوية","تاريخ الميلاد","الحالة","تاريخ الوفاة","رقم الجوال","الدولة","المقاطعة","المحافظة","المدينة","الحي","ملاحظات"] as const;
const aliases: Record<string,string> = { "رقم الهاتف":"رقم الجوال", "الهاتف":"رقم الجوال" };
const val=(x: unknown)=>String(x??"").trim();
export type ImportRow = { _row:number; status:string; candidates:{id:string;fullName:string;birthDate:string|null}[]; values:Record<string,string> };

export async function templateBuffer() {
 const wb=new ExcelJS.Workbook(); wb.creator="شجرة العائلة";
 const ws=wb.addWorksheet("الأشخاص",{views:[{rightToLeft:true,state:"frozen",ySplit:1}]});
 ws.addRow(IMPORT_COLUMNS); ws.getRow(1).font={bold:true}; ws.getRow(1).eachCell(c=>c.fill={type:"pattern",pattern:"solid",fgColor:{argb:"FF2A6F53"}});
 ws.getColumn(7).numFmt="@"; ws.getColumn(11).numFmt="@";
 const info=wb.addWorksheet("تعليمات",{views:[{rightToLeft:true}]});
 info.addRows([["template_version","1.0"],["الحقول المطلوبة","الاسم، الجنس"],["التاريخ","YYYY-MM-DD"],["الجنس","ذكر / أنثى"],["الحالة","حي / متوفى"],["الهاتف والهوية","كنص للحفاظ على 00"],["الرؤوس","لا تغيّر Headers قدر الإمكان"]]);
 return Buffer.from(await wb.xlsx.writeBuffer());
}
export async function parseImport(file: File): Promise<{headers:string[];unknown:string[];missing:string[];rows:ImportRow[]}> {
 const wb=new ExcelJS.Workbook(); const buf=Buffer.from(await file.arrayBuffer());
 if(file.name.toLowerCase().endsWith(".csv")) await wb.csv.read(Readable.from(buf) as never); else await wb.xlsx.load(buf as never);
 const ws=wb.worksheets[0]; if(!ws) throw new Error("الملف فارغ");
 const headers=(ws.getRow(1).values as unknown[]).slice(1).map(val).map(h=>aliases[h]??h);
 const unknown=headers.filter(h=>!IMPORT_COLUMNS.includes(h as typeof IMPORT_COLUMNS[number]));
 const missing=["الاسم","الجنس"].filter(h=>!headers.includes(h));
 const ids=new Map<string,number>(); const rows:ImportRow[]=[];
 ws.eachRow((row,num)=>{if(num===1)return; const values:Record<string,string>={}; let any=false; headers.forEach((h,i)=>{const v=val(row.getCell(i+1).text);values[h]=v;if(v)any=true});if(any)rows.push({_row:num,status:"شخص جديد",candidates:[],values})});
 for(const r of rows){const id=r.values["رقم الهوية"];if(id)ids.set(id,(ids.get(id)??0)+1);const name=r.values["الاسم"];const candidates=await prisma.person.findMany({where:{isArchived:false,OR:[...(id?[{nationalId:id}]:[]),...(name?[{fullName:{equals:name,mode:"insensitive" as const}}]:[])]},select:{id:true,fullName:true,birthDate:true},take:5});r.candidates=candidates.map(c=>({...c,birthDate:c.birthDate?.toISOString().slice(0,10)??null}));if(id&&(ids.get(id)??0)>1)r.status="تعارض: هوية مكررة داخل الملف";else if(candidates.length>1)r.status="عدة مطابقات محتملة";else if(candidates.length===1&&id&&candidates[0]?.fullName!==name)r.status="تعارض يحتاج مراجعة";else if(candidates.length===1)r.status="مطابق محتمل";}
 return {headers,unknown,missing,rows};
}
export function rowInput(r: Record<string,string>): PersonInput { const gender=r["الجنس"]==="أنثى"?"FEMALE":"MALE"; const lifeStatus=r["الحالة"]==="متوفى"?"DECEASED":"ALIVE"; return {firstName:r["الاسم"]||"",fatherName:r["الأب"]||null,grandfatherName:r["الجد"]||null,familyName:r["العائلة"]||null,kunya:r["الكنية"]||null,gender,nationalId:r["رقم الهوية"]||null,birthDate:r["تاريخ الميلاد"]||null,lifeStatus,deathDate:r["تاريخ الوفاة"]||null,phone:r["رقم الجوال"]||null,residence:null,country:r["الدولة"]||null,districtRegion:r["المقاطعة"]||null,governorate:r["المحافظة"]||null,city:r["المدينة"]||null,neighborhood:r["الحي"]||null,notes:r["ملاحظات"]||null}; }
export async function approveImport(adminId:string,filename:string,rows:{row:Record<string,string>;existingId?:string;fields?:string[]}[]) { let created=0,updated=0,skipped=0,conflicts=0; await prisma.$transaction(async tx=>{for(const item of rows){try{const input=rowInput(item.row);if(item.existingId){const old=await tx.person.findUnique({where:{id:item.existingId}});if(!old){skipped++;continue} const allowed=item.fields??[];const merged={...input,...Object.fromEntries(Object.entries(input).filter(([k])=>allowed.includes(k)).map(([k,v])=>[k,v]))} as PersonInput; await updatePerson(item.existingId,merged,tx);updated++}else{await createPerson(input,{isBranchRoot:true},tx);created++}}catch{conflicts++}} await tx.importBatch.create({data:{filename,adminUserId:adminId,rowCount:rows.length,newPeople:created,updatedPeople:updated,skipped,conflicts}})});return {created,updated,skipped,conflicts}; }
