import json
import re
import zipfile
import xml.etree.ElementTree as ET

BOOK = 'PG Bison Export Data.xlsx'
NS = {'m': 'http://schemas.openxmlformats.org/spreadsheetml/2006/main', 'r': 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'}

def workbook_sheets():
    z = zipfile.ZipFile(BOOK)
    root = ET.fromstring(z.read('xl/workbook.xml'))
    rels = ET.fromstring(z.read('xl/_rels/workbook.xml.rels'))
    relmap = {node.attrib['Id']: node.attrib['Target'] for node in rels}
    shared = []
    try:
        strings = ET.fromstring(z.read('xl/sharedStrings.xml'))
        shared = [''.join(t.text or '' for t in si.findall('.//m:t', NS)) for si in strings.findall('m:si', NS)]
    except KeyError:
        pass
    result = {}
    for sheet in root.findall('m:sheets/m:sheet', NS):
        target = relmap[sheet.attrib['{' + NS['r'] + '}id']].lstrip('/')
        target = target if target.startswith('xl/') else 'xl/' + target
        xml = ET.fromstring(z.read(target))
        rows = []
        for row in xml.findall('.//m:sheetData/m:row', NS):
            vals = {}
            for cell in row.findall('m:c', NS):
                match = re.match(r'([A-Z]+)', cell.attrib['r'])
                col = match.group(1)
                value = cell.find('m:v', NS)
                text = value.text if value is not None else ''
                if cell.attrib.get('t') == 's' and text:
                    text = shared[int(text)]
                elif cell.attrib.get('t') == 'inlineStr':
                    text = ''.join(t.text or '' for t in cell.findall('.//m:t', NS))
                vals[col] = text
            rows.append(vals)
        result[sheet.attrib['name']] = rows
    return result

def num(value):
    try:
        x = float(value)
        return int(x) if x.is_integer() else x
    except (TypeError, ValueError):
        return None

def main():
    sheets = workbook_sheets()
    products = {}
    def get(code):
        code = str(code or '').strip()
        if not code:
            return None
        return products.setdefault(code, {'itemCode': code, 'description': '', 'hsCode': '', 'supplierCode': '', 'supplierDescription': '', 'category': 'Other', 'unit': 'each', 'moq': 1, 'moqUnit': 'pieces', 'piecesPerPack': 1, 'unitCost': None, 'lengthMm': None, 'widthMm': None, 'depthMm': None, 'weightKg': None, 'packLengthMm': None, 'packWidthMm': None, 'packDepthMm': None, 'packWeightKg': None, 'sourceSheets': []})
    for row in sheets['HS Codes'][1:]:
        p = get(row.get('A'))
        if p:
            p.update(description=row.get('C') or p['description'], hsCode=row.get('D') or p['hsCode'])
            p['sourceSheets'].append('HS Codes')
    for row in sheets['Product Dimensions'][1:]:
        p = get(row.get('A'))
        if p:
            p.update(description=p['description'] or row.get('B') or '', unit=row.get('C') or p['unit'], lengthMm=num(row.get('D')), widthMm=num(row.get('E')), depthMm=num(row.get('F')), weightKg=num(row.get('G')))
            p['sourceSheets'].append('Product Dimensions')
    for row in sheets['MOQ+Sheets Per Stack'][1:]:
        p = get(row.get('A'))
        if p:
            p.update(description=row.get('B') or p['description'], supplierCode=row.get('G') or '', supplierDescription=row.get('H') or '', moq=num(row.get('J')) or 1, moqUnit='sheets', piecesPerPack=num(row.get('L')) or 1, category='Boards')
            p['sourceSheets'].append('MOQ+Sheets Per Stack')
    for row in sheets['Boards'][2:]:
        p = get(row.get('A'))
        if p:
            p.update(description=row.get('B') or p['description'], hsCode=row.get('C') or p['hsCode'], piecesPerPack=num(row.get('D')) or p['piecesPerPack'], moq=num(row.get('E')) or p['moq'], moqUnit='stacks' if num(row.get('E')) else p['moqUnit'], lengthMm=num(row.get('G')) or p['lengthMm'], widthMm=num(row.get('H')) or p['widthMm'], depthMm=num(row.get('I')) or p['depthMm'], weightKg=num(row.get('J')) or p['weightKg'], packLengthMm=num(row.get('M')), packWidthMm=num(row.get('N')), packDepthMm=num(row.get('O')), packWeightKg=num(row.get('P')))
            p['sourceSheets'].append('Boards')
    for row in sheets['Boards Reference'][1:]:
        p = get(row.get('A'))
        if p:
            p['unitCost'] = num(row.get('J'))
            p['unit'] = row.get('K') or p['unit']
            p['sourceSheets'].append('Boards Reference')
    for p in products.values():
        desc = p['description'].lower()
        if p['category'] != 'Boards':
            if any(x in desc for x in ['hinge', 'handle', 'screw', 'connector', 'fitting', 'bracket', 'support', 'runner', 'drawer', 'knob']): p['category'] = 'Furniture hardware'
            elif 'glass' in desc: p['category'] = 'Glass'
            elif 'aluminium' in desc or 'aluminum' in desc: p['category'] = 'Aluminium'
            elif 'pvc' in desc or 'edge' in desc: p['category'] = 'PVC edging'
        p['sourceSheets'] = sorted(set(p['sourceSheets']))
    records = sorted(products.values(), key=lambda p: p['itemCode'])
    with open('import-products.json', 'w', encoding='utf-8') as f:
        json.dump(records, f, ensure_ascii=False, separators=(',', ':'))
    preview_records = [{key:value for key,value in product.items() if key != 'unitCost'} for product in records]
    with open('preview-products.json', 'w', encoding='utf-8') as f:
        json.dump(preview_records, f, ensure_ascii=False, separators=(',', ':'))
    print(f'Wrote {len(records)} private import records; {sum(p["unitCost"] is not None for p in records)} internal costs retained outside public deployment.')

if __name__ == '__main__': main()
