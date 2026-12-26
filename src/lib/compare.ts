import { isActive, obj, text, type Item } from './bidweave';

const words = (value: string) => new Set(value.toLowerCase().normalize('NFKC').split(/[^\p{L}\p{M}\p{N}]+/u).filter(Boolean));

export function similarity(a: string, b: string) {
  const left = words(a), right = words(b);
  const shared = [...left].filter((w) => right.has(w)).length;
  const union = left.size + right.size - shared;
  return union ? shared / union : 0;
}

export type Comparison = {
  kind: 'Unchanged' | 'Changed' | 'Uncertain' | 'Added' | 'Not mentioned';
  before?: Item;
  after?: Item;
  score: number;
};

const describe = (item: Item) => `${text(obj(item.payload)['obligation'])} ${text(obj(item.payload)['quote'])}`;
const normalized = (item: Item) => text(obj(item.payload)['quote']).replace(/\s+/g, ' ').trim().toLowerCase();

/** Compares clauses of one added source with every other active clause. Absence is reported, never treated as removal. */
export function compareSource(sourceId: string, items: Item[]): Comparison[] {
  const active = items.filter((i) => i.kind === 'requirement' && isActive(i));
  const after = active.filter((i) => text(obj(i.payload)['sourceId']) === sourceId);
  const before = active.filter((i) => text(obj(i.payload)['sourceId']) !== sourceId);
  const pairs = after
    .flatMap((a) => before.map((b) => ({ a, b, score: normalized(a) === normalized(b) ? 1 : similarity(describe(a), describe(b)) })))
    .filter((p) => p.score >= 0.25)
    .sort((x, y) => y.score - x.score);
  const used = new Set<string>();
  const result: Comparison[] = [];
  for (const { a, b, score } of pairs) {
    if (used.has(a.id) || used.has(b.id)) continue;
    used.add(a.id).add(b.id);
    result.push({ kind: score === 1 ? 'Unchanged' : score >= 0.45 ? 'Changed' : 'Uncertain', before: b, after: a, score });
  }
  for (const a of after) if (!used.has(a.id)) result.push({ kind: 'Added', after: a, score: 0 });
  for (const b of before) if (!used.has(b.id)) result.push({ kind: 'Not mentioned', before: b, score: 0 });
  const order = ['Changed', 'Uncertain', 'Added', 'Unchanged', 'Not mentioned'];
  return result.sort((x, y) => order.indexOf(x.kind) - order.indexOf(y.kind));
}
