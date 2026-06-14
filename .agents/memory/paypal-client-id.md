---
name: PayPal client ID exposure
description: Pattern for exposing PAYPAL_CLIENT_ID to the frontend without duplicating the secret
---

# PayPal client ID exposure

`PAYPAL_CLIENT_ID` is stored as a Replit secret (server-only). The PayPal frontend SDK (`@paypal/react-paypal-js`) needs it in the browser.

**Why not VITE_PAYPAL_CLIENT_ID:** Would require the user to add the same value twice as a separate secret, and Vite bakes it into the bundle at build time.

**Fix:** Expose it via a public server endpoint: `GET /api/payments/config` returns `{ paypalClientId: process.env.PAYPAL_CLIENT_ID }`. The frontend fetches this once (staleTime: Infinity) and passes it to `PayPalScriptProvider`. No VITE_ env var needed.

**How to apply:** Any public-but-environment-specific config value (client IDs, public keys, feature flags) should follow this pattern.
