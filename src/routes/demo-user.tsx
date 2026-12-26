import { createFileRoute } from '@tanstack/react-router';
import { Deliverable } from '@/components/bidweave/deliverable';
import { routeHead } from '@/lib/bidweave';
export const Route=createFileRoute('/demo-user')({head:()=>routeHead('User walkthrough','Bidweave user walkthrough: evidence-backed proposal workflows and transparent safeguards.'),component:()=> <Deliverable page='demo-user'/>});
