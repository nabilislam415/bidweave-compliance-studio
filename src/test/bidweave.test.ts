import { describe,it,expect } from 'vitest';
import { preparation,csv,type Opportunity,type Item } from '@/lib/bidweave';
const now=Date.parse('2026-12-26T12:00:00Z');
const op:Opportunity={id:'o',workspace_id:'w',title:'Test only',kind:'RFP',status:'Draft',version:1,updated_at:'',details:{baselineConfirmed:true,sourceComplete:true,preparationConfirmed:true,eligibility:'Meets',channel:'Portal',deadline:'2027-01-01T12:00:00Z'}};
const item=(id:string,kind:string,payload:Item['payload']):Item=>({id,kind,payload,version:1,opportunity_id:'o',created_at:''});
const ready=[item('r','requirement',{level:'Mandatory',status:'Satisfied',confirmed:true,applicability:'Applicable',proofRequired:true,evidenceId:'e'}),item('e','evidence',{approved:true,validity:'Valid'}),item('s','section',{reviewed:true})];
describe('Bidweave preparation rules (non-persisting)',()=>{
 it('never reports 100 for undefined denominators',()=>{const r=preparation(op,[],now);expect(r.score).toBeNull();expect(r.status).toBe('Incomplete Assessment');});
 it('requires a confirmed baseline',()=>{expect(preparation({...op,details:{}},ready,now).score).toBeNull();});
 it('uses exact 35/20/20/15/10 weights',()=>{const r=preparation(op,[...ready.map(i=>i.id==='r'?item('r','requirement',{level:'Mandatory',status:'Missing',confirmed:true,applicability:'Applicable',proofRequired:true,evidenceId:'e'}):i)],now);expect(r.score).toBe(50);expect(r.blockers).toContain('Satisfy every mandatory requirement');});
 it('blocks expired or unknown proof even when response is satisfied',()=>{const r=preparation(op,ready.map(i=>i.id==='e'?item('e','evidence',{approved:true,validity:'Unknown'}):i),now);expect(r.blockers).toContain('Review required evidence and validity');});
 it('cutoff equality blocks approval',()=>{const r=preparation({...op,details:{...op.details as object,deadline:'2026-12-26T12:00:00Z'}},ready,now);expect(r.blockers).toContain('Confirm eligibility, channel, future deadline and preparation checks');});
 it('blocks a stale section after edits',()=>{expect(preparation(op,ready.map(i=>i.id==='s'?item('s','section',{reviewed:false}):i),now).blockers).toContain('Review current proposal sections');});
 it('ready preparation never includes final approval or submission in score',()=>{const r=preparation(op,ready,now);expect(r.score).toBe(100);expect(r.status).toBe('Ready for Approval');expect(r.blockers).toEqual([]);});
 it('blocking comments gate approval independently from the score',()=>{const r=preparation(op,[...ready,item('c','comment',{blocking:true,resolved:false})],now);expect(r.score).toBe(100);expect(r.status).toBe('Blocked');});
 it('reviewed justified optional exclusions do not create mandatory blockers',()=>{const excluded=item('x','requirement',{level:'Optional',status:'Not Applicable',applicability:'Not Applicable',confirmed:true,rationale:'Not applicable per source clause 8',proofRequired:true});const r=preparation(op,[...ready,excluded],now);expect(r.score).toBe(100);expect(r.blockers).toEqual([]);});
 it('mandatory clauses cannot disappear through exclusion',()=>{const excluded=item('x','requirement',{level:'Mandatory',status:'Not Applicable',applicability:'Not Applicable',confirmed:true,rationale:'Not applicable per source clause 8'});const r=preparation(op,[...ready,excluded],now);expect(r.blockers).toContain('Satisfy every mandatory requirement');expect(r.groups[0]?.total).toBe(2);});
 it('CSV neutralizes spreadsheet formulas',()=>{expect(csv([['=1+1','+cmd','normal']])).toBe('"\'=1+1","\'+cmd","normal"');});
});
