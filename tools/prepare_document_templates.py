"""Prepare a private local D1 seed from the six DOCX/PDF pairs exported from V23."""
import argparse
import io
import json
import re
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED

import fitz
from lxml import etree
from openpyxl import load_workbook

MARKER = re.compile(r"\{[А-ЯЁ_]+\}")
WORD = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
SPACE = "{http://www.w3.org/XML/1998/namespace}space"
WORD_PART = re.compile(r"word/(?:document|header\d+|footer\d+)\.xml\Z")


def document_bytes(path):
    markers = set()
    data = io.BytesIO()
    with ZipFile(path) as src, ZipFile(data, "w", ZIP_DEFLATED) as target:
        for name in src.namelist():
            payload = src.read(name)
            if WORD_PART.fullmatch(name):
                xml = etree.fromstring(payload, etree.XMLParser(resolve_entities=False, no_network=True))
                for paragraph in xml.iter(WORD + "p"):
                    nodes = list(paragraph.iter(WORD + "t"))
                    strings = [node.text or "" for node in nodes]
                    combined = "".join(strings)
                    offsets, pos = [], 0
                    for value in strings:
                        offsets.append((pos, pos + len(value)))
                        pos += len(value)
                    for match in reversed(list(MARKER.finditer(combined))):
                        indices = [i for i, (a, b) in enumerate(offsets) if a < match.end() and b > match.start()]
                        if not indices:
                            raise ValueError("Template marker placement")
                        markers.add(match[0][1:-1])
                        i0, i1 = indices[0], indices[-1]
                        start, end = match.start() - offsets[i0][0], match.end() - offsets[i1][0]
                        if i0 == i1:
                            continue
                        strings[i0] = strings[i0][:start] + match[0]
                        strings[i1] = strings[i1][end:]
                        for i in indices[1:-1]:
                            strings[i] = ""
                    for node, value in zip(nodes, strings):
                        node.text = value
                        if value != value.strip():
                            node.set(SPACE, "preserve")
                payload = etree.tostring(xml, encoding="UTF-8", xml_declaration=True, standalone=True)
            target.writestr(name, payload)
    return data.getvalue(), markers


def pdf_bytes(path):
    source = fitz.open(path)
    rows, fields = [], set()
    for page_number, page in enumerate(source):
        pending = []
        for block in page.get_text("dict")["blocks"]:
            for line in block.get("lines", []):
                spans = line["spans"]
                text = "".join(span["text"] for span in spans)
                matched = MARKER.findall(text)
                if not matched:
                    continue
                fields.update(token[1:-1] for token in matched)
                if line["dir"] != (1.0, 0.0) or page.rotation:
                    raise ValueError("Rotated form fields require explicit layout")
                x0, y0, x1, y1 = line["bbox"]
                mid = (y0 + y1) / 2
                baseline = spans[0]["origin"][1]
                size = spans[0]["size"]
                align = "right" if x0 > 500 and MARKER.fullmatch(text.strip()) else "left"
                x = x1 if align == "right" else x0
                width = x1 - 350 if align == "right" else max(x1 + 3, page.rect.width - 27) - x0
                rows.append(dict(page=page_number, text=text, x=x, baseline=baseline, size=size, width=width, align=align))
                pending.append((x0 - .1, mid - .4, x1 + .1, mid + .4))
        for box in pending:
            page.add_redact_annot(fitz.Rect(*box), fill=False, cross_out=False)
        if pending:
            page.apply_redactions(images=0, graphics=0, text=0)
    for page in source:
        if MARKER.search(page.get_text()):
            raise ValueError("Unredacted placeholder in PDF")
    return source.tobytes(garbage=4, deflate=True), rows, fields


def sql_text(value):
    return "'" + value.replace("'", "''") + "'"


def sql_binary(value):
    return "X'" + value.hex() + "'"


def append_blob(table, column, row_id, data):
    # Keep each statement below D1's size limit and preserve BLOB type.
    for offset in range(0, len(data), 24000):
        piece = sql_binary(data[offset:offset + 24000])
        yield f"UPDATE {table} SET {column}=CAST({column} || {piece} AS BLOB) WHERE id={sql_text(row_id)};"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path)
    parser.add_argument("templates", type=Path)
    parser.add_argument("font", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    with ZipFile(args.archive) as archive:
        workbook = next(n for n in archive.namelist() if n.startswith("tables/01 "))
        registry = load_workbook(io.BytesIO(archive.read(workbook)), read_only=True, data_only=True)
        forms = [r for r in list(registry["CACTUS Документы"].values)[1:] if r[0] and str(r[6]).upper() == "TRUE"]
    sql = ["INSERT INTO document_fonts VALUES ('body',X'') ON CONFLICT(id) DO UPDATE SET data=excluded.data;"]
    sql.extend(append_blob("document_fonts", "data", "body", args.font.read_bytes()))
    for index, row in enumerate(forms, 1):
        doc_id, title, kind = row[0], row[1], row[8]
        docx, docx_fields = document_bytes(args.templates / f"{index}.docx")
        pdf, layout, pdf_fields = pdf_bytes(args.templates / f"{index}.pdf")
        if not docx_fields or docx_fields != pdf_fields:
            raise ValueError(f"Placeholder mismatch in template {index}")
        fields = sorted(docx_fields)
        sql.append(
            "INSERT INTO document_templates(id,title,kind,active,fields_json,layout_json,docx,pdf_base) VALUES (" + ",".join([
                sql_text(doc_id), sql_text(title), sql_text(kind), "0",
                sql_text(json.dumps(fields, ensure_ascii=False, separators=(",", ":"))),
                sql_text(json.dumps(layout, ensure_ascii=False, separators=(",", ":"))),
                "X''", "X''"
            ]) + ") ON CONFLICT(id) DO UPDATE SET title=excluded.title,kind=excluded.kind,active=excluded.active,"
            "fields_json=excluded.fields_json,layout_json=excluded.layout_json,docx=excluded.docx,pdf_base=excluded.pdf_base;"
        )
        sql.extend(append_blob("document_templates", "docx", doc_id, docx))
        sql.extend(append_blob("document_templates", "pdf_base", doc_id, pdf))
        sql.append(f"UPDATE document_templates SET active=1 WHERE id={sql_text(doc_id)} AND length(docx)={len(docx)} AND length(pdf_base)={len(pdf)};")
    if len(forms) != 6:
        raise ValueError(f"Expected six original forms, found {len(forms)}")
    args.output.write_text("\n".join(sql) + "\n", encoding="utf-8")
    args.output.chmod(0o600)
    print(f"Prepared {len(forms)} private document templates")


if __name__ == "__main__":
    main()
