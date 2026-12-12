begin;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
do $$
declare c uuid:=gen_random_uuid(); e uuid:=gen_random_uuid(); t public.contact_center_tickets; doc text:='qa-blue-house'; actor uuid:=auth.uid(); req uuid:=gen_random_uuid(); outbound uuid:=gen_random_uuid(); data jsonb;
begin
 insert into public.contact_submissions(id,name,email,category,message) values(c,'Mina Zürich','mina@example.invalid','general','Blue House details 50%_off');
 select * into t from public.contact_center_tickets where source_id=c;
 perform public.contact_center_update(t.id,t.version,'{"status":"resolved"}');
 assert (public.contact_center_list('zurich mina','all')->>'total')::int=1,'Words should match in any order, without accents';
 assert (public.contact_center_list('zurich mina','active')->>'total')::int=0,'Explicit active scope should still apply';
 assert (public.contact_center_list('#'||t.number,'all')->>'total')::int=1,'Hash ticket lookup must be exact';
 assert (public.contact_center_list('#000'||t.number,'all')->>'total')::int=1,'Ticket lookup accepts leading zeros';
 assert (public.contact_center_list('%','all')->>'total')::int=1,'Percent is a literal character, never a wildcard';
 assert (public.contact_center_list('not-a-real-query','all')->>'total')::int=0,'Nonmatching search returns no rows';
 perform public.contact_center_note(t.id,'Private quartz neon handover');
 data:=public.contact_center_list('neon quartz','all');
 assert (data->>'total')::int=1 and (data->'tickets'->0->>'matched_history')::boolean,'Search private notes and mark history matches';
 assert not (data->'tickets'->0 ? 'history_search'),'Search implementation fields must not leak';
 insert into public.email_ingestions(id,from_address,to_address,subject,body_text,ai_extraction) values(e,'other@example.invalid','support@queer.guide','Blue House','Different message','{"source":"public_admin_email"}');
 data:=public.contact_center_list('blue house','all');
 assert data->'tickets'->0->>'source_id'=e::text,'Subject relevance ranks above body-only matches';
 insert into public.search_documents(doc_id,entity_type,entity_id,title,slug,description,liveness_status,safety_gated,quality_score,search_tsv)
 values(doc,'venue',gen_random_uuid(),'Blue House','blue-house','Public record facts','live',false,90,to_tsvector('simple','Blue House')),
 ('qa-private','user',gen_random_uuid(),'Blue House','private-profile','Private profile','live',false,100,to_tsvector('simple','Blue House')),
 ('qa-gated','venue',gen_random_uuid(),'Blue House','gated-record','Gated content','live',true,100,to_tsvector('simple','Blue House'));
 assert jsonb_array_length(public.contact_center_content('Blue House',t.id))=1,'Content suggestions exclude users and gated records';
 perform public.contact_center_link(t.id,doc);
 assert jsonb_array_length(public.contact_center_context_get(t.id)->'content')=1,'Linked public record reaches context';
 begin perform public.contact_center_link(t.id,'qa-gated'); raise exception 'Gated record was linked'; exception when raise_exception then assert sqlerrm='Public content not available'; end;
 perform public.contact_center_draft_save(t.id,req,'Saved draft');
 assert public.contact_center_draft_get(t.id)->>'body'='Saved draft','Draft persists across composer lifetimes';
 perform public.contact_center_draft_save(t.id,req,'Saved draft',true);
 begin perform public.contact_center_draft_save(t.id,req,'Changed text'); raise exception 'Locked draft was edited'; exception when raise_exception then assert sqlerrm='Draft changed or reply already attempted. Reload before editing.'; end;
 begin perform public.contact_center_draft_reset(t.id,req,gen_random_uuid()); raise exception 'Unknown attempt was reset'; exception when raise_exception then assert sqlerrm='Saved reply may still be delivered. Check delivery history before creating another reply.'; end;
 insert into public.email_outbox(id,status) values(outbound,'queued');
 insert into public.staff_message_replies(id,source_type,source_id,sender_id,outbox_id,body) values(req,'contact',c,actor,outbound,'Reply history sapphire');
 assert (public.contact_center_list('sapphire','all')->>'total')::int=1,'Saved replies are searchable';
 begin perform public.contact_center_draft_reset(t.id,req,gen_random_uuid()); raise exception 'Pending reply was reset'; exception when raise_exception then assert sqlerrm='Saved reply may still be delivered. Check delivery history before creating another reply.'; end;
 update public.email_outbox set status='failed' where id=outbound;
 perform public.contact_center_draft_reset(t.id,req,gen_random_uuid());
 assert not (public.contact_center_draft_get(t.id)->>'locked')::boolean,'Confirmed terminal failure permits editing';

 insert into auth.users(id,email) values('00000000-0000-0000-0000-000000000002','mina@example.invalid');
 insert into public.profiles(user_id,display_name,username) values('00000000-0000-0000-0000-000000000002','Mina','mina');
 insert into public.user_roles(user_id,role) values('00000000-0000-0000-0000-000000000002','admin');
 perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',true);
 assert public.contact_center_draft_get(t.id) is null,'Other admins cannot read personal drafts';
 perform set_config('request.jwt.claim.sub',actor::text,true);

 assert public.contact_center_context_get(t.id)->'account'->>'provenance'='email_match_unverified','Email match never proves sender identity';
 update public.contact_submissions set user_id='00000000-0000-0000-0000-000000000002' where id=c;
 assert public.contact_center_context_get(t.id)->'account'->>'provenance'='authenticated_submitter','Keep authenticated submitter provenance';
 delete from public.contact_submissions where id=c;
 assert not exists(select 1 from public.contact_center_drafts where ticket_id=t.id),'Source erasure removes saved draft';
 assert not exists(select 1 from public.contact_center_content_links where ticket_id=t.id),'Source erasure removes record associations';
end $$;
set local role service_role;
do $$ begin
 assert public.contact_center_context((select id from public.contact_center_tickets limit 1),'00000000-0000-0000-0000-000000000001')->'ticket' is not null,'Service endpoint can read guarded identity context without auth.users table grants';
end $$;
reset role;
select set_config('request.jwt.claim.sub','',true);
do $$ begin
 begin perform public.contact_center_content('Blue House'); raise exception 'Non-admin content search'; exception when insufficient_privilege then null; end;
 begin perform public.contact_center_context_get(gen_random_uuid()); raise exception 'Non-admin context'; exception when insufficient_privilege then null; end;
 begin perform public.contact_center_draft_get(gen_random_uuid()); raise exception 'Non-admin draft'; exception when insufficient_privilege then null; end;
 assert not has_function_privilege('authenticated','public.contact_center_context(uuid,uuid)','execute'),'Client cannot choose an actor for context reads';
 assert not has_table_privilege('authenticated','public.contact_center_drafts','update'),'No direct draft mutation';
end $$;
rollback;
