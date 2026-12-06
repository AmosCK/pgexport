import { createClient } from '@supabase/supabase-js';
import { defineConfig, loadEnv } from 'vite';

function localAdminImport(env) {
  const supabase = env.SUPABASE_URL && env.SUPABASE_SECRET_KEY
    ? createClient(env.SUPABASE_URL, env.SUPABASE_SECRET_KEY, {
      auth: { persistSession: false, autoRefreshToken: false }
    })
    : null;

  return {
    name: 'local-admin-product-import',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const url = new URL(req.url || '/', 'http://localhost');
        const adminRoutes = new Set([
          '/api/admin/import-products',
          '/api/admin/import-prices',
          '/api/admin/customer-profiles'
        ]);
        if (!adminRoutes.has(url.pathname)) return next();
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');

        const respond = (status, body) => {
          res.statusCode = status;
          res.end(JSON.stringify(body));
        };

        if (req.method !== 'POST') return respond(405, { error: 'POST required' });
        if (!supabase) return respond(503, { error: 'Local server is missing SUPABASE_URL or SUPABASE_SECRET_KEY in .env' });

        try {
          const token = /^Bearer\s+(.+)$/i.exec(req.headers.authorization || '')?.[1];
          if (!token) return respond(401, { error: 'Sign in as an administrator before importing products.' });

          const { data: authData, error: authError } = await supabase.auth.getUser(token);
          if (authError || !authData.user) return respond(401, { error: 'Your session is no longer valid. Sign in again.' });

          const { data: profile, error: profileError } = await supabase
            .from('profiles').select('role,status').eq('user_id', authData.user.id).maybeSingle();
          if (profileError) throw profileError;
          if (profile?.role !== 'admin' || profile.status !== 'active') {
            return respond(403, { error: 'Active administrator access is required to import products.' });
          }

          const chunks = [];
          let bytes = 0;
          for await (const chunk of req) {
            bytes += chunk.length;
            if (bytes > 8 * 1024 * 1024) return respond(413, { error: 'Import data is too large. Split the workbook into smaller imports.' });
            chunks.push(chunk);
          }
          const payload = JSON.parse(Buffer.concat(chunks).toString('utf8'));

          if (url.pathname === '/api/admin/customer-profiles') {
            const fullName = String(payload?.fullName || '').trim();
            const email = String(payload?.email || '').trim().toLowerCase();
            const phone = String(payload?.phone || '').trim();
            const city = String(payload?.city || '').trim();
            const country = String(payload?.country || '').trim();
            const currency = String(payload?.currency || 'USD').trim().toUpperCase();
            if (!fullName || !email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !city || !country || !/^[A-Z]{3}$/.test(currency)) {
              return respond(400, { error: 'Enter the customer name, valid account email, city, country, and a three-letter currency code.' });
            }
            const { data: settings, error: settingsError } = await supabase
              .from('portal_settings').select('config').eq('id', 'main').maybeSingle();
            if (settingsError) throw settingsError;
            const baseCurrency = settings?.config?.baseCurrency || 'USD';
            if (currency !== baseCurrency) {
              return respond(400, { error: `Customer pricing currently uses the portal currency ${baseCurrency}.` });
            }

            let authUser = null;
            for (let page = 1; page <= 100 && !authUser; page++) {
              const { data, error } = await supabase.auth.admin.listUsers({ page, perPage: 1000 });
              if (error) throw error;
              authUser = (data.users || []).find(user => user.email?.toLowerCase() === email) || null;
              if (!authUser || (data.users || []).length < 1000) break;
            }
            if (!authUser) return respond(404, { error: 'No Supabase Auth account was found for that email.' });

            const { data: customerAccount, error: customerAccountError } = await supabase
              .from('profiles').select('user_id,role,status').eq('user_id', authUser.id).maybeSingle();
            if (customerAccountError) throw customerAccountError;
            if (customerAccount?.role !== 'customer' || customerAccount.status !== 'active') {
              return respond(400, { error: 'The matching portal account must have the active customer role.' });
            }

            const { data: existingProfile, error: existingProfileError } = await supabase
              .from('customer_profiles').select('id,auth_user_id').eq('email', email).maybeSingle();
            if (existingProfileError) throw existingProfileError;
            if (existingProfile) {
              return respond(409, { error: existingProfile.auth_user_id === authUser.id ? 'This account is already linked to a customer profile.' : 'A customer profile with this email already exists. Resolve that existing profile before creating another.' });
            }

            const { data: customer, error: insertError } = await supabase.from('customer_profiles').insert({
              auth_user_id: authUser.id,
              full_name: fullName,
              email,
              phone,
              city,
              country,
              currency,
              created_by: authData.user.id
            }).select('id,auth_user_id,full_name,email,country,currency').single();
            if (insertError) throw insertError;
            await supabase.from('profiles').update({ full_name: fullName }).eq('user_id', authUser.id);
            await supabase.from('audit_events').insert({
              actor_id: authData.user.id,
              action: 'customer_profile.linked',
              record_type: 'customer_profile',
              record_id: customer.id,
              details: { email }
            });
            return respond(201, { customer });
          }

          if (url.pathname === '/api/admin/import-prices') {
            const prices = payload?.prices;
            if (!Array.isArray(prices) || prices.length < 1 || prices.length > 5000) {
              return respond(400, { error: 'Import must contain between 1 and 5,000 approved price rows.' });
            }
            const rows = prices.map(row => {
              const rawPrice = row.customer_price ?? row.customerPrice;
              return {
                item_code: String(row.item_code ?? row.itemCode ?? '').trim(),
                customer_price: rawPrice == null || String(rawPrice).trim() === '' ? NaN : Number(rawPrice)
              };
            });
            if (rows.some(row => !row.item_code || !Number.isFinite(row.customer_price) || row.customer_price < 0) || new Set(rows.map(row => row.item_code)).size !== rows.length) {
              return respond(400, { error: 'Each price row needs a unique item code and nonnegative customer price.' });
            }

            const found = new Set();
            for (let offset = 0; offset < rows.length; offset += 250) {
              const batch = rows.slice(offset, offset + 250);
              const { data: existing, error: lookupError } = await supabase
                .from('products').select('item_code').in('item_code', batch.map(row => row.item_code));
              if (lookupError) throw lookupError;
              for (const product of existing || []) found.add(product.item_code);
            }
            const missing = rows.filter(row => !found.has(row.item_code)).map(row => row.item_code);
            if (missing.length) return respond(400, { error: `Unknown item code(s): ${missing.slice(0, 8).join(', ')}` });
            for (let offset = 0; offset < rows.length; offset += 100) {
              await Promise.all(rows.slice(offset, offset + 100).map(async row => {
                const { error: updateError } = await supabase.from('products')
                  .update({ customer_price: row.customer_price }).eq('item_code', row.item_code);
                if (updateError) throw updateError;
              }));
            }
            await supabase.from('audit_events').insert({
              actor_id: authData.user.id,
              action: 'customer_prices.imported',
              record_type: 'product_price_list',
              details: { count: rows.length }
            });
            return respond(200, { imported: rows.length });
          }

          const products = payload?.products;
          if (!Array.isArray(products) || products.length < 1 || products.length > 5000) {
            return respond(400, { error: 'Import must contain between 1 and 5,000 product rows.' });
          }

          const codes = products.map(row => String(row.item_code || '').trim());
          if (codes.some(code => !code) || new Set(codes).size !== codes.length) {
            return respond(400, { error: 'Every product needs a unique item code.' });
          }
          if (products.some(row => !String(row.description || '').trim() || !Number.isFinite(Number(row.moq)) || Number(row.moq) <= 0)) {
            return respond(400, { error: 'Every product needs a description and a positive MOQ.' });
          }

          let qualityFlags = 0;
          for (let offset = 0; offset < products.length; offset += 250) {
            const batch = products.slice(offset, offset + 250);
            const batchCodes = batch.map(row => String(row.item_code).trim());
            const { data: existing, error: lookupError } = await supabase
              .from('products')
              .select('item_code,unit_cost,customer_price,supplier_code,supplier_description')
              .in('item_code', batchCodes);
            if (lookupError) throw lookupError;
            const current = new Map((existing || []).map(row => [row.item_code, row]));
            const rows = batch.map(product => {
              const old = current.get(String(product.item_code).trim());
              const quality = product.data_quality || {};
              qualityFlags += Object.values(quality).filter(Boolean).length;
              return {
                ...product,
                item_code: String(product.item_code).trim(),
                unit_cost: old?.unit_cost ?? null,
                customer_price: old?.customer_price ?? null,
                supplier_code: old?.supplier_code ?? '',
                supplier_description: old?.supplier_description ?? '',
                data_quality: quality,
                workbook_updated_at: new Date().toISOString(),
                updated_at: new Date().toISOString()
              };
            });
            const { error: upsertError } = await supabase.from('products').upsert(rows, { onConflict: 'item_code' });
            if (upsertError) throw upsertError;
          }

          await supabase.from('audit_events').insert({
            actor_id: authData.user.id,
            action: 'products.imported',
            record_type: 'product_catalogue',
            details: { count: products.length, source: 'admin-workbook-import' }
          });
          return respond(200, { imported: products.length, qualityFlags });
        } catch (error) {
          console.error('Product import failed:', error);
          return respond(400, { error: error.message || 'Product import failed.' });
        }
      });
    }
  };
}

export default defineConfig(({ mode }) => ({
  plugins: [localAdminImport(loadEnv(mode, process.cwd(), ''))]
}));
