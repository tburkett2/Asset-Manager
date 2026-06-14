import { Router, type IRouter } from "express";
import { getAuth } from "@clerk/express";
import { getUserRole } from "../lib/roleAuth";
import { db, userRolesTable } from "@workspace/db";
import { eq, ilike, and } from "drizzle-orm";
import { AdminListUsersQueryParams, AdminUpdateUserTierBody } from "@workspace/api-zod";
import { requireAdmin } from "../lib/roleAuth";

const router: IRouter = Router();

router.get("/me/role", async (req, res): Promise<void> => {
  const role = await getUserRole(req);
  if (!role) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  res.json(role);
});

// Admin: list users
router.get("/admin/users", requireAdmin, async (req, res): Promise<void> => {
  const parsed = AdminListUsersQueryParams.safeParse(req.query);
  const { search, tier } = parsed.success ? parsed.data : { search: undefined, tier: undefined };

  const conditions = [];
  if (tier) conditions.push(eq(userRolesTable.tier, tier));
  if (search) conditions.push(ilike(userRolesTable.email, `%${search}%`));

  const users = await db
    .select()
    .from(userRolesTable)
    .where(conditions.length > 0 ? and(...conditions) : undefined)
    .orderBy(userRolesTable.email)
    .limit(200);

  res.json(users);
});

// Admin: update user tier
router.patch("/admin/users/:userId", requireAdmin, async (req, res): Promise<void> => {
  const parsed = AdminUpdateUserTierBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const [updated] = await db
    .update(userRolesTable)
    .set({ tier: parsed.data.tier })
    .where(eq(userRolesTable.userId, req.params["userId"] as string))
    .returning();

  if (!updated) {
    res.status(404).json({ error: "User not found" });
    return;
  }

  res.json(updated);
});

export default router;
