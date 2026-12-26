import { useState } from 'react';
import { Link } from '@tanstack/react-router';
import { useServerFn } from '@tanstack/react-start';
import { useMutation } from '@tanstack/react-query';
import { AlertTriangle, ArrowRight, LoaderCircle, Save, Sparkles } from 'lucide-react';
import { runAgent } from '@/lib/ai.functions';
import { blockerTab, obj, shortDate, text, type Item, type Opportunity } from '@/lib/bidweave';
import { useSave, useWorkspace } from './workspace';
import { Choice, ZonedInput } from './ui';

type TabProps = { op: Opportunity; items: Item[] };
const plainFields = [['issuer', 'Issuer'], ['reference', 'Reference number'], ['jurisdiction', 'Country or jurisdiction'], ['geography', 'Who may apply, by location'], ['duration', 'Contract or grant duration'], ['manager', 'Responsible manager'], ['sourceUrl', 'Where it was published'], ['currency', 'Currency code'], ['ceiling', 'Budget ceiling']] as const;

export function Summary({ op, items }: TabProps) {
  return <><div className="split-grid"><Profile key={op.id} op={op} /><div><ReadinessCard op={op} /><Decision op={op} items={items} /></div></div></>;
}

function Profile({ op }: { op: Opportunity }) {
  const w = useWorkspace(), form = useSave(op), d = obj(op.details);
  const [title, setTitle] = useState(op.title), [kind, setKind] = useState(op.kind), [saved, setSaved] = useState(false);
  const [values, setValues] = useState<Record<string, string>>(() => Object.fromEntries([...plainFields.map(([k]) => k), 'publicationDate', 'internalDate', 'originalDeadline', 'clarificationDeadline'].map((k) => [k, text(d[k])])));
  const set = (k: string, v: string) => { setSaved(false); setValues((prev) => ({ ...prev, [k]: v })); };
  return <section className="panel content-panel"><h2>Opportunity details</h2><p>Record only what the solicitation states. Leave anything uncertain empty.</p>
    <div className="form-row"><label>Title<input value={title} onChange={(e) => { setTitle(e.target.value); setSaved(false); }} /></label><Choice label="Type" value={kind} values={['Grant', 'RFP', 'Tender']} onChange={(v) => { setKind(v); setSaved(false); }} /></div>
    <div className="field-grid">{plainFields.map(([k, label]) => <label key={k}>{label}<input value={values[k] ?? ''} inputMode={k === 'ceiling' ? 'decimal' : 'text'} placeholder={k === 'currency' ? 'USD, BDT, EUR' : ''} onChange={(e) => set(k, k === 'currency' ? e.target.value.toUpperCase().trim() : e.target.value)} /></label>)}
      <label>Published on<input type="date" value={values['publicationDate']} onChange={(e) => set('publicationDate', e.target.value)} /></label><label>Internal finish date<input type="date" value={values['internalDate']} onChange={(e) => set('internalDate', e.target.value)} /></label></div>
    <label>Deadline exactly as the issuer wrote it<input value={values['originalDeadline']} onChange={(e) => set('originalDeadline', e.target.value)} placeholder="Copy the wording, including the timezone" /></label>
    <ZonedInput label="Clarification questions due" value={values['clarificationDeadline'] ?? ''} onChange={(v) => set('clarificationDeadline', v)} />
    {form.notice}<button className="button primary" disabled={form.busy || w.role !== 'Manager'} onClick={() => void form.save('update_details', { title, type: kind, ...values }, () => setSaved(true))}><Save size={15} />Save details</button>{saved && <span className="success-text save-note">Saved</span>}{w.role !== 'Manager' && <small className="block-small">Switch to Manager to edit.</small>}</section>;
}

function ReadinessCard({ op }: { op: Opportunity }) {
  const w = useWorkspace(), agent = useServerFn(runAgent), explain = useMutation({ mutationFn: agent }), r = w.data?.readiness[op.id];
  if (!r) return <div className="notice">Loading readiness…</div>;
  return <section className="panel content-panel"><span className="mini-label">PREPARATION READINESS</span><h2>{r.status}</h2><p>A preparation measure, not a prediction of winning.</p><div className="readiness-big">{r.score === null ? '—' : r.score.toFixed(1)}<small>{r.score === null ? 'Not enough confirmed scope' : '/ 100'}</small></div>
    {r.blockers.map((b) => <Link className="blocker" key={b} to="/app" search={{ op: op.id, tab: blockerTab[b] ?? 'Readiness' }}><AlertTriangle size={15} />{b}<ArrowRight size={14} /></Link>)}
    {!w.share && <><button className="button secondary" disabled={explain.isPending} onClick={() => explain.mutate({ data: { wid: w.id, oid: op.id, task: 'readiness', offset: 0, language: 'English', instruction: '', key: crypto.randomUUID() } })}>{explain.isPending ? <LoaderCircle className="spin" size={15} /> : <Sparkles size={15} />}Explain next actions</button>
      {explain.error && <p role="alert" className="notice danger">{explain.error.message}</p>}{explain.data && <pre className="ai-preview">{explain.data.text}</pre>}</>}</section>;
}

function Decision({ op, items }: TabProps) {
  const w = useWorkspace(), form = useSave(op), [reason, setReason] = useState(''), [risks, setRisks] = useState('');
  const current = text(obj(op.details)['bidDecision']) || 'Undecided', history = items.filter((i) => i.kind === 'decision').reverse();
  const decide = (decision: string) => void form.save('bid_decision', { decision, reason, risks }, () => { setReason(''); setRisks(''); });
  return <section className="panel content-panel mt-panel"><h2>Bid or No Bid</h2><p>Current decision: <strong>{current}</strong>. No Bid closes the work until you reopen it.</p>
    <label>Reason<textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} /></label><label>Open risks<textarea rows={2} value={risks} onChange={(e) => setRisks(e.target.value)} /></label>{form.notice}
    <div className="action-row"><button className="button primary" disabled={form.busy || w.role !== 'Manager' || reason.trim().length < 10} onClick={() => decide('Bid')}>{op.status === 'No Bid' ? 'Reopen as Bid' : 'Record Bid'}</button><button className="button secondary" disabled={form.busy || w.role !== 'Manager' || reason.trim().length < 10 || op.status === 'No Bid'} onClick={() => decide('No Bid')}>Record No Bid</button></div>
    {history.map((i) => { const p = obj(i.payload); return <div className="comment-row" key={i.id}><p><strong>{text(p['decision'])}</strong>{text(p['current']) && ` · ${shortDate(text(p['current']))}`}</p>{text(p['reason']) && <p>{text(p['reason'])}</p>}{text(p['risks']) && <p>Risks: {text(p['risks'])}</p>}<small>{shortDate(i.created_at)}</small></div>; })}</section>;
}
