"""Read-only OOXML import. Never execute document content."""
import argparse
import hashlib
import json
from pathlib import Path
import zipfile
import xml.etree.ElementTree as ET
from collections import Counter

W = '{http://schemas.openxmlformats.org/wordprocessingml/2006/main}'
MAX_XML = 32 * 1024 * 1024

def read_xml(archive, name):
    info = archive.getinfo(name)
    if info.file_size > MAX_XML:
        raise ValueError('OOXML part exceeds size limit')
    data = archive.read(info)
    if b'<!DOCTYPE' in data.upper() or b'<!ENTITY' in data.upper():
        raise ValueError('DTD/entities forbidden')
    return ET.fromstring(data)

def paragraph(p, styles):
    s = p.find(f'{W}pPr/{W}pStyle')
    sid = s.get(W+'val', 'Normal') if s is not None else 'Normal'
    parts = []
    for node in p.iter():
        if node.tag == W+'t': parts.append(node.text or '')
        elif node.tag == W+'tab': parts.append('\t')
        elif node.tag in (W+'br', W+'cr'): parts.append('\n')
    return {'type':'paragraph','style':styles.get(sid, sid),'text':''.join(parts)}

def table(t, styles):
    rows = []
    for r in t.findall(W+'tr'):
        cells = []
        for c in r.findall(W+'tc'):
            cells.append(blocks(c, styles))
        rows.append(cells)
    return {'type':'table','rows':rows}

def blocks(parent, styles):
    result = []
    for element in parent:
        if element.tag == W+'p': result.append(paragraph(element, styles))
        elif element.tag == W+'tbl': result.append(table(element, styles))
        elif element.tag in (W+'sdt', W+'sdtContent', W+'customXml'):
            result.extend(blocks(element, styles))
    return result

def import_docx(path):
    path = Path(path)
    if path.suffix.lower() != '.docx': raise ValueError('DOCX required')
    if path.stat().st_size > MAX_XML: raise ValueError('DOCX exceeds size limit')
    raw = path.read_bytes()
    import io
    with zipfile.ZipFile(io.BytesIO(raw)) as archive:
        if len(archive.infolist()) > 10000: raise ValueError('Too many ZIP members')
        for name in ('word/document.xml','word/styles.xml'):
            if archive.namelist().count(name) != 1: raise ValueError('Missing or ambiguous OOXML part: '+name)
        styles = {}
        for s in read_xml(archive,'word/styles.xml').findall(W+'style'):
            name=s.find(W+'name')
            styles[s.get(W+'styleId')] = name.get(W+'val') if name is not None else s.get(W+'styleId')
        body = read_xml(archive,'word/document.xml').find(W+'body')
        if body is None: raise ValueError('Missing document body')
        items = blocks(body,styles)
    counts = Counter(b['type'] for b in items)
    headings = Counter(b['style'] for b in items if b['type']=='paragraph')
    for i,b in enumerate(items,1): b['sourceIndex']=i
    return {'version':1,'status':'recipe-import-complete','source':{'file':path.name,'sha256':hashlib.sha256(raw).hexdigest()},'classification':'restricted-qa-source','executionApproved':False,'publicationApproved':False,'statistics':{'paragraphs':counts['paragraph'],'tables':counts['table'],'styles':dict(headings)},'blocks':items}

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source'); parser.add_argument('output')
    args=parser.parse_args()
    source=Path(args.source).resolve(); output=Path(args.output).resolve()
    if output.suffix.lower()!='.json': raise ValueError('JSON output required')
    if output==source: raise ValueError('Cannot overwrite source')
    result=import_docx(source)
    output.parent.mkdir(parents=True,exist_ok=True)
    with output.open('x',encoding='utf-8') as f: json.dump(result,f,ensure_ascii=False,indent=2)
    print(json.dumps({'status':result['status'],'statistics':result['statistics']},ensure_ascii=True))
if __name__=='__main__': main()
