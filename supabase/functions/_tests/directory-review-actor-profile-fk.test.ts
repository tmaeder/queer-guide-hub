import { assert, assertEquals, assertStringIncludes } from 'https://deno.land/std@0.224.0/assert/mod.ts'

const url = new URL('../../migrations/99991798839992_directory_review_actor_profile_fk.sql', import.meta.url)

Deno.test('directory review resolver uses the authenticated actor profile FK', async () => {
 const sql = await Deno.readTextFile(url)
 const old = sql.match(/\$old\$([\s\S]*?)\$old\$/)?.[1]
 const replacement = sql.match(/\$new\$([\s\S]*?)\$new\$/)?.[1]
 assert(old && replacement)
 assertStringIncludes(old, "resolved_by=auth.uid()")
 assertStringIncludes(replacement, "select p.id into strict v_reviewer_profile_id from public.profiles p where p.user_id=auth.uid()")
 assertStringIncludes(replacement, "resolved_by=v_reviewer_profile_id")
 assert(!replacement.includes("resolved_by=auth.uid()"))
 assertStringIncludes(replacement, "where review_type='directory_evidence' and entity_type=action and entity_id=target and status='pending'")
 assertEquals(old.includes("action in ('venue','organization')"), true)
 assertEquals(replacement.includes("action in ('venue','organization')"), true)
 assert(!replacement.includes("action='trust'") && !replacement.includes("action='spot'"))
 assertStringIncludes(sql, "pg_get_functiondef('api_private.directory_admin(text,uuid,jsonb)'::regprocedure)")
 assertStringIncludes(sql, "Unexpected directory_admin venue/organization branch; refusing to patch")
 assertStringIncludes(sql, "execute replace(src,anchor,replacement)")
 // Both extracted strings are function-body fragments, not executed data
 // mutations. Outside the literals, deployment must contain no row writes.
 const wrapper = sql.replace(/\$old\$[\s\S]*?\$old\$/,'').replace(/\$new\$[\s\S]*?\$new\$/,'')
 assert(!/\b(?:UPDATE|INSERT\s+INTO|DELETE\s+FROM|TRUNCATE)\s+(?:public|api_private)\./i.test(wrapper))
})
