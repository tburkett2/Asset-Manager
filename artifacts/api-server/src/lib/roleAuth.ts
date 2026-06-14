import { Request, Response, NextFunction } from "express";
import { getAuth, clerkClient } from "@clerk/express";
import { db, userRolesTable } from "@workspace/db";
import { eq } from "drizzle-orm";

export type Tier = "free" | "premium" | "admin";

const ADMIN_EMAIL = "sauceduplegend@gmail.com";

async function resolveEmail(userId: string, claimsEmail: string): Promise<string> {
  if (claimsEmail) return claimsEmail;
  // Fallback: fetch from Clerk backend API
  try {
    const user = await clerkClient.users.getUser(userId);
    return user.emailAddresses?.[0]?.emailAddress ?? "";
  } catch {
    return "";
  }
}

export async function getUserRole(req: Request): Promise<{ userId: string; email: string; tier: Tier } | null> {
  const auth = getAuth(req);
  const userId = auth?.userId;
  if (!userId) return null;

  const claimsEmail = (auth?.sessionClaims?.email as string) || "";
  const email = await resolveEmail(userId, claimsEmail);

  const [existing] = await db.select().from(userRolesTable).where(eq(userRolesTable.userId, userId));

  if (existing) {
    // Auto-elevate admin email if not already admin
    if (email === ADMIN_EMAIL && existing.tier !== "admin") {
      await db.update(userRolesTable)
        .set({ tier: "admin", email })
        .where(eq(userRolesTable.userId, userId));
      return { userId, email, tier: "admin" };
    }
    // Update email if it was blank
    if (!existing.email && email) {
      await db.update(userRolesTable).set({ email }).where(eq(userRolesTable.userId, userId));
    }
    return { userId, email, tier: existing.tier as Tier };
  }

  // Create new user role
  const tier: Tier = email === ADMIN_EMAIL ? "admin" : "free";
  await db.insert(userRolesTable).values({ userId, email, tier }).onConflictDoNothing();
  return { userId, email, tier };
}

export function requireTier(...tiers: Tier[]) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const role = await getUserRole(req);
    if (!role) {
      res.status(401).json({ error: "Unauthorized" });
      return;
    }
    const hierarchy: Record<Tier, number> = { free: 0, premium: 1, admin: 2 };
    const userLevel = hierarchy[role.tier];
    const requiredLevel = Math.min(...tiers.map((t) => hierarchy[t]));
    if (userLevel < requiredLevel) {
      res.status(403).json({ error: "Insufficient tier", required: tiers[0] });
      return;
    }
    (req as any).userRole = role;
    next();
  };
}

export const requireAuth = requireTier("free");
export const requirePremium = requireTier("premium");
export const requireAdmin = requireTier("admin");
