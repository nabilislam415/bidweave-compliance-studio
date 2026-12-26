import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { useServerFn } from '@tanstack/react-start';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { initializeWorkspace, listShared, readWorkspace, workspaceCommand } from '@/lib/workspace.functions';
import { obj, text, type Opportunity } from '@/lib/bidweave';

export type Shared = { workspace_id: string; opportunity_id: string; title: string; role: string; expires_at: string };
type State = ReturnType<typeof useWorkspaceState>;
const Context = createContext<State | null>(null);
const shareKey = 'bidweave-shared-opportunity';
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function useWorkspaceState() {
  const [ownId, setOwnId] = useState('');
  const [ownRole, setRole] = useState('Manager');
  const [shareId, setShareId] = useState('');
  const [error, setError] = useState('');
  const [initializing, setInitializing] = useState(true);
  const init = useServerFn(initializeWorkspace), shared = useServerFn(listShared), read = useServerFn(readWorkspace), write = useServerFn(workspaceCommand), qc = useQueryClient();

  async function start() {
    setInitializing(true);
    setError('');
    try {
      const { data } = await supabase.auth.getSession();
      if (!data.session) {
        const r = await supabase.auth.signInAnonymously();
        if (r.error) throw r.error;
      }
      // A brand-new session can take a moment to be accepted by the server; ask again briefly before reporting a problem.
      for (let attempt = 0; ; attempt++) {
        try {
          setOwnId(text(obj(await init())['id']));
          break;
        } catch (e) {
          if (attempt >= 2 || (e instanceof Error && e.message.includes('expired'))) throw e;
          await pause(600 * (attempt + 1));
        }
      }
      setShareId(sessionStorage.getItem(shareKey) ?? '');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to start a private workspace. Retry without losing your input.');
    } finally {
      setInitializing(false);
    }
  }
  useEffect(() => { void start(); }, []);

  const shares = useQuery({ queryKey: ['shared', ownId], queryFn: () => shared(), enabled: !!ownId, refetchInterval: 60000, retry: false });
  const share: Shared | undefined = shares.data?.find((s) => s.opportunity_id === shareId);
  const id = share?.workspace_id ?? ownId;
  const role = share?.role ?? ownRole;
  const waitingForShare = !!shareId && shares.isLoading;
  const query = useQuery({ queryKey: ['workspace', id], queryFn: () => read({ data: { id } }), enabled: !!id && !waitingForShare, refetchInterval: 30000, retry: false });
  const refresh = () => qc.invalidateQueries({ queryKey: ['workspace', id] });
  const mutation = useMutation({ mutationFn: write, onSuccess: refresh });

  async function send(name: string, body: Record<string, unknown>, op?: Pick<Opportunity, 'id' | 'version'>) {
    if (!id) throw new Error('Workspace is not ready. Your input remains here.');
    return obj(await mutation.mutateAsync({ data: { wid: id, oid: op?.id ?? null, command: name, body, actor: role, version: op?.version ?? 0, key: crypto.randomUUID() } }));
  }
  /** Runs a command and shows a failure as a message. Use `send` when the screen shows its own error. */
  async function command(name: string, body: Record<string, unknown>, op?: Pick<Opportunity, 'id' | 'version'>) {
    try {
      return await send(name, body, op);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Not saved. Try again.');
      throw e;
    }
  }
  function openShare(opportunityId: string) {
    if (opportunityId) sessionStorage.setItem(shareKey, opportunityId);
    else sessionStorage.removeItem(shareKey);
    setShareId(opportunityId);
    void qc.invalidateQueries({ queryKey: ['shared', ownId] });
  }

  return { id, ownId, role, setRole, share, shares: shares.data ?? [], openShare, error: error || (query.error?.message ?? ''), initializing, data: query.data, loading: initializing || waitingForShare || query.isLoading, busy: mutation.isPending, send, command, start, refresh };
}

export function WorkspaceProvider({ children }: { children: ReactNode }) {
  return <Context.Provider value={useWorkspaceState()}>{children}</Context.Provider>;
}
export function useWorkspace() {
  const c = useContext(Context);
  if (!c) throw new Error('Workspace provider missing');
  return c;
}
/** One form's save state: error text beside the form, and a success callback. */
export function useSave(op?: Opportunity) {
  const w = useWorkspace(), [error, setError] = useState('');
  async function save(name: string, body: Record<string, unknown>, done?: (result: ReturnType<typeof obj>) => void) {
    setError('');
    try {
      const result = await w.send(name, body, op);
      done?.(result);
      return result;
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Not saved. Your text is still here.');
      return null;
    }
  }
  return { save, error, setError, busy: w.busy, notice: error ? <p role="alert" className="notice danger">{error}</p> : null };
}
