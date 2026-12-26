import { createFileRoute } from '@tanstack/react-router';
import { Deliverable } from '@/components/bidweave/deliverable';
import { routeHead } from '@/lib/bidweave';
export const Route=createFileRoute('/data')({head:()=>routeHead('Data dictionary','Bidweave data dictionary: evidence-backed proposal workflows and transparent safeguards.'),component:()=> <Deliverable page='data'/>});
