import { useState } from 'react';
import { useServerFn } from '@tanstack/react-start';
import { useMutation } from '@tanstack/react-query';
import { Copy, Link2, Plus } from 'lucide-react';
import { inviteToOpportunity, revokeInvitation } from '@/lib/workspace.functions';
import { obj, shortDate, text, yes, type Item, type Opportunity } from '@/lib/bidweave';
import { useSave, useWorkspace } from './workspace';
import { Check, Choice } from './ui';
import { Tasks } from './lists';

type TabProps = { op: Opportunity; items: Item[] };
export function Team({ op, items }: TabProps) {
  return <><div className="split-grid"><TaskPanel op={op} items={items} /><Comments op={op} items={items} /></div><Invitations op={op} /></>;
}

const blank = { title: '', instructions: '', owner: '', due: '', priority: 'Normal' };
function TaskPanel({ op, items }: TabProps) {
  const w = useWorkspace(), form = useSave(op), [v, setV] = useState(blank), set = (k: keyof typeof blank, value: string) => setV((p) => ({ ...p, [k]: value }));
  return <section className="panel content-panel"><h2>Assignments</h2><p>Name who is responsible. A name does not create an account.</p>
    {!w.share && <><label>Task<input value={v.title} onChange={(e) => set('title', e.target.value)} /></label><label>Instructions<textarea rows={2} value={v.instructions} onChange={(e) => set('instructions', e.target.value)} /></label><div className="field-grid"><label>Responsible owner<input value={v.owner} onChange={(e) => set('owner', e.target.value)} /></label><label>Due date<input type="date" value={v.due} onChange={(e) => set('due', e.target.value)} /></label><Choice label="Priority" value={v.priority} values={['High', 'Normal', 'Low']} onChange={(x) => set('priority', x)} /></div>{form.notice}
      <div className="action-row"><button className="button secondary" disabled={v.title.trim().length < 3 || form.busy || w.role === 'Approver'} onClick={() => void form.save('add_task', v, () => setV(blank))}><Plus size={15} />Create task</button><button className="button secondary" disabled={form.busy || w.role !== 'Manager'} onClick={() => void form.save('assign_gaps', {})}>Create tasks for missing proof</button></div></>}
    <Tasks items={items.filter((i) => i.kind === 'task')} /></section>;
}

function Comments({ op, items }: TabProps) {
  const w = useWorkspace(), form = useSave(op), [comment, setComment] = useState(''), [blocking, setBlocking] = useState(false), [parent, setParent] = useState(''), all = items.filter((i) => i.kind === 'comment');
  const row = (i: Item) => { const p = obj(i.payload); return <><p>{text(p['text'])}</p><small>{text(p['role']) || 'Comment'} · {shortDate(i.created_at)}{yes(p['blocking']) && ` · ${yes(p['resolved']) ? 'Resolved' : 'Blocks approval'}`}</small></>; };
  return <section className="panel content-panel"><h2>Review comments</h2>{!all.length && <div className="notice">No comments yet.</div>}
    {all.filter((i) => !text(obj(i.payload)['parentId'])).map((i) => <div className="comment-row" key={i.id}>{row(i)}<div className="row-actions"><button className="text-link" onClick={() => setParent(i.id)}>Reply</button>{!yes(obj(i.payload)['resolved']) && <button className="text-link" disabled={w.role !== 'Reviewer' || form.busy} onClick={() => void form.save('review_item', { id: i.id, itemVersion: i.version, reason: 'Resolved by reviewer' })}>Resolve</button>}</div>{all.filter((r) => text(obj(r.payload)['parentId']) === i.id).map((r) => <div className="reply" key={r.id}>{row(r)}</div>)}</div>)}
    <label>{parent ? 'Reply' : 'Comment'}<textarea rows={3} value={comment} onChange={(e) => setComment(e.target.value)} /></label>{parent ? <button className="text-link" onClick={() => setParent('')}>Write a new comment instead</button> : <Check checked={blocking} onChange={setBlocking}>Block final approval until resolved</Check>}{form.notice}
    <div className="action-row"><button className="button secondary" disabled={comment.trim().length < 3 || form.busy} onClick={() => void form.save('add_comment', { text: comment, blocking: !parent && blocking, parentId: parent }, () => { setComment(''); setBlocking(false); setParent(''); })}>Save comment</button></div></section>;
}

function Invitations({ op }: { op: Opportunity }) {
  const w = useWorkspace(), [role, setRole] = useState('Contributor'), [label, setLabel] = useState(''), [hours, setHours] = useState('8'), [link, setLink] = useState(''), [copied, setCopied] = useState(false);
  const send = useServerFn(inviteToOpportunity), end = useServerFn(revokeInvitation);
  const invite = useMutation({ mutationFn: send, onSuccess: (r) => { setLink(`${window.location.origin}/join#${r.token}`); setCopied(false); setLabel(''); void w.refresh(); } }), revoke = useMutation({ mutationFn: end, onSuccess: () => w.refresh() });
  if (w.share || !w.data) return null;
  const mine = w.data.invitations.filter((i) => i.opportunity_id === op.id);
  return <section className="panel content-panel mt-panel"><h2>Invite one person to this opportunity</h2><p>The link works once. The person sees only this opportunity, and cannot approve, submit or open your organization knowledge.</p>
    <div className="field-grid"><Choice label="They can act as" value={role} values={['Contributor', 'Reviewer']} onChange={setRole} /><Choice label="Access ends after" value={hours} values={['1', '4', '8', '24']} labels={{ 1: '1 hour', 4: '4 hours', 8: '8 hours', 24: '24 hours or workspace expiry' }} onChange={setHours} /><label>Label for you<input value={label} maxLength={80} onChange={(e) => setLabel(e.target.value)} placeholder="Who this link is for" /></label></div>
    {(invite.error || revoke.error) && <p role="alert" className="notice danger">{(invite.error ?? revoke.error)?.message}</p>}<button className="button secondary" disabled={invite.isPending || w.role !== 'Manager'} onClick={() => invite.mutate({ data: { wid: w.id, oid: op.id, role: role === 'Reviewer' ? 'Reviewer' : 'Contributor', label, hours: Number(hours) } })}><Link2 size={15} />Create private link</button>
    {link && <div className="notice success stack"><strong>Copy this now. It is not shown again.</strong><input readOnly aria-label="Invitation link" value={link} onFocus={(e) => e.target.select()} /><button className="button secondary" onClick={() => void navigator.clipboard.writeText(link).then(() => setCopied(true)).catch(() => setCopied(false))}><Copy size={14} />{copied ? 'Copied' : 'Copy link'}</button></div>}
    {mine.map((i) => { const ended = !!i.revoked_at || Date.parse(i.expires_at) <= Date.now(); return <div className="evidence-row" key={i.id}><div><strong>{i.label || 'Invitation'} · {i.role}</strong><small>{i.revoked_at ? 'Revoked' : ended ? 'Expired' : i.redeemed_at ? `In use since ${shortDate(i.redeemed_at)}` : 'Not used yet'} · until {shortDate(i.expires_at)}</small></div>{!ended && <button className="text-link" disabled={revoke.isPending} onClick={() => revoke.mutate({ data: { id: i.id } })}>Revoke</button>}</div>; })}</section>;
}
