import { createServerFn } from '@tanstack/react-start';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { z } from 'zod';
import type { Json } from '@/integrations/supabase/types';
import { preparation } from './bidweave';
export const initializeWorkspace=createServerFn({method:'POST'}).middleware([requireSupabaseAuth]).handler(async({context})=>{const {data,error}=await context.supabase.rpc('start_workspace');if(error)throw new Error(error.message);return data;});
export const readWorkspace=createServerFn({method:'GET'}).middleware([requireSupabaseAuth]).inputValidator(z.object({id:z.uuid()})).handler(async({data,context})=>{
 const [w,o,i,a]=await Promise.all([context.supabase.from('workspaces').select('*').eq('id',data.id).single(),context.supabase.from('opportunities').select('*').eq('workspace_id',data.id).order('updated_at',{ascending:false}).limit(200),context.supabase.from('workspace_items').select('*').eq('workspace_id',data.id).order('created_at').limit(1000),context.supabase.from('audit_events').select('*').eq('workspace_id',data.id).order('created_at',{ascending:false}).limit(500)]);
 for(const r of [w,o,i,a])if(r.error)throw new Error(r.error.message);
 const readiness=Object.fromEntries((o.data??[]).map(op=>[op.id,preparation(op,(i.data??[]).filter(item=>item.opportunity_id===op.id),Date.now())]));
 return {workspace:w.data!,opportunities:o.data??[],items:i.data??[],events:a.data??[],readiness,limited:(o.data?.length??0)>=200||(i.data?.length??0)>=1000||(a.data?.length??0)>=500};
});
export const workspaceCommand=createServerFn({method:'POST'}).middleware([requireSupabaseAuth]).inputValidator(z.object({wid:z.uuid(),oid:z.uuid().nullable(),command:z.string().max(40),body:z.record(z.string(),z.unknown()),actor:z.string(),version:z.number().int(),key:z.uuid()})).handler(async({data,context})=>{const {data:result,error}=await context.supabase.rpc('run_workspace_command',{wid:data.wid,...(data.oid?{oid:data.oid}:{}),command:data.command,body:data.body as Json,actor:data.actor,expected_version:data.version,operation_key:data.key});if(error)throw new Error(error.message);return result;});
export const approvedPackage=createServerFn({method:'POST'}).middleware([requireSupabaseAuth]).inputValidator(z.object({wid:z.uuid(),oid:z.uuid()})).handler(async({data,context})=>{const {data:result,error}=await context.supabase.rpc('issue_approved_package',data);if(error)throw new Error(error.message);return result;});
