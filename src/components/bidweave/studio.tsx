import { useEffect, useRef, useState } from 'react';
import { useServerFn } from '@tanstack/react-start';
import { useMutation, useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { FileText, History, LoaderCircle, Save, ShieldCheck, Sparkles } from 'lucide-react';
import { runAgent } from '@/lib/ai.functions';
import { sectionHistory } from '@/lib/workspace.functions';
import { isActive, obj, shortDate, text, wordCount, yes, type Item, type Opportunity } from '@/lib/bidweave';
import { useSave, useWorkspace } from './workspace';
import { Check, Choice, Differences } from './ui';
import { Evidence } from './evidence';
import { BudgetPanel } from './budget-panel';

type TabProps = { op: Opportunity; items: Item[] };
type Edit = 'draft' | 'rewrite' | 'shorten' | 'expand' | 'review' | 'eligibility';
const ids = (i?: Item) => { const v = obj(i?.payload)['requirementIds']; return Array.isArray(v) ? v.map((x) => text(x)) : []; };

export function Studio({ op, items }: TabProps) {
  const [id, setId] = useState(''), [draftKey, setDraftKey] = useState(0), sections = items.filter((i) => i.kind === 'section').sort((a, b) => Number(obj(a.payload)['order'] ?? 0) - Number(obj(b.payload)['order'] ?? 0));
  const section = sections.find((i) => i.id === id), gaps = items.filter((i) => i.kind === 'requirement' && isActive(i) && !sections.some((s) => ids(s).includes(i.id)));
  const open = (next: string) => { setId(next); setDraftKey((n) => n + 1); };
  return <><section className="panel content-panel"><div className="panel-heading plain"><h2>Response outline</h2><button className="button secondary" onClick={() => open('')}>New section</button></div>
    <div className="section-list">{sections.map((i) => <button key={i.id} className={`section-button ${id === i.id ? 'selected' : ''}`} onClick={() => open(i.id)}><FileText size={15} />{text(obj(i.payload)['title'])}<span>{yes(obj(i.payload)['reviewed']) ? 'Reviewed' : wordCount(text(obj(i.payload)['text'])) ? 'Needs review' : 'Empty'}</span></button>)}</div>
    {!!gaps.length && <small className="block-small">{gaps.length} active requirement{gaps.length > 1 ? 's are' : ' is'} not linked to a section yet.</small>}<Outline op={op} hasSections={!!sections.length} /></section>
    <SectionEditor key={`${op.id}-${draftKey}`} op={op} items={items} section={section} onCreated={setId} /><BudgetPanel op={op} items={items} /></>;
}

function Outline({ op, hasSections }: { op: Opportunity; hasSections: boolean }) {
  const w = useWorkspace(), ai = useMutation({ mutationFn: useServerFn(runAgent) }), [saving, setSaving] = useState(false), baseline = yes(obj(op.details)['baselineConfirmed']);
  if (w.share) return null;
  async function accept() {
    setSaving(true);
    try {
      for (const s of ai.data?.sections ?? []) await w.command('save_section', { title: s.title.length < 3 ? `Section ${s.title}` : s.title, text: '', requirementIds: s.requirementIds, wordLimit: s.wordLimit, claimsConfirmed: false }, op);
      ai.reset();
      toast.success('Outline saved. Each section still needs writing and review.');
    } catch { /* the failed section is already reported; saved sections stay */ } finally { setSaving(false); }
  }
  return <div className="outline-ai"><button className="button secondary" disabled={ai.isPending || !baseline} onClick={() => ai.mutate({ data: { wid: w.id, oid: op.id, task: 'outline', offset: 0, language: 'English', instruction: '', key: crypto.randomUUID() } })}>{ai.isPending ? <LoaderCircle className="spin" size={15} /> : <Sparkles size={15} />}{hasSections ? 'Propose more sections' : 'Propose an outline'}</button>{!baseline && <small className="block-small">Confirm the baseline in Readiness first.</small>}{ai.error && <p role="alert" className="notice danger">{ai.error.message}</p>}
    {ai.data && <div className="notice ai stack">{ai.data.sections.map((s, n) => <div key={n}><strong>{s.title}</strong><p>{s.purpose} · {s.requirementIds.length} linked{s.wordLimit && ` · ${s.wordLimit} words`}</p></div>)}<p>{ai.data.notes}</p><button className="button secondary" disabled={saving} onClick={() => void accept()}>{saving ? 'Saving…' : `Add ${ai.data.sections.length} sections`}</button></div>}</div>;
}

type SaveState = 'Not saved yet' | 'Saved' | 'Unsaved changes' | 'Saving…' | 'Save failed · your text is kept';
function SectionEditor({ op, items, section, onCreated }: TabProps & { section: Item | undefined; onCreated: (id: string) => void }) {
  const w = useWorkspace(), form = useSave(op), p = obj(section?.payload), box = useRef<HTMLTextAreaElement>(null), requirements = items.filter((i) => i.kind === 'requirement' && isActive(i));
  const [id, setId] = useState(section?.id ?? ''), [version, setVersion] = useState(section?.version ?? 0), [title, setTitle] = useState(text(p['title'])), [draft, setDraft] = useState(text(p['text'])), [limit, setLimit] = useState(text(p['wordLimit'])), [linked, setLinked] = useState(ids(section)), [claims, setClaims] = useState(yes(p['claimsConfirmed']));
  const [state, setState] = useState<SaveState>(section ? 'Saved' : 'Not saved yet'), [conflict, setConflict] = useState(false), [showHistory, setShowHistory] = useState(false), [note, setNote] = useState(''), saving = useRef(false), revision = useRef(0);
  const current = items.find((i) => i.id === id), words = wordCount(draft), over = !!limit && words > Number(limit), canEdit = w.role !== 'Approver' && !(w.share && w.role === 'Reviewer');
  const changed = () => { revision.current++; setState('Unsaved changes'); };
  const write = (value: string) => { setDraft(value); setClaims(false); changed(); };

  async function save(autosave: boolean, useVersion = version) {
    if (saving.current) return;
    saving.current = true;
    const started = revision.current;
    setState('Saving…');
    const result = await form.save('save_section', { id, itemVersion: useVersion, title, text: draft, claimsConfirmed: claims, requirementIds: linked, wordLimit: limit, autosave });
    saving.current = false;
    if (!result) { setState('Save failed · your text is kept'); setConflict(true); return; }
    setConflict(false); setVersion(Number(result['version'])); setState(revision.current === started ? 'Saved' : 'Unsaved changes');
    const saved = text(result['id']);
    if (!id) { setId(saved); onCreated(saved); }
  }
  // Saved sections autosave after a short pause. New ones wait for the first explicit save.
  useEffect(() => {
    if (!id || state !== 'Unsaved changes' || title.trim().length < 3 || !canEdit) return;
    const timer = setTimeout(() => void save(true), 2500);
    return () => clearTimeout(timer);
  });
  const newer = conflict && current && current.version !== version;
  const reviewable = !!current && state === 'Saved' && !yes(obj(current.payload)['reviewed']);
  return <div className="studio-grid mt-panel"><section className="panel content-panel studio-editor"><div className="panel-heading plain"><h2>{id ? 'Edit section' : 'New section'}</h2><span className="tiny-label" role="status">{state}{version ? ` · v${version}` : ''}</span></div>
    <label>Section title<input value={title} disabled={!canEdit} onChange={(e) => { setTitle(e.target.value); changed(); }} placeholder="Use the issuer’s required heading" /></label>
    <label>Response document<textarea ref={box} className="document-editor" rows={17} value={draft} disabled={!canEdit} onChange={(e) => write(e.target.value)} placeholder="Write only what you can substantiate. Mark gaps as [Information Required: …]." /></label>
    <div className="form-meta"><span className={over ? 'danger-text' : ''}>{words}{limit && ` / ${limit}`} words</span><label className="limit-field">Word limit<input inputMode="numeric" value={limit} disabled={!canEdit} onChange={(e) => { setLimit(e.target.value.replace(/\D/g, '')); changed(); }} /></label></div>
    <details className="link-list"><summary>Answers {linked.length} requirement{linked.length === 1 ? '' : 's'}</summary>{requirements.map((r) => <Check key={r.id} checked={linked.includes(r.id)} disabled={!canEdit} onChange={(on) => { setLinked((l) => on ? [...l, r.id] : l.filter((x) => x !== r.id)); changed(); }}>{text(obj(r.payload)['obligation'])}</Check>)}</details>
    <Check checked={claims} disabled={!canEdit} onChange={(v) => { setClaims(v); changed(); }}>I checked material claims and resolved every Information Required marker.</Check>{form.notice}
    {newer && <div className="notice warning stack"><strong>A newer version is saved. Your text has not been lost.</strong><Differences before={text(obj(current.payload)['text'])} after={draft} /><div className="action-row"><button className="button secondary" onClick={() => void save(false, current.version)}>Save mine as the new version</button><button className="button secondary" onClick={() => { const c = obj(current.payload); setTitle(text(c['title'])); setDraft(text(c['text'])); setLinked(ids(current)); setLimit(text(c['wordLimit'])); setClaims(yes(c['claimsConfirmed'])); setVersion(current.version); setConflict(false); form.setError(''); setState('Saved'); }}>Use the saved version</button></div></div>}
    <div className="action-row"><button className="button primary" disabled={form.busy || !canEdit || title.trim().length < 3} onClick={() => void save(false)}><Save size={16} />Save section</button>{id && <button className="button secondary" onClick={() => setShowHistory(!showHistory)}><History size={15} />History</button>}</div>
    {current && w.role === 'Reviewer' && <div className="notice stack"><strong>{yes(obj(current.payload)['reviewed']) ? 'This version is reviewed' : 'Review this exact version'}</strong><label>Review note<input value={note} onChange={(e) => setNote(e.target.value)} placeholder="What you checked or what must change" /></label><div className="action-row"><button className="button secondary" disabled={!reviewable || note.trim().length < 5 || form.busy} onClick={() => void form.save('review_item', { id, itemVersion: version, reason: note }, (r) => { setVersion(Number(r['version'])); setNote(''); toast.success('Section reviewed'); })}><ShieldCheck size={15} />Approve section review</button><button className="button secondary" disabled={state !== 'Saved' || note.trim().length < 5 || form.busy} onClick={() => void form.save('request_changes', { id, itemVersion: version, reason: note }, (r) => { setVersion(Number(r['version'])); setNote(''); toast.success('Change request sent'); })}>Request changes</button></div></div>}
    {showHistory && <Versions sectionId={id} version={version} text={draft} onRestore={(versionId) => form.save('restore_section', { id, itemVersion: version, versionId }, (r) => { setVersion(Number(r['version'])); setClaims(false); })} apply={(t, body) => { setTitle(t); setDraft(body); setState('Saved'); }} canEdit={canEdit && state === 'Saved'} />}</section>
    <div>{!w.share && <Assistant op={op} sectionId={id} draft={draft} selection={() => { const b = box.current; return b && b.selectionEnd > b.selectionStart ? { from: b.selectionStart, to: b.selectionEnd } : { from: 0, to: draft.length }; }} apply={write} />}<div className={w.share ? '' : 'mt-panel'}><Evidence op={op} items={items} /></div></div></div>;
}

function Versions({ sectionId, version, text: currentText, onRestore, apply, canEdit }: { sectionId: string; version: number; text: string; onRestore: (id: string) => Promise<unknown>; apply: (title: string, body: string) => void; canEdit: boolean }) {
  const w = useWorkspace(), read = useServerFn(sectionHistory), history = useQuery({ queryKey: ['section-history', w.id, sectionId, version], queryFn: () => read({ data: { wid: w.id, sectionId } }) }), [open, setOpen] = useState('');
  if (history.isLoading) return <div className="notice">Loading versions…</div>;
  if (history.error) return <div role="alert" className="notice danger">{history.error.message}</div>;
  return <div className="history">{!history.data?.length && <p>No earlier versions yet.</p>}{history.data?.map((h) => { const p = obj(h.payload), previous = obj(p['previous']); return <div className="comment-row" key={h.id}><p><strong>Version {String(p['previousVersion'])}</strong> · {text(p['editor']) || 'Editor'} · {shortDate(h.created_at)}</p><small>{text(p['reason'])}</small><div className="row-actions"><button className="text-link" onClick={() => setOpen(open === h.id ? '' : h.id)}>{open === h.id ? 'Hide comparison' : 'Compare with now'}</button><button className="text-link" disabled={!canEdit || w.busy} onClick={() => void onRestore(h.id).then((r) => { if (r) apply(text(previous['title']), text(previous['text'])); })}>Restore as new version</button></div>{open === h.id && <Differences before={text(previous['text'])} after={currentText} />}</div>; })}</div>;
}

const labels: Record<Edit, string> = { draft: 'Generate this section', rewrite: 'Rewrite selection', shorten: 'Shorten selection', expand: 'Expand from evidence', review: 'Check coverage and claims', eligibility: 'Compare eligibility' };
function Assistant({ op, sectionId, draft, selection, apply }: { op: Opportunity; sectionId: string; draft: string; selection: () => { from: number; to: number }; apply: (v: string) => void }) {
  const w = useWorkspace(), ai = useMutation({ mutationFn: useServerFn(runAgent) }), [task, setTask] = useState<Edit>('draft'), [language, setLanguage] = useState('English'), [instruction, setInstruction] = useState(''), [range, setRange] = useState({ from: 0, to: 0, original: '' });
  const baseline = yes(obj(op.details)['baselineConfirmed']), editsText = task === 'rewrite' || task === 'shorten' || task === 'expand', ready = (baseline || task === 'eligibility') && (!editsText || !!draft.trim()) && (task !== 'draft' || !!sectionId);
  const run = (fresh = false) => { const s = editsText ? selection() : { from: 0, to: draft.length }; setRange({ ...s, original: draft.slice(s.from, s.to) }); ai.mutate({ data: { wid: w.id, oid: op.id, task, offset: 0, language, instruction, fresh, selection: editsText ? draft.slice(s.from, s.to).slice(0, 20000) : '', ...(sectionId ? { sectionId } : {}), key: crypto.randomUUID() } }); };
  const usable = ai.data && ai.variables?.data.task !== 'review' && ai.variables?.data.task !== 'eligibility', same = draft.slice(range.from, range.to) === range.original;
  return <section className="panel content-panel ai-panel"><span className="mini-label ai-label"><Sparkles size={14} /> AI ASSISTANT</span><h2>Grounded assistance.</h2><p>Uses confirmed requirements, approved evidence and approved knowledge. It never decides compliance.</p>
    <Choice label="Task" value={task} values={Object.keys(labels)} labels={labels} onChange={(v) => { const next = (Object.keys(labels) as Edit[]).find((k) => k === v); if (next) setTask(next); }} /><Choice label="Response language" value={language} values={['English', 'Bangla', 'French', 'Spanish', 'Arabic']} onChange={setLanguage} />
    <label>Instruction<textarea rows={2} value={instruction} maxLength={1000} onChange={(e) => setInstruction(e.target.value)} placeholder="Tone, format or a specific point…" /></label>
    <button className="button secondary" disabled={ai.isPending || !ready} onClick={() => run()}>{ai.isPending ? <LoaderCircle className="spin" size={16} /> : <Sparkles size={16} />}{ai.isPending ? 'Working…' : 'Create preview'}</button>
    <small className="block-small">{!baseline && task !== 'eligibility' ? 'Confirm the baseline in Readiness first.' : task === 'draft' && !sectionId ? 'Save the section title first.' : editsText ? 'Select text in the document, or the whole section is used.' : `${w.data?.workspace.ai_calls ?? 0} / 15 AI calls used`}</small>
    {ai.error && <p role="alert" className="notice danger">{ai.error.message}</p>}
    {ai.data && <><small className="block-small">{ai.data.role} · {ai.data.ruleReason} · {ai.data.citations.length} verified citations{ai.data.leftOut > 0 && ` · ${ai.data.leftOut} records did not fit`}{ai.data.reused && <> · earlier result <button className="text-link" onClick={() => run(true)}>Create again</button></>}</small>{!!ai.data.unknownCitations.length && <p className="notice danger">{ai.data.unknownCitations.length} citations do not match a supplied record. Check them before use.</p>}
      {usable && range.original ? <Differences before={range.original} after={ai.data.text} /> : <pre className="ai-preview">{ai.data.text}</pre>}
      {usable && <button className="button secondary" disabled={!same} onClick={() => { apply(draft.slice(0, range.from) + ai.data.text + draft.slice(range.to)); ai.reset(); }}>Use in document</button>}{usable && !same && <small className="block-small">The document changed since this preview. Create it again.</small>}</>}</section>;
}
