import { createFileRoute } from '@tanstack/react-router';
import { Product } from '@/components/bidweave/product';
import { routeHead } from '@/lib/bidweave';
export const Route=createFileRoute('/app')({validateSearch:(s:Record<string,unknown>):{op?:string;tab?:string;view?:string;q?:string}=>({...(typeof s['op']==='string'?{op:s['op']}:{}),...(typeof s['tab']==='string'?{tab:s['tab']}:{}),...(typeof s['view']==='string'?{view:s['view']}:{}),...(typeof s['q']==='string'?{q:s['q']}:{} )}),head:()=>routeHead('Workspace','Sources, requirements, evidence, drafting and human review in a private workspace.'),component:Product});
