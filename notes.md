Do a full frontend-backend integration audit. DO NOT fix anything yet —
just produce a report.

Scan the codebase and check:

1. Every API endpoint the frontend calls (fetch/axios/API client)
   — does a matching backend route exist? Same path, same method?

2. Every backend route — is it actually called from the frontend,
   or is it dead code?

3. Request/response shape mismatches:
   - Fields the frontend sends that the backend doesn't read
   - Fields the backend expects that the frontend doesn't send
   - Fields the backend returns that the frontend doesn't use
   - Type mismatches (string vs number, nullable vs required)

4. Auth/headers: does the frontend send the tokens/headers the
   backend middleware expects?

5. Error handling: does the frontend handle the error shapes
   the backend actually returns?

6. Env vars and base URLs — any hardcoded localhost, wrong ports,
   missing .env entries?

Output a single markdown file: INTEGRATION_AUDIT.md
Group findings by severity: BROKEN / MISMATCH / DEAD CODE / WARNING.
For each item include: file+line on frontend, file+line on backend,
and what's wrong in one sentence.

In addition to the frontend-backend audit, do a PERMISSIONS &
MULTI-TENANT audit. This is security-critical — be thorough.

Check every backend endpoint for:

1. BRANCH ISOLATION
   - Does the endpoint filter by branch_id (or whatever the tenant
     field is called)?
   - Can a user from Branch A request/modify data from Branch B by
     changing an ID in the URL or body?
   - Are database queries scoped to the user's branch, or do they
     use raw IDs from the request?

2. PERMISSION CHECKS
   - Does every endpoint verify the user has the right permission/role
     BEFORE doing the action?
   - Are permission checks in middleware, or scattered in handlers
     (and therefore easy to forget)?
   - List any endpoint with NO permission check at all.

3. AUTHORIZATION VS AUTHENTICATION
   - Endpoints that check "is logged in" but not "is allowed to do this"
   - Endpoints relying on the frontend to hide a button instead of
     the backend blocking the request

4. IDOR (Insecure Direct Object Reference)
   - Endpoints that accept an ID (user_id, order_id, branch_id) from
     the request without verifying the caller owns/can-access that ID
   - This is the #1 multi-tenant bug — flag every instance

5. FRONTEND-BACKEND PERMISSION SYNC
   - Does the frontend hide UI the backend would reject? (UX issue)
   - Does the frontend SHOW UI the backend would reject? (confusing)
   - Does the frontend skip calls the backend would allow? (dead features)

6. PERMISSION MODEL CONSISTENCY
   - Is there a single source of truth for roles/permissions, or are
     they defined in multiple places that can drift?
   - List every role and every permission found, and where each is
     defined.

Output: PERMISSIONS_AUDIT.md
Group by: CRITICAL (data leak risk) / HIGH (privilege escalation) /
MEDIUM (UX mismatch) / LOW (cleanup).

For each finding include: endpoint, file+line, what's missing,
and a proof-of-concept of how it could be exploited.
