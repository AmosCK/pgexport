const { createSupabaseContext } = require('@supabase/server');

function toFetchRequest(req) {
  const headers = new Headers();
  for (const [key, value] of Object.entries(req.headers || {})) {
    if (Array.isArray(value)) headers.set(key, value.join(', '));
    else if (value != null) headers.set(key, String(value));
  }
  const host = req.headers?.host || 'localhost';
  const url = `https://${host}${req.url || '/'}`;
  return new Request(url, { method: req.method || 'GET', headers });
}

async function requirePortalUser(req, res, { adminOnly = false, staffOnly = false } = {}) {
  const { data: context, error } = await createSupabaseContext(toFetchRequest(req), { auth: 'user' });
  if (error) {
    res.status(error.status || 401).json({ error: error.message || 'Sign in required' });
    return null;
  }
  const userId = context.userClaims?.sub;
  if (!userId) {
    res.status(401).json({ error: 'Valid user session required' });
    return null;
  }
  const { data: profile, error: profileError } = await context.supabaseAdmin
    .from('profiles').select('user_id,role,status,full_name').eq('user_id', userId).maybeSingle();
  if (profileError || !profile || profile.status !== 'active') {
    res.status(403).json({ error: 'Active portal account required' });
    return null;
  }
  if (adminOnly && profile.role !== 'admin') {
    res.status(403).json({ error: 'Administrator access required' });
    return null;
  }
  if (staffOnly && !['admin','internal'].includes(profile.role)) {
    res.status(403).json({ error: 'Staff access required' });
    return null;
  }
  return { ...context, profile, userId };
}

module.exports = { requirePortalUser };
