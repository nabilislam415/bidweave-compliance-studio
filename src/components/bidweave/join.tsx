import { useEffect, useState } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { useServerFn } from '@tanstack/react-start';
import { useMutation } from '@tanstack/react-query';
import { ShieldCheck } from 'lucide-react';
import { redeemInvitation } from '@/lib/workspace.functions';
import { obj, text } from '@/lib/bidweave';
import { useWorkspace } from './workspace';
import { SessionNotice } from './shell';

export function Join() {
  const w = useWorkspace(), navigate = useNavigate(), [token, setToken] = useState<string | null>(null);
  // The secret travels after "#", which browsers never send to a server, and is removed from the address at once.
  useEffect(() => {
    const secret = window.location.hash.slice(1);
    if (secret) window.history.replaceState(window.history.state, '', '/join');
    setToken((current) => current || secret);
  }, []);
  const redeem = useServerFn(redeemInvitation);
  const accept = useMutation({ mutationFn: redeem, onSuccess: (r) => { const opportunity = text(obj(r)['opportunity_id']); setToken(''); w.openShare(opportunity); void navigate({ to: '/app', search: { op: opportunity } }); } });
  return <div className="page"><SessionNotice /><section className="panel content-panel join-panel"><ShieldCheck size={26} /><h1>Join one opportunity</h1>{token === '' ? <p>This page needs a complete invitation link. Ask the sender for a new one.</p> : <><p>You will see one shared opportunity and nothing else from the sender’s workspace. The link works once, on this browser.</p>{accept.error && <p role="alert" className="notice danger">{accept.error.message}</p>}<button className="button primary" disabled={!token || !w.ownId || accept.isPending} onClick={() => token && accept.mutate({ data: { token } })}>{accept.isPending ? 'Joining…' : 'Accept invitation'}</button></>}</section></div>;
}
