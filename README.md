# PG Bison Export Portal

Vercel frontend and serverless API, with Supabase Auth, Postgres, and private Storage as the managed backend. This milestone adds hosted accounts, role checks, persistent customers and quotations, product imports, and database row security.

## Local preview

Requires Node.js 22 or newer (`@supabase/server` requirement).

```sh
npm start
```

Open <http://localhost:4173>. Without Supabase environment variables, the app runs in local preview mode and keeps preview records in this browser. Hosted authentication can be exercised locally with the Vercel CLI and environment variables.

Copy `.env.example` to `.env` only for local server-side configuration. Never commit `.env`; the secret key belongs in the Vercel server environment only.

## Configure Supabase and Vercel

1. Create a Supabase project.
2. Run `supabase/migrations/202611150001_initial_schema.sql` in the Supabase SQL editor.
3. Set Supabase Auth's Site URL and allowed redirect URLs to the Vercel domain and localhost as needed. Enable email confirmation for customer accounts.
4. In Vercel project settings, add these environment variables for Preview and Production:
   - `SUPABASE_URL`
   - `SUPABASE_PUBLISHABLE_KEY`
   - `SUPABASE_SECRET_KEY` (server functions only; never add this to frontend settings or client code)
   - `SUPABASE_JWKS_URL`
5. Deploy the repository to Vercel with the project root set to the repository root and Framework Preset set to **Other**. Vercel serves files in `public/` as static assets and automatically builds files in `api/` as serverless functions. The source workbook and generated product files are excluded from the deployment.
6. Create the first trusted portal user through Supabase Auth, then promote that account to admin with the bootstrap SQL statement at the bottom of the migration. Promote additional staff accounts to `internal` with the same guarded SQL pattern. Admins add customer profiles. Customers register with the matching email address to link the profile.
7. Generate `import-products.json` and `preview-products.json` from the workbook using `python build_data.py`. While signed in as an admin on the deployed portal, open **Admin settings → Import workbook JSON** and select `import-products.json` from your device. Generated files and the source workbook are ignored by Git and excluded from Vercel's static output.
8. To enable customer quote totals, prepare a private JSON price list such as `[{"itemCode":"Z1000001","customerPrice":123.45}]`, where each price is in the configured base currency and unit. Use **Admin settings → Import customer prices** to upload it. This import only updates selling prices; it does not change internal workbook costs.

The Vercel functions use `@supabase/server` to verify bearer tokens using the Supabase JWKS endpoint and create user-scoped and admin clients. The publishable key is sent to the browser; the secret key bypasses RLS and must remain in server-only Vercel environment variables.

## Current behavior and limits

- Hosted catalogue data is served to authenticated users by a role-checked API. Internal users receive workbook latest-cost values. Customers receive the separate `customer_price` field, which the workbook does not contain; customer product lines remain unpriced until approved selling prices are configured.
- Admin imports upsert product records and quality flags for missing HS code, weight, dimensions, MOQ, or description.
- Customer profiles and quotations persist in Supabase. RLS scopes customers to their own profiles and quotes while staff can review shared records. Unmatched customer registrations remain pending.
- MOQ, vehicle, currency, quote terms, and basic quote lifecycle settings are configurable.
- Quote files upload to a private Storage bucket with quote membership policies. The UI accepts PDF, common image, Word, and Excel files up to 20 MB each.
- Quotes remain estimates and require staff review before issue. Product stock is not connected; D365 OData remains a later phase.

## Account recovery and signup troubleshooting

- Use **Forgot password?** on the sign-in screen and enter the account email. The recovery link returns to the portal and lets the user choose a new password; it does not change their role.
- If the reset email does not arrive, a project owner can open **Supabase Dashboard → Authentication → Users**, locate the account, and send a password recovery email. Do not change the user's role to recover access.
- If the sign-in screen reports that it cannot reach the authentication service, check the Vercel Production environment has the correct `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY`, redeploy after changing environment variables, and check that the deployed portal URL is in Supabase Auth's allowed redirect URLs. `Failed to fetch` is a browser network/CORS failure; it is different from an invalid password response.
- New registrations require a reachable Supabase project and the schema migration (including its `on_auth_user_created_portal` trigger). Customer accounts also need an existing customer profile with the same email to become active. Admin accounts should be created by a trusted project owner and promoted using the migration's guarded bootstrap SQL.

## Main folders

- `public/` — deployed frontend only.
- `api/` — Vercel functions for runtime config, protected catalogue reads, and admin product import.
- `supabase/migrations/` — schema, RLS policies, account roles, audit table, and private document bucket.
- `build_data.py` — workbook parser producing local preview and private import data files.
