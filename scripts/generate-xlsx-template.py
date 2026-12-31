#!/usr/bin/env python3
"""
Generate a formatted, Google-Sheets-ready .xlsx workbook from a folder of CSV tabs.

Usage:
  python3 scripts/generate-xlsx-template.py \
    --csv-dir templates/french-public-breaches/sheets \
    --out templates/french-public-breaches/french-public-breaches-template.xlsx
"""

import argparse
import csv
from pathlib import Path
from openpyxl import Workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter
from openpyxl.worksheet.datavalidation import DataValidation

HEADER_FILL = PatternFill("solid", fgColor="1C1917")  # Newspaper ink charcoal
HEADER_FONT = Font(name="Inter", size=10, bold=True, color="FAF9F6")
BODY_FONT = Font(name="Inter", size=10, color="1C1917")
MUTED_FONT = Font(name="Inter", size=10, italic=True, color="57534E")
ZEBRA_FILL = PatternFill("solid", fgColor="F5F4F0")
DRAFT_FILL = PatternFill("solid", fgColor="FEF3C7")
ACCENT_FILL = PatternFill("solid", fgColor="FDE8E8")
THIN_BORDER = Border(
    bottom=Side(style="thin", color="E7E5E4"),
    right=Side(style="thin", color="E7E5E4"),
)

TAB_ORDER = ["entries", "sources", "fields", "glossary", "config"]

COLUMN_WIDTHS = {
    "entries": {
        "id": 32,
        "status": 13,
        "date": 13,
        "disclosed_date": 15,
        "title": 44,
        "entity": 28,
        "summary_md": 62,
        "thread_id": 24,
        "thread_label": 30,
        "highlight": 11,
        "image_url": 26,
        "image_alt": 22,
        "image_credit": 22,
        "sector": 24,
        "attack_type": 30,
        "data_exposed": 30,
        "records_exposed": 16,
        "cnil_fine_eur": 15,
    },
    "sources": {
        "entry_id": 32,
        "title": 46,
        "publisher": 20,
        "published_date": 15,
        "url": 52,
        "archive_url": 36,
        "kind": 13,
    },
    "fields": {
        "kind": 11,
        "key": 18,
        "label": 24,
        "unit": 14,
        "format": 15,
        "aggregation": 13,
        "multi": 10,
        "allowed_values": 52,
        "disclaimer": 46,
        "show_in_scoreboard": 18,
        "show_in_card": 14,
    },
    "glossary": {
        "term": 18,
        "aliases": 36,
        "definition_md": 60,
        "url": 38,
    },
    "config": {
        "key": 24,
        "value": 54,
        "notes": 48,
    },
}

WRAP_COLUMNS = {"summary_md", "title", "definition_md", "allowed_values", "disclaimer", "notes", "value"}


def read_csv_rows(path: Path) -> list[list[str]]:
    with path.open("r", encoding="utf-8", newline="") as f:
        return list(csv.reader(f))


def style_sheet(ws, tab_name: str, headers: list[str], data_rows: list[list[str]], metric_cols: set[str] | None = None):
    ws.freeze_panes = "A2"
    ws.views.sheetView[0].showGridLines = True
    metric_cols = metric_cols or set()

    # Header row
    ws.row_dimensions[1].height = 24
    for col_idx, h in enumerate(headers, start=1):
        cell = ws.cell(row=1, column=col_idx, value=h)
        cell.fill = HEADER_FILL
        cell.font = HEADER_FONT
        cell.alignment = Alignment(vertical="center", horizontal="left")

    # Data rows
    status_idx = headers.index("status") if "status" in headers else -1
    for r_offset, row in enumerate(data_rows, start=2):
        is_draft = status_idx >= 0 and len(row) > status_idx and row[status_idx].strip().lower() == "draft"
        for col_idx, val in enumerate(row, start=1):
            col_name = headers[col_idx - 1]
            # Preserve numeric values for metric columns defined in fields.csv
            parsed_val = val
            if col_name in metric_cols and val.strip().isdigit():
                parsed_val = int(val.strip())

            cell = ws.cell(row=r_offset, column=col_idx, value=parsed_val)
            cell.font = MUTED_FONT if (tab_name == "config" and col_name == "notes") else BODY_FONT
            cell.border = THIN_BORDER
            if is_draft:
                cell.fill = DRAFT_FILL
            elif r_offset % 2 == 1:
                cell.fill = ZEBRA_FILL

            cell.alignment = Alignment(
                vertical="top",
                horizontal="right" if isinstance(parsed_val, int) else "left",
                wrap_text=col_name in WRAP_COLUMNS,
            )
            if isinstance(parsed_val, int):
                cell.number_format = "#,##0"

    # Column widths & autofilter
    widths = COLUMN_WIDTHS.get(tab_name, {})
    for col_idx, h in enumerate(headers, start=1):
        letter = get_column_letter(col_idx)
        ws.column_dimensions[letter].width = widths.get(h, 20)

    if headers:
        last_col = get_column_letter(len(headers))
        last_row = max(len(data_rows) + 1, 2)
        ws.auto_filter.ref = f"A1:{last_col}{last_row}"


def add_dropdown(ws, col_letter: str, formula: str, max_row: int = 500, allow_blank: bool = True):
    dv = DataValidation(type="list", formula1=formula, allow_blank=allow_blank)
    dv.promptTitle = "Valeur autorisée"
    ws.add_data_validation(dv)
    dv.add(f"{col_letter}2:{col_letter}{max_row}")


def build_workbook(csv_dir: Path, out_path: Path):
    wb = Workbook()
    wb.remove(wb.active)

    # Read fields first so we can wire single-select facet dropdowns and numeric metric formatting dynamically
    fields_rows = read_csv_rows(csv_dir / "fields.csv")
    fields_headers = fields_rows[0]
    single_facets: dict[str, list[str]] = {}
    metric_cols: set[str] = set()
    for row in fields_rows[1:]:
        rec = dict(zip(fields_headers, row))
        if rec.get("kind") == "facet" and rec.get("multi", "").lower() != "true" and rec.get("allowed_values"):
            single_facets[rec["key"]] = [v.strip() for v in rec["allowed_values"].split(",") if v.strip()]
        elif rec.get("kind") == "metric" and rec.get("key"):
            metric_cols.add(rec["key"])

    sheets_meta: dict[str, list[str]] = {}
    for tab in TAB_ORDER:
        csv_path = csv_dir / f"{tab}.csv"
        if not csv_path.exists():
            continue
        rows = read_csv_rows(csv_path)
        headers, data_rows = rows[0], rows[1:]
        ws = wb.create_sheet(title=tab)
        style_sheet(ws, tab, headers, data_rows, metric_cols=metric_cols if tab == "entries" else None)
        sheets_meta[tab] = headers

    # Add optional quick-capture inbox tab (ready to link with a Google Form)
    inbox_ws = wb.create_sheet(title="inbox")
    inbox_headers = ["captured_at", "title_hint", "entity", "source_url", "quick_notes", "processed"]
    inbox_sample = [[
        "2026-12-31",
        "Exemple : lien capturé depuis le téléphone",
        "Organisme X",
        "https://www.cnil.fr/",
        "Brouillon rapide via Google Form ou copier-coller — à promouvoir dans l'onglet entries + sources.",
        "false",
    ]]
    style_sheet(inbox_ws, "inbox", inbox_headers, inbox_sample)
    for idx, w in enumerate([15, 36, 24, 42, 54, 12], start=1):
        inbox_ws.column_dimensions[get_column_letter(idx)].width = w
    add_dropdown(inbox_ws, "F", '"true,false"')

    # Data validations on entries
    if "entries" in sheets_meta:
        ws = wb["entries"]
        h = sheets_meta["entries"]
        if "status" in h:
            add_dropdown(ws, get_column_letter(h.index("status") + 1), '"published,draft,archived"', allow_blank=False)
        if "highlight" in h:
            add_dropdown(ws, get_column_letter(h.index("highlight") + 1), '"true,false"')
        for facet_key, vals in single_facets.items():
            if facet_key in h:
                joined = ",".join(vals)
                if len(joined) < 240:
                    add_dropdown(ws, get_column_letter(h.index(facet_key) + 1), f'"{joined}"')

    # Data validations on sources (including live lookup to entries!A2:A500)
    if "sources" in sheets_meta:
        ws = wb["sources"]
        h = sheets_meta["sources"]
        if "entry_id" in h:
            add_dropdown(ws, get_column_letter(h.index("entry_id") + 1), "=entries!$A$2:$A$500", allow_blank=False)
        if "kind" in h:
            add_dropdown(ws, get_column_letter(h.index("kind") + 1), '"official,press,technical,legal"')

    # Data validations on fields
    if "fields" in sheets_meta:
        ws = wb["fields"]
        h = sheets_meta["fields"]
        if "kind" in h:
            add_dropdown(ws, get_column_letter(h.index("kind") + 1), '"metric,facet"', allow_blank=False)
        if "format" in h:
            add_dropdown(ws, get_column_letter(h.index("format") + 1), '"count,number,compact,currency_eur,currency_usd,percent"')
        if "aggregation" in h:
            add_dropdown(ws, get_column_letter(h.index("aggregation") + 1), '"count,sum,max,latest"')
        for bool_col in ("multi", "show_in_scoreboard", "show_in_card"):
            if bool_col in h:
                add_dropdown(ws, get_column_letter(h.index(bool_col) + 1), '"true,false"')

    out_path.parent.mkdir(parents=True, exist_ok=True)
    wb.save(out_path)
    print(f"Generated workbook: {out_path} ({len(wb.sheetnames)} tabs: {', '.join(wb.sheetnames)})")


def main():
    parser = argparse.ArgumentParser(description="Generate a Google-Sheets-ready .xlsx template from CSV tabs.")
    parser.add_argument("--csv-dir", required=True, type=Path)
    parser.add_argument("--out", required=True, type=Path)
    args = parser.parse_args()
    build_workbook(args.csv_dir, args.out)


if __name__ == "__main__":
    main()
