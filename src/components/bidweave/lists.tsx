import { useState } from 'react';
import { Link } from '@tanstack/react-router';
import { useServerFn } from '@tanstack/react-start';
import { useMutation } from '@tanstack/react-query';
import { Bell, CheckCircle2, Plus } from 'lucide-react';
import { markNotices } from '@/lib/workspace.functions';
import { frozenStates, obj, shortDate, text, winRate, yes, type Item } from '@/lib/bidweave';
import { useSave, useWorkspace } from './workspace';
import { Choice, Empty } from './ui';

const day = (offset = 0) => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);
const taskStates = ['Open', 'In Progress', 'Ready for Review', 'Completed'];
export function Tasks({ items, filters = false }: { items: Item[]; filters?: boolean }) {
  const w = useWorkspace(), [filter, setFilter] = useState('Open work'), [who, setWho] = useState('');
  const shown = items.filter((i) => {
    const p = obj(i.payload), done = text(p['status']) === 'Completed', due = text(p['due']);
    if (who && !text(p['owner']).toLowerCase().includes(who.toLowerCase())) return false;
    if (!filters || filter === 'All') return true;
    if (filter === 'Completed') return done;
    if (done) return false;
    return filter === 'Unassigned' ? !text(p['owner']) : filter === 'Due soon' ? !!due && due >= day() && due <= day(7) : filter === 'Overdue' ? !!due && due < day() : filter === 'Awaiting review' ? text(p['status']) === 'Ready for Review' : true;
  });
  if (!items.length) return <Empty title="No tasks yet" description="Create an assignment from an opportunity’s Team tab." />;
  return <>{filters && <div className="list-toolbar padded"><Choice label="Show" value={filter} values={['Open work', 'Unassigned', 'Due soon', 'Overdue', 'Awaiting review', 'Completed', 'All']} onChange={setFilter} /><label>Owner<input value={who} onChange={(e) => setWho(e.target.value)} placeholder="Name" /></label></div>}
    <div className="op-list">{shown.map((i) => <TaskRow key={i.id} item={i} />)}{!shown.length && <div className="notice">No tasks match this view.</div>}</div>{w.role === 'Contributor' && <small className="block-small">Mark work Ready for Review. A Reviewer or Manager completes it.</small>}</>;
}
function TaskRow({ item }: { item: Item }) {
  const w = useWorkspace(), op = w.data?.opportunities.find((o) => o.id === item.opportunity_id), form = useSave(op), p = obj(item.payload), [editing, setEditing] = useState(false), [owner, setOwner] = useState(text(p['owner'])), [due, setDue] = useState(text(p['due'])), late = !!text(p['due']) && text(p['due']) < day() && text(p['status']) !== 'Completed', base = { id: item.id, itemVersion: item.version };
  return <div className="task-row"><CheckCircle2 size={18} /><div><strong>{text(p['title'])}</strong><p>{text(p['owner']) || 'Unassigned'}{text(p['due']) && <> · <span className={late ? 'danger-text' : ''}>{late ? 'Overdue ' : 'Due '}{text(p['due'])}</span></>}{text(p['priority']) === 'High' && ' · High priority'}{op && <> · <Link className="text-link" to="/app" search={{ op: op.id, tab: 'Team' }}>{op.title}</Link></>}</p>{text(p['instructions']) && <small>{text(p['instructions'])}</small>}{form.notice}{editing && <div className="inline-form"><input aria-label="Task owner" value={owner} onChange={(e) => setOwner(e.target.value)} placeholder="Owner" /><input aria-label="Task due date" type="date" value={due} onChange={(e) => setDue(e.target.value)} /><button className="button secondary" disabled={form.busy} onClick={() => void form.save('update_task', { ...base, owner, due }, () => setEditing(false))}>Save</button></div>}</div>
    <div className="task-actions"><Choice label="Status" value={text(p['status']) || 'Open'} values={taskStates} disabled={form.busy || !op} onChange={(status) => void form.save('update_task', { ...base, status })} />{!w.share && w.role === 'Manager' && <button className="text-link" onClick={() => setEditing(!editing)}>Reassign</button>}</div></div>;
}

export function SubmissionsList({ items }: { items: Item[] }) {
  const w = useWorkspace();
  if (!items.length) return <Empty title="No submission records" description="Exporting never creates a submission. Record actual delivery after approval." />;
  return <div className="op-list">{items.map((i) => { const p = obj(i.payload), op = w.data?.opportunities.find((o) => o.id === i.opportunity_id), outcome = i.kind === 'outcome'; return <div className="op-row" key={i.id}><CheckCircle2 size={18} /><div><strong>{outcome ? text(p['state']) : 'Submitted'} · {text(p['reference'])}</strong><p>{op?.title} · {outcome ? text(p['date']) : shortDate(text(p['submittedAt']) || i.created_at)}{!outcome && ` · ${text(p['channel'])} · Manual report`}{yes(p['late']) && ' · After the deadline'}{text(p['followUp']) && ` · Follow up ${text(p['followUp'])}`}</p>{text(p['feedback']) && <p>{text(p['feedback'])}</p>}</div></div>; })}</div>;
}

export function Reports() {
  const w = useWorkspace(), ops = w.data?.opportunities ?? [], items = w.data?.items ?? [], rate = winRate(ops.map((o) => o.status)), open = ops.filter((o) => !frozenStates.includes(o.status) && o.status !== 'No Bid');
  const figures = [['Active', open.length], ['Due in 7 days', open.filter((o) => { const d = Date.parse(text(obj(o.details)['deadline'])); return d > Date.now() && d < Date.now() + 7 * 86400000; }).length], ['Overdue tasks', items.filter((i) => i.kind === 'task' && text(obj(i.payload)['status']) !== 'Completed' && !!text(obj(i.payload)['due']) && text(obj(i.payload)['due']) < day()).length], ['Submissions recorded', items.filter((i) => i.kind === 'submission').length], ['Awarded', ops.filter((o) => o.status === 'Awarded').length], ['Unsuccessful', ops.filter((o) => o.status === 'Unsuccessful').length], ['Win rate', rate === null ? 'N/A' : `${rate.toFixed(1)}%`]] as const;
  return <><section className="panel report-row">{figures.map(([label, value]) => <div key={label}><small>{label}</small><strong>{w.data ? value : '—'}</strong></div>)}</section><section className="panel mt-panel"><SubmissionsList items={items.filter((i) => i.kind === 'submission' || i.kind === 'outcome').reverse()} /></section></>;
}

export function InboxView() {
  const w = useWorkspace(), mark = useMutation({ mutationFn: useServerFn(markNotices), onSuccess: () => w.refresh() }), [resolved, setResolved] = useState(false), all = w.data?.notices ?? [], shown = all.filter((n) => !!n.resolved_at === resolved), unread = shown.filter((n) => !n.read_at);
  if (w.share) return <Empty title="Alerts belong to the owner" description="Open your own workspace to see your alerts." />;
  return <section className="panel content-panel"><div className="panel-heading plain"><h2>{resolved ? 'Resolved' : 'Needs attention'}</h2><div className="row-actions"><button className="text-link" onClick={() => setResolved(!resolved)}>{resolved ? 'Show open alerts' : 'Show resolved'}</button>{!!unread.length && !resolved && <button className="text-link" disabled={mark.isPending} onClick={() => mark.mutate({ data: { wid: w.id, ids: unread.map((n) => n.id), read: true } })}>Mark all read</button>}</div></div><p>Alerts update when you open or change your workspace. No emails are sent.</p>{mark.error && <p role="alert" className="notice danger">{mark.error.message}</p>}
    {!shown.length && <Empty title={resolved ? 'Nothing resolved yet' : 'Nothing needs attention'} description="Deadlines, overdue tasks, missing proof and addenda appear here." />}
    {shown.map((n) => <div className={`inbox-row ${n.read_at ? '' : 'unread'}`} key={n.id}><Bell size={17} /><div><strong>{n.opportunity_id ? <Link to="/app" search={{ op: n.opportunity_id, tab: n.tab }}>{n.title}</Link> : n.title}</strong><p>{n.reason}</p><small>{n.urgency} · For {n.recipient} · {shortDate(n.created_at)}</small></div>{!resolved && <button className="text-link" disabled={mark.isPending} onClick={() => mark.mutate({ data: { wid: w.id, ids: [n.id], read: !n.read_at } })}>{n.read_at ? 'Mark unread' : 'Mark read'}</button>}</div>)}</section>;
}

const categories = ['Identity', 'Mission', 'Project experience', 'Staff', 'Methodology', 'Certificate', 'Policy', 'Approved answer', 'Finance', 'Writing preference', 'General'], blank = { title: '', text: '', category: 'General', source: '', validUntil: '' };
export function LibraryView() {
  const w = useWorkspace(), form = useSave(), [v, setV] = useState(blank), [editing, setEditing] = useState<Item | null>(null), [query, setQuery] = useState(''), set = (k: keyof typeof blank, value: string) => setV((p) => ({ ...p, [k]: value })), items = w.data?.items.filter((i) => i.kind === 'knowledge' && !yes(obj(i.payload)['archived'])) ?? [], shown = items.filter((i) => Object.values(obj(i.payload)).join(' ').toLowerCase().includes(query.toLowerCase())), reset = () => { setV(blank); setEditing(null); };
  if (w.share) return <Empty title="Organization knowledge is private" description="Your invitation covers one opportunity only." />;
  return <section className="panel content-panel"><h2>Private, reusable organization knowledge</h2><p>Only internally approved records can be reused in a proposal. Approval is not external certification.</p>{items.length > 3 && <input aria-label="Search knowledge" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search titles, facts or sources…" />}
    {shown.map((i) => { const p = obj(i.payload); return <div className="evidence-row stacked" key={i.id}><div><strong>{text(p['title'])}</strong><p>{text(p['text'])}</p><small>{text(p['category']) || 'General'} · {text(p['basis']) || 'Self-reported'}{text(p['source']) && ` · ${text(p['source'])}`}{text(p['validUntil']) && ` · valid until ${text(p['validUntil'])}`} · version {i.version} · {yes(p['approved']) ? 'Internally approved' : 'Awaiting review'}</small></div><div className="row-actions">{!yes(p['approved']) && <button className="text-link" disabled={w.role !== 'Reviewer' || form.busy} onClick={() => void form.save('review_item', { id: i.id, itemVersion: i.version, reason: 'Fact checked by reviewer' })}>Approve for reuse</button>}<button className="text-link" onClick={() => { setEditing(i); setV({ title: text(p['title']), text: text(p['text']), category: text(p['category']) || 'General', source: text(p['source']), validUntil: text(p['validUntil']) }); }}>Edit</button><button className="text-link" disabled={form.busy} onClick={() => void form.save('archive_knowledge', { id: i.id, itemVersion: i.version })}>Archive</button></div></div>; })}
    {!items.length && <div className="notice">No organization facts have been added. Unknown facts stay unknown.</div>}<h3>{editing ? 'Edit knowledge' : 'Add knowledge'}</h3>{editing && <small className="block-small">Saving reopens review here and wherever this fact is used.</small>}
    <div className="field-grid"><label>Knowledge title<input value={v.title} onChange={(e) => set('title', e.target.value)} /></label><Choice label="Category" value={v.category} values={categories} onChange={(x) => set('category', x)} /><label>Supporting document<input value={v.source} onChange={(e) => set('source', e.target.value)} placeholder="Leave empty if self-reported" /></label><label>Valid until<input type="date" value={v.validUntil} onChange={(e) => set('validUntil', e.target.value)} /></label></div><label>Actual fact / supported excerpt<textarea rows={4} value={v.text} onChange={(e) => set('text', e.target.value)} /></label>{form.notice}
    <div className="action-row"><button className="button primary" disabled={v.title.trim().length < 3 || v.text.trim().length < 10 || form.busy || w.role === 'Approver'} onClick={() => void form.save(editing ? 'update_knowledge' : 'add_knowledge', { ...v, ...(editing ? { id: editing.id, itemVersion: editing.version } : {}) }, reset)}><Plus size={15} />{editing ? 'Save changes' : 'Save organization knowledge'}</button>{editing && <button className="button secondary" onClick={reset}>Cancel</button>}</div></section>;
}
