import { Router, type IRouter } from "express";
import { getAuth } from "@clerk/express";
import { db, paymentsTable, userRolesTable } from "@workspace/db";
import { eq, desc } from "drizzle-orm";
import { getUserRole } from "../lib/roleAuth";
import { logger } from "../lib/logger";

const router: IRouter = Router();

const PAYPAL_BASE = "https://api-m.paypal.com"; // live
const PREMIUM_PRICE = "9.99";
const CURRENCY = "USD";

async function getPaypalToken(): Promise<string> {
  const clientId = process.env.PAYPAL_CLIENT_ID!;
  const secret = process.env.PAYPAL_CLIENT_SECRET!;
  const auth = Buffer.from(`${clientId}:${secret}`).toString("base64");

  const resp = await fetch(`${PAYPAL_BASE}/v1/oauth2/token`, {
    method: "POST",
    headers: {
      Authorization: `Basic ${auth}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: "grant_type=client_credentials",
  });

  if (!resp.ok) {
    const text = await resp.text();
    throw new Error(`PayPal auth failed: ${resp.status} ${text}`);
  }

  const data = await resp.json() as { access_token: string };
  return data.access_token;
}

// Public config endpoint (returns only public-safe values)
router.get("/payments/config", (_req, res): void => {
  res.json({ paypalClientId: process.env.PAYPAL_CLIENT_ID ?? "" });
});

// Create PayPal order
router.post("/payments/paypal/create-order", async (req, res): Promise<void> => {
  const auth = getAuth(req);
  if (!auth?.userId) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }

  try {
    const token = await getPaypalToken();

    const orderResp = await fetch(`${PAYPAL_BASE}/v2/checkout/orders`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        "PayPal-Request-Id": `urbanprops-${auth.userId}-${Date.now()}`,
      },
      body: JSON.stringify({
        intent: "CAPTURE",
        purchase_units: [
          {
            amount: {
              currency_code: CURRENCY,
              value: PREMIUM_PRICE,
            },
            description: "UrbanProps Premium — 1 Month Access",
            custom_id: auth.userId,
          },
        ],
        application_context: {
          brand_name: "UrbanProps",
          landing_page: "NO_PREFERENCE",
          user_action: "PAY_NOW",
          return_url: `${process.env.VITE_APP_URL ?? "https://urbanprops.replit.app"}/upgrade/success`,
          cancel_url: `${process.env.VITE_APP_URL ?? "https://urbanprops.replit.app"}/upgrade`,
        },
      }),
    });

    if (!orderResp.ok) {
      const err = await orderResp.text();
      logger.error({ err, userId: auth.userId }, "PayPal create order failed");
      res.status(502).json({ error: "Failed to create PayPal order" });
      return;
    }

    const order = await orderResp.json() as { id: string };
    res.json({ orderId: order.id });
  } catch (err: any) {
    logger.error({ err: err.message }, "PayPal create order error");
    res.status(500).json({ error: err.message });
  }
});

// Capture PayPal order and upgrade tier
router.post("/payments/paypal/capture-order", async (req, res): Promise<void> => {
  const auth = getAuth(req);
  if (!auth?.userId) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }

  const { orderId } = req.body as { orderId: string };
  if (!orderId) {
    res.status(400).json({ error: "orderId required" });
    return;
  }

  try {
    const token = await getPaypalToken();

    // Capture the order
    const captureResp = await fetch(`${PAYPAL_BASE}/v2/checkout/orders/${orderId}/capture`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
    });

    if (!captureResp.ok) {
      const err = await captureResp.text();
      logger.error({ err, orderId }, "PayPal capture failed");
      res.status(502).json({ error: "PayPal capture failed" });
      return;
    }

    const capture = await captureResp.json() as {
      id: string;
      status: string;
      payer?: { email_address?: string; payer_id?: string };
      purchase_units?: Array<{ payments?: { captures?: Array<{ id: string; amount: { value: string } }> } }>;
    };

    if (capture.status !== "COMPLETED") {
      res.status(400).json({ error: `Payment not completed. Status: ${capture.status}` });
      return;
    }

    const email = (auth.sessionClaims?.email as string) ?? capture.payer?.email_address ?? "";
    const amount = capture.purchase_units?.[0]?.payments?.captures?.[0]?.amount?.value ?? PREMIUM_PRICE;

    // Record payment
    await db.insert(paymentsTable).values({
      userId: auth.userId,
      email,
      paypalOrderId: orderId,
      paypalPayerId: capture.payer?.payer_id ?? null,
      status: "completed",
      amount,
      currency: CURRENCY,
      tierGranted: "premium",
      capturedAt: new Date(),
    }).onConflictDoNothing();

    // Upgrade user tier to premium
    const [existing] = await db.select().from(userRolesTable).where(eq(userRolesTable.userId, auth.userId));
    if (existing) {
      // Don't downgrade admins
      if (existing.tier !== "admin") {
        await db.update(userRolesTable).set({ tier: "premium" }).where(eq(userRolesTable.userId, auth.userId));
      }
    } else {
      await db.insert(userRolesTable).values({ userId: auth.userId, email, tier: "premium" }).onConflictDoNothing();
    }

    logger.info({ userId: auth.userId, orderId, amount }, "PayPal payment captured, tier upgraded to premium");
    res.json({ status: "completed", tier: "premium", message: "Welcome to UrbanProps Premium!" });
  } catch (err: any) {
    logger.error({ err: err.message, orderId }, "PayPal capture error");
    res.status(500).json({ error: err.message });
  }
});

// Get payment status
router.get("/payments/status", async (req, res): Promise<void> => {
  const role = await getUserRole(req);
  if (!role) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }

  const payments = await db
    .select()
    .from(paymentsTable)
    .where(eq(paymentsTable.userId, role.userId))
    .orderBy(desc(paymentsTable.createdAt))
    .limit(10);

  res.json({
    tier: role.tier,
    hasPremium: role.tier === "premium" || role.tier === "admin",
    payments: payments.map((p) => ({
      id: p.id,
      amount: p.amount,
      currency: p.currency,
      status: p.status,
      createdAt: p.createdAt,
      capturedAt: p.capturedAt,
    })),
  });
});

export default router;
