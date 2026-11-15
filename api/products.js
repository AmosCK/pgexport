const { requirePortalUser } = require('../lib/portal-auth');

module.exports = async (req,res) => {
  res.setHeader('Cache-Control','no-store');
  if(req.method!=='GET')return res.status(405).json({error:'GET required'});
  try{
    const context=await requirePortalUser(req,res);
    if(!context)return;
    const {data:rows,error}=await context.supabaseAdmin.from('products').select('*').order('item_code').limit(5000);
    if(error)return res.status(502).json({error:'Could not load the product catalogue'});
    const staff=['admin','internal'].includes(context.profile.role);
    return res.status(200).json((rows||[]).map(p=>({
      itemCode:p.item_code,description:p.description,hsCode:p.hs_code,
      supplierCode:staff?p.supplier_code:'',supplierDescription:staff?p.supplier_description:'',
      category:p.category,unit:p.unit,moq:Number(p.moq)||1,moqUnit:p.moq_unit,piecesPerPack:Number(p.pieces_per_pack)||1,
      unitCost:p.customer_price==null?null:Number(p.customer_price),internalCost:staff&&p.unit_cost!=null?Number(p.unit_cost):null,
      lengthMm:p.length_mm==null?null:Number(p.length_mm),widthMm:p.width_mm==null?null:Number(p.width_mm),depthMm:p.depth_mm==null?null:Number(p.depth_mm),
      weightKg:p.weight_kg==null?null:Number(p.weight_kg),packLengthMm:p.pack_length_mm==null?null:Number(p.pack_length_mm),
      packWidthMm:p.pack_width_mm==null?null:Number(p.pack_width_mm),packDepthMm:p.pack_depth_mm==null?null:Number(p.pack_depth_mm),
      packWeightKg:p.pack_weight_kg==null?null:Number(p.pack_weight_kg),sourceSheets:p.source_sheets||[],dataQuality:staff?p.data_quality||{}:{}
    })));
  }catch(error){return res.status(500).json({error:error.message||'Product catalogue error'});}
};
