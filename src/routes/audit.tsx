import { createFileRoute } from '@tanstack/react-router';
import { Deliverable } from '@/components/bidweave/deliverable';
import { routeHead } from '@/lib/bidweave';
export const Route=createFileRoute('/audit')({head:()=>routeHead('Audit trail','Bidweave audit trail: evidence-backed proposal workflows and transparent safeguards.'),component:()=> <Deliverable page='audit'/>});
