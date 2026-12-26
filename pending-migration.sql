ALTER TABLE public.workspace_items DROP CONSTRAINT workspace_items_kind_check;
ALTER TABLE public.workspace_items ADD CONSTRAINT workspace_items_kind_check CHECK (kind IN ('source','requirement','section','evidence','task','comment','approval','submission','ai_run','knowledge','budget','outcome','amendment','decision','section_version'));
UPDATE public.workspace_items SET kind='section_version' WHERE kind='ai_run' AND payload->>'task'='Section history';

-- Restricted invitations -----------------------------------------------------
CREATE TABLE public.invitations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  opportunity_id uuid NOT NULL,
  role text NOT NULL CHECK (role IN ('Contributor','Reviewer')),
  label text NOT NULL DEFAULT '',
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  redeemed_by uuid,
  redeemed_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (opportunity_id, workspace_id) REFERENCES public.opportunities(id, workspace_id) ON DELETE CASCADE
);
CREATE INDEX invitations_workspace ON public.invitations(workspace_id, created_at DESC);
CREATE INDEX invitations_opportunity ON public.invitations(opportunity_id, workspace_id);
CREATE INDEX invitations_redeemed ON public.invitations(redeemed_by, opportunity_id);
GRANT SELECT (id, workspace_id, opportunity_id, role, label, expires_at, redeemed_by, redeemed_at, revoked_at, created_at) ON public.invitations TO authenticated;
GRANT ALL ON public.invitations TO service_role;
ALTER TABLE public.invitations ENABLE ROW LEVEL SECURITY;

CREATE FUNCTION public.has_opportunity_grant(target uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.invitations i JOIN public.workspaces w ON w.id=i.workspace_id
    WHERE i.opportunity_id=target AND i.redeemed_by=auth.uid() AND i.revoked_at IS NULL AND i.expires_at>now() AND w.expires_at>now()
  )
$$;
REVOKE ALL ON FUNCTION public.has_opportunity_grant(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.has_opportunity_grant(uuid) TO authenticated;

CREATE POLICY owner_or_invitee_read ON public.invitations FOR SELECT TO authenticated USING (
  redeemed_by=(SELECT auth.uid()) OR workspace_id IN (SELECT id FROM public.workspaces WHERE owner_id=(SELECT auth.uid()) AND expires_at>now())
);
CREATE POLICY invitee_read ON public.opportunities FOR SELECT TO authenticated USING (public.has_opportunity_grant(id));
CREATE POLICY invitee_read ON public.workspace_items FOR SELECT TO authenticated USING (
  opportunity_id IS NOT NULL AND kind IN ('source','requirement','section','section_version','evidence','task','comment','budget') AND public.has_opportunity_grant(opportunity_id)
);

CREATE FUNCTION public.create_invitation(wid uuid, oid uuid, invite_role text, invite_label text, invite_hash text, hours integer) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE w public.workspaces; rid uuid; ends timestamptz;
BEGIN
  SELECT * INTO w FROM public.workspaces WHERE id=wid AND owner_id=auth.uid() AND expires_at>now() FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Workspace access denied or expired'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.opportunities WHERE id=oid AND workspace_id=wid) THEN RAISE EXCEPTION 'Opportunity access denied'; END IF;
  IF invite_role NOT IN ('Contributor','Reviewer') THEN RAISE EXCEPTION 'Invitations allow Contributor or Reviewer only'; END IF;
  IF invite_hash !~ '^[0-9a-f]{64}$' THEN RAISE EXCEPTION 'Invalid invitation'; END IF;
  IF hours NOT BETWEEN 1 AND 24 THEN RAISE EXCEPTION 'Choose between 1 and 24 hours'; END IF;
  IF (SELECT count(*) FROM public.invitations WHERE workspace_id=wid) >= 50 THEN RAISE EXCEPTION 'This workspace has reached 50 invitations'; END IF;
  ends = least(now()+make_interval(hours=>hours), w.expires_at);
  INSERT INTO public.invitations(workspace_id,opportunity_id,role,label,token_hash,expires_at) VALUES (wid,oid,invite_role,left(coalesce(invite_label,''),80),invite_hash,ends) RETURNING id INTO rid;
  INSERT INTO public.audit_events(workspace_id,opportunity_id,session_id,acting_role,action,entity_id,reason) VALUES (wid,oid,auth.uid(),'Manager','create_invitation',rid,invite_role||' access until '||to_char(ends AT TIME ZONE 'UTC','YYYY-MM-DD HH24:MI')||' UTC');
  RETURN jsonb_build_object('id',rid,'expires_at',ends);
END $$;

CREATE FUNCTION public.revoke_invitation(invite_id uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE i public.invitations;
BEGIN
  UPDATE public.invitations v SET revoked_at=coalesce(v.revoked_at,now()) FROM public.workspaces w
    WHERE v.id=invite_id AND w.id=v.workspace_id AND w.owner_id=auth.uid() AND w.expires_at>now() RETURNING v.* INTO i;
  IF NOT FOUND THEN RAISE EXCEPTION 'Invitation access denied'; END IF;
  INSERT INTO public.audit_events(workspace_id,opportunity_id,session_id,acting_role,action,entity_id,reason) VALUES (i.workspace_id,i.opportunity_id,auth.uid(),'Manager','revoke_invitation',i.id,'Access ended immediately');
  RETURN jsonb_build_object('id',i.id,'revoked',true);
END $$;

CREATE FUNCTION public.redeem_invitation(token text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE i public.invitations; h text;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'A visitor session is required'; END IF;
  h = encode(sha256(convert_to(coalesce(token,''),'UTF8')),'hex');
  UPDATE public.invitations v SET redeemed_by=auth.uid(), redeemed_at=now() FROM public.workspaces w
    WHERE v.token_hash=h AND v.redeemed_by IS NULL AND v.revoked_at IS NULL AND v.expires_at>now()
      AND w.id=v.workspace_id AND w.expires_at>now() AND w.owner_id<>auth.uid() RETURNING v.* INTO i;
  IF NOT FOUND THEN
    SELECT v.* INTO i FROM public.invitations v JOIN public.workspaces w ON w.id=v.workspace_id
      WHERE v.token_hash=h AND v.redeemed_by=auth.uid() AND v.revoked_at IS NULL AND v.expires_at>now() AND w.expires_at>now();
    IF NOT FOUND THEN RAISE EXCEPTION 'This invitation is invalid, already used, revoked or expired'; END IF;
  ELSE
    INSERT INTO public.audit_events(workspace_id,opportunity_id,session_id,acting_role,action,entity_id,reason) VALUES (i.workspace_id,i.opportunity_id,auth.uid(),i.role,'redeem_invitation',i.id,'Single-use link redeemed');
  END IF;
  RETURN jsonb_build_object('id',i.id,'workspace_id',i.workspace_id,'opportunity_id',i.opportunity_id,'role',i.role,'expires_at',i.expires_at);
END $$;

CREATE FUNCTION public.my_shared_opportunities() RETURNS TABLE(invitation_id uuid, workspace_id uuid, opportunity_id uuid, title text, role text, expires_at timestamptz) LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
  SELECT i.id, i.workspace_id, i.opportunity_id, o.title, i.role, least(i.expires_at,w.expires_at)
  FROM public.invitations i JOIN public.workspaces w ON w.id=i.workspace_id JOIN public.opportunities o ON o.id=i.opportunity_id
  WHERE i.redeemed_by=auth.uid() AND i.revoked_at IS NULL AND i.expires_at>now() AND w.expires_at>now()
  ORDER BY i.redeemed_at DESC LIMIT 50
$$;
REVOKE ALL ON FUNCTION public.create_invitation(uuid,uuid,text,text,text,integer), public.revoke_invitation(uuid), public.redeem_invitation(text), public.my_shared_opportunities() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.create_invitation(uuid,uuid,text,text,text,integer), public.revoke_invitation(uuid), public.redeem_invitation(text), public.my_shared_opportunities() TO authenticated;

-- Shared rules ---------------------------------------------------------------
CREATE FUNCTION public.word_count(value text) RETURNS integer LANGUAGE sql IMMUTABLE SET search_path=public AS $$
  SELECT CASE WHEN length(trim(coalesce(value,'')))=0 THEN 0 ELSE array_length(regexp_split_to_array(trim(value),'\s+'),1) END
$$;

CREATE FUNCTION public.active_requirement(p jsonb) RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path=public AS $$
  SELECT p->>'inactive' IS DISTINCT FROM 'true'
$$;

CREATE FUNCTION public.excluded_requirement(p jsonb) RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path=public AS $$
  SELECT coalesce(p->>'status'='Not Applicable' AND p->>'level'<>'Mandatory' AND p->>'confirmed'='true' AND length(trim(coalesce(p->>'rationale','')))>=10, false)
$$;

CREATE FUNCTION public.proof_ok(eid text, oid uuid, needed_on timestamptz) RETURNS boolean LANGUAGE sql STABLE SET search_path=public AS $$
  SELECT EXISTS (SELECT 1 FROM public.workspace_items e WHERE e.id=nullif(eid,'')::uuid AND e.opportunity_id=oid AND e.kind='evidence'
    AND e.payload->>'approved'='true' AND e.payload->>'validity'='Valid' AND e.payload->>'withdrawn' IS DISTINCT FROM 'true'
    AND (nullif(e.payload->>'validUntil','') IS NULL OR (e.payload->>'validUntil')::date >= (greatest(coalesce(needed_on,now()),now()) AT TIME ZONE 'UTC')::date))
$$;

CREATE FUNCTION public.approval_blockers(oid uuid) RETURNS text[] LANGUAGE plpgsql STABLE SET search_path=public AS $$
DECLARE o public.opportunities; d jsonb; b text[]='{}'; due timestamptz; bud jsonb;
BEGIN
  SELECT * INTO o FROM public.opportunities WHERE id=oid; d=o.details; due=nullif(d->>'deadline','')::timestamptz;
  IF d->>'baselineConfirmed' IS DISTINCT FROM 'true' THEN b=b||'Confirm the requirement baseline'::text; END IF;
  IF d->>'sourceComplete' IS DISTINCT FROM 'true' THEN b=b||'Confirm source completeness'::text; END IF;
  IF EXISTS (SELECT 1 FROM public.workspace_items WHERE opportunity_id=oid AND kind='source' AND payload->>'complete' IS DISTINCT FROM 'true') THEN b=b||'Finish source analysis'::text; END IF;
  IF EXISTS (SELECT 1 FROM public.workspace_items WHERE opportunity_id=oid AND kind='source' AND payload->>'impactReviewed'='false') THEN b=b||'Review addendum impact'::text; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.workspace_items WHERE opportunity_id=oid AND kind='requirement' AND public.active_requirement(payload)) THEN b=b||'Add and confirm requirements'::text; END IF;
  IF EXISTS (SELECT 1 FROM public.workspace_items WHERE opportunity_id=oid AND kind='requirement' AND public.active_requirement(payload) AND NOT public.excluded_requirement(payload) AND (payload->>'confirmed' IS DISTINCT FROM 'true' OR payload->>'applicability' IS DISTINCT FROM 'Applicable')) THEN b=b||'Resolve applicability and requirement confirmation'::text; END IF;
  IF EXISTS (SELECT 1 FROM public.workspace_items WHERE opportunity_id=oid AND kind='requirement' AND public.active_requirement(payload) AND payload->>'level'='Mandatory' AND payload->>'status' IS DISTINCT FROM 'Satisfied') THEN b=b||'Satisfy every mandatory requirement'::text; END IF;
  IF EXISTS (SELECT 1 FROM public.workspace_items r WHERE r.opportunity_id=oid AND r.kind='requirement' AND public.active_requirement(r.payload) AND NOT public.excluded_requirement(r.payload) AND r.payload->>'proofRequired'='true' AND NOT public.proof_ok(r.payload->>'evidenceId',oid,due)) THEN b=b||'Review required evidence and validity'::text; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.workspace_items WHERE opportunity_id=oid AND kind='section') OR EXISTS (SELECT 1 FROM public.workspace_items WHERE opportunity_id=oid AND kind='section' AND payload->>'reviewed' IS DISTINCT FROM 'true') THEN b=b||'Review current proposal sections'::text; END IF;
  IF EXISTS (SELECT 1 FROM public.workspace_items WHERE opportunity_id=oid AND kind='comment' AND payload->>'blocking'='true' AND payload->>'resolved' IS DISTINCT FROM 'true') THEN b=b||'Resolve blocking comments'::text; END IF;
  SELECT payload INTO bud FROM public.workspace_items WHERE opportunity_id=oid AND kind='budget' LIMIT 1;
  IF (d->>'budgetRequired'='true' OR bud IS NOT NULL) AND (bud IS NULL OR bud->>'complete' IS DISTINCT FROM 'true') THEN b=b||'Complete the budget within the confirmed ceiling'::text; END IF;
  IF d->>'eligibility' IS DISTINCT FROM 'Meets' OR d->>'preparationConfirmed' IS DISTINCT FROM 'true' OR length(coalesce(d->>'channel',''))<3 OR due IS NULL OR due<=now() THEN b=b||'Confirm eligibility, channel, future deadline and preparation checks'::text; END IF;
  RETURN b;
END $$;

CREATE FUNCTION public.invalidate_approval(oid uuid) RETURNS void LANGUAGE plpgsql SET search_path=public AS $$
BEGIN
  UPDATE public.workspace_items SET payload=payload||jsonb_build_object('valid',false,'invalidatedAt',now()) WHERE opportunity_id=oid AND kind='approval' AND payload->>'valid'='true';
  UPDATE public.opportunities SET status='In Preparation' WHERE id=oid AND status IN ('Approved','Prepared');
END $$;

CREATE FUNCTION public.stale_evidence(eid uuid) RETURNS void LANGUAGE plpgsql SET search_path=public AS $$
BEGIN
  UPDATE public.workspace_items SET payload=payload||'{"status":"Stale"}',version=version+1,updated_at=now()
    WHERE kind='requirement' AND payload->>'evidenceId'=eid::text AND payload->>'status'='Satisfied'
      AND opportunity_id=(SELECT opportunity_id FROM public.workspace_items WHERE id=eid);
  UPDATE public.workspace_items SET payload=payload||'{"reviewed":false}',version=version+1,updated_at=now()
    WHERE kind='section' AND payload->>'reviewed'='true' AND position(eid::text in coalesce(payload->>'text',''))>0
      AND opportunity_id=(SELECT opportunity_id FROM public.workspace_items WHERE id=eid);
END $$;
REVOKE ALL ON FUNCTION public.word_count(text), public.active_requirement(jsonb), public.excluded_requirement(jsonb), public.proof_ok(text,uuid,timestamptz), public.approval_blockers(uuid), public.invalidate_approval(uuid), public.stale_evidence(uuid) FROM public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.validate_workspace_item() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$
DECLARE source_text text; mapped jsonb;
BEGIN
  IF NEW.kind='requirement' THEN
    SELECT payload->>'text' INTO source_text FROM public.workspace_items WHERE id=(NEW.payload->>'sourceId')::uuid AND workspace_id=NEW.workspace_id AND opportunity_id=NEW.opportunity_id AND kind='source';
    IF source_text IS NULL OR length(coalesce(NEW.payload->>'quote',''))=0 OR position(NEW.payload->>'quote' in source_text)=0 THEN RAISE EXCEPTION 'Requirement quote must match its own source'; END IF;
    IF NEW.payload->>'level' NOT IN ('Mandatory','Conditional','Optional') OR NEW.payload->>'status' NOT IN ('Unreviewed','Missing','In Progress','Needs Evidence','Ready for Review','Satisfied','Not Satisfied','Not Applicable','Stale') THEN RAISE EXCEPTION 'Invalid requirement state'; END IF;
    IF TG_OP='UPDATE' AND ((NEW.payload->>'obligation') IS DISTINCT FROM (OLD.payload->>'obligation') OR (NEW.payload->>'quote') IS DISTINCT FROM (OLD.payload->>'quote') OR (NEW.payload->>'level') IS DISTINCT FROM (OLD.payload->>'level') OR (NEW.payload->>'proofRequired') IS DISTINCT FROM (OLD.payload->>'proofRequired')) THEN
      NEW.payload=NEW.payload||'{"confirmed":false,"status":"Stale"}';
      UPDATE public.opportunities SET details=details||'{"baselineConfirmed":false}' WHERE id=NEW.opportunity_id;
    END IF;
  END IF;
  IF NEW.kind='section' AND NEW.payload->>'reviewed'='true' AND (NEW.payload->>'claimsConfirmed' IS DISTINCT FROM 'true' OR position('[information required' in lower(coalesce(NEW.payload->>'text','')))>0) THEN RAISE EXCEPTION 'Unresolved or unsupported material claims block section review'; END IF;
  IF TG_OP='UPDATE' AND NEW.kind='section' AND ((NEW.payload->>'text') IS DISTINCT FROM (OLD.payload->>'text') OR (NEW.payload->>'title') IS DISTINCT FROM (OLD.payload->>'title')) THEN
    NEW.payload=NEW.payload||'{"reviewed":false}';
    mapped=coalesce(OLD.payload->'requirementIds','[]'::jsonb)||coalesce(NEW.payload->'requirementIds','[]'::jsonb);
    UPDATE public.workspace_items SET payload=payload||'{"status":"Stale"}',version=version+1,updated_at=now()
      WHERE opportunity_id=NEW.opportunity_id AND kind='requirement' AND payload->>'status'='Satisfied' AND (jsonb_array_length(mapped)=0 OR mapped ? id::text);
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION public.validate_opportunity_settings() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$
DECLARE k text; v text;
BEGIN
  FOREACH k IN ARRAY ARRAY['deadline','clarificationDeadline'] LOOP
    v=nullif(NEW.details->>k,'');
    IF v IS NOT NULL THEN
      IF v !~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?(Z|[+-]\d{2}:\d{2})$' THEN RAISE EXCEPTION 'Deadlines must include a documented timezone'; END IF;
      PERFORM v::timestamptz;
    END IF;
  END LOOP;
  IF NEW.status='Approved' AND OLD.status IS DISTINCT FROM 'Approved' AND array_length(public.approval_blockers(NEW.id),1)>0 THEN RAISE EXCEPTION 'Approval gates changed: %', array_to_string(public.approval_blockers(NEW.id),'; '); END IF;
  RETURN NEW;
END $$;

-- Inbox ------------------------------------------------------------------------
CREATE TABLE public.notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  opportunity_id uuid,
  event_key text NOT NULL,
  recipient text NOT NULL,
  title text NOT NULL,
  reason text NOT NULL DEFAULT '',
  urgency text NOT NULL CHECK (urgency IN ('Urgent','Soon','Info')),
  tab text NOT NULL DEFAULT 'Summary',
  created_at timestamptz NOT NULL DEFAULT now(),
  read_at timestamptz,
  resolved_at timestamptz,
  UNIQUE (workspace_id, event_key),
  FOREIGN KEY (opportunity_id, workspace_id) REFERENCES public.opportunities(id, workspace_id) ON DELETE CASCADE
);
CREATE INDEX notifications_workspace ON public.notifications(workspace_id, created_at DESC);
CREATE INDEX notifications_opportunity ON public.notifications(opportunity_id, workspace_id);
GRANT SELECT, UPDATE (read_at) ON public.notifications TO authenticated;
GRANT ALL ON public.notifications TO service_role;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
CREATE POLICY owner_read ON public.notifications FOR SELECT TO authenticated USING (workspace_id IN (SELECT id FROM public.workspaces WHERE owner_id=(SELECT auth.uid()) AND expires_at>now()));
CREATE POLICY owner_mark_read ON public.notifications FOR UPDATE TO authenticated USING (workspace_id IN (SELECT id FROM public.workspaces WHERE owner_id=(SELECT auth.uid()) AND expires_at>now())) WITH CHECK (workspace_id IN (SELECT id FROM public.workspaces WHERE owner_id=(SELECT auth.uid()) AND expires_at>now()));

CREATE FUNCTION public.refresh_inbox(wid uuid) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE open_count integer; keys text[];
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.workspaces WHERE id=wid AND owner_id=auth.uid() AND expires_at>now()) THEN RAISE EXCEPTION 'Workspace access denied or expired'; END IF;
  WITH ops AS (
    SELECT o.*, nullif(o.details->>'deadline','')::timestamptz AS due FROM public.opportunities o WHERE o.workspace_id=wid AND o.status NOT IN ('No Bid','Submitted','Acknowledged','Under Consideration','Awarded','Unsuccessful','Withdrawn')
  ), conds AS (
    SELECT id AS oid, 'deadline:'||id||':'||(details->>'deadline')||':'||CASE WHEN due<=now()+interval '1 day' THEN '1' WHEN due<=now()+interval '3 days' THEN '3' ELSE '7' END AS k, 'Manager' AS who, 'Deadline approaching: '||title AS t, 'Confirmed cutoff '||to_char(due AT TIME ZONE 'UTC','YYYY-MM-DD HH24:MI')||' UTC' AS why, CASE WHEN due<=now()+interval '1 day' THEN 'Urgent' ELSE 'Soon' END AS u, 'Readiness' AS tb FROM ops WHERE due>now() AND due<=now()+interval '7 days'
    UNION ALL SELECT id,'elapsed:'||id||':'||(details->>'deadline'),'Manager','Cutoff has passed: '||title,'No submission is recorded. Record a documented extension or the actual delivery.','Urgent','Readiness' FROM ops WHERE due<=now()
    UNION ALL SELECT id,'clarify:'||id||':'||(details->>'clarificationDeadline'),'Manager','Clarification questions due: '||title,'Send questions to the issuer before the clarification deadline.','Soon','Summary' FROM ops WHERE nullif(details->>'clarificationDeadline','')::timestamptz BETWEEN now() AND now()+interval '3 days'
    UNION ALL SELECT id,'approval:'||id||':'||version,'Approver','Ready for your decision: '||title,'The manager sent this package for internal review.','Soon','Readiness' FROM ops WHERE status='Internal Review'
    UNION ALL SELECT id,'deliver:'||id,'Manager','Approved, not submitted: '||title,'Export does not submit. Deliver the package and record what happened.','Soon','Submission' FROM ops WHERE status IN ('Approved','Prepared')
    UNION ALL SELECT o.id,'overdue:'||i.id||':'||(i.payload->>'due'),coalesce(nullif(i.payload->>'owner',''),'Unassigned'),'Overdue task: '||left(coalesce(i.payload->>'title',''),120),'Due '||(i.payload->>'due'),'Urgent','Team' FROM ops o JOIN public.workspace_items i ON i.opportunity_id=o.id AND i.kind='task' WHERE i.payload->>'status' IS DISTINCT FROM 'Completed' AND nullif(i.payload->>'due','')::date<current_date
    UNION ALL SELECT o.id,'taskreview:'||i.id,'Reviewer','Task awaiting review: '||left(coalesce(i.payload->>'title',''),120),'The owner marked this work ready.','Info','Team' FROM ops o JOIN public.workspace_items i ON i.opportunity_id=o.id AND i.kind='task' WHERE i.payload->>'status'='Ready for Review'
    UNION ALL SELECT o.id,'comment:'||i.id,'Contributor','Blocking comment: '||left(coalesce(i.payload->>'text',''),120),'Approval is blocked until a reviewer resolves it.','Soon','Team' FROM ops o JOIN public.workspace_items i ON i.opportunity_id=o.id AND i.kind='comment' WHERE i.payload->>'blocking'='true' AND i.payload->>'resolved' IS DISTINCT FROM 'true'
    UNION ALL SELECT o.id,'amendment:'||i.id,'Manager','Review what changed: '||left(coalesce(i.payload->>'title','New source'),120),'Approval is suspended until its impact is reviewed.','Urgent','Sources' FROM ops o JOIN public.workspace_items i ON i.opportunity_id=o.id AND i.kind='source' WHERE i.payload->>'impactReviewed'='false'
    UNION ALL SELECT o.id,'expiry:'||i.id||':'||(i.payload->>'validUntil'),'Contributor','Evidence expires too early: '||left(coalesce(i.payload->>'title',''),120),'Valid until '||(i.payload->>'validUntil')||', before it is needed.','Urgent','Studio' FROM ops o JOIN public.workspace_items i ON i.opportunity_id=o.id AND i.kind='evidence' WHERE i.payload->>'withdrawn' IS DISTINCT FROM 'true' AND nullif(i.payload->>'validUntil','')::date<greatest(coalesce(o.due,now()),now())::date
    UNION ALL SELECT o.id,'gaps:'||o.id,'Contributor',g.n||' requirement'||CASE WHEN g.n=1 THEN ' needs' ELSE 's need' END||' approved proof: '||o.title,'Add evidence, then ask a reviewer to check it.','Info','Compliance' FROM ops o CROSS JOIN LATERAL (SELECT count(*) AS n FROM public.workspace_items r WHERE r.opportunity_id=o.id AND r.kind='requirement' AND public.active_requirement(r.payload) AND NOT public.excluded_requirement(r.payload) AND r.payload->>'proofRequired'='true' AND NOT public.proof_ok(r.payload->>'evidenceId',o.id,o.due)) g WHERE g.n>0
    UNION ALL SELECT o.id,'stale:'||o.id,'Reviewer',g.n||' answer'||CASE WHEN g.n=1 THEN '' ELSE 's' END||' to review again: '||o.title,'Linked text, proof or clauses changed after review.','Soon','Compliance' FROM ops o CROSS JOIN LATERAL (SELECT count(*) AS n FROM public.workspace_items r WHERE r.opportunity_id=o.id AND r.kind='requirement' AND public.active_requirement(r.payload) AND r.payload->>'status'='Stale') g WHERE g.n>0
    UNION ALL SELECT NULL,'workspace-expiry','Workspace Admin','This guest workspace expires soon','Export your work before '||to_char(w.expires_at AT TIME ZONE 'UTC','YYYY-MM-DD HH24:MI')||' UTC.','Urgent','Summary' FROM public.workspaces w WHERE w.id=wid AND w.expires_at<now()+interval '3 hours'
  ), saved AS (
    INSERT INTO public.notifications(workspace_id,opportunity_id,event_key,recipient,title,reason,urgency,tab)
    SELECT wid,oid,k,left(who,120),left(t,300),why,u,tb FROM conds
    ON CONFLICT (workspace_id,event_key) DO UPDATE SET recipient=excluded.recipient,title=excluded.title,reason=excluded.reason,urgency=excluded.urgency,
      read_at=CASE WHEN notifications.resolved_at IS NULL THEN notifications.read_at END, resolved_at=NULL
    RETURNING event_key
  ) SELECT coalesce(array_agg(event_key),'{}') INTO keys FROM saved;
  UPDATE public.notifications SET resolved_at=now() WHERE workspace_id=wid AND resolved_at IS NULL AND NOT (event_key=ANY(keys));
  SELECT count(*) INTO open_count FROM public.notifications WHERE workspace_id=wid AND resolved_at IS NULL AND read_at IS NULL;
  RETURN open_count;
END $$;
REVOKE ALL ON FUNCTION public.refresh_inbox(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.refresh_inbox(uuid) TO authenticated;

-- Approved knowledge search ------------------------------------------------------
CREATE FUNCTION public.search_knowledge(wid uuid, terms text) RETURNS TABLE(id uuid, title text, body text, source text, valid_until text, rank real) LANGUAGE sql STABLE SECURITY INVOKER SET search_path=public AS $$
  WITH words AS (SELECT string_agg(quote_literal(w),' | ') AS q FROM (SELECT DISTINCT w FROM regexp_split_to_table(lower(regexp_replace(left(terms,4000),'[^[:alnum:]\s]',' ','g')),'\s+') w WHERE length(w)>3 LIMIT 120) x)
  SELECT i.id, i.payload->>'title', i.payload->>'text', coalesce(i.payload->>'source',''), coalesce(i.payload->>'validUntil',''),
    ts_rank(to_tsvector('simple',coalesce(i.payload->>'title','')||' '||coalesce(i.payload->>'text','')), words.q::tsquery)
  FROM public.workspace_items i, words
  WHERE i.workspace_id=wid AND i.opportunity_id IS NULL AND i.kind='knowledge' AND i.payload->>'approved'='true' AND i.payload->>'archived' IS DISTINCT FROM 'true'
    AND (nullif(i.payload->>'validUntil','') IS NULL OR (i.payload->>'validUntil')::date>=current_date)
    AND words.q IS NOT NULL AND to_tsvector('simple',coalesce(i.payload->>'title','')||' '||coalesce(i.payload->>'text','')) @@ words.q::tsquery
  ORDER BY 6 DESC, i.id LIMIT 8
$$;
REVOKE ALL ON FUNCTION public.search_knowledge(uuid,text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.search_knowledge(uuid,text) TO authenticated;

-- Commands -------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.workspace_command(wid uuid, oid uuid, command text, body jsonb, actor text, expected_version integer, operation_key uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE
  w public.workspaces; o public.opportunities; i public.workspace_items; e public.workspace_items; prev public.workspace_items;
  b jsonb=coalesce(body,'{}'::jsonb); p jsonb; d jsonb; line jsonb; lines jsonb='[]'; rid uuid; result jsonb; current_items jsonb;
  k text; v jsonb; is_owner boolean; usage integer; digits integer; item_version integer; missing integer=0; pending integer=0; n integer;
  total numeric=0; amount numeric; ceiling numeric; blockers text[]; material boolean=true; ended timestamptz; review_total integer; review_done integer; proof_total integer; score numeric;
  frozen constant text[]=ARRAY['Submitted','Acknowledged','Under Consideration','Awarded','Unsuccessful','Withdrawn'];
BEGIN
  SELECT * INTO w FROM public.workspaces ws WHERE ws.id=wid AND ws.expires_at>now() AND (ws.owner_id=auth.uid() OR EXISTS (SELECT 1 FROM public.invitations g WHERE g.workspace_id=ws.id AND g.opportunity_id=oid AND g.redeemed_by=auth.uid() AND g.revoked_at IS NULL AND g.expires_at>now())) FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Workspace access denied or expired'; END IF;
  IF actor IS NULL OR actor NOT IN ('Manager','Contributor','Reviewer','Approver','Workspace Admin') THEN RAISE EXCEPTION 'Invalid exploration role'; END IF;
  is_owner=w.owner_id=auth.uid();
  IF NOT is_owner THEN
    IF NOT EXISTS (SELECT 1 FROM public.invitations g WHERE g.workspace_id=wid AND g.opportunity_id=oid AND g.redeemed_by=auth.uid() AND g.role=actor AND g.revoked_at IS NULL AND g.expires_at>now()) THEN RAISE EXCEPTION 'Your invitation does not include this role'; END IF;
    IF NOT ((actor='Contributor' AND command IN ('edit_requirement','save_section','restore_section','add_evidence','update_evidence','add_comment','update_task')) OR (actor='Reviewer' AND command IN ('edit_requirement','review_item','request_changes','add_comment','update_task'))) THEN RAISE EXCEPTION 'Your invitation does not allow this action'; END IF;
  END IF;
  SELECT r.result INTO result FROM public.operation_results r WHERE r.workspace_id=wid AND r.operation_key=workspace_command.operation_key;
  IF FOUND THEN RETURN result; END IF;

  IF oid IS NOT NULL THEN
    SELECT * INTO o FROM public.opportunities WHERE id=oid AND workspace_id=wid FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Opportunity access denied'; END IF;
    IF command NOT IN ('add_evidence','add_task','add_comment','update_task','reserve_ai','finish_ai','save_section','restore_section','edit_requirement','review_item','request_changes','update_evidence','withdraw_evidence','dispose_requirement','split_requirement','save_budget','assign_gaps','bulk_assign') AND o.version IS DISTINCT FROM expected_version THEN RAISE EXCEPTION 'Stale edit. Reload the saved version; your unsaved text is preserved.'; END IF;
    IF o.status=ANY(frozen) AND command NOT IN ('reserve_ai','finish_ai','add_comment','add_task','update_task','record_outcome','start_revision') THEN RAISE EXCEPTION 'This submission is frozen. Start a new revision to change it.'; END IF;
    IF o.status='No Bid' AND command NOT IN ('bid_decision','add_comment') THEN RAISE EXCEPTION 'This opportunity is closed as No Bid. Reopen it first.'; END IF;
  END IF;
  IF command IN ('save_section','restore_section','edit_requirement','update_evidence','withdraw_evidence','update_task','review_item','request_changes','dispose_requirement','split_requirement','save_budget','update_knowledge','archive_knowledge') AND nullif(b->>'id','') IS NOT NULL THEN
    SELECT it.* INTO i FROM public.workspace_items it WHERE it.id=(b->>'id')::uuid AND it.workspace_id=wid AND it.opportunity_id IS NOT DISTINCT FROM oid FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Item not found'; END IF;
    IF i.version IS DISTINCT FROM nullif(b->>'itemVersion','')::integer THEN RAISE EXCEPTION 'Stale edit. Someone saved version % after you opened this; your unsaved text is preserved.', i.version; END IF;
  END IF;
  b=b-'itemVersion';

  IF command='delete_workspace' THEN
    DELETE FROM public.workspaces WHERE id=wid; RETURN '{"deleted":true}';
  ELSIF command='rename_workspace' THEN
    IF actor<>'Workspace Admin' THEN RAISE EXCEPTION 'Switch to Workspace Admin'; END IF;
    IF length(trim(coalesce(b->>'name','')))<2 THEN RAISE EXCEPTION 'Enter a workspace name'; END IF;
    UPDATE public.workspaces SET name=left(trim(b->>'name'),100) WHERE id=wid;

  ELSIF command='reserve_ai' THEN
    material=false;
    IF w.ai_calls>=15 THEN RAISE EXCEPTION 'Workspace AI allowance exhausted (15 calls)'; END IF;
    INSERT INTO public.ai_daily_usage(day,calls) VALUES(current_date,0) ON CONFLICT DO NOTHING;
    UPDATE public.ai_daily_usage SET calls=calls+1 WHERE day=current_date AND calls<150 RETURNING calls INTO usage;
    IF NOT FOUND THEN RAISE EXCEPTION 'Project daily AI allowance exhausted'; END IF;
    UPDATE public.workspaces SET ai_calls=ai_calls+1 WHERE id=wid;
    INSERT INTO public.workspace_items(workspace_id,opportunity_id,kind,payload) VALUES(wid,oid,'ai_run',jsonb_build_object('task',left(b->>'task',40),'agent',left(b->>'agent',60),'model',left(b->>'model',60),'promptVersion',left(b->>'promptVersion',20),'sourceIds',coalesce(b->'sourceIds','[]'),'cacheKey',left(b->>'cacheKey',64),'outcome','Started')) RETURNING id INTO rid;
  ELSIF command='finish_ai' THEN
    material=false;
    UPDATE public.workspace_items SET payload=payload||jsonb_build_object('outcome',left(b->>'outcome',40),'result',CASE WHEN length(coalesce(b->>'result',''))<=120000 THEN b->'result' END),updated_at=now() WHERE id=(b->>'id')::uuid AND workspace_id=wid AND opportunity_id=oid AND kind='ai_run' AND payload->>'outcome'='Started' RETURNING id INTO rid;
    IF rid IS NULL THEN RAISE EXCEPTION 'AI run not found'; END IF;

  ELSIF command='create_opportunity' THEN
    IF actor<>'Manager' THEN RAISE EXCEPTION 'Switch to Manager'; END IF;
    IF length(trim(coalesce(b->>'title','')))<3 THEN RAISE EXCEPTION 'Enter a title of at least three characters'; END IF;
    INSERT INTO public.opportunities(workspace_id,title,kind,details) VALUES(wid,left(trim(b->>'title'),250),coalesce(b->>'type','RFP'),jsonb_build_object('issuer',left(coalesce(b->>'issuer',''),200))) RETURNING id INTO rid;
  ELSIF command='update_details' THEN
    IF actor<>'Manager' THEN RAISE EXCEPTION 'Switch to Manager'; END IF;
    d='{}';
    FOREACH k IN ARRAY ARRAY['issuer','reference','jurisdiction','sourceUrl','publicationDate','clarificationDeadline','originalDeadline','currency','ceiling','duration','geography','manager','internalDate','extensionNote'] LOOP
      IF b ? k THEN d=d||jsonb_build_object(k,left(trim(coalesce(b->>k,'')),500)); END IF;
    END LOOP;
    IF coalesce(d->>'ceiling','')<>'' AND d->>'ceiling' !~ '^\d{1,15}(\.\d{1,4})?$' THEN RAISE EXCEPTION 'Enter the ceiling as a plain number'; END IF;
    IF coalesce(d->>'currency','')<>'' AND d->>'currency' !~ '^[A-Z]{3}$' THEN RAISE EXCEPTION 'Use a three-letter currency code'; END IF;
    IF coalesce(b->>'title',o.title)<>o.title AND length(trim(b->>'title'))<3 THEN RAISE EXCEPTION 'Enter a title of at least three characters'; END IF;
    IF (d ? 'currency' AND coalesce(o.details->>'currency','')<>d->>'currency') OR (d ? 'ceiling' AND coalesce(o.details->>'ceiling','')<>d->>'ceiling') THEN
      d=d||'{"preparationConfirmed":false}';
      UPDATE public.workspace_items SET payload=payload||'{"complete":false,"basisConfirmed":false}',version=version+1,updated_at=now() WHERE opportunity_id=oid AND kind='budget';
    END IF;
    UPDATE public.opportunities SET title=left(coalesce(nullif(trim(b->>'title'),''),title),250),kind=coalesce(nullif(b->>'type',''),kind),details=details||d WHERE id=oid;
  ELSIF command='bid_decision' THEN
    IF actor<>'Manager' THEN RAISE EXCEPTION 'Switch to Manager'; END IF;
    IF b->>'decision' IS NULL OR b->>'decision' NOT IN ('Bid','No Bid') THEN RAISE EXCEPTION 'Choose Bid or No Bid'; END IF;
    IF length(trim(coalesce(b->>'reason','')))<10 THEN RAISE EXCEPTION 'Explain the decision in at least ten characters'; END IF;
    INSERT INTO public.workspace_items(workspace_id,opportunity_id,kind,payload) VALUES(wid,oid,'decision',jsonb_build_object('decision',b->>'decision','reason',left(b->>'reason',2000),'risks',left(coalesce(b->>'risks',''),2000),'previous',coalesce(o.details->>'bidDecision','Undecided'))) RETURNING id INTO rid;
    UPDATE public.opportunities SET details=details||jsonb_build_object('bidDecision',b->>'decision'),status=CASE WHEN b->>'decision'='No Bid' THEN 'No Bid' WHEN o.status='No Bid' THEN 'In Preparation' ELSE status END WHERE id=oid;
    IF b->>'decision'='No Bid' THEN UPDATE public.workspace_items SET payload=payload||'{"valid":false}' WHERE opportunity_id=oid AND kind='approval'; END IF;
    material=false;

  ELSIF command='add_source' THEN
    IF actor<>'Manager' OR oid IS NULL THEN RAISE EXCEPTION 'Manager and opportunity required'; END IF;
    IF length(coalesce(b->>'text',''))<20 OR length(b->>'text')>200000 THEN RAISE EXCEPTION 'Source must contain 20–200000 characters'; END IF;
    n=(SELECT count(*) FROM public.workspace_items WHERE opportunity_id=oid AND kind='source');
    IF n>=40 THEN RAISE EXCEPTION 'An opportunity can hold 40 sources'; END IF;
    INSERT INTO public.workspace_items(workspace_id,opportunity_id,kind,payload) VALUES(wid,oid,'source',jsonb_build_object('title',left(coalesce(b->>'title','Source'),250),'text',b->>'text','filePath',left(coalesce(b->>'filePath',''),400),'relation',CASE WHEN n=0 THEN 'Solicitation' WHEN b->>'relation' IN ('Addendum','Annex','Clarification') THEN b->>'relation' ELSE 'Addendum' END,'processed',0,'complete',false)||CASE WHEN n=0 THEN '{}'::jsonb ELSE '{"impactReviewed":false}'::jsonb END) RETURNING id INTO rid;
    UPDATE public.opportunities SET details=details||'{"baselineConfirmed":false,"sourceComplete":false}',status='Analyzing' WHERE id=oid;
    UPDATE public.workspace_items SET payload=payload||jsonb_build_object('valid',false,'invalidatedAt',now()) WHERE opportunity_id=oid AND kind='approval' AND payload->>'valid'='true';
  ELSIF command='save_findings' THEN
    IF actor<>'Manager' THEN RAISE EXCEPTION 'Manager required'; END IF;
    SELECT * INTO i FROM public.workspace_items WHERE id=(b->>'sourceId')::uuid AND workspace_id=wid AND opportunity_id=oid AND kind='source' FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Source access denied'; END IF;
    IF (b->>'processed')::integer<coalesce((i.payload->>'processed')::integer,0) OR (b->>'processed')::integer>length(i.payload->>'text') OR (b->>'complete'='true' AND (b->>'processed')::integer<>length(i.payload->>'text')) THEN RAISE EXCEPTION 'Source coverage does not match the complete supplied text'; END IF;
    IF jsonb_array_length(coalesce(b->'requirements','[]'))>200 OR (SELECT count(*) FROM public.workspace_items WHERE opportunity_id=oid AND kind='requirement')>400 THEN RAISE EXCEPTION 'Too many findings for one opportunity'; END IF;
    FOR p IN SELECT value FROM jsonb_array_elements(b->'requirements') LOOP
      IF length(coalesce(p->>'quote',''))<1 OR position(p->>'quote' in i.payload->>'text')=0 THEN RAISE EXCEPTION 'A supporting quote does not match the source'; END IF;
      IF length(trim(coalesce(p->>'obligation','')))<3 THEN RAISE EXCEPTION 'Describe the obligation'; END IF;
      IF EXISTS (SELECT 1 FROM public.workspace_items x WHERE x.opportunity_id=oid AND x.kind='requirement' AND x.payload->>'sourceId'=i.id::text AND x.payload->>'quote'=p->>'quote' AND lower(x.payload->>'obligation')=lower(p->>'obligation')) THEN CONTINUE; END IF;
      INSERT INTO public.workspace_items(workspace_id,opportunity_id,kind,payload) VALUES(wid,oid,'requirement',jsonb_build_object('label',left(coalesce(p->>'label',''),120),'category',left(coalesce(p->>'category','General'),80),'obligation',left(p->>'obligation',2000),'level',p->>'level','quote',p->>'quote','proofRequired',coalesce(p->>'proofRequired','false')='true','proof',left(coalesce(p->>'proof',''),1000),'uncertainty',left(coalesce(p->>'uncertainty',''),1000),'condition',left(coalesce(p->>'condition',''),1000),'offset',position(p->>'quote' in i.payload->>'text')-1,'origin',CASE WHEN p->>'label'='Manual' THEN 'Manual' ELSE 'AI proposal' END,'proposed',p->>'obligation','sourceId',i.id,'status','Unreviewed','confirmed',false,'response','','evidenceId','','applicability','Unknown'));
    END LOOP;
    UPDATE public.workspace_items SET payload=payload||jsonb_build_object('processed',(b->>'processed')::integer,'complete',coalesce(b->>'complete','false')='true'),updated_at=now() WHERE id=i.id;
    UPDATE public.opportunities SET status='Requirements Review',details=details||'{"baselineConfirmed":false}' WHERE id=oid;
    rid=i.id;
  ELSIF command='resolve_amendment' THEN
    IF actor<>'Manager' THEN RAISE EXCEPTION 'Switch to Manager'; END IF;
    SELECT * INTO i FROM public.workspace_items WHERE id=(b->>'sourceId')::uuid AND workspace_id=wid AND opportunity_id=oid AND kind='source' FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Source access denied'; END IF;
    IF i.payload->>'complete' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'Finish analyzing this source first'; END IF;
    IF length(trim(coalesce(b->>'reason','')))<10 THEN RAISE EXCEPTION 'Record why this impact decision is correct'; END IF;
    FOR p IN SELECT value FROM jsonb_array_elements(coalesce(b->'decisions','[]')) LOOP
      IF p->>'action' NOT IN ('Replaced','Removed') THEN CONTINUE; END IF;
      SELECT * INTO e FROM public.workspace_items WHERE id=(p->>'oldId')::uuid AND opportunity_id=oid AND kind='requirement' AND public.active_requirement(payload) FOR UPDATE;
      IF NOT FOUND THEN RAISE EXCEPTION 'A listed requirement is no longer active'; END IF;
      IF e.payload->>'sourceId'=i.id::text THEN RAISE EXCEPTION 'A source cannot replace its own clauses'; END IF;
      IF p->>'action'='Replaced' AND NOT EXISTS (SELECT 1 FROM public.workspace_items x WHERE x.id=nullif(p->>'newId','')::uuid AND x.opportunity_id=oid AND x.kind='requirement' AND x.payload->>'sourceId'=i.id::text) THEN RAISE EXCEPTION 'Choose the replacing clause from this source'; END IF;
      IF p->>'action'='Removed' AND (length(coalesce(p->>'quote',''))<8 OR position(p->>'quote' in i.payload->>'text')=0) THEN RAISE EXCEPTION 'Removing a clause needs an exact quote from the new source'; END IF;
      UPDATE public.workspace_items SET payload=payload||jsonb_build_object('inactive',true,'inactiveReason',p->>'action'||' by '||coalesce(i.payload->>'title','addendum'),'replacedBy',coalesce(p->>'newId',''),'removalQuote',coalesce(p->>'quote','')),version=version+1,updated_at=now() WHERE id=e.id;
      UPDATE public.workspace_items SET payload=payload||'{"reviewed":false}',version=version+1,updated_at=now() WHERE opportunity_id=oid AND kind='section' AND (coalesce(payload->'requirementIds','[]') ? e.id::text OR jsonb_array_length(coalesce(payload->'requirementIds','[]'))=0);
      IF p->>'action'='Replaced' THEN INSERT INTO public.workspace_items(workspace_id,opportunity_id,kind,payload) VALUES(wid,oid,'task',jsonb_build_object('title','Answer the changed clause: '||left(e.payload->>'obligation',150),'owner',coalesce(e.payload->>'owner',''),'status','Open','priority','High','requirementId',p->>'newId')); END IF;
    END LOOP;
    UPDATE public.workspace_items SET payload=payload||'{"impactReviewed":true}',version=version+1,updated_at=now() WHERE id=i.id;
    INSERT INTO public.workspace_items(workspace_id,opportunity_id,kind,payload) VALUES(wid,oid,'amendment',jsonb_build_object('sourceId',i.id,'reason',left(b->>'reason',2000),'decisions',coalesce(b->'decisions','[]'))) RETURNING id INTO rid;
    UPDATE public.opportunities SET details=details||'{"baselineConfirmed":false}',status='Requirements Review' WHERE id=oid;

  ELSIF command='edit_requirement' THEN
    IF i.kind IS DISTINCT FROM 'requirement' THEN RAISE EXCEPTION 'Requirement not found'; END IF;
    IF actor NOT IN ('Manager','Contributor','Reviewer') THEN RAISE EXCEPTION 'This role cannot edit requirements'; END IF;
    IF NOT public.active_requirement(i.payload) THEN RAISE EXCEPTION 'This clause is no longer active'; END IF;
    p=i.payload;
    FOR k,v IN SELECT * FROM jsonb_each(b-'id') LOOP
      IF coalesce(i.payload->>k,'')=coalesce(v#>>'{}','') THEN CONTINUE; END IF;
      IF NOT (k IN ('response','owner','due','status','evidenceId','rationale') OR (k='applicability' AND actor IN ('Manager','Reviewer')) OR (k IN ('obligation','level','category','confirmed','proofRequired','proof','condition') AND actor='Manager')) THEN
        IF k='confirmed' THEN RAISE EXCEPTION 'Manager confirmation required'; END IF;
        RAISE EXCEPTION 'The % role cannot change the % field', actor, k;
      END IF;
      p=p||jsonb_build_object(k,v);
    END LOOP;
    IF nullif(p->>'due','') IS NOT NULL THEN PERFORM (p->>'due')::date; END IF;
    IF nullif(p->>'evidenceId','') IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.workspace_items x WHERE x.id=(p->>'evidenceId')::uuid AND x.opportunity_id=oid AND x.kind='evidence') THEN RAISE EXCEPTION 'Evidence access denied'; END IF;
    IF i.payload->>'level'='Mandatory' AND p->>'level'<>'Mandatory' AND length(trim(coalesce(p->>'rationale','')))<10 THEN RAISE EXCEPTION 'Explain from the source why this clause is not mandatory'; END IF;
    IF p->>'status'='Satisfied' THEN
      IF actor<>'Reviewer' AND i.payload->>'status'='Satisfied' THEN p=p||'{"status":"Stale"}';
      ELSE
        IF actor<>'Reviewer' OR coalesce(p->>'confirmed','false')<>'true' OR length(trim(coalesce(p->>'response','')))<20 OR p->>'applicability' IS DISTINCT FROM 'Applicable' THEN RAISE EXCEPTION 'Reviewer, confirmed applicability and a substantive response are required'; END IF;
        IF p->>'proofRequired'='true' AND NOT public.proof_ok(p->>'evidenceId',oid,nullif(o.details->>'deadline','')::timestamptz) THEN RAISE EXCEPTION 'Approved valid evidence is required'; END IF;
        p=p||jsonb_build_object('reviewerSession',auth.uid(),'reviewedAt',now());
      END IF;
    ELSIF p->>'status'='Not Applicable' THEN
      IF actor<>'Reviewer' OR p->>'level'='Mandatory' OR length(trim(coalesce(p->>'rationale','')))<10 THEN RAISE EXCEPTION 'Unconditional mandatory clauses cannot be excluded. Reviewer rationale required.'; END IF;
    END IF;
    UPDATE public.workspace_items SET payload=p,version=version+1,updated_at=now() WHERE id=i.id; rid=i.id;
  ELSIF command='dispose_requirement' THEN
    IF actor<>'Manager' OR i.kind IS DISTINCT FROM 'requirement' THEN RAISE EXCEPTION 'Switch to Manager'; END IF;
    IF length(trim(coalesce(b->>'reason','')))<10 THEN RAISE EXCEPTION 'Give a source-based reason of at least ten characters'; END IF;
    IF b->>'action'='Reject' THEN
      IF i.payload->>'confirmed'='true' THEN RAISE EXCEPTION 'A confirmed obligation cannot be rejected. Record an amendment instead.'; END IF;
    ELSIF b->>'action'='Duplicate' THEN
      SELECT * INTO e FROM public.workspace_items WHERE id=nullif(b->>'targetId','')::uuid AND opportunity_id=oid AND kind='requirement' AND public.active_requirement(payload) AND id<>i.id FOR UPDATE;
      IF NOT FOUND THEN RAISE EXCEPTION 'Choose the requirement to keep'; END IF;
      IF i.payload->>'level'='Mandatory' AND e.payload->>'level'<>'Mandatory' THEN RAISE EXCEPTION 'A mandatory clause can only merge into another mandatory clause'; END IF;
      UPDATE public.workspace_items SET payload=payload||jsonb_build_object('citations',coalesce(payload->'citations','[]')||jsonb_build_object('sourceId',i.payload->>'sourceId','quote',i.payload->>'quote','requirementId',i.id)),version=version+1,updated_at=now() WHERE id=e.id;
    ELSE RAISE EXCEPTION 'Choose Reject or Duplicate'; END IF;
    UPDATE public.workspace_items SET payload=payload||jsonb_build_object('inactive',true,'inactiveReason',(b->>'action')||': '||left(b->>'reason',1000),'replacedBy',coalesce(b->>'targetId','')),version=version+1,updated_at=now() WHERE id=i.id;
    UPDATE public.opportunities SET details=details||'{"baselineConfirmed":false}' WHERE id=oid; rid=i.id;
  ELSIF command='split_requirement' THEN
    IF actor<>'Manager' OR i.kind IS DISTINCT FROM 'requirement' THEN RAISE EXCEPTION 'Switch to Manager'; END IF;
    IF length(trim(coalesce(b->>'obligation','')))<5 THEN RAISE EXCEPTION 'Describe the separate obligation'; END IF;
    INSERT INTO public.workspace_items(workspace_id,opportunity_id,kind,payload) VALUES(wid,oid,'requirement',i.payload||jsonb_build_object('obligation',left(b->>'obligation',2000),'origin','Split by manager','splitFrom',i.id,'status','Unreviewed','confirmed',false,'response','','evidenceId','','applicability','Unknown')) RETURNING id INTO rid;
    UPDATE public.opportunities SET details=details||'{"baselineConfirmed":false}' WHERE id=oid;
  ELSIF command='bulk_assign' THEN
    IF actor<>'Manager' THEN RAISE EXCEPTION 'Switch to Manager'; END IF;
    IF length(trim(coalesce(b->>'owner','')))<2 THEN RAISE EXCEPTION 'Name the responsible owner'; END IF;
    IF nullif(b->>'due','') IS NOT NULL THEN PERFORM (b->>'due')::date; END IF;
    UPDATE public.workspace_items SET payload=payload||jsonb_build_object('owner',left(trim(b->>'owner'),120))||CASE WHEN nullif(b->>'due','') IS NULL THEN '{}'::jsonb ELSE jsonb_build_object('due',b->>'due') END,version=version+1,updated_at=now() WHERE opportunity_id=oid AND kind='requirement' AND public.active_requirement(payload) AND coalesce(b->'ids','[]') ? id::text;
    material=false;
  ELSIF command='assign_gaps' THEN
    IF actor<>'Manager' THEN RAISE EXCEPTION 'Switch to Manager'; END IF;
    INSERT INTO public.workspace_items(workspace_id,opportunity_id,kind,payload)
      SELECT wid,oid,'task',jsonb_build_object('title','Provide proof: '||left(r.payload->>'obligation',180),'instructions',coalesce(r.payload->>'proof',''),'owner',coalesce(r.payload->>'owner',''),'due',coalesce(r.payload->>'due',''),'status','Open','priority',CASE WHEN r.payload->>'level'='Mandatory' THEN 'High' ELSE 'Normal' END,'requirementId',r.id)
      FROM public.workspace_items r WHERE r.opportunity_id=oid AND r.kind='requirement' AND public.active_requirement(r.payload) AND NOT public.excluded_requirement(r.payload) AND r.payload->>'proofRequired'='true' AND NOT public.proof_ok(r.payload->>'evidenceId',oid,nullif(o.details->>'deadline','')::timestamptz)
        AND NOT EXISTS (SELECT 1 FROM public.workspace_items t WHERE t.opportunity_id=oid AND t.kind='task' AND t.payload->>'requirementId'=r.id::text AND t.payload->>'status' IS DISTINCT FROM 'Completed');
    material=false;

  ELSIF command IN ('save_section','restore_section') THEN
    IF actor='Approver' OR oid IS NULL THEN RAISE EXCEPTION 'Approver cannot edit proposal material'; END IF;
    IF i.id IS NOT NULL AND i.kind<>'section' THEN RAISE EXCEPTION 'Section not found'; END IF;
    IF command='restore_section' THEN
      SELECT * INTO prev FROM public.workspace_items WHERE id=(b->>'versionId')::uuid AND opportunity_id=oid AND kind='section_version' AND payload->>'sectionId'=i.id::text;
      IF i.id IS NULL OR NOT FOUND THEN RAISE EXCEPTION 'That version is not available'; END IF;
      p=i.payload||jsonb_build_object('title',prev.payload->'previous'->'title','text',prev.payload->'previous'->'text','claimsConfirmed',false,'reviewed',false);
    ELSE
      IF length(trim(coalesce(b->>'title','')))<3 THEN RAISE EXCEPTION 'Enter a section title'; END IF;
      IF length(coalesce(b->>'text',''))>100000 THEN RAISE EXCEPTION 'A section can hold 100000 characters'; END IF;
      IF nullif(b->>'wordLimit','') IS NOT NULL AND b->>'wordLimit' !~ '^[1-9]\d{0,5}$' THEN RAISE EXCEPTION 'Enter the word limit as a whole number'; END IF;
      IF EXISTS (SELECT 1 FROM jsonb_array_elements_text(coalesce(b->'requirementIds','[]')) x WHERE NOT EXISTS (SELECT 1 FROM public.workspace_items r WHERE r.id=x.value::uuid AND r.opportunity_id=oid AND r.kind='requirement')) THEN RAISE EXCEPTION 'A linked requirement is not available'; END IF;
      p=coalesce(i.payload,'{}')||jsonb_build_object('title',left(trim(b->>'title'),250),'text',coalesce(b->>'text',''),'claimsConfirmed',coalesce(b->>'claimsConfirmed','false')='true','requirementIds',coalesce(b->'requirementIds',i.payload->'requirementIds','[]'),'wordLimit',coalesce(b->>'wordLimit',i.payload->>'wordLimit',''),'order',coalesce((b->>'order')::integer,(i.payload->>'order')::integer,(SELECT count(*)::integer FROM public.workspace_items WHERE opportunity_id=oid AND kind='section')),'reviewed',false);
    END IF;
    IF i.id IS NOT NULL THEN
      IF NOT (coalesce(b->>'autosave','false')='true' AND EXISTS (SELECT 1 FROM public.workspace_items h WHERE h.opportunity_id=oid AND h.kind='section_version' AND h.payload->>'sectionId'=i.id::text AND h.created_at>now()-interval '10 minutes')) THEN
        INSERT INTO public.workspace_items(workspace_id,opportunity_id,kind,payload) VALUES(wid,oid,'section_version',jsonb_build_object('sectionId',i.id,'previousVersion',i.version,'previous',i.payload,'editor',actor,'session',auth.uid(),'reason',left(coalesce(b->>'reason',CASE WHEN command='restore_section' THEN 'Restored an earlier version' WHEN b->>'autosave'='true' THEN 'Before autosave' ELSE 'Before saved edit' END),300)));
      END IF;
      UPDATE public.workspace_items SET payload=p,version=version+1,updated_at=now() WHERE id=i.id; rid=i.id;
    ELSE
      INSERT INTO public.workspace_items(workspace_id,opportunity_id,kind,payload) VALUES(wid,oid,'section',p) RETURNING id INTO rid;
      UPDATE public.workspace_items SET payload=payload||'{"status":"Stale"}',version=version+1,updated_at=now() WHERE opportunity_id=oid AND kind='requirement' AND payload->>'status'='Satisfied' AND p->'requirementIds' ? id::text;
    END IF;
  ELSIF command='add_evidence' THEN
    IF actor='Approver' OR oid IS NULL THEN RAISE EXCEPTION 'Approver cannot edit proposal material'; END IF;
    IF nullif(b->>'knowledgeId','') IS NOT NULL THEN
      SELECT * INTO e FROM public.workspace_items WHERE id=(b->>'knowledgeId')::uuid AND workspace_id=wid AND kind='knowledge' AND payload->>'approved'='true' AND payload->>'archived' IS DISTINCT FROM 'true';
      IF NOT FOUND OR NOT is_owner THEN RAISE EXCEPTION 'Only approved knowledge can be reused'; END IF;
      IF EXISTS (SELECT 1 FROM public.workspace_items WHERE opportunity_id=oid AND kind='evidence' AND payload->>'knowledgeId'=e.id::text AND payload->>'withdrawn' IS DISTINCT FROM 'true') THEN RAISE EXCEPTION 'This knowledge is already linked here'; END IF;
      p=jsonb_build_object('title',e.payload->>'title','text',e.payload->>'text','source',coalesce(nullif(e.payload->>'source',''),'Organization knowledge'),'validity','Valid','validUntil',coalesce(e.payload->>'validUntil',''),'knowledgeId',e.id,'knowledgeVersion',e.version);
    ELSE
      IF length(trim(coalesce(b->>'title','')))<3 OR length(trim(coalesce(b->>'source','')))<3 THEN RAISE EXCEPTION 'Evidence needs a title and an actual source'; END IF;
      p=jsonb_build_object('title',left(b->>'title',250),'text',left(coalesce(b->>'text',''),20000),'source',left(b->>'source',500),'validity',coalesce(b->>'validity','Unknown'),'validUntil',coalesce(b->>'validUntil',''));
    END IF;
    IF p->>'validity' NOT IN ('Unknown','Valid','Expired','Insufficient') THEN RAISE EXCEPTION 'Invalid evidence validity'; END IF;
    IF nullif(p->>'validUntil','') IS NOT NULL THEN PERFORM (p->>'validUntil')::date; END IF;
    INSERT INTO public.workspace_items(workspace_id,opportunity_id,kind,payload) VALUES(wid,oid,'evidence',p||'{"approved":false}') RETURNING id INTO rid;
    material=false;
  ELSIF command IN ('update_evidence','withdraw_evidence') THEN
    IF actor='Approver' OR i.kind IS DISTINCT FROM 'evidence' THEN RAISE EXCEPTION 'Evidence not found'; END IF;
    IF command='withdraw_evidence' THEN
      IF length(trim(coalesce(b->>'reason','')))<5 THEN RAISE EXCEPTION 'Explain why this evidence is withdrawn'; END IF;
      p=i.payload||jsonb_build_object('withdrawn',true,'approved',false,'withdrawnReason',left(b->>'reason',500));
    ELSE
      IF length(trim(coalesce(b->>'title','')))<3 OR length(trim(coalesce(b->>'source','')))<3 OR coalesce(b->>'validity','') NOT IN ('Unknown','Valid','Expired','Insufficient') THEN RAISE EXCEPTION 'Evidence needs a title, an actual source and a validity'; END IF;
      IF nullif(b->>'validUntil','') IS NOT NULL THEN PERFORM (b->>'validUntil')::date; END IF;
      p=i.payload||jsonb_build_object('title',left(b->>'title',250),'text',left(coalesce(b->>'text',''),20000),'source',left(b->>'source',500),'validity',b->>'validity','validUntil',coalesce(b->>'validUntil',''),'approved',false);
    END IF;
    UPDATE public.workspace_items SET payload=p,version=version+1,updated_at=now() WHERE id=i.id; rid=i.id;
    PERFORM public.stale_evidence(i.id);
  ELSIF command IN ('add_knowledge','update_knowledge','archive_knowledge') THEN
    IF actor='Approver' OR oid IS NOT NULL OR (i.id IS NOT NULL AND i.kind<>'knowledge') OR (command<>'add_knowledge' AND i.id IS NULL) THEN RAISE EXCEPTION 'Knowledge not found'; END IF;
    IF command='archive_knowledge' THEN p=i.payload||'{"archived":true,"approved":false}';
    ELSE
      IF length(trim(coalesce(b->>'title','')))<3 OR length(trim(coalesce(b->>'text','')))<10 THEN RAISE EXCEPTION 'Knowledge needs a title and a supported fact'; END IF;
      IF nullif(b->>'validUntil','') IS NOT NULL THEN PERFORM (b->>'validUntil')::date; END IF;
      p=jsonb_build_object('title',left(b->>'title',250),'text',left(b->>'text',20000),'category',left(coalesce(b->>'category','General'),60),'source',left(coalesce(b->>'source',''),500),'basis',CASE WHEN length(trim(coalesce(b->>'source','')))>=3 THEN 'Document-supported' ELSE 'Self-reported' END,'validUntil',coalesce(b->>'validUntil',''),'approved',false);
    END IF;
    IF i.id IS NULL THEN INSERT INTO public.workspace_items(workspace_id,kind,payload) VALUES(wid,'knowledge',p) RETURNING id INTO rid;
    ELSE
      UPDATE public.workspace_items SET payload=p,version=version+1,updated_at=now() WHERE id=i.id; rid=i.id;
      FOR e IN SELECT x.* FROM public.workspace_items x JOIN public.opportunities q ON q.id=x.opportunity_id WHERE x.workspace_id=wid AND x.kind='evidence' AND x.payload->>'knowledgeId'=i.id::text AND NOT (q.status=ANY(frozen)) LOOP
        UPDATE public.workspace_items SET payload=payload||'{"approved":false,"validity":"Unknown"}',version=version+1,updated_at=now() WHERE id=e.id;
        PERFORM public.stale_evidence(e.id); PERFORM public.invalidate_approval(e.opportunity_id);
        UPDATE public.opportunities SET version=version+1,updated_at=now() WHERE id=e.opportunity_id;
      END LOOP;
    END IF;

  ELSIF command='add_task' THEN
    IF actor='Approver' OR oid IS NULL THEN RAISE EXCEPTION 'This role cannot create tasks'; END IF;
    IF length(trim(coalesce(b->>'title','')))<3 THEN RAISE EXCEPTION 'Enter a task title'; END IF;
    IF nullif(b->>'due','') IS NOT NULL THEN PERFORM (b->>'due')::date; END IF;
    INSERT INTO public.workspace_items(workspace_id,opportunity_id,kind,payload) VALUES(wid,oid,'task',jsonb_build_object('title',left(b->>'title',250),'instructions',left(coalesce(b->>'instructions',''),2000),'owner',left(coalesce(b->>'owner',''),120),'due',coalesce(b->>'due',''),'priority',CASE WHEN b->>'priority' IN ('High','Low') THEN b->>'priority' ELSE 'Normal' END,'status','Open','requirementId',coalesce(b->>'requirementId',''))) RETURNING id INTO rid;
    material=false;
  ELSIF command='update_task' THEN
    IF i.kind IS DISTINCT FROM 'task' THEN RAISE EXCEPTION 'Task not found'; END IF;
    p=i.payload;
    FOR k,v IN SELECT * FROM jsonb_each(b-'id'-'reason') LOOP
      IF coalesce(p->>k,'')=coalesce(v#>>'{}','') THEN CONTINUE; END IF;
      IF k NOT IN ('status','owner','due','priority','title','instructions') OR (k<>'status' AND actor NOT IN ('Manager','Workspace Admin')) THEN RAISE EXCEPTION 'Only a Manager can change task assignments'; END IF;
      p=p||jsonb_build_object(k,left(v#>>'{}',2000));
    END LOOP;
    IF nullif(p->>'due','') IS NOT NULL THEN PERFORM (p->>'due')::date; END IF;
    IF p->>'status' NOT IN ('Open','In Progress','Ready for Review','Completed') THEN RAISE EXCEPTION 'Invalid task state'; END IF;
    IF p->>'status'='Completed' AND i.payload->>'status'<>'Completed' AND (i.payload->>'status'<>'Ready for Review' OR actor NOT IN ('Reviewer','Manager')) THEN RAISE EXCEPTION 'A Reviewer or Manager completes work that is ready for review'; END IF;
    UPDATE public.workspace_items SET payload=p,version=version+1,updated_at=now() WHERE id=i.id; rid=i.id; material=false;
  ELSIF command='add_comment' THEN
    IF oid IS NULL OR length(trim(coalesce(b->>'text','')))<3 THEN RAISE EXCEPTION 'Write a comment first'; END IF;
    IF nullif(b->>'parentId','') IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.workspace_items WHERE id=(b->>'parentId')::uuid AND opportunity_id=oid AND kind='comment') THEN RAISE EXCEPTION 'Comment not found'; END IF;
    INSERT INTO public.workspace_items(workspace_id,opportunity_id,kind,payload) VALUES(wid,oid,'comment',jsonb_build_object('text',left(b->>'text',5000),'blocking',coalesce(b->>'blocking','false')='true' AND NOT o.status=ANY(frozen),'resolved',false,'parentId',coalesce(b->>'parentId',''),'role',actor,'session',auth.uid())) RETURNING id INTO rid;
    material=coalesce(b->>'blocking','false')='true';
  ELSIF command='request_changes' THEN
    IF actor<>'Reviewer' THEN RAISE EXCEPTION 'Switch to Reviewer'; END IF;
    IF i.kind IS NULL OR i.kind NOT IN ('section','evidence','requirement') THEN RAISE EXCEPTION 'Item not found'; END IF;
    IF length(trim(coalesce(b->>'reason','')))<5 THEN RAISE EXCEPTION 'Say what needs to change'; END IF;
    UPDATE public.workspace_items SET payload=payload||CASE i.kind WHEN 'section' THEN '{"reviewed":false}'::jsonb WHEN 'evidence' THEN '{"approved":false}'::jsonb ELSE '{"status":"Not Satisfied"}'::jsonb END,version=version+1,updated_at=now() WHERE id=i.id; rid=i.id;
    IF i.kind='evidence' THEN PERFORM public.stale_evidence(i.id); END IF;
    k=left(coalesce(i.payload->>'title',i.payload->>'obligation','Item'),150);
    INSERT INTO public.workspace_items(workspace_id,opportunity_id,kind,payload) VALUES
      (wid,oid,'comment',jsonb_build_object('text','Changes requested on "'||k||'" (version '||i.version||'): '||left(b->>'reason',4000),'blocking',true,'resolved',false,'targetId',i.id,'targetVersion',i.version,'role',actor,'session',auth.uid(),'parentId','')),
      (wid,oid,'task',jsonb_build_object('title','Revise: '||k,'instructions',left(b->>'reason',2000),'owner',coalesce(i.payload->>'owner',''),'due','','priority','High','status','Open','requirementId',CASE WHEN i.kind='requirement' THEN i.id::text ELSE '' END));
  ELSIF command='review_item' THEN
    IF actor<>'Reviewer' THEN RAISE EXCEPTION 'Switch to Reviewer'; END IF;
    IF i.kind IS NULL OR i.kind NOT IN ('evidence','knowledge','section','comment') THEN RAISE EXCEPTION 'Item not found'; END IF;
    IF length(trim(coalesce(b->>'reason','')))<5 THEN RAISE EXCEPTION 'A review reason is required'; END IF;
    IF i.kind='section' THEN
      IF length(trim(coalesce(i.payload->>'text','')))<20 OR coalesce(i.payload->>'claimsConfirmed','false')<>'true' THEN RAISE EXCEPTION 'Substantive text and confirmed supported claims required'; END IF;
      IF nullif(i.payload->>'wordLimit','') IS NOT NULL AND public.word_count(i.payload->>'text')>(i.payload->>'wordLimit')::integer THEN RAISE EXCEPTION 'This section is over its % word limit', i.payload->>'wordLimit'; END IF;
      p='{"reviewed":true}';
    ELSIF i.kind='evidence' THEN
      IF i.payload->>'withdrawn'='true' OR i.payload->>'validity'<>'Valid' OR length(coalesce(i.payload->>'source',''))<3 THEN RAISE EXCEPTION 'A source and confirmed validity are required'; END IF;
      IF nullif(i.payload->>'validUntil','') IS NOT NULL AND (i.payload->>'validUntil')::date<greatest(coalesce(nullif(o.details->>'deadline','')::timestamptz,now()),now())::date THEN RAISE EXCEPTION 'This evidence expires before it is needed'; END IF;
      p='{"approved":true}';
    ELSIF i.kind='knowledge' THEN p='{"approved":true}'; ELSE p='{"resolved":true}'; END IF;
    UPDATE public.workspace_items SET payload=payload||p||jsonb_build_object('reviewReason',left(b->>'reason',1000),'reviewerSession',auth.uid(),'reviewedAt',now(),'reviewedVersion',i.version),version=version+1,updated_at=now() WHERE id=i.id; rid=i.id;
    material=false;

  ELSIF command='save_budget' THEN
    IF actor NOT IN ('Manager','Contributor') OR oid IS NULL THEN RAISE EXCEPTION 'Switch to Manager or Contributor'; END IF;
    IF i.id IS NOT NULL AND i.kind<>'budget' THEN RAISE EXCEPTION 'Budget not found'; END IF;
    IF i.id IS NULL AND EXISTS (SELECT 1 FROM public.workspace_items WHERE opportunity_id=oid AND kind='budget') THEN RAISE EXCEPTION 'Stale edit. Reload the saved budget.'; END IF;
    IF coalesce(b->>'currency','') !~ '^[A-Z]{3}$' THEN RAISE EXCEPTION 'Use a three-letter currency code'; END IF;
    IF jsonb_array_length(coalesce(b->'lines','[]'))>200 OR jsonb_array_length(coalesce(b->'adjustments','[]'))>50 THEN RAISE EXCEPTION 'The budget has too many lines'; END IF;
    digits=CASE WHEN b->>'currency' IN ('BIF','CLP','DJF','GNF','ISK','JPY','KMF','KRW','PYG','RWF','UGX','VND','VUV','XAF','XOF','XPF') THEN 0 WHEN b->>'currency' IN ('BHD','IQD','JOD','KWD','LYD','OMR','TND') THEN 3 ELSE 2 END;
    FOR line IN SELECT value FROM jsonb_array_elements(coalesce(b->'lines','[]')) LOOP
      IF length(trim(coalesce(line->>'description','')))<2 THEN RAISE EXCEPTION 'Describe every budget line'; END IF;
      IF (coalesce(line->>'quantity','')<>'' AND line->>'quantity' !~ '^\d{1,12}(\.\d{1,6})?$') OR (coalesce(line->>'unitPrice','')<>'' AND line->>'unitPrice' !~ '^\d{1,12}(\.\d{1,6})?$') THEN RAISE EXCEPTION 'Quantities and prices must be plain numbers'; END IF;
      IF coalesce(line->>'quantity','')='' OR coalesce(line->>'unitPrice','')='' THEN missing=missing+1; amount=NULL; ELSE amount=(line->>'quantity')::numeric*(line->>'unitPrice')::numeric; total=total+amount; END IF;
      lines=lines||jsonb_build_object('description',left(line->>'description',300),'quantity',coalesce(line->>'quantity',''),'unitPrice',coalesce(line->>'unitPrice',''),'total',CASE WHEN amount IS NULL THEN '' ELSE round(amount,digits)::text END);
    END LOOP;
    d='[]';
    FOR line IN SELECT value FROM jsonb_array_elements(coalesce(b->'adjustments','[]')) LOOP
      IF length(trim(coalesce(line->>'description','')))<2 OR coalesce(line->>'amount','') !~ '^-?\d{1,12}(\.\d{1,6})?$' THEN RAISE EXCEPTION 'Every adjustment needs a description and a signed number'; END IF;
      IF line->>'approved'='true' THEN total=total+(line->>'amount')::numeric; ELSE pending=pending+1; END IF;
      IF line->>'approved'='true' AND actor<>'Manager' AND NOT coalesce(i.payload->'adjustments','[]') @> jsonb_build_array(jsonb_build_object('description',line->>'description','amount',line->>'amount','approved',true)) THEN RAISE EXCEPTION 'Only a Manager approves adjustments'; END IF;
      d=d||jsonb_build_object('description',left(line->>'description',300),'amount',line->>'amount','approved',line->>'approved'='true');
    END LOOP;
    total=round(total,digits); ceiling=nullif(o.details->>'ceiling','')::numeric;
    p=jsonb_build_object('currency',b->>'currency','lines',lines,'adjustments',d,'narrative',left(coalesce(b->>'narrative',''),5000),'missing',missing,'pending',pending,'basisConfirmed',coalesce(b->>'basisConfirmed','false')='true' AND actor='Manager',
      'total',CASE WHEN missing>0 OR jsonb_array_length(lines)=0 THEN NULL ELSE total::text END,'ceiling',coalesce(o.details->>'ceiling',''),
      'currencyMismatch',coalesce(o.details->>'currency','')<>'' AND o.details->>'currency'<>b->>'currency','overCeiling',missing=0 AND ceiling IS NOT NULL AND total>ceiling);
    p=p||jsonb_build_object('complete',missing=0 AND pending=0 AND jsonb_array_length(lines)>0 AND total>=0 AND p->>'basisConfirmed'='true' AND p->>'currencyMismatch'='false' AND p->>'overCeiling'='false');
    IF i.id IS NULL THEN INSERT INTO public.workspace_items(workspace_id,opportunity_id,kind,payload) VALUES(wid,oid,'budget',p) RETURNING id INTO rid;
    ELSE UPDATE public.workspace_items SET payload=p,version=version+1,updated_at=now() WHERE id=i.id; rid=i.id; END IF;

  ELSIF command='settings' THEN
    IF actor<>'Manager' THEN RAISE EXCEPTION 'Switch to Manager'; END IF;
    d='{}';
    FOREACH k IN ARRAY ARRAY['baselineConfirmed','sourceComplete','preparationConfirmed','budgetRequired'] LOOP IF b ? k THEN d=d||jsonb_build_object(k,b->>k='true'); END IF; END LOOP;
    FOREACH k IN ARRAY ARRAY['eligibility','eligibilityReason','channel','deadline','originalDeadline','extensionNote'] LOOP IF b ? k THEN d=d||jsonb_build_object(k,left(trim(coalesce(b->>k,'')),1000)); END IF; END LOOP;
    IF d ? 'eligibility' AND d->>'eligibility' NOT IN ('Unknown','Meets','Does Not Meet') THEN RAISE EXCEPTION 'Invalid eligibility result'; END IF;
    IF d->>'eligibility'='Meets' AND length(trim(coalesce(d->>'eligibilityReason',o.details->>'eligibilityReason','')))<10 THEN RAISE EXCEPTION 'Explain how eligibility is met and what supports it'; END IF;
    IF nullif(o.details->>'deadline','') IS NOT NULL AND d ? 'deadline' AND nullif(d->>'deadline','') IS NOT NULL AND (d->>'deadline')::timestamptz>(o.details->>'deadline')::timestamptz AND length(trim(coalesce(d->>'extensionNote','')))<10 THEN RAISE EXCEPTION 'Record the source of this deadline extension'; END IF;
    IF d->>'sourceComplete'='true' AND EXISTS (SELECT 1 FROM public.workspace_items WHERE opportunity_id=oid AND kind='source' AND payload->>'complete' IS DISTINCT FROM 'true') THEN RAISE EXCEPTION 'Analyze every source before confirming completeness'; END IF;
    IF d->>'baselineConfirmed'='true' THEN
      IF EXISTS (SELECT 1 FROM public.workspace_items WHERE opportunity_id=oid AND kind='requirement' AND public.active_requirement(payload) AND (payload->>'confirmed' IS DISTINCT FROM 'true' OR coalesce(payload->>'applicability','Unknown')='Unknown')) OR NOT EXISTS (SELECT 1 FROM public.workspace_items WHERE opportunity_id=oid AND kind='requirement' AND public.active_requirement(payload)) THEN RAISE EXCEPTION 'Confirm every requirement and its applicability before activating the baseline'; END IF;
      IF EXISTS (SELECT 1 FROM public.workspace_items WHERE opportunity_id=oid AND kind='source' AND payload->>'impactReviewed'='false') THEN RAISE EXCEPTION 'Review the impact of every added source first'; END IF;
    END IF;
    IF coalesce(d->>'deadline','')<>coalesce(o.details->>'deadline','') AND d ? 'deadline' THEN
      INSERT INTO public.workspace_items(workspace_id,opportunity_id,kind,payload) VALUES(wid,oid,'decision',jsonb_build_object('decision','Deadline recorded','previous',coalesce(o.details->>'deadline',''),'current',d->>'deadline','reason',coalesce(d->>'extensionNote','')));
    END IF;
    UPDATE public.opportunities SET details=details||d,status=CASE WHEN status='Internal Review' THEN status WHEN (details||d)->>'baselineConfirmed'='true' THEN 'In Preparation' ELSE status END WHERE id=oid;
  ELSIF command='send_for_review' THEN
    IF actor<>'Manager' THEN RAISE EXCEPTION 'Switch to Manager'; END IF;
    IF o.status IN ('Approved','Prepared') THEN RAISE EXCEPTION 'This package is already approved'; END IF;
    IF o.details->>'baselineConfirmed' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'Confirm the requirement baseline first'; END IF;
    UPDATE public.opportunities SET status='Internal Review' WHERE id=oid; material=false;
  ELSIF command='approve' THEN
    IF actor<>'Approver' THEN RAISE EXCEPTION 'Switch to Approver'; END IF;
    IF length(trim(coalesce(b->>'reason','')))<10 THEN RAISE EXCEPTION 'Approval rationale required'; END IF;
    IF o.status IN ('Approved','Prepared') THEN RAISE EXCEPTION 'This package is already approved'; END IF;
    blockers=public.approval_blockers(oid);
    IF array_length(blockers,1)>0 THEN RAISE EXCEPTION 'Approval blocked: %', array_to_string(blockers,'; '); END IF;
    SELECT count(*),count(*) FILTER (WHERE payload->>'status'='Satisfied'),count(*) FILTER (WHERE payload->>'proofRequired'='true') INTO review_total,review_done,proof_total FROM public.workspace_items WHERE opportunity_id=oid AND kind='requirement' AND public.active_requirement(payload) AND NOT public.excluded_requirement(payload);
    score=100*(CASE WHEN EXISTS (SELECT 1 FROM public.workspace_items WHERE opportunity_id=oid AND kind='requirement' AND public.active_requirement(payload) AND payload->>'level'='Mandatory') THEN 35 ELSE 0 END+CASE WHEN proof_total>0 THEN 20 ELSE 0 END+20+15*review_done::numeric/greatest(review_total,1)+10)/(CASE WHEN EXISTS (SELECT 1 FROM public.workspace_items WHERE opportunity_id=oid AND kind='requirement' AND public.active_requirement(payload) AND payload->>'level'='Mandatory') THEN 35 ELSE 0 END+CASE WHEN proof_total>0 THEN 20 ELSE 0 END+45);
    SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY coalesce((t.payload->>'order')::integer,0),t.created_at),'[]') INTO current_items FROM public.workspace_items t WHERE opportunity_id=oid AND kind IN ('source','requirement','section','evidence','budget');
    INSERT INTO public.workspace_items(workspace_id,opportunity_id,kind,payload) VALUES(wid,oid,'approval',jsonb_build_object('opportunity',to_jsonb(o),'items',current_items,'reason',left(b->>'reason',2000),'session',auth.uid(),'approvedAt',now(),'score',score,'valid',true)) RETURNING id INTO rid;
    UPDATE public.opportunities SET status='Approved' WHERE id=oid; material=false;
  ELSIF command='record_submission' THEN
    IF actor<>'Manager' OR o.status NOT IN ('Approved','Prepared') THEN RAISE EXCEPTION 'Current approval and Manager required'; END IF;
    SELECT * INTO e FROM public.workspace_items WHERE opportunity_id=oid AND kind='approval' AND payload->>'valid'='true' ORDER BY created_at DESC LIMIT 1;
    IF NOT FOUND THEN RAISE EXCEPTION 'Current approval and Manager required'; END IF;
    IF length(trim(coalesce(b->>'reference','')))<3 OR length(trim(coalesce(b->>'channel','')))<3 OR b->>'confirmed' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'Actual submission channel, reference and explicit confirmation required'; END IF;
    ended=coalesce(nullif(b->>'submittedAt','')::timestamptz,now());
    IF ended>now()+interval '2 minutes' OR ended<(e.payload->>'approvedAt')::timestamptz-interval '1 minute' THEN RAISE EXCEPTION 'The submission time must be after approval and not in the future'; END IF;
    INSERT INTO public.workspace_items(workspace_id,opportunity_id,kind,payload) VALUES(wid,oid,'submission',jsonb_build_object('reference',left(b->>'reference',500),'channel',left(b->>'channel',300),'confirmed',true,'submittedAt',ended,'recordedAt',now(),'approvalId',e.id,'late',ended>(o.details->>'deadline')::timestamptz,'followUp',coalesce(b->>'followUp',''),'receipt','Manual report')) RETURNING id INTO rid;
    UPDATE public.opportunities SET status='Submitted' WHERE id=oid; material=false;
  ELSIF command='record_outcome' THEN
    IF actor<>'Manager' OR NOT o.status=ANY(frozen) THEN RAISE EXCEPTION 'Record a submission first, as Manager'; END IF;
    IF o.status IN ('Awarded','Unsuccessful','Withdrawn') THEN RAISE EXCEPTION 'A final outcome is already recorded'; END IF;
    IF b->>'state' IS NULL OR b->>'state' NOT IN ('Acknowledged','Clarification Requested','Under Consideration','Awarded','Unsuccessful','Withdrawn') THEN RAISE EXCEPTION 'Choose the documented state'; END IF;
    IF length(trim(coalesce(b->>'reference','')))<3 THEN RAISE EXCEPTION 'Add the document or message that supports this'; END IF;
    IF coalesce(b->>'date','') !~ '^\d{4}-\d{2}-\d{2}$' OR (b->>'date')::date>current_date+1 THEN RAISE EXCEPTION 'Enter the actual date'; END IF;
    INSERT INTO public.workspace_items(workspace_id,opportunity_id,kind,payload) VALUES(wid,oid,'outcome',jsonb_build_object('state',b->>'state','date',b->>'date','reference',left(b->>'reference',500),'feedback',left(coalesce(b->>'feedback',''),5000),'followUp',coalesce(b->>'followUp',''),'recordedAt',now())) RETURNING id INTO rid;
    IF b->>'state'<>'Clarification Requested' THEN UPDATE public.opportunities SET status=b->>'state' WHERE id=oid; END IF;
    material=false;
  ELSIF command='start_revision' THEN
    IF actor<>'Manager' OR NOT o.status=ANY(frozen) THEN RAISE EXCEPTION 'Only a submitted opportunity can start a new revision'; END IF;
    IF length(trim(coalesce(b->>'reason','')))<10 THEN RAISE EXCEPTION 'Explain why a new submission is allowed'; END IF;
    UPDATE public.workspace_items SET payload=payload||jsonb_build_object('valid',false,'invalidatedAt',now()) WHERE opportunity_id=oid AND kind='approval' AND payload->>'valid'='true';
    UPDATE public.opportunities SET status='In Preparation',details=details||'{"preparationConfirmed":false}' WHERE id=oid; material=false;
  ELSE RAISE EXCEPTION 'Unsupported operation'; END IF;

  IF oid IS NOT NULL THEN
    IF material THEN PERFORM public.invalidate_approval(oid); END IF;
    IF command NOT IN ('reserve_ai','finish_ai') THEN UPDATE public.opportunities SET version=version+1,updated_at=now() WHERE id=oid; END IF;
  END IF;
  IF command<>'finish_ai' THEN
    INSERT INTO public.audit_events(workspace_id,opportunity_id,session_id,acting_role,action,entity_id,reason) VALUES(wid,oid,auth.uid(),actor,command,rid,left(coalesce(b->>'reason',b->>'state',b->>'task',''),300));
  END IF;
  result=jsonb_build_object('id',rid,'saved',true);
  IF rid IS NOT NULL THEN SELECT version INTO item_version FROM public.workspace_items WHERE id=rid; result=result||jsonb_build_object('version',item_version); END IF;
  INSERT INTO public.operation_results(workspace_id,operation_key,result) VALUES(wid,workspace_command.operation_key,result);
  RETURN result;
END $$;

CREATE OR REPLACE FUNCTION public.issue_approved_package(wid uuid,oid uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE w public.workspaces; o public.opportunities; a public.workspace_items; blockers text[];
BEGIN
  SELECT * INTO w FROM public.workspaces WHERE id=wid AND owner_id=auth.uid() FOR UPDATE;
  IF NOT FOUND OR w.expires_at<=now() THEN RAISE EXCEPTION 'Workspace denied or expired'; END IF;
  SELECT * INTO o FROM public.opportunities WHERE id=oid AND workspace_id=wid FOR UPDATE;
  IF NOT FOUND OR o.status NOT IN ('Approved','Prepared') THEN RAISE EXCEPTION 'Current approval required'; END IF;
  blockers=public.approval_blockers(oid);
  IF array_length(blockers,1)>0 THEN RAISE EXCEPTION 'Final package blocked: %', array_to_string(blockers,'; '); END IF;
  SELECT * INTO a FROM public.workspace_items WHERE opportunity_id=oid AND workspace_id=wid AND kind='approval' AND payload->>'valid'='true' ORDER BY created_at DESC LIMIT 1;
  IF NOT FOUND THEN RAISE EXCEPTION 'No current approved snapshot'; END IF;
  UPDATE public.opportunities SET status='Prepared',version=version+1,updated_at=now() WHERE id=oid AND status='Approved';
  INSERT INTO public.audit_events(workspace_id,opportunity_id,session_id,acting_role,action,entity_id,reason) VALUES(wid,oid,auth.uid(),'Manager','final_package_export',a.id,'Current gates checked; export is not submission');
  RETURN a.payload;
END $$;
