import { createFileRoute } from '@tanstack/react-router';
import { Join } from '@/components/bidweave/join';
import { routeHead } from '@/lib/bidweave';

export const Route = createFileRoute('/join')({
  head: () => {
    const head = routeHead('Accept an invitation', 'Join one shared proposal in Bidweave as a Contributor or Reviewer.');
    return { meta: [...head.meta, { name: 'robots', content: 'noindex' }, { name: 'referrer', content: 'no-referrer' }] };
  },
  component: Join,
});
