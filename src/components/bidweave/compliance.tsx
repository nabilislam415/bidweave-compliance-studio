import { useState } from 'react';
import { Link } from '@tanstack/react-router';
import { toast } from 'sonner';
import { ChevronRight, Download, FileText, Plus, Save, Users } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { csv, download, isActive, obj, proofOk, text, yes, type Item, type Opportunity } from '@/lib/bidweave';
import { useSave, useWorkspace } from './workspace';
import { Check, Choice, Empty } from './ui';

type TabProps = { op: Opportunity; items: Item[] };
const states = ['Unreviewed', 'Missing', 'In Progress', 'Needs Evidence', 'Ready for Review', 'Satisfied', 'Not Satisfied', 'Not Applicable', 'Stale'];
const today = () => new Date().toISOString().slice(0, 10);
const filters: Record<string, (i: Item, all: Item[], deadline: string) => boolean> = {
  All: () => true,
  Mandatory: (i) => text(obj(i.payload)['level']) === 'Mandatory',
  Unconfirmed: (i) => !yes(obj(i.payload)['confirmed']),
  'Missing proof': (i, all, deadline) => yes(obj(i.payload)['proofRequired']) && !proofOk(i, all, deadline),
  Assigned: (i) => !!text(obj(i.payload)['owner']),
  Unassigned: (i) => !text(obj(i.payload)['owner']),
  Overdue: (i) => !!text(obj(i.payload)['due']) && text(obj(i.payload)['due']) < today() && text(obj(i.payload)['status']) !== 'Satisfied',
  Stale: (i) => text(obj(i.payload)['status']) === 'Stale',
  Satisfied: (i) => text(obj(i.payload)['status']) === 'Satisfied',
};
export function nextAction(i: Item, all: Item[], deadline: string) {
  const p = obj(i.payload);
  if (!yes(p['confirmed']) || text(p['applicability']) === 'Unknown') return 'Manager confirms';
  if (text(p['response']).trim().length < 20) return 'Write the answer';
  if (yes(p['proofRequired']) && !proofOk(i, all, deadline)) return 'Add approved proof';
  return text(p['status']) === 'Satisfied' || text(p['status']) === 'Not Applicable' ? 'Done' : 'Reviewer checks';
}

export function Compliance({ op, items }: TabProps) {
  const w = useWorkspace(), [selected, setSelected] = useState(''), [filter, setFilter] = useState('All'), [query, setQuery] = useState(''), [marked, setMarked] = useState<string[]>([]), [owner, setOwner] = useState(''), [due, setDue] = useState(''), assign = useSave(op);
  const deadline = text(obj(op.details)['deadline']), all = items.filter((i) => i.kind === 'requirement'), active = all.filter(isActive), number = new Map(all.map((i, n) => [i.id, `REQ-${String(n + 1).padStart(3, '0')}`]));
  const shown = (filter === 'No longer active' ? all.filter((i) => !isActive(i)) : active.filter((i) => filters[filter]?.(i, items, deadline) ?? true)).filter((i) => Object.values(obj(i.payload)).join(' ').toLowerCase().includes(query.toLowerCase()));
  const item = all.find((i) => i.id === selected);
  return <><div className="list-toolbar"><input className="grow" aria-label="Search requirements" placeholder="Search obligations, quotes or owners…" value={query} onChange={(e) => setQuery(e.target.value)} /><Choice label="Filter requirements" value={filter} values={[...Object.keys(filters), 'No longer active']} onChange={setFilter} /><button className="button secondary" disabled={!all.length} onClick={() => download(csv([['ID', 'Obligation', 'Category', 'Level', 'Applicability', 'Owner', 'Due', 'Status', 'Next action', 'Quote', 'Source', 'Active'], ...all.map((i) => { const p = obj(i.payload); return [number.get(i.id) ?? i.id, text(p['obligation']), text(p['category']), text(p['level']), text(p['applicability']), text(p['owner']), text(p['due']), text(p['status']), nextAction(i, items, deadline), text(p['quote']), text(p['sourceId']), isActive(i) ? 'Yes' : text(p['inactiveReason'])]; })]), 'bidweave-compliance.csv', 'text/csv')}><Download size={15} />Compliance CSV</button></div>
    {!!marked.length && <div className="notice bulk-bar"><Users size={16} /><strong>{marked.length} selected</strong><input aria-label="Owner for selected" placeholder="Owner" value={owner} onChange={(e) => setOwner(e.target.value)} /><input type="date" aria-label="Due date for selected" value={due} onChange={(e) => setDue(e.target.value)} /><button className="button secondary" disabled={owner.trim().length < 2 || assign.busy || w.role !== 'Manager'} onClick={() => void assign.save('bulk_assign', { ids: marked, owner, due }, () => { setMarked([]); toast.success('Assigned'); })}>Assign</button></div>}{assign.notice}
    <section className="panel"><div className="table-wrap"><table><thead><tr><th><input type="checkbox" aria-label="Select all shown" checked={!!shown.length && shown.every((i) => marked.includes(i.id))} onChange={(e) => setMarked(e.target.checked ? shown.map((i) => i.id) : [])} /></th><th>ID / OBLIGATION</th><th>LEVEL</th><th>OWNER / DUE</th><th>PROOF</th><th>STATUS</th><th>NEXT</th><th /></tr></thead><tbody>{shown.map((i) => { const p = obj(i.payload); return <tr key={i.id}><td><input type="checkbox" aria-label={`Select ${number.get(i.id)}`} checked={marked.includes(i.id)} onChange={(e) => setMarked((m) => e.target.checked ? [...m, i.id] : m.filter((x) => x !== i.id))} /></td><td><button className="matrix-link" onClick={() => setSelected(i.id)}><small>{number.get(i.id)} · {text(p['category'])}</small>{text(p['obligation'])}</button></td><td><span className="status-chip">{text(p['level'])}</span></td><td>{text(p['owner']) || 'Unassigned'}{text(p['due']) && <small>{text(p['due'])}</small>}</td><td>{!yes(p['proofRequired']) ? 'Not required' : proofOk(i, items, deadline) ? 'Approved' : 'Needed'}</td><td>{text(p['status'])}</td><td>{isActive(i) ? nextAction(i, items, deadline) : 'Retired'}</td><td><button className="icon-button" aria-label={`Open ${number.get(i.id)}`} onClick={() => setSelected(i.id)}><ChevronRight size={17} /></button></td></tr>; })}</tbody></table></div>{!shown.length && <Empty title={all.length ? 'Nothing matches this view' : 'No obligations yet'} description={all.length ? 'Change the filter or search.' : 'Analyze your source, or add an exact source-backed obligation below.'} />}</section>
    {!w.share && <AddRequirement op={op} items={items} />}{item && <Editor key={item.id} item={item} op={op} items={items} label={number.get(item.id) ?? ''} number={number} close={() => setSelected('')} />}</>;
}

function AddRequirement({ op, items }: TabProps) {
  const form = useSave(op), [obligation, setObligation] = useState(''), [quote, setQuote] = useState(''), [level, setLevel] = useState('Mandatory'), [proof, setProof] = useState(true);
  function add() {
    const source = items.find((i) => i.kind === 'source' && text(obj(i.payload)['text']).includes(quote));
    if (!source) { form.setError('The quote must exactly match text in one of your sources.'); return; }
    const p = obj(source.payload);
    void form.save('save_findings', { sourceId: source.id, requirements: [{ label: 'Manual', category: 'General', obligation, quote, level, proofRequired: proof, proof: '', uncertainty: '' }], processed: p['processed'] ?? 0, complete: p['complete'] ?? false }, () => { setObligation(''); setQuote(''); });
  }
  return <section className="panel content-panel mt-panel"><h2>Add a source-backed requirement</h2><label>Obligation<input value={obligation} onChange={(e) => setObligation(e.target.value)} /></label><label>Exact supporting quote<textarea value={quote} onChange={(e) => setQuote(e.target.value)} rows={3} /></label><div className="form-row"><Choice label="New clause level" value={level} values={['Mandatory', 'Conditional', 'Optional']} onChange={setLevel} /><Check checked={proof} onChange={setProof}>This clause asks for proof</Check></div>{form.notice}<button className="button secondary" disabled={obligation.trim().length < 5 || !quote || form.busy} onClick={add}><Plus size={15} />Add requirement</button></section>;
}

const editable = ['obligation', 'response', 'owner', 'due', 'status', 'applicability', 'evidenceId', 'rationale', 'level', 'condition'] as const;
function Editor({ item, op, items, label, number, close }: TabProps & { item: Item; label: string; number: Map<string, string>; close: () => void }) {
  const w = useWorkspace(), form = useSave(op), p = obj(item.payload), manager = w.role === 'Manager', active = isActive(item);
  const [opened] = useState(item.version), [v, setV] = useState<Record<string, string>>(() => Object.fromEntries(editable.map((k) => [k, text(p[k])]))), [confirmed, setConfirmed] = useState(yes(p['confirmed'])), [proof, setProof] = useState(yes(p['proofRequired']));
  const [more, setMore] = useState(''), [note, setNote] = useState(''), [target, setTarget] = useState('');
  const set = (k: string, value: string) => setV((prev) => ({ ...prev, [k]: value })), evidence = items.filter((i) => i.kind === 'evidence' && !yes(obj(i.payload)['withdrawn']));
  const others = items.filter((i) => i.kind === 'requirement' && i.id !== item.id && isActive(i)), base = { id: item.id, itemVersion: opened }, done = () => { toast.success('Saved'); close(); };
  const citations = Array.isArray(p['citations']) ? p['citations'].map((c) => obj(c)) : [];
  return <Dialog open onOpenChange={(o) => { if (!o) close(); }}><DialogContent className="wide-dialog"><DialogTitle>{label} · Trace and respond</DialogTitle><DialogDescription>{active ? 'Source, owner, proof, answer and review in one record.' : `No longer active: ${text(p['inactiveReason'])}`}</DialogDescription>
    <div className="requirement-source"><span className="mini-label">EXACT QUOTE</span><blockquote>{text(p['quote'])}</blockquote>{citations.map((c, n) => <blockquote key={n}>{text(c['quote'])}</blockquote>)}<Link className="text-link" to="/app" search={{ op: op.id, tab: 'Sources', focus: item.id }}><FileText size={13} />See it in the source</Link>{text(p['uncertainty']) && <p className="warning-text">{text(p['uncertainty'])}</p>}</div>
    <label>Obligation<input value={v['obligation']} disabled={!manager} onChange={(e) => set('obligation', e.target.value)} /></label>
    <div className="form-row"><Choice label="Level" value={v['level'] ?? ''} values={['Mandatory', 'Conditional', 'Optional']} disabled={!manager} onChange={(x) => set('level', x)} /><Choice label="Applicability" value={v['applicability'] || 'Unknown'} values={['Unknown', 'Applicable', 'Not Applicable']} disabled={!manager && w.role !== 'Reviewer'} onChange={(x) => set('applicability', x)} /></div>
    {v['level'] === 'Conditional' && <label>Applies when<input value={v['condition']} disabled={!manager} onChange={(e) => set('condition', e.target.value)} /></label>}
    <div className="form-row"><label>Owner<input value={v['owner']} onChange={(e) => set('owner', e.target.value)} placeholder="Responsible person or team" /></label><label>Due date<input type="date" value={v['due']} onChange={(e) => set('due', e.target.value)} /></label></div>
    <Check checked={confirmed} disabled={!manager} onChange={setConfirmed}>I have confirmed this obligation against the source.</Check><Check checked={proof} disabled={!manager} onChange={setProof}>Proof is required</Check>
    <label>Response<textarea rows={5} value={v['response']} onChange={(e) => set('response', e.target.value)} placeholder="Write a substantive, evidence-backed response…" /></label>
    <div className="form-row"><Choice label="Evidence link" value={v['evidenceId'] || 'None'} values={['None', ...evidence.map((i) => i.id)]} labels={Object.fromEntries(evidence.map((i) => [i.id, `${text(obj(i.payload)['title'])} · ${yes(obj(i.payload)['approved']) ? 'Reviewed' : 'Awaiting review'}`]))} onChange={(x) => set('evidenceId', x === 'None' ? '' : x)} /><Choice label="Compliance status" value={v['status'] ?? ''} values={states} onChange={(x) => set('status', x)} /></div>
    <label>Reason for a review, exclusion or lower level<input value={v['rationale']} onChange={(e) => set('rationale', e.target.value)} /></label><small>Only a Reviewer may mark Satisfied, after confirmed applicability, a real answer and approved valid proof.</small>
    {form.notice}{active && <div className="action-row"><button className="button primary" disabled={form.busy} onClick={() => void form.save('edit_requirement', { ...base, ...v, confirmed, proofRequired: proof }, done)}><Save size={16} />Save requirement</button>{w.role === 'Reviewer' && <button className="button secondary" onClick={() => setMore(more === 'changes' ? '' : 'changes')}>Request changes</button>}{manager && <><button className="button secondary" onClick={() => setMore(more === 'split' ? '' : 'split')}>Split</button><button className="button secondary" onClick={() => setMore(more === 'merge' ? '' : 'merge')}>Merge duplicate</button>{!yes(p['confirmed']) && <button className="button secondary" onClick={() => setMore(more === 'reject' ? '' : 'reject')}>Reject finding</button>}</>}</div>}
    {more && <div className="notice stack"><label>{more === 'split' ? 'The separate obligation in the same quote' : more === 'changes' ? 'What needs to change' : 'Reason, based on the source'}<input value={note} onChange={(e) => setNote(e.target.value)} /></label>{more === 'merge' && <Choice label="Requirement to keep" value={target} values={others.map((i) => i.id)} labels={Object.fromEntries(others.map((i) => [i.id, `${number.get(i.id)} · ${text(obj(i.payload)['obligation']).slice(0, 70)}`]))} onChange={setTarget} />}<button className="button secondary" disabled={form.busy || note.trim().length < 5 || (more === 'merge' && !target)} onClick={() => void (more === 'split' ? form.save('split_requirement', { ...base, obligation: note }, done) : more === 'changes' ? form.save('request_changes', { ...base, reason: note }, done) : form.save('dispose_requirement', { ...base, action: more === 'merge' ? 'Duplicate' : 'Reject', targetId: target, reason: note }, done))}>Confirm</button></div>}</DialogContent></Dialog>;
}
