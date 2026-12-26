import { createFileRoute } from '@tanstack/react-router';
import { Product } from '@/components/bidweave/product';
import { routeHead } from '@/lib/bidweave';

type Search = { op?: string; tab?: string; view?: string; q?: string; focus?: string };
const keys = ['op', 'tab', 'view', 'q', 'focus'] as const;

export const Route = createFileRoute('/app')({
  validateSearch: (s: Record<string, unknown>): Search => {
    const result: Search = {};
    for (const key of keys) {
      const value = s[key];
      if (typeof value === 'string') result[key] = value;
    }
    return result;
  },
  head: () => routeHead('Workspace', 'Sources, requirements, evidence, drafting and human review in a private workspace.'),
  component: Product,
});
