import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { useServerFn } from '@tanstack/react-start';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { initializeWorkspace,readWorkspace,workspaceCommand } from '@/lib/workspace.functions';
import { obj,text,type Opportunity } from '@/lib/bidweave';
import { toast } from 'sonner';
type State = ReturnType<typeof useWorkspaceState>;
const Context=createContext<State|null>(null);
function useWorkspaceState(){
 const [id,setId]=useState(''),[role,setRole]=useState('Manager'),[error,setError]=useState(''),[initializing,setInitializing]=useState(true);
 const init=useServerFn(initializeWorkspace),read=useServerFn(readWorkspace),write=useServerFn(workspaceCommand),qc=useQueryClient();
 const start=async()=>{setInitializing(true);setError('');try{const {data}=await supabase.auth.getSession();if(!data.session){const r=await supabase.auth.signInAnonymously();if(r.error)throw r.error;}const w=obj(await init());setId(text(w['id']));}catch(e){setError(e instanceof Error?e.message:'Unable to start a private workspace. Retry without losing your input.');}finally{setInitializing(false);}};
 useEffect(()=>{void start();},[]);
 const query=useQuery({queryKey:['workspace',id],queryFn:()=>read({data:{id}}),enabled:!!id,refetchInterval:30000,retry:false});
 const mutation=useMutation({mutationFn:write,onSuccess:async()=>{await qc.invalidateQueries({queryKey:['workspace',id]});},onError:(e)=>toast.error(e.message)});
 async function command(name:string,body:Record<string,unknown>,op?:Opportunity){if(!id)throw new Error('Workspace is not ready. Your input remains here.');return mutation.mutateAsync({data:{wid:id,oid:op?.id??null,command:name,body,actor:role,version:op?.version??0,key:crypto.randomUUID()}});}
 return {id,role,setRole,error:error||(query.error?.message??''),initializing,data:query.data,loading:initializing||query.isLoading,busy:mutation.isPending,command,start,refresh:()=>qc.invalidateQueries({queryKey:['workspace',id]})};
}
export function WorkspaceProvider({children}:{children:ReactNode}){const state=useWorkspaceState();return <Context.Provider value={state}>{children}</Context.Provider>;}
export function useWorkspace(){const c=useContext(Context);if(!c)throw new Error('Workspace provider missing');return c;}
