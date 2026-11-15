const { requirePortalUser } = require('../lib/portal-auth');

module.exports = async (req,res) => {
  res.setHeader('Cache-Control','no-store');
  if(req.method!=='POST')return res.status(405).json({error:'POST required'});
  try{
    const context=await requirePortalUser(req,res,{adminOnly:true});
    if(!context)return;
    let payload=req.body;if(typeof payload==='string')payload=JSON.parse(payload);const prices=Array.isArray(payload)?payload:payload?.prices;
    if(!Array.isArray(prices)||prices.length<1||prices.length>5000)return res.status(400).json({error:'Upload a JSON array with 1 to 5,000 price rows'});
    const rows=prices.map(p=>({item_code:String(p.itemCode||'').trim(),customer_price:Number(p.customerPrice)}));
    if(rows.some(p=>!p.item_code||!/^[-A-Za-z0-9_]+$/.test(p.item_code)||!Number.isFinite(p.customer_price)||p.customer_price<0)||new Set(rows.map(p=>p.item_code)).size!==rows.length)return res.status(400).json({error:'Each row needs a unique itemCode and nonnegative customerPrice'});
    for(let i=0;i<rows.length;i+=100){
      const batch=rows.slice(i,i+100),codes=batch.map(p=>p.item_code);
      const {data:found,error:findError}=await context.supabaseAdmin.from('products').select('item_code').in('item_code',codes);
      if(findError)return res.status(502).json({error:'Could not validate item codes'});
      const foundCodes=new Set((found||[]).map(p=>p.item_code)),missing=codes.filter(code=>!foundCodes.has(code));
      if(missing.length)return res.status(400).json({error:'Unknown item code(s): '+missing.slice(0,8).join(', ')});
      const {error}=await context.supabaseAdmin.from('products').upsert(batch,{onConflict:'item_code'});
      if(error)return res.status(502).json({error:'Could not save customer prices'});
    }
    await context.supabaseAdmin.from('audit_events').insert({actor_id:context.userId,action:'customer_prices.imported',record_type:'product_price_list',details:{count:rows.length}});
    return res.status(200).json({imported:rows.length});
  }catch(error){return res.status(400).json({error:error.message||'Invalid price import request'});}
};
