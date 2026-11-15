const { requirePortalUser } = require('../lib/portal-auth');
const pick = (obj, key) => obj[key] == null || obj[key] === '' ? null : obj[key];
const toRow = p => ({
  item_code: String(p.itemCode || '').trim(), description: String(p.description || '').trim(),
  hs_code: String(p.hsCode || '').trim(), supplier_code: String(p.supplierCode || '').trim(),
  supplier_description: String(p.supplierDescription || '').trim(), category: String(p.category || 'Other').trim(),
  unit: String(p.unit || 'each').trim(), moq: Number(p.moq || 1), moq_unit: String(p.moqUnit || 'pieces').trim(),
  pieces_per_pack: Number(p.piecesPerPack || 1), unit_cost: pick(p, 'unitCost'),
  length_mm: pick(p, 'lengthMm'), width_mm: pick(p, 'widthMm'), depth_mm: pick(p, 'depthMm'),
  weight_kg: pick(p, 'weightKg'), pack_length_mm: pick(p, 'packLengthMm'), pack_width_mm: pick(p, 'packWidthMm'),
  pack_depth_mm: pick(p, 'packDepthMm'), pack_weight_kg: pick(p, 'packWeightKg'),
  source_sheets: Array.isArray(p.sourceSheets) ? p.sourceSheets.map(String) : [],
  data_quality: {
    missingHsCode: !String(p.hsCode || '').trim(), missingWeight: p.weightKg == null,
    missingDimensions: p.lengthMm == null || p.widthMm == null || p.depthMm == null,
    missingMoq: p.moq == null, missingDescription: !String(p.description || '').trim()
  }, workbook_updated_at: new Date().toISOString(), updated_at: new Date().toISOString()
});

module.exports = async (req,res) => {
  res.setHeader('Cache-Control','no-store');
  if(req.method!=='POST')return res.status(405).json({error:'POST required'});
  try{
    const context=await requirePortalUser(req,res,{adminOnly:true});
    if(!context)return;
    let payload=req.body;if(typeof payload==='string')payload=JSON.parse(payload);const items=Array.isArray(payload)?payload:payload?.products;
    if(!Array.isArray(items)||items.length<1||items.length>5000)return res.status(400).json({error:'Upload a JSON array with 1 to 5,000 product records'});
    const rows=items.map(toRow),codes=rows.map(x=>x.item_code);
    if(rows.some(x=>!x.item_code||!x.description||!Number.isFinite(x.moq)||x.moq<=0)||new Set(codes).size!==codes.length)return res.status(400).json({error:'Each record needs a unique item code, description and positive MOQ'});
    for(let i=0;i<rows.length;i+=400){const {error}=await context.supabaseAdmin.from('products').upsert(rows.slice(i,i+400),{onConflict:'item_code'});if(error)return res.status(502).json({error:'Product import failed',detail:error.message,upsertedBeforeFailure:i});}
    const qualityFlags=rows.reduce((n,r)=>n+Object.values(r.data_quality).filter(Boolean).length,0);
    await context.supabaseAdmin.from('audit_events').insert({actor_id:context.userId,action:'products.imported',record_type:'product_catalogue',details:{count:rows.length,source:'workbook-json'}});
    return res.status(200).json({imported:rows.length,qualityFlags});
  }catch(error){return res.status(400).json({error:error.message||'Invalid import request'});}
};
