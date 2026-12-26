import { createFileRoute } from '@tanstack/react-router';
import { Deliverable } from '@/components/bidweave/deliverable';
import { routeHead } from '@/lib/bidweave';
export const Route=createFileRoute('/admin')({head:()=>routeHead('Workspace admin','Bidweave workspace admin: evidence-backed proposal workflows and transparent safeguards.'),component:()=> <Deliverable page='admin'/>});
