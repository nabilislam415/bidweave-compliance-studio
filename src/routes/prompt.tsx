import { createFileRoute } from '@tanstack/react-router';
import { Deliverable } from '@/components/bidweave/deliverable';
import { routeHead } from '@/lib/bidweave';
export const Route=createFileRoute('/prompt')({head:()=>routeHead('Executed prompt','Bidweave executed prompt: evidence-backed proposal workflows and transparent safeguards.'),component:()=> <Deliverable page='prompt'/>});
