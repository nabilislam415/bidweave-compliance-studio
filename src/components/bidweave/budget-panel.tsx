import { useState } from 'react';
import { Plus, Save, Trash2 } from 'lucide-react';
import { budgetTotal, isOverCeiling, lineTotal, type Adjustment, type BudgetLine } from '@/lib/budget';
import { obj, text, yes, type Item, type Opportunity } from '@/lib/bidweave';
import { useSave, useWorkspace } from './workspace';
import { Check } from './ui';

const list = (value: unknown) => (Array.isArray(value) ? value.map((x) => obj(x)) : []);
export function BudgetPanel({ op, items }: { op: Opportunity; items: Item[] }) {
  const budget = items.find((i) => i.kind === 'budget');
  return <Editor key={`${op.id}-${budget?.version ?? 0}`} op={op} budget={budget} />;
}

function Editor({ op, budget }: { op: Opportunity; budget: Item | undefined }) {
  const w = useWorkspace(), form = useSave(op), p = obj(budget?.payload), d = obj(op.details), ceiling = text(d['ceiling']);
  const [currency, setCurrency] = useState(text(p['currency']) || text(d['currency'])), [basis, setBasis] = useState(yes(p['basisConfirmed'])), [narrative, setNarrative] = useState(text(p['narrative']));
  const [lines, setLines] = useState<BudgetLine[]>(() => list(p['lines']).map((l) => ({ description: text(l['description']), quantity: text(l['quantity']), unitPrice: text(l['unitPrice']) })));
  const [adjustments, setAdjustments] = useState<Adjustment[]>(() => list(p['adjustments']).map((a) => ({ description: text(a['description']), amount: text(a['amount']), approved: yes(a['approved']) })));
  const result = budgetTotal(lines, adjustments, currency), over = isOverCeiling(result.total, ceiling), mismatch = !!text(d['currency']) && !!currency && text(d['currency']) !== currency, pending = adjustments.filter((a) => !a.approved).length;
  const line = (n: number, change: Partial<BudgetLine>) => setLines((all) => all.map((l, i) => (i === n ? { ...l, ...change } : l)));
  const adjust = (n: number, change: Partial<Adjustment>) => setAdjustments((all) => all.map((a, i) => (i === n ? { ...a, ...change } : a)));
  return <section className="panel content-panel mt-panel"><h2>Budget</h2><p>Exact decimal totals. A missing quantity or price keeps the total unknown.</p>
    <label className="short-field">Budget currency<input value={currency} maxLength={3} onChange={(e) => setCurrency(e.target.value.toUpperCase().trim())} placeholder="USD" /></label>
    {!!lines.length && <div className="table-wrap"><table className="budget-table"><thead><tr><th>DESCRIPTION</th><th>QUANTITY</th><th>UNIT PRICE</th><th>TOTAL</th><th /></tr></thead><tbody>{lines.map((l, n) => <tr key={n}><td><input aria-label={`Line ${n + 1} description`} value={l.description} onChange={(e) => line(n, { description: e.target.value })} /></td><td><input aria-label={`Line ${n + 1} quantity`} inputMode="decimal" value={l.quantity} onChange={(e) => line(n, { quantity: e.target.value.trim() })} /></td><td><input aria-label={`Line ${n + 1} unit price`} inputMode="decimal" value={l.unitPrice} onChange={(e) => line(n, { unitPrice: e.target.value.trim() })} /></td><td>{lineTotal(l, currency) ?? 'Unknown'}</td><td><button className="icon-button" aria-label={`Remove line ${n + 1}`} onClick={() => setLines((all) => all.filter((_, i) => i !== n))}><Trash2 size={15} /></button></td></tr>)}</tbody></table></div>}
    {adjustments.map((a, n) => <div className="inline-form" key={n}><input aria-label={`Adjustment ${n + 1} description`} placeholder="Adjustment allowed by the issuer" value={a.description} onChange={(e) => adjust(n, { description: e.target.value })} /><input aria-label={`Adjustment ${n + 1} amount`} placeholder="-100.00" value={a.amount} onChange={(e) => adjust(n, { amount: e.target.value.trim(), approved: false })} /><Check checked={a.approved} disabled={w.role !== 'Manager'} onChange={(v) => adjust(n, { approved: v })}>Approved</Check><button className="icon-button" aria-label={`Remove adjustment ${n + 1}`} onClick={() => setAdjustments((all) => all.filter((_, i) => i !== n))}><Trash2 size={15} /></button></div>)}
    <div className="action-row"><button className="button secondary" onClick={() => setLines((all) => [...all, { description: '', quantity: '', unitPrice: '' }])}><Plus size={14} />Add line</button><button className="button secondary" onClick={() => setAdjustments((all) => [...all, { description: '', amount: '', approved: false }])}><Plus size={14} />Add adjustment</button></div>
    <label>Budget narrative<textarea rows={3} value={narrative} onChange={(e) => setNarrative(e.target.value)} /></label>
    <div className="budget-total"><strong>{result.total ? `${currency} ${result.total}` : 'Total unknown'}</strong><span>{ceiling ? `Ceiling ${text(d['currency'])} ${ceiling}` : 'No ceiling recorded'}</span></div>
    {over && <p className="notice danger">The total is above the confirmed ceiling.</p>}{mismatch && <p className="notice danger">This currency differs from the opportunity. Totals cannot be compared.</p>}{!!result.missing && <p className="notice warning">{result.missing} line{result.missing > 1 ? 's have' : ' has'} no quantity or price.</p>}{!!result.invalid && <p className="notice warning">Use plain numbers such as 1250.50.</p>}{!!pending && <p className="notice warning">{pending} adjustment{pending > 1 ? 's wait' : ' waits'} for Manager approval and is not included.</p>}
    <Check checked={basis} disabled={w.role !== 'Manager'} onChange={setBasis}>Taxes, period and scope match the issuer’s basis (Manager)</Check>{form.notice}
    <button className="button primary" disabled={form.busy || currency.length !== 3 || !lines.length || !['Manager', 'Contributor'].includes(w.role) || !!w.share} onClick={() => void form.save('save_budget', { ...(budget ? { id: budget.id, itemVersion: budget.version } : {}), currency, lines, adjustments, narrative, basisConfirmed: basis })}><Save size={15} />Save budget</button></section>;
}
