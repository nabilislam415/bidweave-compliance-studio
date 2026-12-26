import { useState } from 'react';
import { Link } from '@tanstack/react-router';
import { toast } from 'sonner';
import { AlertTriangle, ArrowRight, CheckCircle2, ShieldCheck } from 'lucide-react';
import { blockerTab, frozenStates, obj, text, yes, type Item, type Opportunity } from '@/lib/bidweave';
import { useSave, useWorkspace } from './workspace';
import { Check, Choice, ZonedInput } from './ui';

export function Readiness({ op }: { op: Opportunity; items: Item[] }) {
  const w = useWorkspace(), r = w.data?.readiness[op.id];
  if (!r) return <div className="notice">Loading readiness…</div>;
  return <div className="split-grid"><section className="panel content-panel"><span className="mini-label">COMPUTED PREPARATION</span><h2>{r.status}</h2><div className="readiness-big">{r.score === null ? '—' : r.score.toFixed(1)}<small>{r.score === null ? 'Incomplete assessment' : '/ 100 · not win probability'}</small></div>
    {r.groups.map((g) => <div className="readiness-group" key={g.name}><div><strong>{g.name}</strong><span>{g.weight}% weight</span></div><div className="meter"><span style={{ width: g.total ? `${(g.passed / g.total) * 100}%` : '0%' }} /></div><small>{g.total ? `${g.passed} / ${g.total} current items passed` : 'No items in this category'}</small></div>)}
    <h3>Hard blockers</h3>{r.blockers.length ? r.blockers.map((b) => <Link key={b} to="/app" search={{ op: op.id, tab: blockerTab[b] ?? 'Readiness' }} className="blocker"><AlertTriangle size={15} />{b}<ArrowRight size={14} /></Link>) : <div className="notice success"><CheckCircle2 size={18} />All preparation gates passed.</div>}<p className="block-small">A score never grants approval. Every gate is checked again when you decide.</p></section>
    {w.share ? <section className="panel content-panel"><h2>Owner decisions</h2><p>Only the workspace owner confirms these gates and approves release.</p></section> : <div><Gates key={op.id} op={op} /><Release op={op} blocked={r.blockers.length > 0} /></div>}</div>;
}

function Gates({ op }: { op: Opportunity }) {
  const w = useWorkspace(), form = useSave(op), d = obj(op.details);
  const [baseline, setBaseline] = useState(yes(d['baselineConfirmed'])), [complete, setComplete] = useState(yes(d['sourceComplete'])), [prep, setPrep] = useState(yes(d['preparationConfirmed'])), [budget, setBudget] = useState(yes(d['budgetRequired'])), [eligibility, setEligibility] = useState(text(d['eligibility']) || 'Unknown'), [why, setWhy] = useState(text(d['eligibilityReason'])), [channel, setChannel] = useState(text(d['channel'])), [deadline, setDeadline] = useState(text(d['deadline'])), [extension, setExtension] = useState('');
  const extended = !!text(d['deadline']) && Date.parse(deadline) > Date.parse(text(d['deadline']));
  return <section className="panel content-panel"><h2>Confirm the preparation gates</h2>{text(d['originalDeadline']) && <p>Issuer’s wording: “{text(d['originalDeadline'])}”</p>}
    <Check checked={baseline} onChange={setBaseline}>Every active requirement is confirmed; baseline accepted.</Check><Check checked={complete} onChange={setComplete}>The complete solicitation and all annexes were supplied.</Check>
    <Choice label="Mandatory eligibility" value={eligibility} values={['Unknown', 'Meets', 'Does Not Meet']} onChange={setEligibility} /><label>Eligibility reason and support<textarea rows={2} value={why} onChange={(e) => setWhy(e.target.value)} /></label><label>Actual submission channel<input value={channel} onChange={(e) => setChannel(e.target.value)} /></label>
    <ZonedInput label="Confirmed deadline" value={deadline} onChange={setDeadline} />{extended && <label>Where the extension is documented<input value={extension} onChange={(e) => setExtension(e.target.value)} /></label>}
    <Check checked={budget} onChange={setBudget}>The issuer requires a budget.</Check><Check checked={prep} onChange={setPrep}>I checked mandatory formatting and attachments against the source.</Check>{form.notice}
    <button className="button secondary" disabled={form.busy || w.role !== 'Manager'} onClick={() => void form.save('settings', { baselineConfirmed: baseline, sourceComplete: complete, preparationConfirmed: prep, budgetRequired: budget, eligibility, eligibilityReason: why, channel, deadline, ...(extended ? { extensionNote: extension } : {}) }, () => toast.success('Confirmations saved'))}>Save manager confirmations</button>{w.role !== 'Manager' && <small className="block-small">Switch to Manager to confirm.</small>}</section>;
}

function Release({ op, blocked }: { op: Opportunity; blocked: boolean }) {
  const w = useWorkspace(), form = useSave(op), [reason, setReason] = useState(''), approved = op.status === 'Approved' || op.status === 'Prepared', closed = frozenStates.includes(op.status) || op.status === 'No Bid';
  if (closed) return <section className="panel content-panel mt-panel"><h2>Release decision closed</h2><p>Current state: {op.status}.</p></section>;
  return <section className="panel content-panel mt-panel"><h2>Human release decision</h2>{approved ? <div className="notice success"><CheckCircle2 size={17} />The current package is approved and frozen.</div> : <><p>One visitor can explore Approver, so this is not independent review. Approval freezes the exact current versions.</p><button className="button secondary" disabled={form.busy || w.role !== 'Manager' || op.status === 'Internal Review'} onClick={() => void form.save('send_for_review', {}, () => toast.success('Sent for internal review'))}>{op.status === 'Internal Review' ? 'In internal review' : 'Send for internal review'}</button>
    <label>Approval rationale<textarea rows={3} value={reason} onChange={(e) => setReason(e.target.value)} /></label><button className="button primary" disabled={form.busy || w.role !== 'Approver' || blocked || reason.trim().length < 10} onClick={() => void form.save('approve', { reason }, () => toast.success('Current package approved and frozen'))}><ShieldCheck size={16} />Approve current package</button>{form.notice}<small className="block-small">{blocked ? 'Resolve every hard blocker first.' : w.role !== 'Approver' ? 'Switch to Approver to decide.' : 'Later changes end this approval.'}</small></>}</section>;
}
