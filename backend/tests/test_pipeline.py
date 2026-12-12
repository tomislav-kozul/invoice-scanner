"""Testovi pipelinea na generiranim računima.  Pokretanje: pytest (iz mape backend)."""
from pathlib import Path

import cv2
import numpy as np
import pytest
from fastapi.testclient import TestClient

from app.pipeline.deskew import _rotate, detect_skew
from app.pipeline.extract import process_pdf
from app.pipeline.grouping import group_words
from app.pipeline.models import Word
from tests.make_samples import make_scanned_pdf, make_text_pdf


@pytest.fixture(scope="session")
def samples(tmp_path_factory) -> Path:
    d = tmp_path_factory.mktemp("samples")
    make_text_pdf(d / "racun_tekst.pdf")
    make_scanned_pdf(d / "racun_tekst.pdf", d / "racun_sken.pdf", angle=2.5)
    return d


def _texts(pages):
    return [b.text for p in pages for b in p.blocks]


def test_grouping_splits_columns_and_merges_address():
    h = 10
    words = [
        # adresa u dva retka -> jedan blok
        Word("Ulica", 0, 0, 40, h), Word("1", 45, 0, 50, h),
        Word("Zagreb", 0, 13, 50, 13 + h),
        # dva iznosa u istom retku, daleko -> dva bloka
        Word("12,00", 300, 0, 340, h), Word("15,00", 400, 0, 440, h),
        # broj ispod broja -> ne spaja se
        Word("13,00", 300, 13, 340, 13 + h),
    ]
    texts = sorted(b.text for b in group_words(words, 1000, 1000))
    assert texts == sorted(["Ulica 1\nZagreb", "12,00", "15,00", "13,00"])


def test_detect_skew_recovers_angle(samples):
    img = np.full((1400, 1000), 255, np.uint8)
    for y in range(100, 1300, 40):
        cv2.putText(img, "Lorem ipsum dolor sit amet 123,45", (60, y), cv2.FONT_HERSHEY_SIMPLEX, 1, 0, 2)
    skewed = _rotate(img, -3.0)
    assert detect_skew(skewed) == pytest.approx(3.0, abs=0.2)


def test_text_pdf(samples, tmp_path):
    pages = process_pdf(samples / "racun_tekst.pdf", tmp_path)
    assert pages[0].source == "text"
    texts = _texts(pages)
    address = [t for t in texts if "Ulica Žrtava fašizma 12" in t]
    assert address and "10000 Zagreb" in address[0]
    assert "156,00 EUR" in texts
    assert "42,00" in texts and "77,80" in texts


def test_scanned_pdf(samples, tmp_path):
    pages = process_pdf(samples / "racun_sken.pdf", tmp_path)
    p = pages[0]
    assert p.source == "ocr"
    assert abs(p.rotation - 2.5) < 0.5 or abs(p.rotation + 2.5) < 0.5
    joined = "\n".join(_texts(pages))
    for expected in ["2026-0458", "156,00", "12345678901", "HR1210010051863000160"]:
        assert expected in joined, f"'{expected}' nije pronađen u OCR-u"
    assert (tmp_path / "page-0.jpg").is_file()


def test_api_upload(samples, tmp_path, monkeypatch):
    import app.main as main
    monkeypatch.setattr(main, "DOCS_DIR", tmp_path / "docs")
    client = TestClient(main.app)
    with open(samples / "racun_tekst.pdf", "rb") as f:
        r = client.post("/api/documents", files={"file": ("racun.pdf", f, "application/pdf")})
    assert r.status_code == 200, r.text
    doc = r.json()
    assert doc["pages"][0]["blocks"]
    img = client.get(doc["pages"][0]["image_url"])
    assert img.status_code == 200 and img.headers["content-type"] == "image/jpeg"
    assert client.post("/api/documents", files={"file": ("x.pdf", b"nije pdf", "application/pdf")}).status_code == 400


def test_fix_number():
    from app.pipeline.cleanup import fix_number
    assert fix_number("9.425,B4") == "9.425,84"
    assert fix_number("30|.601,33") == "30.601,33"
    assert fix_number("1O.00") == "10.00"
    assert fix_number("Gross") == "Gross"      # riječi se ne diraju
    assert fix_number("HR00") == "HR00"        # premalo znamenki u omjeru
    assert fix_number("2026-0458") == "2026-0458"
    assert fix_number("B40178") == "B40178"    # lot ostaje kakav je
    assert fix_number("B1") == "B1"


def test_remove_table_lines_keeps_text():
    from app.pipeline.cleanup import remove_table_lines
    img = np.full((800, 800), 255, np.uint8)
    cv2.putText(img, "12345", (100, 400), cv2.FONT_HERSHEY_SIMPLEX, 2, 0, 4)
    cv2.line(img, (0, 200), (799, 200), 0, 3)      # vodoravna crta
    cv2.line(img, (600, 0), (600, 799), 0, 3)      # okomita crta
    out = remove_table_lines(img)
    assert out[200, 50] == 255 and out[100, 600] == 255          # crte nestale
    assert (out[340:410, 100:300] < 128).sum() > 500              # tekst ostao


def test_api_reprocess_with_settings(samples, tmp_path, monkeypatch):
    import json
    import app.main as main
    monkeypatch.setattr(main, "DOCS_DIR", tmp_path / "docs")
    client = TestClient(main.app)
    with open(samples / "racun_sken.pdf", "rb") as f:
        r = client.post("/api/documents", files={"file": ("sken.pdf", f, "application/pdf")},
                        data={"settings": json.dumps({"psm": 6, "dpi": 200})})
    assert r.status_code == 200, r.text
    doc = r.json()
    assert doc["settings"]["psm"] == 6 and doc["settings"]["dpi"] == 200
    r2 = client.post(f"/api/documents/{doc['id']}/reprocess", json={"min_conf": 95, "remove_lines": False})
    assert r2.status_code == 200, r2.text
    assert r2.json()["settings"]["min_conf"] == 95
    assert all(b["conf"] >= 95 for b in r2.json()["pages"][0]["blocks"])  # slabije riječi odbačene
    assert client.post(f"/api/documents/{doc['id']}/reprocess", json={"psm": 99}).status_code == 422


def test_templates_and_items_api(samples, tmp_path, monkeypatch):
    import app.main as main
    monkeypatch.setattr(main, "DOCS_DIR", tmp_path / "docs")
    monkeypatch.setattr(main, "TEMPLATES_DIR", tmp_path / "templates")
    client = TestClient(main.app)
    assert client.get("/api/templates").json() == []
    tpl = {"supplier": "Instrumentation Laboratory", "anchor_field": "sifra",
           "anchor": {"bbox": [0.1, 0.4, 0.2, 0.41], "shape": "999999999", "text": "066701267"},
           "fields": {"sifra": [[0, 0, 0.1, 0.01]], "opis": [[0.2, 0, 0.5, 0.02]]}}
    created = client.post("/api/templates", json=tpl).json()
    assert created["id"] and client.get("/api/templates").json()[0]["supplier"] == "Instrumentation Laboratory"
    tpl["fields"]["iznos"] = [[0.7, 0, 0.8, 0.01]]
    assert "iznos" in client.put(f"/api/templates/{created['id']}", json=tpl).json()["fields"]
    assert client.post("/api/templates", json={**tpl, "supplier": ""}).status_code == 422

    with open(samples / "racun_tekst.pdf", "rb") as f:
        doc = client.post("/api/documents", files={"file": ("r.pdf", f, "application/pdf")}).json()
    assert doc["pages"][0]["words"][0]["bbox"]
    assert client.get(f"/api/documents/{doc['id']}/items").json()["items"] == []
    payload = {"template_id": created["id"], "items": [{"values": {"sifra": "066701267"}}], "cursor": None}
    client.put(f"/api/documents/{doc['id']}/items", json=payload)
    assert client.get(f"/api/documents/{doc['id']}/items").json() == payload
    client.delete(f"/api/templates/{created['id']}")
    assert client.get("/api/templates").json() == []


def test_field_types():
    from app.pipeline.fieldtypes import normalize

    assert normalize("number", "2n") == ("2", "changed")
    assert normalize("amount", "5.607,00") == ("5.607,00", "ok")
    assert normalize("amount", "§.607,00")[1] == "doubt"  # možda fali znamenka
    assert normalize("date", "01.08,2027") == ("01.08.2027", "changed")
    assert normalize("date", "91.08.2027")[1] == "doubt"
    for raw in ("Bl", "BL", "BI", "81"):
        assert normalize("list", raw, ["B1", "B2"]) == ("B1", "changed")
    assert normalize("list", "B2", ["B1", "B2"]) == ("B2", "ok")
    assert normalize("list", "", ["B1"]) == ("B1", "changed")  # zadana vrijednost
    assert normalize("list", "XYZ", ["B1"])[1] == "doubt"
    assert normalize("text", "Bl") == ("Bl", "ok")  # tekst se ne mijenja


def test_lines_split_blocks():
    import numpy as np
    from app.pipeline.cleanup import LineSplitter
    from app.pipeline.grouping import group_words
    from app.pipeline.models import Word

    img = np.full((1000, 1000), 255, np.uint8)
    img[100:900, 148:151] = 0  # okomita crta tablice između "8" i šifre
    words = [Word("8", 120, 400, 140, 430, 95), Word("0009803219", 158, 400, 300, 430, 95)]
    assert len(group_words(words, 1000, 1000)) == 1                    # bez crta: razmak je mali, spoji se
    assert len(group_words(words, 1000, 1000, LineSplitter(img))) == 2  # crta ih dijeli


def test_deshear():
    import numpy as np
    import cv2
    from app.pipeline.deskew import deshear, detect_shear

    img = np.full((2000, 1500), 255, np.uint8)
    for x in (200, 700, 1200):  # okomite crte nagnute ~0.8°
        cv2.line(img, (x, 100), (x + 25, 1900), 0, 3)
    cv2.line(img, (100, 1000), (1400, 1000), 0, 3)  # vodoravna crta ostaje vodoravna
    assert 0.6 < detect_shear(img) < 1.0
    out, angle = deshear(img)
    assert abs(detect_shear(out)) < 0.1
    rows = np.nonzero((out[:, 300:1100] < 128).mean(axis=1) > 0.9)[0]
    assert len(rows) and rows.max() - rows.min() < 6  # vodoravna crta i dalje ravna


def test_progress(samples, tmp_path):
    calls = []
    pages = process_pdf(samples / "racun_sken.pdf", tmp_path, on_progress=lambda d, t: calls.append((d, t)))
    n = len(pages)
    assert calls[0] == (0, n) and calls[-1] == (n, n)


def test_export_xlsx(samples, tmp_path, monkeypatch):
    import io
    from openpyxl import load_workbook
    import app.main as main
    monkeypatch.setattr(main, "DOCS_DIR", tmp_path / "docs")
    client = TestClient(main.app)
    with open(samples / "racun_tekst.pdf", "rb") as f:
        doc = client.post("/api/documents", files={"file": ("račun.pdf", f, "application/pdf")}).json()
    client.put(f"/api/documents/{doc['id']}/items", json={
        "header": {"broj_racuna": {"value": "R-123"}},
        "items": [{"page": 0, "values": {"kolicina": "2", "sifra": "066701100", "pdv": "B1"}}]})
    r = client.get(f"/api/documents/{doc['id']}/export.xlsx")
    assert r.status_code == 200
    wb = load_workbook(io.BytesIO(r.content))
    assert wb.sheetnames == ["Zaglavlje", "Stavke"]
    assert ["Broj računa", "R-123"] in [[c.value for c in row] for row in wb["Zaglavlje"].iter_rows()]
    row = [c.value for c in wb["Stavke"][2]]
    assert row[:3] == [1, "2", "066701100"] and row[-1] == 1


def test_documents_list_and_csv(samples, tmp_path, monkeypatch):
    import app.main as main
    monkeypatch.setattr(main, "DOCS_DIR", tmp_path / "docs")
    client = TestClient(main.app)
    ids = []
    for _ in range(3):
        with open(samples / "racun_tekst.pdf", "rb") as f:
            ids.append(client.post("/api/documents", files={"file": ("račun.pdf", f, "application/pdf")}).json()["id"])
    client.put(f"/api/documents/{ids[0]}/items", json={
        "header": {"dobavljac": {"value": "IL"}, "broj_racuna": {"value": "R-1"}},
        "items": [{"page": 0, "values": {"kolicina": "2", "iznos": "5,00"}}]})
    r = client.get("/api/documents?page=1&size=2").json()
    assert r["total"] == 3 and len(r["documents"]) == 2
    first = {d["id"]: d for d in client.get("/api/documents?size=10").json()["documents"]}[ids[0]]
    assert first["supplier"] == "IL" and first["items"] == 1 and first["status"] == "u tijeku"

    csv = client.get(f"/api/documents/{ids[0]}/export.csv")
    assert csv.status_code == 200
    text = csv.content.decode("utf-8-sig")
    lines = text.strip().splitlines()
    assert lines[0].startswith("Dobavljač;") and "IL;" in lines[1] and "5,00" in lines[1]
    # izvoz označi dokument kao izvezen, a kasnije spremanje stavki to ne briše
    client.put(f"/api/documents/{ids[0]}/items", json={"items": []})
    first = {d["id"]: d for d in client.get("/api/documents?size=10").json()["documents"]}[ids[0]]
    assert first["status"] == "izvezeno"
