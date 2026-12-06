# PG Bison Export Portal

Small local frontend for PG Bison export customers and administrators. Supabase provides sign-in and stores portal data.

## Run locally

```sh
npm install
npm start
```

Open <http://127.0.0.1:5173/>. The ignored `.env.local` file contains `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`. The browser uses only the publishable key; never put the Supabase secret key in frontend code. The local Vite server reads `SUPABASE_URL` and `SUPABASE_SECRET_KEY` from the ignored `.env` for the admin import endpoint.

## Existing Supabase project

The current project has active `admin` and `customer` profiles. Its `profiles`, `products`, `customer_profiles`, `export_quotes`, `portal_settings`, and `audit_events` tables are available. Products, customer profiles, and quotations currently have no rows. Keep the existing accounts and database while the portal is rebuilt.

## Current starting point

The frontend supports email/password sign-in and role-specific navigation. Administrators can:

- Import the product workbook after reviewing its preview.
- Link an existing active customer login by entering its exact Supabase Auth email and the customer's details.
- Import an approved price file with item code and customer price columns. The update changes only customer prices and requires item codes that already exist in the product catalogue.
- Create quotations using those approved prices, then move quotation status through the admin controls.

Customers can browse priced products, create and save quotations, and accept or decline quotations marked `Sent`. A customer cannot create a quote until an administrator links their Auth login to a customer profile. The portal default currency is USD. Prices and quotes use the configured base currency; the portal does not convert currencies.

The local server checks the signed-in account's active admin profile before profile linking or imports. These admin endpoints run only in the local Vite server; a deployed portal will need the same checks in server-side functions. Product, price and profile data is still empty until an administrator imports or enters it.
