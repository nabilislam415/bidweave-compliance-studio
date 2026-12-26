CREATE TABLE public.workspaces (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), owner_id uuid NOT NULL UNIQUE, name text NOT NULL DEFAULT 'My workspace', created_at timestamptz NOT NULL DEFAULT now(), expires_at timestamptz NOT NULL DEFAULT now()+interval '24 hours', ai_calls integer NOT NULL DEFAULT 0);
CREATE TABLE public.opportunities (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE, title text NOT NULL, kind text NOT NULL DEFAULT 'RFP' CHECK(kind IN ('Grant','RFP','Tender')), status text NOT NULL DEFAULT 'Draft', version integer NOT NULL DEFAULT 1, details jsonb NOT NULL DEFAULT '{}', created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), UNIQUE(id,workspace_id));
CREATE TABLE public.workspace_items (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE, opportunity_id uuid, kind text NOT NULL CHECK(kind IN ('source','requirement','section','evidence','task','comment','approval','submission','ai_run','knowledge')), version integer NOT NULL DEFAULT 1, payload jsonb NOT NULL DEFAULT '{}', created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), FOREIGN KEY(opportunity_id,workspace_id) REFERENCES public.opportunities(id,workspace_id) ON DELETE CASCADE);
CREATE TABLE public.audit_events (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE, opportunity_id uuid, session_id uuid NOT NULL, acting_role text NOT NULL, action text NOT NULL, entity_id uuid, reason text NOT NULL DEFAULT '', created_at timestamptz NOT NULL DEFAULT now(), FOREIGN KEY(opportunity_id,workspace_id) REFERENCES public.opportunities(id,workspace_id) ON DELETE CASCADE);
CREATE TABLE public.operation_results (workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE, operation_key uuid NOT NULL, result jsonb NOT NULL, PRIMARY KEY(workspace_id,operation_key));
CREATE TABLE public.ai_daily_usage (day date PRIMARY KEY, calls integer NOT NULL DEFAULT 0);
CREATE INDEX opportunities_workspace_updated ON public.opportunities(workspace_id,updated_at DESC,id);
CREATE INDEX workspace_items_scope ON public.workspace_items(workspace_id,opportunity_id,kind,created_at,id);
CREATE INDEX workspace_items_opportunity ON public.workspace_items(opportunity_id);
CREATE INDEX audit_events_workspace_created ON public.audit_events(workspace_id,created_at DESC,id);
CREATE INDEX audit_events_opportunity ON public.audit_events(opportunity_id);
GRANT SELECT ON public.workspaces,public.opportunities,public.workspace_items,public.audit_events TO authenticated;
GRANT ALL ON public.workspaces,public.opportunities,public.workspace_items,public.audit_events,public.operation_results,public.ai_daily_usage TO service_role;
ALTER TABLE public.workspaces ENABLE ROW LEVEL SECURITY; ALTER TABLE public.opportunities ENABLE ROW LEVEL SECURITY; ALTER TABLE public.workspace_items ENABLE ROW LEVEL SECURITY; ALTER TABLE public.audit_events ENABLE ROW LEVEL SECURITY; ALTER TABLE public.operation_results ENABLE ROW LEVEL SECURITY; ALTER TABLE public.ai_daily_usage ENABLE ROW LEVEL SECURITY;
CREATE POLICY owner_read ON public.workspaces FOR SELECT TO authenticated USING(owner_id=(select auth.uid()) AND expires_at>now());
CREATE POLICY owner_read ON public.opportunities FOR SELECT TO authenticated USING(workspace_id IN (SELECT id FROM public.workspaces WHERE owner_id=(select auth.uid()) AND expires_at>now()));
CREATE POLICY owner_read ON public.workspace_items FOR SELECT TO authenticated USING(workspace_id IN (SELECT id FROM public.workspaces WHERE owner_id=(select auth.uid()) AND expires_at>now()));
CREATE POLICY owner_read ON public.audit_events FOR SELECT TO authenticated USING(workspace_id IN (SELECT id FROM public.workspaces WHERE owner_id=(select auth.uid()) AND expires_at>now()));
CREATE FUNCTION public.start_workspace() RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$ DECLARE w public.workspaces; BEGIN IF auth.uid() IS NULL THEN RAISE EXCEPTION 'A visitor session is required'; END IF; INSERT INTO public.workspaces(owner_id) VALUES(auth.uid()) ON CONFLICT(owner_id) DO NOTHING; SELECT * INTO w FROM public.workspaces WHERE owner_id=auth.uid(); IF w.expires_at<=now() THEN RAISE EXCEPTION 'This workspace has expired. Your data is no longer accessible.'; END IF; RETURN to_jsonb(w); END $$;
REVOKE ALL ON FUNCTION public.start_workspace() FROM public,anon; GRANT EXECUTE ON FUNCTION public.start_workspace() TO authenticated;
CREATE FUNCTION public.workspace_command(wid uuid, oid uuid, command text, body jsonb, actor text, expected_version integer, operation_key uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE w public.workspaces; o public.opportunities; i public.workspace_items; e public.workspace_items; rid uuid; result jsonb; p jsonb; blocker text; usage integer; current_items jsonb;
BEGIN
SELECT * INTO w FROM public.workspaces WHERE id=wid AND owner_id=auth.uid() FOR UPDATE;
IF NOT FOUND OR w.expires_at<=now() THEN RAISE EXCEPTION 'Workspace access denied or expired'; END IF;
IF actor NOT IN ('Manager','Contributor','Reviewer','Approver','Workspace Admin') THEN RAISE EXCEPTION 'Invalid exploration role'; END IF;
SELECT r.result INTO result FROM public.operation_results r WHERE r.workspace_id=wid AND r.operation_key=workspace_command.operation_key;
IF FOUND THEN RETURN result; END IF;
IF oid IS NOT NULL THEN SELECT * INTO o FROM public.opportunities WHERE id=oid AND workspace_id=wid FOR UPDATE; IF NOT FOUND THEN RAISE EXCEPTION 'Opportunity access denied'; END IF; IF o.version<>expected_version THEN RAISE EXCEPTION 'Stale edit. Reload the saved version; your unsaved text is preserved.'; END IF; END IF;
IF command='delete_workspace' THEN DELETE FROM public.workspaces WHERE id=wid; RETURN '{"deleted":true}'; END IF;
IF command='rename_workspace' THEN IF actor<>'Workspace Admin' THEN RAISE EXCEPTION 'Switch to Workspace Admin'; END IF; UPDATE public.workspaces SET name=left(body->>'name',100) WHERE id=wid;
ELSIF command='reserve_ai' THEN
IF w.ai_calls>=15 THEN RAISE EXCEPTION 'Workspace AI allowance exhausted (15 calls)'; END IF;
INSERT INTO public.ai_daily_usage(day,calls) VALUES(current_date,0) ON CONFLICT DO NOTHING;
UPDATE public.ai_daily_usage SET calls=calls+1 WHERE day=current_date AND calls<150 RETURNING calls INTO usage;
IF NOT FOUND THEN RAISE EXCEPTION 'Project daily AI allowance exhausted'; END IF;
UPDATE public.workspaces SET ai_calls=ai_calls+1 WHERE id=wid;
ELSIF command='create_opportunity' THEN
IF actor<>'Manager' THEN RAISE EXCEPTION 'Switch to Manager'; END IF;
IF length(trim(body->>'title'))<3 THEN RAISE EXCEPTION 'Enter a title of at least three characters'; END IF;
INSERT INTO public.opportunities(workspace_id,title,kind,details) VALUES(wid,left(body->>'title',250),coalesce(body->>'type','RFP'),jsonb_build_object('issuer',coalesce(body->>'issuer',''))) RETURNING id INTO rid;
ELSIF command='add_source' THEN
IF actor<>'Manager' OR oid IS NULL THEN RAISE EXCEPTION 'Manager and opportunity required'; END IF;
IF length(body->>'text')<20 OR length(body->>'text')>200000 THEN RAISE EXCEPTION 'Source must contain 20–200000 characters'; END IF;
INSERT INTO public.workspace_items(workspace_id,opportunity_id,kind,payload) VALUES(wid,oid,'source',body||jsonb_build_object('processed',0,'complete',false)) RETURNING id INTO rid;
UPDATE public.opportunities SET details=details||'{"baselineConfirmed":false,"sourceComplete":false}',status='Analyzing' WHERE id=oid;
ELSIF command='save_findings' THEN
IF actor<>'Manager' THEN RAISE EXCEPTION 'Manager required'; END IF;
SELECT * INTO i FROM public.workspace_items WHERE id=(body->>'sourceId')::uuid AND workspace_id=wid AND opportunity_id=oid AND kind='source' FOR UPDATE;
IF NOT FOUND THEN RAISE EXCEPTION 'Source access denied'; END IF;
FOR p IN SELECT value FROM jsonb_array_elements(body->'requirements') LOOP
IF length(p->>'quote')<1 OR position(p->>'quote' in i.payload->>'text')=0 THEN RAISE EXCEPTION 'A supporting quote does not match the source'; END IF;
INSERT INTO public.workspace_items(workspace_id,opportunity_id,kind,payload) VALUES(wid,oid,'requirement',p||jsonb_build_object('sourceId',i.id,'status','Unreviewed','confirmed',false,'response','','evidenceId','','applicability','Unknown'));
END LOOP;
UPDATE public.workspace_items SET payload=payload||jsonb_build_object('processed',body->'processed','complete',body->'complete'),updated_at=now() WHERE id=i.id;
UPDATE public.opportunities SET status='Requirements Review' WHERE id=oid;
ELSIF command='edit_requirement' THEN
SELECT * INTO i FROM public.workspace_items WHERE id=(body->>'id')::uuid AND opportunity_id=oid AND workspace_id=wid AND kind='requirement' FOR UPDATE;
IF NOT FOUND THEN RAISE EXCEPTION 'Requirement not found'; END IF;
p=i.payload||(body-'id');
IF p->>'status'='Satisfied' THEN
IF actor<>'Reviewer' OR coalesce(p->>'confirmed','false')<>'true' OR length(trim(coalesce(p->>'response','')))<20 OR p->>'applicability'<>'Applicable' THEN RAISE EXCEPTION 'Reviewer, confirmed applicability and a substantive response are required'; END IF;
IF p->>'proofRequired'='true' THEN SELECT * INTO e FROM public.workspace_items WHERE id=nullif(p->>'evidenceId','')::uuid AND workspace_id=wid AND opportunity_id=oid AND kind='evidence'; IF NOT FOUND OR e.payload->>'approved'<>'true' OR (e.payload->>'validity')<>'Valid' THEN RAISE EXCEPTION 'Approved valid evidence is required'; END IF; END IF;
ELSIF p->>'status'='Not Applicable' THEN IF actor<>'Reviewer' OR p->>'level'='Mandatory' OR length(trim(coalesce(p->>'rationale','')))<10 THEN RAISE EXCEPTION 'Unconditional mandatory clauses cannot be excluded. Reviewer rationale required.'; END IF;
ELSIF actor NOT IN ('Manager','Contributor','Reviewer') THEN RAISE EXCEPTION 'This role cannot edit requirements'; END IF;
IF actor='Contributor' AND (p->>'confirmed') IS DISTINCT FROM (i.payload->>'confirmed') THEN RAISE EXCEPTION 'Manager confirmation required'; END IF;
IF actor<>'Reviewer' AND i.payload->>'status'='Satisfied' THEN p=p||'{"status":"Stale"}'; END IF;
UPDATE public.workspace_items SET payload=p,version=version+1,updated_at=now() WHERE id=i.id; rid=i.id;
ELSIF command IN ('add_evidence','add_knowledge','add_task','add_comment','save_section') THEN
IF actor='Approver' THEN RAISE EXCEPTION 'Approver cannot edit proposal material'; END IF;
IF command='save_section' THEN
SELECT * INTO i FROM public.workspace_items WHERE id=nullif(body->>'id','')::uuid AND workspace_id=wid AND opportunity_id=oid AND kind='section' FOR UPDATE;
p=(body-'id')||'{"reviewed":false}';
IF FOUND THEN INSERT INTO public.workspace_items(workspace_id,opportunity_id,kind,payload) VALUES(wid,oid,'ai_run',jsonb_build_object('task','Section history','sectionId',i.id,'previousVersion',i.version,'previous',i.payload)); UPDATE public.workspace_items SET payload=p,version=version+1,updated_at=now() WHERE id=i.id; rid=i.id;
ELSE INSERT INTO public.workspace_items(workspace_id,opportunity_id,kind,payload) VALUES(wid,oid,'section',p) RETURNING id INTO rid; END IF;
ELSE
INSERT INTO public.workspace_items(workspace_id,opportunity_id,kind,payload) VALUES(wid,oid,CASE command WHEN 'add_evidence' THEN 'evidence' WHEN 'add_knowledge' THEN 'knowledge' WHEN 'add_task' THEN 'task' ELSE 'comment' END,(body-'approved')||CASE WHEN command IN ('add_evidence','add_knowledge') THEN '{"approved":false}'::jsonb ELSE '{}'::jsonb END) RETURNING id INTO rid;
END IF;
ELSIF command='review_item' THEN
IF actor<>'Reviewer' THEN RAISE EXCEPTION 'Switch to Reviewer'; END IF;
SELECT * INTO i FROM public.workspace_items WHERE id=(body->>'id')::uuid AND workspace_id=wid AND (opportunity_id=oid OR (opportunity_id IS NULL AND oid IS NULL)) AND kind IN ('evidence','knowledge','section','task','comment') FOR UPDATE;
IF NOT FOUND THEN RAISE EXCEPTION 'Item not found'; END IF;
IF length(trim(coalesce(body->>'reason','')))<5 THEN RAISE EXCEPTION 'A review reason is required'; END IF;
IF i.kind='section' AND (length(trim(coalesce(i.payload->>'text','')))<20 OR coalesce(i.payload->>'claimsConfirmed','false')<>'true') THEN RAISE EXCEPTION 'Substantive text and confirmed supported claims required'; END IF;
IF i.kind='evidence' AND (i.payload->>'validity'<>'Valid' OR length(coalesce(i.payload->>'source',''))<3) THEN RAISE EXCEPTION 'A source and confirmed validity are required'; END IF;
UPDATE public.workspace_items SET payload=payload||jsonb_build_object('approved',true,'reviewed',true,'reviewReason',body->>'reason','reviewerSession',auth.uid(),'reviewedAt',now(),'resolved',true),version=version+1,updated_at=now() WHERE id=i.id; rid=i.id;
ELSIF command='settings' THEN
IF actor<>'Manager' THEN RAISE EXCEPTION 'Switch to Manager'; END IF;
IF body->>'baselineConfirmed'='true' AND (EXISTS(SELECT 1 FROM public.workspace_items WHERE opportunity_id=oid AND kind='requirement' AND payload->>'confirmed'<>'true') OR NOT EXISTS(SELECT 1 FROM public.workspace_items WHERE opportunity_id=oid AND kind='requirement')) THEN RAISE EXCEPTION 'Confirm every requirement before activating the baseline'; END IF;
UPDATE public.opportunities SET details=details||body,status='In Preparation' WHERE id=oid;
ELSIF command='approve' THEN
IF actor<>'Approver' THEN RAISE EXCEPTION 'Switch to Approver'; END IF;
IF o.details->>'baselineConfirmed' IS DISTINCT FROM 'true' OR o.details->>'sourceComplete' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'Confirmed baseline and complete source intake required'; END IF;
IF o.details->>'eligibility' IS DISTINCT FROM 'Meets' OR o.details->>'preparationConfirmed' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'Eligibility, budget, attachments and formatting checks must pass'; END IF;
IF length(coalesce(o.details->>'channel',''))<3 OR nullif(o.details->>'deadline','') IS NULL THEN RAISE EXCEPTION 'Confirm the submission channel and zoned deadline'; END IF;
IF (o.details->>'deadline')::timestamptz<=now() THEN RAISE EXCEPTION 'Submission cutoff has elapsed'; END IF;
IF EXISTS(SELECT 1 FROM public.workspace_items WHERE opportunity_id=oid AND kind='source' AND payload->>'complete' IS DISTINCT FROM 'true') THEN RAISE EXCEPTION 'Source analysis is incomplete'; END IF;
IF EXISTS(SELECT 1 FROM public.workspace_items WHERE opportunity_id=oid AND kind='requirement' AND ((payload->>'level'='Mandatory' AND payload->>'status' IS DISTINCT FROM 'Satisfied') OR payload->>'applicability' IS DISTINCT FROM 'Applicable' OR payload->>'confirmed' IS DISTINCT FROM 'true')) THEN RAISE EXCEPTION 'Unresolved requirements block approval'; END IF;
IF NOT EXISTS(SELECT 1 FROM public.workspace_items WHERE opportunity_id=oid AND kind='section') OR EXISTS(SELECT 1 FROM public.workspace_items WHERE opportunity_id=oid AND kind='section' AND payload->>'reviewed' IS DISTINCT FROM 'true') THEN RAISE EXCEPTION 'Current reviewed sections are required'; END IF;
IF EXISTS(SELECT 1 FROM public.workspace_items WHERE opportunity_id=oid AND kind='comment' AND payload->>'blocking'='true' AND payload->>'resolved' IS DISTINCT FROM 'true') THEN RAISE EXCEPTION 'Blocking comments remain'; END IF;
IF length(trim(coalesce(body->>'reason','')))<10 THEN RAISE EXCEPTION 'Approval rationale required'; END IF;
SELECT coalesce(jsonb_agg(to_jsonb(t)),'[]') INTO current_items FROM public.workspace_items t WHERE opportunity_id=oid AND kind IN ('source','requirement','section','evidence');
INSERT INTO public.workspace_items(workspace_id,opportunity_id,kind,payload) VALUES(wid,oid,'approval',jsonb_build_object('opportunity',to_jsonb(o),'items',current_items,'reason',body->>'reason','session',auth.uid(),'approvedAt',now(),'valid',true)) RETURNING id INTO rid;
UPDATE public.opportunities SET status='Approved' WHERE id=oid;
ELSIF command='record_submission' THEN
IF actor<>'Manager' OR o.status<>'Approved' THEN RAISE EXCEPTION 'Current approval and Manager required'; END IF;
IF length(coalesce(body->>'reference',''))<3 OR body->>'confirmed' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'Actual submission reference and explicit confirmation required'; END IF;
IF (o.details->>'deadline')::timestamptz<=now() THEN RAISE EXCEPTION 'Current cutoff elapsed; no fresh package can be released'; END IF;
INSERT INTO public.workspace_items(workspace_id,opportunity_id,kind,payload) VALUES(wid,oid,'submission',body||jsonb_build_object('recordedAt',now(),'receipt','Manual report')) RETURNING id INTO rid;
UPDATE public.opportunities SET status='Submitted' WHERE id=oid;
ELSE RAISE EXCEPTION 'Unsupported operation'; END IF;
IF oid IS NOT NULL AND command NOT IN ('reserve_ai','approve','record_submission') THEN
IF o.status='Approved' THEN UPDATE public.workspace_items SET payload=payload||'{"valid":false}' WHERE opportunity_id=oid AND kind='approval' AND payload->>'valid'='true'; UPDATE public.opportunities SET status='In Preparation' WHERE id=oid; END IF;
UPDATE public.opportunities SET version=version+1,updated_at=now() WHERE id=oid;
END IF;
IF oid IS NOT NULL AND command IN ('approve','record_submission') THEN UPDATE public.opportunities SET version=version+1,updated_at=now() WHERE id=oid; END IF;
INSERT INTO public.audit_events(workspace_id,opportunity_id,session_id,acting_role,action,entity_id,reason) VALUES(wid,oid,auth.uid(),actor,command,rid,left(coalesce(body->>'reason',''),300));
result=jsonb_build_object('id',rid,'saved',true);
INSERT INTO public.operation_results(workspace_id,operation_key,result) VALUES(wid,workspace_command.operation_key,result);
RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.workspace_command(uuid,uuid,text,jsonb,text,integer,uuid) FROM public,anon; GRANT EXECUTE ON FUNCTION public.workspace_command(uuid,uuid,text,jsonb,text,integer,uuid) TO authenticated;