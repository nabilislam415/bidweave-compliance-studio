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
export function preparation(op:Opportunity,items:Item[],now=Date.now()){
 const d=obj(op.details), allRequirements=items.filter(i=>i.kind==='requirement'), req=allRequirements.filter(i=>{const p=obj(i.payload);return !(text(p['status'])==='Not Applicable'&&text(p['level'])!=='Mandatory'&&text(p['rationale']).trim().length>=10&&yes(p['confirmed']));}), sections=items.filter(i=>i.kind==='section'), mandatory=req.filter(i=>text(obj(i.payload)['level'])==='Mandatory');
 const proof=req.filter(i=>yes(obj(i.payload)['proofRequired']));
 const evidencePass=(i:Item)=>items.some(e=>e.id===text(obj(i.payload)['evidenceId']) && e.kind==='evidence' && yes(obj(e.payload)['approved']) && text(obj(e.payload)['validity'])==='Valid');
 const checks=[yes(d['sourceComplete']),!!text(d['channel']),!!text(d['deadline'])&&Date.parse(text(d['deadline']))>now,yes(d['preparationConfirmed']),text(d['eligibility'])==='Meets'];
 const groups=[{name:'Mandatory compliance',weight:35,passed:mandatory.filter(i=>text(obj(i.payload)['status'])==='Satisfied').length,total:mandatory.length},{name:'Evidence',weight:20,passed:proof.filter(evidencePass).length,total:proof.length},{name:'Responses',weight:20,passed:sections.filter(i=>yes(obj(i.payload)['reviewed'])).length,total:sections.length},{name:'Review',weight:15,passed:req.filter(i=>text(obj(i.payload)['status'])==='Satisfied').length,total:req.length},{name:'Preparation',weight:10,passed:checks.filter(Boolean).length,total:checks.length}];
 const blockers:string[]=[];
 if(!yes(d['baselineConfirmed']))blockers.push('Confirm the requirement baseline');
 if(!yes(d['sourceComplete']))blockers.push('Confirm source completeness');
 if(items.some(i=>i.kind==='source'&&!yes(obj(i.payload)['complete'])))blockers.push('Finish source analysis');
 if(!allRequirements.length)blockers.push('Add and confirm requirements');
 if(req.some(i=>!yes(obj(i.payload)['confirmed'])||text(obj(i.payload)['applicability'])!=='Applicable'))blockers.push('Resolve applicability and requirement confirmation');
 if(mandatory.some(i=>text(obj(i.payload)['status'])!=='Satisfied'))blockers.push('Satisfy every mandatory requirement');
 if(proof.some(i=>!evidencePass(i)))blockers.push('Review required evidence and validity');
 if(!sections.length||sections.some(i=>!yes(obj(i.payload)['reviewed'])))blockers.push('Review current proposal sections');
 if(items.some(i=>i.kind==='comment'&&yes(obj(i.payload)['blocking'])&&!yes(obj(i.payload)['resolved'])))blockers.push('Resolve blocking comments');
 if(!checks.every(Boolean))blockers.push('Confirm eligibility, channel, future deadline and preparation checks');
 const incomplete=!yes(d['baselineConfirmed'])||groups.some(g=>g.total===0);
 const score=incomplete?null:100*groups.reduce((s,g)=>s+g.weight*g.passed/g.total,0)/100;
 return {groups,score,blockers,status:incomplete?'Incomplete Assessment':blockers.length?'Blocked':'Ready for Approval'};
}
export function routeHead(title:string,description:string){return {meta:[{title:`${title} · Bidweave`},{name:'description',content:description},{property:'og:title',content:`${title} · Bidweave`},{property:'og:description',content:description},{property:'og:type',content:'website'},{name:'twitter:card',content:'summary_large_image'}]};}
