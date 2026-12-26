import { describe,it,expect } from 'vitest';
import { budgetTotal } from '@/lib/budget';
import { compareSource } from '@/lib/compare';
import { preparation,winRate,csv,type Opportunity,type Item } from '@/lib/bidweave';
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
describe('Added rules',()=>{
 it('evidence that expires before the deadline does not count as proof',()=>{const r=preparation(op,ready.map(i=>i.id==='e'?item('e','evidence',{approved:true,validity:'Valid',validUntil:'2026-12-31'}):i),now);expect(r.blockers).toContain('Review required evidence and validity');});
 it('an unreviewed addendum blocks approval',()=>{expect(preparation(op,[...ready,item('a','source',{complete:true,impactReviewed:false})],now).blockers).toContain('Review addendum impact');});
 it('an incomplete required budget blocks approval',()=>{expect(preparation({...op,details:{...op.details as object,budgetRequired:true}},ready,now).blockers).toContain('Complete the budget within the confirmed ceiling');});
 it('win rate counts only decided bids and is undefined without any',()=>{expect(winRate(['Submitted','Withdrawn'])).toBeNull();expect(winRate(['Awarded','Unsuccessful','Submitted','Unsuccessful','Unsuccessful'])).toBe(25);});
});
describe('Budget',()=>{
 const line=(quantity:string,unitPrice:string)=>({description:'Line',quantity,unitPrice});
 it('uses exact decimals, not floating point',()=>{expect(budgetTotal([line('3','0.1')],[{description:'x',amount:'-0.3',approved:true}],'USD').total).toBe('0.00');});
 it('adds only approved adjustments',()=>{expect(budgetTotal([line('2','50')],[{description:'a',amount:'-10',approved:true},{description:'b',amount:'5',approved:false}],'BDT').total).toBe('90.00');});
 it('a missing price keeps the total unknown, never zero',()=>{expect(budgetTotal([line('2','50'),line('1','')],[],'USD').total).toBeNull();});
 it('rounds to the currency’s own digits',()=>{expect(budgetTotal([line('1','10.5')],[],'JPY').total).toBe('11');});
});
describe('Addendum comparison',()=>{
 const clause=(id:string,sourceId:string,quote:string)=>item(id,'requirement',{sourceId,quote,obligation:quote});
 it('reports missing clauses without treating them as removed',()=>{const rows=compareSource('new',[clause('1','old','Submit three signed references with the offer'),clause('2','old','Provide an insurance certificate'),clause('3','new','Submit five signed references with the offer')]);expect(rows.map(r=>r.kind)).toEqual(['Changed','Not mentioned']);expect(rows[0]?.before?.id).toBe('1');});
});
