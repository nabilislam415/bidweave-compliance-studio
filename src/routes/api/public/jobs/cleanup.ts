import { createFileRoute } from '@tanstack/react-router';
import { authenticateCronRequest } from '@/integrations/supabase/cron-auth';

/** Deletes expired guest workspaces and their private files, a small batch per run. */
export const Route = createFileRoute('/api/public/jobs/cleanup')({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const refused = await authenticateCronRequest(request);
        if (refused) return refused;
        const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
        const { data: expired, error } = await supabaseAdmin.from('workspaces').select('id').lt('expires_at', new Date().toISOString()).order('expires_at').limit(5);
        if (error) return Response.json({ error: 'Cleanup could not read workspaces' }, { status: 500 });
        const files = supabaseAdmin.storage.from('solicitations');
        let removed = 0;
        for (const { id } of expired) {
          const folders = await files.list(id, { limit: 1000 });
          if (folders.error) continue;
          let clear = true;
          for (const folder of folders.data) {
            const inside = await files.list(`${id}/${folder.name}`, { limit: 1000 });
            if (inside.error) { clear = false; break; }
            if (inside.data.length && (await files.remove(inside.data.map((f) => `${id}/${folder.name}/${f.name}`))).error) { clear = false; break; }
          }
          // Records go last, so a failed file removal is found again on the next run.
          if (clear && !(await supabaseAdmin.from('workspaces').delete().eq('id', id).lt('expires_at', new Date().toISOString())).error) removed++;
        }
        return Response.json({ removed });
      },
    },
  },
});
