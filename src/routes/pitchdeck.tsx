import { createFileRoute } from '@tanstack/react-router';
import { Deliverable } from '@/components/bidweave/deliverable';
import { routeHead } from '@/lib/bidweave';
export const Route=createFileRoute('/pitchdeck')({head:()=>routeHead('Pitch deck','Bidweave pitch deck: evidence-backed proposal workflows and transparent safeguards.'),component:()=> <Deliverable page='pitchdeck'/>});
