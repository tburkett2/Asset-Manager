---
name: Blank email in Clerk session claims
description: Why sessionClaims.email can be empty and how to reliably get user email
---

# Blank email in Clerk session claims

`auth.sessionClaims?.email` can be an empty string when the Clerk JWT template doesn't include the email claim, or on first sign-in before the session is fully populated.

**Why:** Clerk's default JWT template may not include `email` in session claims depending on configuration. The result: role checks based on email (`email === ADMIN_EMAIL`) silently fail.

**Fix:** Use `clerkClient.users.getUser(userId)` as a fallback when `sessionClaims.email` is empty:

```ts
import { clerkClient } from "@clerk/express";

async function resolveEmail(userId: string, claimsEmail: string): Promise<string> {
  if (claimsEmail) return claimsEmail;
  try {
    const user = await clerkClient.users.getUser(userId);
    return user.emailAddresses?.[0]?.emailAddress ?? "";
  } catch {
    return "";
  }
}
```

**How to apply:** Any server-side code that needs the user's email (role checks, admin elevation, payment recording) should use this pattern, not raw session claims.

**Also:** If a user has a blank email stored in the DB (from an earlier session before this fix), update it on the next authenticated request.
