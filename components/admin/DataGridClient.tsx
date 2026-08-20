"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { api } from "@/lib/client-api";
import { Button } from "@/components/ui/Button";

type Person = { id:string; fullName:string; firstName:string|null; fatherName:string|null; grandfatherName:string|null; familyName:string|null; kunya:string|null; gender:"MALE"|"FEMALE"; nationalId:string|null; birthDate:string|null; lifeStatus:"ALIVE"|"DECEASED"; deathDate:string|null; phone:string|null; country:string|null; districtRegion:string|null; governorate:string|null; city:string|null; neighborhood:string|null };
const columns: (keyof Person)[] = ["fullName","firstName","fatherName","grandfatherName","familyName","kunya","gender","nationalId","birthDate","lifeStatus","deathDate","phone","country","districtRegion","governorate","city","neighborhood"];
const labels: Partial<Record<keyof Person,string>> = { fullName:"الاسم الكامل",firstName:"الاسم",fatherName:"الأب",grandfatherName:"الجد",familyName:"العائلة",kunya:"الكنية",gender:"الجنس",nationalId:"رقم الهوية",birthDate:"الميلاد",lifeStatus:"الحالة",deathDate:"الوفاة",phone:"الهاتف",country:"الدولة",districtRegion:"المقاطعة",governorate:"المحافظة",city:"المدينة",neighborhood:"الحي" };
export function DataGridClient() {
 const [people,setPeople]=useState<Person[]>([]),[q,setQ]=useState(""),[visible,setVisible]=useState(new Set(columns)),[loading,setLoading]=useState(true);
 const load=useCallback(async()=>{setLoading(true);try{setPeople((await api.get<{people:Person[]}>(`/api/v1/people?grid=1&q=${encodeURIComponent(q)}`)).people)}finally{setLoading(false)}},[q]);
 useEffect(()=>{void load()},[load]);
 async function save(p:Person,key:keyof Person,value:string){
   const payload={ firstName:p.firstName??"",fatherName:p.fatherName,grandfatherName:p.grandfatherName,familyName:p.familyName,kunya:p.kunya,gender:p.gender,nationalId:p.nationalId,birthDate:p.birthDate?.slice(0,10)??null,lifeStatus:p.lifeStatus,deathDate:p.deathDate?.slice(0,10)??null,phone:p.phone,country:p.country,districtRegion:p.districtRegion,governorate:p.governorate,city:p.city,neighborhood:p.neighborhood,notes:null } as Record<string,unknown>;
   payload[key]=value || null; if(key==="gender"||key==="lifeStatus") payload[key]=value;
   await api.patch(`/api/v1/people/${p.id}`,payload); await load();
 }
 return <div className="h-full overflow-auto p-4">
   <div className="mb-3 flex flex-wrap gap-2"><input className="rounded border px-3 py-2" value={q} onChange={e=>setQ(e.target.value)} placeholder="بحث"/><Button onClick={()=>void load()}>بحث</Button><Link className="rounded bg-brand-600 px-3 py-2 text-white" href="/import">استيراد البيانات</Link></div>
   <details className="mb-3"><summary>إظهار/إخفاء الأعمدة</summary>{columns.map(c=><label key={c} className="ml-3 inline-flex gap-1"><input type="checkbox" checked={visible.has(c)} onChange={()=>setVisible(s=>{const n=new Set(s);if(n.has(c))n.delete(c);else n.add(c);return n;})}/>{labels[c]}</label>)}</details>
   {loading?<p>جارٍ التحميل…</p>:<table className="min-w-max border-collapse text-sm"><thead className="sticky top-0 bg-[var(--surface)]"><tr>{columns.filter(c=>visible.has(c)).map(c=><th key={c} className="border p-2 text-right">{labels[c]}</th>)}<th className="border p-2">الشجرة</th></tr></thead><tbody>{people.map(p=><tr key={p.id}>{columns.filter(c=>visible.has(c)).map(c=><td key={c} className="border p-1">{c==="fullName"?<span>{p.fullName}</span>:<input dir={c==="phone"||c==="nationalId"||c==="birthDate"||c==="deathDate"?"ltr":undefined} className="w-32 bg-transparent px-1" value={String(p[c]??"")} onBlur={e=>void save(p,c,e.target.value)} />}</td>)}<td className="border p-1"><Link className="text-brand-700 underline" href={`/?person=${p.id}`}>فتح</Link></td></tr>)}</tbody></table>}
 </div>;
}
