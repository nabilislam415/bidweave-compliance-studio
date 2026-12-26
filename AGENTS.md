<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `get_connector_setup_url` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.
<!-- LOVABLE:END -->

## Bidweave architecture
- TanStack Start routes use one shared Shell and WorkspaceProvider; authenticated operations live in server functions to preserve private boundaries.
- Persistent guest data lives in Lovable Cloud; native anonymous sessions identify owners, and transactional RPCs enforce expiry, concurrency, review and approval gates.
- AI uses the typed Lovable Gateway Responses SDK on the server; previews never directly grant approval or compliance status.
- Opportunity records and typed workspace items separate mutable working material from immutable approval and submission snapshots.
- `approval_blockers` in the database is the single approval gate; `preparation()` only mirrors it for display, so change both together.
- Item edits carry `itemVersion` instead of the opportunity version, so people working on different items do not block each other.
- Invitees reach data only through `invitations` grants rechecked in RLS and `workspace_command`; never add a client-side access rule.
