import { useState, type ReactNode } from 'react';
import { diffWordsWithSpace } from 'diff';
import { FileText } from 'lucide-react';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { shortDate } from '@/lib/bidweave';

export function Choice({ label, value, values, labels, onChange, disabled }: { label: string; value: string; values: readonly string[]; labels?: Record<string, string>; onChange: (v: string) => void; disabled?: boolean }) {
  return <label>{label}<Select value={value} onValueChange={onChange} disabled={disabled ?? false}><SelectTrigger aria-label={label}><SelectValue placeholder="Choose…" /></SelectTrigger><SelectContent>{values.map((v) => <SelectItem value={v} key={v}>{labels?.[v] ?? v}</SelectItem>)}</SelectContent></Select></label>;
}

export function Empty({ title, description, children }: { title: string; description: string; children?: ReactNode }) {
  return <div className="empty-state"><span className="empty-icon"><FileText size={30} strokeWidth={1.4} /></span><h3>{title}</h3><p>{description}</p><div className="action-row">{children}</div></div>;
}

export function Check({ checked, onChange, children, disabled }: { checked: boolean; onChange: (v: boolean) => void; children: ReactNode; disabled?: boolean }) {
  return <label className="checkbox-label"><input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />{children}</label>;
}

export function Differences({ before, after }: { before: string; after: string }) {
  return <div className="diff-text" aria-label="Differences">{diffWordsWithSpace(before, after).map((part, n) => part.added ? <ins key={n}>{part.value}</ins> : part.removed ? <del key={n}>{part.value}</del> : <span key={n}>{part.value}</span>)}</div>;
}

const zoned = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2})(?::\d{2})?(Z|[+-]\d{2}:\d{2})$/;
/** Date, time and the issuer's documented UTC offset. The offset is never assumed. */
export function ZonedInput({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const parts = zoned.exec(value);
  const [when, setWhen] = useState(parts?.[1] ?? ''), [offset, setOffset] = useState(parts?.[2] ?? '');
  function update(nextWhen: string, nextOffset: string) {
    setWhen(nextWhen);
    setOffset(nextOffset);
    onChange(nextWhen || nextOffset ? `${nextWhen ? `${nextWhen}:00` : ''}${nextOffset.trim().toUpperCase()}` : '');
  }
  return <div className="zoned"><div className="form-row"><label>{label}<input type="datetime-local" value={when} onChange={(e) => update(e.target.value, offset)} /></label><label>Issuer UTC offset<input value={offset} onChange={(e) => update(when, e.target.value)} placeholder="+06:00 or Z" aria-label={`${label}: UTC offset`} /></label></div><small>{zoned.test(value) ? `Your local time: ${shortDate(value)}` : when ? 'Add the offset stated by the issuer. Do not guess it.' : 'Leave empty until the issuer’s date and timezone are known.'}</small></div>;
}
