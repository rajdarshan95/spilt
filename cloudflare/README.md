# Deploying TripSplit (Mobile PWA + API) to Cloudflare

This folder deploys **TripSplit** globally on **Cloudflare Workers + D1 (SQLite) + Static Assets**, serving the exact same mobile-first PWA (`../spilt/static`) with zero external npm dependencies.

## Prerequisites

- A Cloudflare account
- Node.js (v18+) on your deployment machine

## Steps

1. **Log in to Cloudflare:**
   ```bash
   cd cloudflare
   npx wrangler login
   ```

2. **Create the D1 database:**
   ```bash
   npx wrangler d1 create tripsplit-db
   ```
   Copy the returned `database_id` into `cloudflare/wrangler.jsonc` (replacing `REPLACE_WITH_YOUR_D1_DATABASE_ID`).

3. **Apply the database schema:**
   ```bash
   npx wrangler d1 execute tripsplit-db --remote --file=./schema.sql
   ```

4. **Deploy to Cloudflare:**
   ```bash
   npx wrangler deploy
   ```

5. **Open on your mobile phone:**
   Open the deployed `https://tripsplit.<your-subdomain>.workers.dev` URL on your phone:
   - **Android Chrome:** Tap the **Install Mobile App** button in the Account tab (or browser menu → *Add to Home screen*).
   - **iOS Safari:** Tap **Share** → **Add to Home Screen**.
   - **First login:** Tap **Create Account** to register your mobile login credentials!
