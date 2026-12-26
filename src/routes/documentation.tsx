import { createFileRoute } from '@tanstack/react-router';
import { Deliverable } from '@/components/bidweave/deliverable';
import { routeHead } from '@/lib/bidweave';
export const Route=createFileRoute('/documentation')({head:()=>routeHead('Documentation','Bidweave documentation: evidence-backed proposal workflows and transparent safeguards.'),component:()=> <Deliverable page='documentation'/>});
