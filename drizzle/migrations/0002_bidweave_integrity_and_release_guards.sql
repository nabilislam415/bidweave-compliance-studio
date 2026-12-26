CREATE FUNCTION public.validate_workspace_item() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$ DECLARE source_text text; BEGIN
IF NEW.kind='requirement' THEN
SELECT payload->>'text' INTO source_text FROM public.workspace_items WHERE id=(NEW.payload->>'sourceId')::uuid AND workspace_id=NEW.workspace_id AND opportunity_id=NEW.opportunity_id AND kind='source';
IF source_text IS NULL OR length(coalesce(NEW.payload->>'quote',''))=0 OR position(NEW.payload->>'quote' in source_text)=0 THEN RAISE EXCEPTION 'Requirement quote must match its own source'; END IF;
IF NEW.payload->>'level' NOT IN ('Mandatory','Conditional','Optional') OR NEW.payload->>'status' NOT IN ('Unreviewed','Missing','In Progress','Needs Evidence','Ready for Review','Satisfied','Not Satisfied','Not Applicable','Stale') THEN RAISE EXCEPTION 'Invalid requirement state'; END IF;
IF TG_OP='UPDATE' AND ((NEW.payload->>'obligation') IS DISTINCT FROM (OLD.payload->>'obligation') OR (NEW.payload->>'quote') IS DISTINCT FROM (OLD.payload->>'quote')) THEN
NEW.payload=NEW.payload||'{"confirmed":false,"status":"Stale"}';
UPDATE public.opportunities SET details=details||'{"baselineConfirmed":false}' WHERE id=NEW.opportunity_id;
END IF;
END IF;
IF NEW.kind='section' AND NEW.payload->>'reviewed'='true' AND (NEW.payload->>'claimsConfirmed' IS DISTINCT FROM 'true' OR position('[Information Required]' in coalesce(NEW.payload->>'text',''))>0) THEN RAISE EXCEPTION 'Unresolved or unsupported material claims block section review'; END IF;
IF TG_OP='UPDATE' AND NEW.kind='section' AND (NEW.payload->>'text') IS DISTINCT FROM (OLD.payload->>'text') THEN
NEW.payload=NEW.payload||'{"reviewed":false}';
UPDATE public.workspace_items SET payload=payload||'{"status":"Stale"}' WHERE opportunity_id=NEW.opportunity_id AND kind='requirement' AND payload->>'status'='Satisfied';
END IF;
RETURN NEW; END $$;
CREATE TRIGGER validate_workspace_item BEFORE INSERT OR UPDATE ON public.workspace_items FOR EACH ROW EXECUTE FUNCTION public.validate_workspace_item();
CREATE FUNCTION public.validate_opportunity_settings() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$ BEGIN
IF nullif(NEW.details->>'deadline','') IS NOT NULL AND (NEW.details->>'deadline') !~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?(Z|[+-]\d{2}:\d{2})$' THEN RAISE EXCEPTION 'Deadline must include a documented timezone'; END IF;
IF nullif(NEW.details->>'deadline','') IS NOT NULL THEN PERFORM (NEW.details->>'deadline')::timestamptz; END IF;
IF NEW.status='Approved' THEN
IF EXISTS(SELECT 1 FROM public.workspace_items r WHERE r.opportunity_id=NEW.id AND r.kind='requirement' AND r.payload->>'proofRequired'='true' AND NOT EXISTS(SELECT 1 FROM public.workspace_items e WHERE e.id=nullif(r.payload->>'evidenceId','')::uuid AND e.opportunity_id=NEW.id AND e.kind='evidence' AND e.payload->>'approved'='true' AND e.payload->>'validity'='Valid')) THEN RAISE EXCEPTION 'Required valid evidence must still be approved'; END IF;
END IF;
RETURN NEW; END $$;
CREATE TRIGGER validate_opportunity_settings BEFORE INSERT OR UPDATE ON public.opportunities FOR EACH ROW EXECUTE FUNCTION public.validate_opportunity_settings();
CREATE FUNCTION public.issue_approved_package(wid uuid,oid uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$ DECLARE w public.workspaces; o public.opportunities; a public.workspace_items; BEGIN
SELECT * INTO w FROM public.workspaces WHERE id=wid AND owner_id=auth.uid() FOR UPDATE;
IF NOT FOUND OR w.expires_at<=now() THEN RAISE EXCEPTION 'Workspace denied or expired'; END IF;
SELECT * INTO o FROM public.opportunities WHERE id=oid AND workspace_id=wid FOR UPDATE;
IF NOT FOUND OR o.status<>'Approved' THEN RAISE EXCEPTION 'Current approval required'; END IF;
IF nullif(o.details->>'deadline','') IS NULL OR (o.details->>'deadline')::timestamptz<=now() THEN RAISE EXCEPTION 'Submission cutoff elapsed'; END IF;
IF EXISTS(SELECT 1 FROM public.workspace_items WHERE opportunity_id=oid AND kind='requirement' AND payload->>'level'='Mandatory' AND payload->>'status' IS DISTINCT FROM 'Satisfied') THEN RAISE EXCEPTION 'Mandatory compliance changed'; END IF;
IF EXISTS(SELECT 1 FROM public.workspace_items r WHERE r.opportunity_id=oid AND r.kind='requirement' AND r.payload->>'proofRequired'='true' AND NOT EXISTS(SELECT 1 FROM public.workspace_items e WHERE e.id=nullif(r.payload->>'evidenceId','')::uuid AND e.opportunity_id=oid AND e.kind='evidence' AND e.payload->>'approved'='true' AND e.payload->>'validity'='Valid')) THEN RAISE EXCEPTION 'Required evidence changed'; END IF;
SELECT * INTO a FROM public.workspace_items WHERE opportunity_id=oid AND workspace_id=wid AND kind='approval' AND payload->>'valid'='true' ORDER BY created_at DESC LIMIT 1;
IF NOT FOUND THEN RAISE EXCEPTION 'No current approved snapshot'; END IF;
INSERT INTO public.audit_events(workspace_id,opportunity_id,session_id,acting_role,action,entity_id,reason) VALUES(wid,oid,auth.uid(),'Manager','final_package_export',a.id,'Current gates checked; export is not submission');
RETURN a.payload; END $$;
REVOKE ALL ON FUNCTION public.issue_approved_package(uuid,uuid) FROM public,anon; GRANT EXECUTE ON FUNCTION public.issue_approved_package(uuid,uuid) TO authenticated;