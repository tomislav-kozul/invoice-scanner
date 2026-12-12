"""Export dokumenta u Excel: 1. list zaglavlje, 2. list stavke."""
from __future__ import annotations

import csv
import io

from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill

# isti redoslijed i nazivi kao u sučelju (frontend/src/items/fields.js)
HEADER_FIELDS = [
    ("dobavljac", "Dobavljač"),
    ("oib", "OIB / PDV broj dobavljača"),
    ("broj_racuna", "Broj računa"),
    ("datum_racuna", "Datum računa"),
    ("datum_dospijeca", "Datum dospijeća"),
    ("valuta", "Valuta"),
    ("osnovica", "Osnovica (bez PDV-a)"),
    ("pdv", "Iznos PDV-a"),
    ("ukupno", "Ukupno za platiti"),
]
ITEM_FIELDS = [
    ("kolicina", "Količina"),
    ("sifra", "Šifra"),
    ("lot", "Lot / serija"),
    ("opis", "Opis"),
    ("datum_isteka", "Datum isteka"),
    ("jed_cijena", "Jed. cijena"),
    ("jedinica", "Jedinica"),
    ("iznos", "Iznos"),
    ("pdv", "PDV"),
]

_BOLD = Font(bold=True)
_FILL = PatternFill("solid", fgColor="DDEBF7")


def _head_row(ws, labels: list[str]):
    ws.append(labels)
    for c in ws[ws.max_row]:
        c.font, c.fill = _BOLD, _FILL


def _autowidth(ws):
    for col in ws.columns:
        width = max(len(str(c.value or "")) for c in col)
        ws.column_dimensions[col[0].column_letter].width = min(max(10, width + 2), 60)


def build_xlsx(filename: str, saved: dict) -> bytes:
    """saved = sadržaj items.json dokumenta ({header, items, ...})."""
    wb = Workbook()
    ws = wb.active
    ws.title = "Zaglavlje"
    _head_row(ws, ["Polje", "Vrijednost"])
    header = saved.get("header") or {}
    for key, label in HEADER_FIELDS:
        ws.append([label, (header.get(key) or {}).get("value", "")])
    ws.append([])
    ws.append(["Datoteka", filename])
    _autowidth(ws)

    ws = wb.create_sheet("Stavke")
    _head_row(ws, ["Rb."] + [label for _, label in ITEM_FIELDS] + ["Stranica"])
    for n, item in enumerate(saved.get("items") or [], 1):
        values = item.get("values") or {}
        ws.append([n] + [values.get(key, "") for key, _ in ITEM_FIELDS] + [item.get("page", 0) + 1])
    ws.freeze_panes = "A2"
    _autowidth(ws)

    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


def build_csv(saved: dict) -> bytes:
    """Jedan redak po stavci; podaci zaglavlja su na početku svakog retka. ; kao razdjelnik (hrvatski Excel)."""
    header = saved.get("header") or {}
    head_values = [(header.get(key) or {}).get("value", "") for key, _ in HEADER_FIELDS]
    buf = io.StringIO()
    w = csv.writer(buf, delimiter=";")
    w.writerow([label for _, label in HEADER_FIELDS] + ["Rb."] + [label for _, label in ITEM_FIELDS] + ["Stranica"])
    items = saved.get("items") or []
    for n, item in enumerate(items, 1):
        values = item.get("values") or {}
        w.writerow(head_values + [n] + [values.get(key, "") for key, _ in ITEM_FIELDS] + [item.get("page", 0) + 1])
    if not items:
        w.writerow(head_values)
    return ("\ufeff" + buf.getvalue()).encode("utf-8")  # BOM: Excel prepozna UTF-8 (č, ć, š, ž)
