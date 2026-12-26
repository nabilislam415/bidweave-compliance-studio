import { createFileRoute } from '@tanstack/react-router';
import { Deliverable } from '@/components/bidweave/deliverable';
import { routeHead } from '@/lib/bidweave';
export const Route=createFileRoute('/architecture')({head:()=>routeHead('Architecture','Bidweave architecture: evidence-backed proposal workflows and transparent safeguards.'),component:()=> <Deliverable page='architecture'/>});
