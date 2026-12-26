import type { Json } from '@/integrations/supabase/types';
export type Payload = { [key: string]: Json | undefined };
export type Workspace = {id:string; name:string; expires_at:string; ai_calls:number};
export type Opportunity = {id:string; title:string; kind:string; status:string; version:number; details:Json; updated_at:string; workspace_id:string};
export type Item = {id:string; kind:string; payload:Json; version:number; opportunity_id:string|null; created_at:string};
export function obj(value:Json|undefined):Payload { return value && typeof value==='object' && !Array.isArray(value) ? value : {}; }
export function text(value:Json|undefined):string { return typeof value==='string' ? value : ''; }
export function yes(value:Json|undefined):boolean {return value===true;}
export function download(content:string,name:string,type='text/plain'){const u=URL.createObjectURL(new Blob([content],{type}));const a=document.createElement('a');a.href=u;a.download=name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),30000);}
export function csv(rows:string[][]){return rows.map(r=>r.map(v=>'"'+(/^[=+@\-\t\r]/.test(v)?"'":'')+v.replaceAll('"','""')+'"').join(',')).join('\r\n');}
export const roles=['Manager','Contributor','Reviewer','Approver','Workspace Admin'];
export const frozenStates=['Submitted','Acknowledged','Under Consideration','Awarded','Unsuccessful','Withdrawn'];
export const isActive=(i:Item)=>!yes(obj(i.payload)['inactive']);
const isExcluded=(i:Item)=>{const p=obj(i.payload);return text(p['status'])==='Not Applicable'&&text(p['level'])!=='Mandatory'&&text(p['rationale']).trim().length>=10&&yes(p['confirmed']);};
export function wordCount(value:string){return value.trim()?value.trim().split(/\s+/).length:0;}
/** Proof counts only when a reviewer approved it, it is valid, and it is still valid on the day it is needed. */
export function proofOk(requirement:Item,items:Item[],deadline:string,now=Date.now()){
 const id=text(obj(requirement.payload)['evidenceId']),due=Date.parse(deadline),needed=new Date(Math.max(Number.isNaN(due)?now:due,now)).toISOString().slice(0,10);
 return items.some(e=>{const p=obj(e.payload);return e.id===id&&e.kind==='evidence'&&yes(p['approved'])&&text(p['validity'])==='Valid'&&!yes(p['withdrawn'])&&(!text(p['validUntil'])||text(p['validUntil'])>=needed);});
}
export const blockerTab:Record<string,string>={'Confirm the requirement baseline':'Readiness','Confirm source completeness':'Readiness','Finish source analysis':'Sources','Review addendum impact':'Sources','Add and confirm requirements':'Compliance','Resolve applicability and requirement confirmation':'Compliance','Satisfy every mandatory requirement':'Compliance','Review required evidence and validity':'Studio','Review current proposal sections':'Studio','Resolve blocking comments':'Team','Complete the budget within the confirmed ceiling':'Studio','Confirm eligibility, channel, future deadline and preparation checks':'Readiness'};
/** Mirrors the database approval gate for display. The database decides again, under a lock, at approval and export. */
export function preparation(op:Opportunity,items:Item[],now=Date.now()){
 const d=obj(op.details),deadline=text(d['deadline']),all=items.filter(i=>i.kind==='requirement'&&isActive(i)),req=all.filter(i=>!isExcluded(i)),sections=items.filter(i=>i.kind==='section'),mandatory=req.filter(i=>text(obj(i.payload)['level'])==='Mandatory'),proof=req.filter(i=>yes(obj(i.payload)['proofRequired']));
 const budget=items.find(i=>i.kind==='budget'),needsBudget=yes(d['budgetRequired'])||!!budget,budgetOk=!needsBudget||yes(obj(budget?.payload)['complete']);
 const satisfied=(i:Item)=>text(obj(i.payload)['status'])==='Satisfied',passes=(i:Item)=>proofOk(i,items,deadline,now),baseline=yes(d['baselineConfirmed']);
 const checks=[yes(d['sourceComplete']),text(d['channel']).length>=3,!!deadline&&Date.parse(deadline)>now,yes(d['preparationConfirmed']),text(d['eligibility'])==='Meets',...(needsBudget?[budgetOk]:[])];
 const groups=[{name:'Mandatory compliance',weight:35,passed:mandatory.filter(satisfied).length,total:mandatory.length},{name:'Evidence',weight:20,passed:proof.filter(passes).length,total:proof.length},{name:'Responses',weight:20,passed:sections.filter(i=>yes(obj(i.payload)['reviewed'])).length,total:sections.length},{name:'Review',weight:15,passed:req.filter(satisfied).length,total:req.length},{name:'Preparation',weight:10,passed:checks.filter(Boolean).length,total:checks.length}];
 const blockers:string[]=[];
 if(!baseline)blockers.push('Confirm the requirement baseline');
 if(!yes(d['sourceComplete']))blockers.push('Confirm source completeness');
 if(items.some(i=>i.kind==='source'&&!yes(obj(i.payload)['complete'])))blockers.push('Finish source analysis');
 if(items.some(i=>i.kind==='source'&&obj(i.payload)['impactReviewed']===false))blockers.push('Review addendum impact');
 if(!all.length)blockers.push('Add and confirm requirements');
 if(req.some(i=>!yes(obj(i.payload)['confirmed'])||text(obj(i.payload)['applicability'])!=='Applicable'))blockers.push('Resolve applicability and requirement confirmation');
 if(mandatory.some(i=>!satisfied(i)))blockers.push('Satisfy every mandatory requirement');
 if(proof.some(i=>!passes(i)))blockers.push('Review required evidence and validity');
 if(!sections.length||sections.some(i=>!yes(obj(i.payload)['reviewed'])))blockers.push('Review current proposal sections');
 if(items.some(i=>i.kind==='comment'&&yes(obj(i.payload)['blocking'])&&!yes(obj(i.payload)['resolved'])))blockers.push('Resolve blocking comments');
 if(!budgetOk)blockers.push('Complete the budget within the confirmed ceiling');
 if(![text(d['channel']).length>=3,!!deadline&&Date.parse(deadline)>now,yes(d['preparationConfirmed']),text(d['eligibility'])==='Meets'].every(Boolean))blockers.push('Confirm eligibility, channel, future deadline and preparation checks');
 // A confirmed baseline with no proof or mandatory clauses makes that category not applicable; missing scope stays incomplete.
 const incomplete=!baseline||!req.length||!sections.length,included=groups.filter(g=>g.total>0),weights=included.reduce((s,g)=>s+g.weight,0);
 const score=incomplete?null:100*included.reduce((s,g)=>s+g.weight*g.passed/g.total,0)/weights;
 return {groups,score,blockers,status:incomplete?'Incomplete Assessment':blockers.length?'Blocked':'Ready for Approval'};
}
export function winRate(statuses:string[]){const won=statuses.filter(s=>s==='Awarded').length,lost=statuses.filter(s=>s==='Unsuccessful').length;return won+lost?100*won/(won+lost):null;}
export function shortDate(value:string){const t=Date.parse(value);return Number.isNaN(t)?'':new Date(t).toLocaleString([],{dateStyle:'medium',timeStyle:'short'});}
export function routeHead(title:string,description:string){return {meta:[{title:`${title} · Bidweave`},{name:'description',content:description},{property:'og:title',content:`${title} · Bidweave`},{property:'og:description',content:description},{property:'og:type',content:'website'},{name:'twitter:card',content:'summary_large_image'}]};}
