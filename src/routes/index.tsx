import { createFileRoute } from '@tanstack/react-router';
import { Dashboard } from '@/components/bidweave/dashboard';
import { routeHead } from '@/lib/bidweave';
export const Route=createFileRoute('/')({head:()=>routeHead('Overview','Turn grants, RFPs and tenders into evidence-backed proposals. Your private proposal command center.'),component:Dashboard});
