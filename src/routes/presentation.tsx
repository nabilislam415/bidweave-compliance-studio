import { createFileRoute } from '@tanstack/react-router';
import { Deliverable } from '@/components/bidweave/deliverable';
import { routeHead } from '@/lib/bidweave';
export const Route=createFileRoute('/presentation')({head:()=>routeHead('Product presentation','Bidweave product presentation: evidence-backed proposal workflows and transparent safeguards.'),component:()=> <Deliverable page='presentation'/>});
