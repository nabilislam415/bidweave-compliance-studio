import { useState } from 'react';
import { Link, getRouteApi } from '@tanstack/react-router';
import { ArrowLeft, ArrowRight, CheckCircle2, ChevronRight, FileText, LoaderCircle, Plus, Search, ShieldCheck, Upload } from 'lucide-react';
import { obj, shortDate, text, type Opportunity } from '@/lib/bidweave';
import { useWorkspace } from './workspace';
import { Intake } from './intake';
import { RolePicker, SessionNotice } from './shell';
import { Choice, Empty } from './ui';
import { Summary } from './summary';
import { Sources } from './sources';
import { Compliance } from './compliance';
import { Studio } from './studio';
import { Team } from './team';
import { Readiness } from './readiness';
import { Submission } from './submission';
import { InboxView, LibraryView, Reports, Tasks } from './lists';

const route = getRouteApi('/app');
const tabs = ['Summary', 'Sources', 'Compliance', 'Studio', 'Team', 'Readiness', 'Submission', 'Timeline'];
const headings: Record<string, string> = { opportunities: 'Opportunities', inbox: 'Inbox', knowledge: 'Organization knowledge', tasks: 'My tasks', submissions: 'Submissions and outcomes' };

export function Product() {
  const w = useWorkspace(), s = route.useSearch(), [intake, setIntake] = useState<'paste' | 'upload' | null>(null);
  const op = w.data?.opportunities.find((o) => o.id === s.op), items = w.data?.items.filter((i) => i.opportunity_id === op?.id) ?? [], tab = tabs.includes(s.tab ?? '') ? s.tab : 'Summary', view = s.view && headings[s.view] ? s.view : 'opportunities', deadline = text(obj(op?.details)['deadline']);
  return <div className="page product-page"><div className="page-heading"><div className="min-w-0">{op ? <Link to="/app" className="text-link back-link"><ArrowLeft size={14} />All opportunities</Link> : <div className="eyebrow">{w.share ? 'SHARED WITH YOU' : 'YOUR PRIVATE WORKSPACE'}</div>}<h1>{op ? op.title : headings[view]}</h1></div><RolePicker /></div><SessionNotice />
    {w.share && <div className="notice"><ShieldCheck size={17} />You are working in someone else’s opportunity as {w.share.role} until {shortDate(w.share.expires_at)}.<button className="text-link" onClick={() => w.openShare('')}>Leave for my workspace</button></div>}
    {w.loading && <div className="notice"><LoaderCircle size={17} className="spin" />Connecting your isolated workspace…</div>}
    {!op && !s.op && view === 'opportunities' && <OpportunityList open={setIntake} />}{!op && view === 'knowledge' && <LibraryView />}{!op && view === 'inbox' && <InboxView />}{!op && view === 'submissions' && <Reports />}{!op && view === 'tasks' && <section className="panel"><Tasks filters items={w.data?.items.filter((i) => i.kind === 'task') ?? []} /></section>}
    {s.op && !op && !w.loading && <div className="notice danger">Opportunity unavailable. It may be expired, deleted, or outside your workspace.</div>}
    {op && <><div className="op-meta"><span className="status-chip">{op.status}</span><span>{op.kind}</span><span>{deadline ? `Due ${shortDate(deadline)} your time · issuer ${deadline.replace('T', ' ')}` : 'Deadline unconfirmed'}</span><span>Revision {op.version}</span><span role="status"><CheckCircle2 size={13} />{w.busy ? 'Saving…' : 'Up to date'}</span></div><nav className="op-tabs" aria-label="Opportunity">{tabs.map((t) => <Link key={t} to="/app" search={{ op: op.id, tab: t }} className={tab === t ? 'selected' : ''}>{t}</Link>)}</nav>
      {tab === 'Summary' && <Summary op={op} items={items} />}{tab === 'Sources' && <Sources op={op} items={items} focus={s.focus ?? ''} />}{tab === 'Compliance' && <Compliance op={op} items={items} />}{tab === 'Studio' && <Studio op={op} items={items} />}{tab === 'Team' && <Team op={op} items={items} />}{tab === 'Readiness' && <Readiness op={op} items={items} />}{tab === 'Submission' && <Submission op={op} items={items} />}{tab === 'Timeline' && <Timeline op={op} />}</>}
    <Intake mode={intake} onClose={() => setIntake(null)} /></div>;
}

function OpportunityList({ open }: { open: (mode: 'paste' | 'upload') => void }) {
  const w = useWorkspace(), s = route.useSearch(), navigate = route.useNavigate(), [kind, setKind] = useState('All types'), [state, setState] = useState('All states'), [sort, setSort] = useState('Recently updated'), all = w.data?.opportunities ?? [], due = (o: Opportunity) => Date.parse(text(obj(o.details)['deadline'])) || Infinity, ready = (id: string) => w.data?.readiness[id];
  const shown = all.filter((o) => (kind === 'All types' || o.kind === kind) && (state === 'All states' || o.status === state) && [o.title, o.status, text(obj(o.details)['issuer']), text(obj(o.details)['manager'])].join(' ').toLowerCase().includes((s.q ?? '').toLowerCase())).sort((a, b) => sort === 'Due first' ? due(a) - due(b) : sort === 'Most ready' ? (ready(b.id)?.score ?? -1) - (ready(a.id)?.score ?? -1) : 0);
  if (!all.length) return <section className="panel"><Empty title="Your next proposal starts with a source." description="Paste a solicitation or upload a readable document. AI will propose cited requirements for you to confirm."><button className="button primary" onClick={() => open('paste')}>Paste solicitation<ArrowRight size={16} /></button><button className="button secondary" onClick={() => open('upload')}><Upload size={16} />Upload document</button></Empty></section>;
  return <><div className="list-toolbar"><div className="search-field"><Search size={17} /><input aria-label="Search opportunities" placeholder="Search title, issuer, manager or status…" value={s.q ?? ''} onChange={(e) => void navigate({ to: '.', search: (prev) => ({ ...prev, q: e.target.value }), replace: true })} /></div><Choice label="Type" value={kind} values={['All types', 'Grant', 'RFP', 'Tender']} onChange={setKind} /><Choice label="State" value={state} values={['All states', ...new Set(all.map((o) => o.status))]} onChange={setState} /><Choice label="Sort" value={sort} values={['Recently updated', 'Due first', 'Most ready']} onChange={setSort} />{!w.share && <button className="button primary" onClick={() => open('paste')}><Plus size={16} />New opportunity</button>}</div>
    <section className="panel"><div className="op-list">{shown.map((o) => { const r = ready(o.id), d = obj(o.details); return <Link key={o.id} to="/app" search={{ op: o.id }} className="op-row"><span className="small-empty-icon"><FileText size={21} /></span><div><strong>{o.title}</strong><p>{o.kind} · {text(d['issuer']) || 'Issuer unconfirmed'} · {shortDate(text(d['deadline'])) || 'No confirmed deadline'}</p><small>{r?.blockers[0] ? `Next: ${r.blockers[0]}` : 'No blockers'}</small></div><span className="status-chip">{o.status}</span><strong className="row-score">{r?.score == null ? '—' : r.score.toFixed(1)}</strong><ChevronRight size={17} /></Link>; })}{!shown.length && <div className="notice">No opportunities match.</div>}</div></section></>;
}

function Timeline({ op }: { op: Opportunity }) {
  const w = useWorkspace(), events = w.data?.events.filter((e) => e.opportunity_id === op.id) ?? [];
  return <section className="panel content-panel"><h2>Source-to-decision history</h2>{w.share && <p>The full history is visible to the workspace owner.</p>}{events.map((e) => <div className="audit-row" key={e.id}><span className="green-dot" /><div><strong>{e.action.replaceAll('_', ' ')}</strong><p>{e.acting_role} · {shortDate(e.created_at)}</p><small>{e.reason || 'Saved change'} · session {e.session_id.slice(0, 8)}</small></div></div>)}</section>;
}
