import { createServerFn } from '@tanstack/react-start';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { z } from 'zod';
import type { Json } from '@/integrations/supabase/types';
import { preparation } from './bidweave';

export const initializeWorkspace = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data, error } = await context.supabase.rpc('start_workspace');
    if (error) throw new Error(error.message);
    return data;
  });

export const listShared = createServerFn({ method: 'GET' })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data, error } = await context.supabase.rpc('my_shared_opportunities');
    if (error) throw new Error(error.message);
    return data ?? [];
  });

export const readWorkspace = createServerFn({ method: 'GET' })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ id: z.uuid() }))
  .handler(async ({ data, context }) => {
    const db = context.supabase;
    const own = await db.from('workspaces').select('*').eq('id', data.id).maybeSingle();
    if (own.error) throw new Error(own.error.message);
    let workspace = own.data;
    const owner = !!workspace;
    if (!workspace) {
      const shared = await db.rpc('my_shared_opportunities');
      const grant = shared.data?.find((g) => g.workspace_id === data.id);
      if (!grant) throw new Error('This workspace has expired, or your access has ended.');
      workspace = { id: data.id, owner_id: '', name: 'Shared opportunity', created_at: '', expires_at: grant.expires_at, ai_calls: 0 };
    } else {
      const inbox = await db.rpc('refresh_inbox', { wid: data.id });
      if (inbox.error) throw new Error(inbox.error.message);
    }
    const [o, i, approvals, runs, a, invites, notices] = await Promise.all([
      db.from('opportunities').select('*').eq('workspace_id', data.id).order('updated_at', { ascending: false }).order('id').limit(200),
      db.from('workspace_items').select('*').eq('workspace_id', data.id).not('kind', 'in', '(ai_run,section_version,approval)').order('created_at').order('id').limit(1000),
      db.from('workspace_items').select('id,version,created_at,opportunity_id,valid:payload->valid,reason:payload->>reason,score:payload->score,approvedAt:payload->>approvedAt').eq('workspace_id', data.id).eq('kind', 'approval').order('created_at').limit(200),
      db.from('workspace_items').select('id,created_at,opportunity_id,task:payload->>task,agent:payload->>agent,model:payload->>model,promptVersion:payload->>promptVersion,outcome:payload->>outcome').eq('workspace_id', data.id).eq('kind', 'ai_run').order('created_at', { ascending: false }).limit(100),
      db.from('audit_events').select('*').eq('workspace_id', data.id).order('created_at', { ascending: false }).order('id').limit(500),
      db.from('invitations').select('id,opportunity_id,role,label,expires_at,redeemed_at,revoked_at,created_at').eq('workspace_id', data.id).order('created_at', { ascending: false }).limit(50),
      db.from('notifications').select('*').eq('workspace_id', data.id).order('created_at', { ascending: false }).limit(200),
    ]);
    for (const r of [o, i, approvals, runs, a, invites, notices]) if (r.error) throw new Error(r.error.message);
    const items = i.data ?? [];
    const readiness = Object.fromEntries((o.data ?? []).map((op) => [op.id, preparation(op, items.filter((item) => item.opportunity_id === op.id), Date.now())]));
    return {
      workspace, owner, opportunities: o.data ?? [], items, approvals: approvals.data ?? [], runs: runs.data ?? [], events: a.data ?? [],
      invitations: owner ? (invites.data ?? []) : [], notices: notices.data ?? [], readiness,
      limited: (o.data?.length ?? 0) >= 200 || items.length >= 1000,
    };
  });

export const workspaceCommand = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ wid: z.uuid(), oid: z.uuid().nullable(), command: z.string().max(40), body: z.record(z.string(), z.unknown()), actor: z.string(), version: z.number().int(), key: z.uuid() }))
  .handler(async ({ data, context }) => {
    const { data: result, error } = await context.supabase.rpc('run_workspace_command', { wid: data.wid, ...(data.oid ? { oid: data.oid } : {}), command: data.command, body: data.body as Json, actor: data.actor, expected_version: data.version, operation_key: data.key });
    if (error) throw new Error(error.message);
    return result;
  });

export const approvedPackage = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ wid: z.uuid(), oid: z.uuid() }))
  .handler(async ({ data, context }) => {
    const { data: result, error } = await context.supabase.rpc('issue_approved_package', data);
    if (error) throw new Error(error.message);
    return result;
  });

/** Reads one frozen package for history. It never releases a current package. */
export const approvalSnapshot = createServerFn({ method: 'GET' })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ id: z.uuid() }))
  .handler(async ({ data, context }) => {
    const { data: row, error } = await context.supabase.from('workspace_items').select('payload').eq('id', data.id).eq('kind', 'approval').single();
    if (error) throw new Error('This package is not available.');
    return row.payload;
  });

export const sectionHistory = createServerFn({ method: 'GET' })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ wid: z.uuid(), sectionId: z.uuid() }))
  .handler(async ({ data, context }) => {
    const { data: rows, error } = await context.supabase.from('workspace_items').select('id,created_at,payload').eq('workspace_id', data.wid).eq('kind', 'section_version').eq('payload->>sectionId', data.sectionId).order('created_at', { ascending: false }).limit(50);
    if (error) throw new Error(error.message);
    return rows ?? [];
  });

export const inviteToOpportunity = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ wid: z.uuid(), oid: z.uuid(), role: z.enum(['Contributor', 'Reviewer']), label: z.string().max(80), hours: z.number().int().min(1).max(24) }))
  .handler(async ({ data, context }) => {
    const { createHash, randomBytes } = await import('node:crypto');
    const token = randomBytes(32).toString('base64url');
    const { data: result, error } = await context.supabase.rpc('create_invitation', { wid: data.wid, oid: data.oid, invite_role: data.role, invite_label: data.label, invite_hash: createHash('sha256').update(token, 'utf8').digest('hex'), hours: data.hours });
    if (error) throw new Error(error.message);
    return { token, result };
  });

export const revokeInvitation = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ id: z.uuid() }))
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase.rpc('revoke_invitation', { invite_id: data.id });
    if (error) throw new Error(error.message);
    return { revoked: true };
  });

export const redeemInvitation = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ token: z.string().min(20).max(100) }))
  .handler(async ({ data, context }) => {
    const { data: result, error } = await context.supabase.rpc('redeem_invitation', { token: data.token });
    if (error) throw new Error(error.message);
    return result;
  });

export const markNotices = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ wid: z.uuid(), ids: z.array(z.uuid()).min(1).max(200), read: z.boolean() }))
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase.from('notifications').update({ read_at: data.read ? new Date().toISOString() : null }).eq('workspace_id', data.wid).in('id', data.ids);
    if (error) throw new Error(error.message);
    return { saved: true };
  });

export const searchKnowledge = createServerFn({ method: 'GET' })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ wid: z.uuid(), terms: z.string().max(4000) }))
  .handler(async ({ data, context }) => {
    const { data: rows, error } = await context.supabase.rpc('search_knowledge', data);
    if (error) throw new Error(error.message);
    return rows ?? [];
  });

/** Complete export: pages through every record the owner can read, including history and frozen packages. */
export const exportWorkspace = createServerFn({ method: 'GET' })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ id: z.uuid() }))
  .handler(async ({ data, context }) => {
    const db = context.supabase;
    const { data: workspace, error } = await db.from('workspaces').select('id,name,created_at,expires_at,ai_calls').eq('id', data.id).single();
    if (error) throw new Error('Only the workspace owner can export it.');
    async function all<T extends { id: string }>(read: (after: string) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>) {
      const rows: T[] = [];
      for (let after = '00000000-0000-0000-0000-000000000000'; ; ) {
        const page = await read(after);
        if (page.error) throw new Error(page.error.message);
        const last = page.data?.at(-1);
        if (!last) return rows;
        rows.push(...(page.data ?? []));
        after = last.id;
      }
    }
    const [opportunities, items, events, notices] = await Promise.all([
      all((after) => db.from('opportunities').select('*').eq('workspace_id', data.id).gt('id', after).order('id').limit(200)),
      all((after) => db.from('workspace_items').select('*').eq('workspace_id', data.id).gt('id', after).order('id').limit(200)),
      all((after) => db.from('audit_events').select('*').eq('workspace_id', data.id).gt('id', after).order('id').limit(500)),
      all((after) => db.from('notifications').select('*').eq('workspace_id', data.id).gt('id', after).order('id').limit(500)),
    ]);
    return { exportedAt: new Date().toISOString(), workspace, opportunities, items, events, notices };
  });
