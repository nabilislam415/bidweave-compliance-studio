import { useEffect, useMemo, useRef, useState } from 'react';
import { useServerFn } from '@tanstack/react-start';
import { useMutation } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ArrowRight, Download, FileText, LoaderCircle, Plus, Sparkles } from 'lucide-react';
import { runAgent } from '@/lib/ai.functions';
import { isActive, obj, text, yes, type Item, type Opportunity } from '@/lib/bidweave';
import { compareSource, type Comparison } from '@/lib/compare';
import { acceptedDocuments, documentType, readDocument } from '@/lib/read-document';
import { supabase } from '@/integrations/supabase/client';
import { useSave, useWorkspace } from './workspace';
import { Choice, Differences, Empty } from './ui';

type TabProps = { op: Opportunity; items: Item[] };

function SourceText({ value, quote }: { value: string; quote: string }) {
  const mark = useRef<HTMLElement>(null), at = quote ? value.indexOf(quote) : -1;
  useEffect(() => { mark.current?.scrollIntoView({ block: 'center' }); }, [at, quote]);
  return <pre className="source-text">{at < 0 ? value : <>{value.slice(0, at)}<mark ref={mark}>{quote}</mark>{value.slice(at + quote.length)}</>}</pre>;
}

export function Sources({ op, items, focus }: TabProps & { focus: string }) {
  const w = useWorkspace(), agent = useServerFn(runAgent), sources = items.filter((i) => i.kind === 'source');
  const focused = obj(items.find((i) => i.id === focus)?.payload), [picked, setPicked] = useState('');
  const source = sources.find((i) => i.id === (picked || text(focused['sourceId']))) ?? sources.at(-1), p = obj(source?.payload), processed = Number(p['processed'] ?? 0);
  const analysis = useMutation({ mutationFn: agent }), preview = analysis.data, [dropped, setDropped] = useState<number[]>([]), accept = useSave(op);
  const kept = preview?.requirements.filter((r, n) => r.matched && !dropped.includes(n)) ?? [];
  const analyze = (fresh = false) => { if (!source) return; setDropped([]); accept.setError(''); analysis.mutate({ data: { wid: w.id, oid: op.id, sourceId: source.id, offset: processed, task: 'extract', language: 'English', instruction: '', fresh, key: crypto.randomUUID() } }); };
  async function original() {
    const { data, error } = await supabase.storage.from('solicitations').createSignedUrl(text(p['filePath']), 60, { download: text(p['title']) });
    if (error) toast.error('The original file could not be opened.'); else window.location.assign(data.signedUrl);
  }
  const pending = sources.filter((i) => obj(i.payload)['impactReviewed'] === false && yes(obj(i.payload)['complete']));
  return <><div className="split-grid source-grid"><section className="panel content-panel"><div className="panel-heading plain"><h2><FileText size={19} />Solicitation sources</h2><span className="count-badge">{sources.length}</span></div>
    {source ? <><Choice label="Active source" value={source.id} values={sources.map((i) => i.id)} labels={Object.fromEntries(sources.map((i) => [i.id, `${text(obj(i.payload)['title'])} · ${text(obj(i.payload)['relation']) || 'Solicitation'}`]))} onChange={(v) => { setPicked(v); analysis.reset(); }} />
      <p className="source-caption">Source {source.id.slice(0, 8)} · version {source.version}{text(p['filePath']) && !w.share && <button className="text-link" onClick={() => void original()}><Download size={13} />Original file</button>}</p>
      <SourceText value={text(p['text'])} quote={source.id === text(focused['sourceId']) ? text(focused['quote']) : ''} />
      <div className="coverage-bar"><strong>{yes(p['complete']) ? 'Analyzed' : `${processed.toLocaleString()} / ${Array.from(text(p['text'])).length.toLocaleString()} characters processed`}</strong><span>{yes(p['complete']) ? 'Complete coverage' : 'Partial · not complete'}</span></div></> : <Empty title="No source yet" description="Add the original solicitation text to begin cited extraction." />}</section>
    <section className="panel content-panel"><span className="mini-label ai-label"><Sparkles size={15} /> DOCUMENT INTELLIGENCE</span><h2>Find the obligations. Keep the source.</h2><p>Reads up to 9,000 characters at a time. Every quote is checked against the source before you can accept it.</p>
      <button className="button primary" disabled={!source || analysis.isPending || yes(p['complete']) || w.role !== 'Manager'} onClick={() => analyze()}>{analysis.isPending ? <LoaderCircle className="spin" size={16} /> : <Sparkles size={16} />}{analysis.isPending ? 'Analyzing source…' : processed > 0 ? 'Analyze next part' : 'Analyze source'}</button>
      <small className="block-small">{w.data?.workspace.ai_calls ?? 0} / 15 guest AI calls used{w.role !== 'Manager' && ' · Switch to Manager to analyze'}</small>
      {analysis.error && <p role="alert" className="notice danger">{analysis.error.message}</p>}{accept.notice}
      {preview && <div className="findings"><div className="notice ai">{preview.requirements.length} proposed obligations · {preview.role}{preview.reused && <> · Reused earlier result <button className="text-link" onClick={() => analyze(true)}>Analyze again</button></>}</div>
        {preview.requirements.map((r, n) => <div className={`finding ${dropped.includes(n) ? 'dropped' : ''}`} key={n}><div><span className="status-chip">{r.level}</span><span className={r.matched ? 'success-text' : 'danger-text'}>{r.matched ? 'Quote verified' : 'Quote not found · will not be saved'}</span>{r.matched && <button className="text-link" onClick={() => setDropped((d) => d.includes(n) ? d.filter((x) => x !== n) : [...d, n])}>{dropped.includes(n) ? 'Keep' : 'Leave out'}</button>}</div><h3>{r.obligation}</h3><blockquote>{r.quote}</blockquote>{r.condition && <p>Applies when: {r.condition}</p>}{r.uncertainty && <p className="warning-text">{r.uncertainty}</p>}</div>)}
        <p>{preview.notes}</p><button className="button primary" disabled={accept.busy} onClick={() => source && void accept.save('save_findings', { sourceId: source.id, requirements: kept, processed: preview.processed, complete: preview.complete }, () => { analysis.reset(); toast.success('Findings saved for your confirmation'); })}>Accept {kept.length} findings for review<ArrowRight size={15} /></button></div>}</section></div>
    {pending.map((i) => <Impact key={i.id} source={i} op={op} items={items} />)}
    {!w.share && <AddSource op={op} />}</>;
}

function AddSource({ op }: { op: Opportunity }) {
  const w = useWorkspace(), form = useSave(op), [title, setTitle] = useState(''), [value, setValue] = useState(''), [relation, setRelation] = useState('Addendum'), [file, setFile] = useState<File | null>(null), [reading, setReading] = useState(false);
  async function pick(f: File) { setReading(true); form.setError(''); try { setValue(await readDocument(f)); setFile(f); setTitle((t) => t || f.name); } catch (e) { form.setError(e instanceof Error ? e.message : 'This file could not be read.'); } finally { setReading(false); } }
  async function save() {
    let filePath = '';
    if (file) {
      filePath = `${w.id}/${op.id}/${crypto.randomUUID()}.${file.name.toLowerCase().split('.').pop()}`;
      const { error } = await supabase.storage.from('solicitations').upload(filePath, file, { contentType: documentType(file) });
      if (error) { form.setError('The original file was not uploaded. Your text is still here; try again.'); return; }
    }
    await form.save('add_source', { title, text: value, relation, filePath }, () => { setValue(''); setTitle(''); setFile(null); });
  }
  return <section className="panel content-panel mt-panel"><h2>Add an addendum, annex or clarification</h2><p>Approval is suspended until you analyze the new text and review what it changes. Nothing is removed automatically.</p>
    <div className="form-row"><label>Name<input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Addendum 1" /></label><Choice label="Kind" value={relation} values={['Addendum', 'Annex', 'Clarification']} onChange={setRelation} /></div>
    <label>Choose a file<input type="file" accept={acceptedDocuments} onChange={(e) => { const f = e.target.files?.[0]; if (f) void pick(f); }} /></label><label>Additional source text<textarea value={value} onChange={(e) => setValue(e.target.value)} rows={5} /></label>{form.notice}
    <button className="button secondary" disabled={value.trim().length < 20 || title.trim().length < 2 || form.busy || reading || w.role !== 'Manager'} onClick={() => void save()}><Plus size={16} />Save source</button></section>;
}

const outcomes = ['Keep both', 'Replaced', 'Removed'];
function Impact({ source, op, items }: { source: Item } & TabProps) {
  const w = useWorkspace(), form = useSave(op), rows = useMemo(() => compareSource(source.id, items), [source.id, items]);
  const [choice, setChoice] = useState<Record<string, string>>({}), [quote, setQuote] = useState<Record<string, string>>({}), [reason, setReason] = useState('');
  const say = (i?: Item) => text(obj(i?.payload)['obligation']);
  const decisions = rows.flatMap((r: Comparison) => { const action = r.before ? choice[r.before.id] : undefined; return r.before && action && action !== 'Keep both' ? [{ oldId: r.before.id, newId: action === 'Replaced' ? (r.after?.id ?? '') : '', action, quote: action === 'Removed' ? (quote[r.before.id] ?? '') : '' }] : []; });
  return <section className="panel content-panel mt-panel"><span className="mini-label">WHAT CHANGED</span><h2>{text(obj(source.payload)['title'])}</h2><p>Clauses are matched by their wording, so check every pair. A clause that is not mentioned stays active unless you quote the text that removes it.</p>
    <div className="pill-row">{['Changed', 'Uncertain', 'Added', 'Unchanged', 'Not mentioned'].map((k) => <span className="status-chip" key={k}>{k}: {rows.filter((r) => r.kind === k).length}</span>)}</div>
    {rows.map((r) => <div className="impact-row" key={`${r.before?.id}-${r.after?.id}`}><div><span className="status-chip">{r.kind}</span>{r.before && r.after ? <Differences before={say(r.before)} after={say(r.after)} /> : <p>{say(r.after ?? r.before)}</p>}
      {r.before && r.after && <small>Before: “{text(obj(r.before.payload)['quote'])}”<br />Now: “{text(obj(r.after.payload)['quote'])}”</small>}
      {r.before && <small>Affects {items.filter((i) => i.kind === 'section' && Array.isArray(obj(i.payload)['requirementIds']) && (obj(i.payload)['requirementIds'] as unknown[]).includes(r.before?.id)).map((i) => text(obj(i.payload)['title'])).join(', ') || 'no linked section'}</small>}</div>
      {r.before && <div><Choice label="Decision" value={choice[r.before.id] ?? 'Keep both'} values={outcomes.filter((o) => o !== 'Replaced' || !!r.after)} labels={{ 'Keep both': r.after ? 'Keep both clauses' : 'Keep clause' }} onChange={(v) => { const key = r.before?.id; if (key) setChoice((c) => ({ ...c, [key]: v })); }} />{choice[r.before.id] === 'Removed' && <label>Exact quote that removes it<input value={quote[r.before.id] ?? ''} onChange={(e) => { const key = r.before?.id; if (key) setQuote((q) => ({ ...q, [key]: e.target.value })); }} /></label>}</div>}</div>)}
    <label>Why these decisions are correct<textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} /></label>{form.notice}
    <button className="button primary" disabled={form.busy || reason.trim().length < 10 || w.role !== 'Manager'} onClick={() => void form.save('resolve_amendment', { sourceId: source.id, reason, decisions }, () => toast.success('Impact recorded. Confirm the new clauses, then the baseline.'))}>Confirm impact</button><small className="block-small">{items.filter((i) => i.kind === 'requirement' && isActive(i)).length} active clauses · {decisions.length} will be retired{w.role !== 'Manager' && ' · Switch to Manager to confirm'}</small></section>;
}
