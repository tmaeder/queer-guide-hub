# General-review resolver profile mapping

Approved by the user: “Approve the narrow profile-mapping fix.”

The actual admin dismissal failed because review_queue.resolved_by references public.profiles(id), while api_private.admin_review_action wrote auth.uid(). The acting authentication user has exactly one profile under profiles.user_id, whose primary key differs from that authentication ID.

In the general-review branch only, resolve the existing profile by profiles.user_id = auth.uid() using SELECT INTO STRICT. Missing or ambiguous matches must fail before any finding is changed. Store profiles.id as resolved_by. Continue using auth.uid() for the audit actor, whose contract is unchanged.

Preserve the production function’s signature, security-definer setting, search path, owner, grants, staff-role checks, source-specific permissions, pending-membership checks, serialization, confirmation gates and all other action branches. Preserve the existing foreign key. Do not create profiles, change roles or rewrite historical attribution. The three protected milestone category proposals remain pending.

Rejected alternative: changing the foreign key to authentication users would change established column semantics and require a broader consumer/history audit.

Validation: test the exact resolver block with an isolated PostgreSQL engine and synthetic rows whose profile ID differs from authentication ID; verify successful FK attribution, missing-match failure and ambiguous-match failure. Assert the function differs only in the new variable and general-review mapping. Check the deployed function definition and permissions before and after a guarded migration. Do not forge production JWTs, profiles or roles for tests.

The fix addresses attribution only; evidence requirements and review decisions are unchanged. Queue work continues separately, with before/after repair audit records.
