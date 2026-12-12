"""FastAPI aplikacija: upload PDF-a, obrada i posluživanje rezultata."""
from __future__ import annotations

import json
import logging
import os
import time
import uuid
from pathlib import Path
from urllib.parse import quote

import cv2
from fastapi import FastAPI, Form, HTTPException, UploadFile
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import FileResponse, Response
from fastapi.staticfiles import StaticFiles

from pydantic import BaseModel, Field, ValidationError

from .export import build_csv, build_xlsx
from .pipeline.extract import process_pdf
from .pipeline.fieldocr import read_fields
from .pipeline.settings import OcrSettings

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")

DATA_DIR = Path(os.getenv("DATA_DIR", Path(__file__).resolve().parents[2] / "data"))
DOCS_DIR = DATA_DIR / "documents"
TEMPLATES_DIR = DATA_DIR / "templates"
FRONTEND_DIR = Path(os.getenv("FRONTEND_DIR", Path(__file__).resolve().parents[2] / "frontend" / "dist"))
MAX_UPLOAD_MB = 50

app = FastAPI(title="Invoice Scanner")


def _doc_dir(doc_id: str) -> Path:
    try:
        uuid.UUID(doc_id)
    except ValueError:
        raise HTTPException(404, "Dokument ne postoji")
    d = DOCS_DIR / doc_id
    if not d.is_dir():
        raise HTTPException(404, "Dokument ne postoji")
    return d


@app.get("/api/health")
def health():
    return {"status": "ok"}


# Napredak obrade u tijeku: oznaka posla (zadaje preglednik) -> {"done": stranice gotove, "total": ukupno}
PROGRESS: dict[str, dict] = {}


@app.get("/api/progress/{job}")
def get_progress(job: str):
    return PROGRESS.get(job, {"done": 0, "total": 0})


async def _process(doc_dir: Path, filename: str, settings: OcrSettings, job: str | None = None) -> dict:
    """Obradi original.pdf iz mape dokumenta i spremi result.json."""
    started = time.perf_counter()

    def on_progress(done: int, total: int):
        if job:
            PROGRESS[job] = {"done": done, "total": total}

    try:
        pages = await run_in_threadpool(process_pdf, doc_dir / "original.pdf", doc_dir, settings, on_progress)
    except Exception as e:  # noqa: BLE001
        logging.exception("Obrada nije uspjela")
        raise HTTPException(422, f"Obrada PDF-a nije uspjela: {e}")
    finally:
        PROGRESS.pop(job or "", None)

    doc_id = doc_dir.name
    version = int(time.time() * 1000)  # da preglednik ne prikaže staru sliku iz cachea
    result = {
        "id": doc_id,
        "filename": filename,
        "settings": settings.model_dump(),
        "seconds": round(time.perf_counter() - started, 1),
        "pages": [
            {**p.to_dict(), "image_url": f"/api/documents/{doc_id}/pages/{p.index}/image?v={version}"}
            for p in pages
        ],
    }
    (doc_dir / "result.json").write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8")
    return result


def _parse_settings(raw: str | None) -> OcrSettings:
    try:
        return OcrSettings.model_validate_json(raw) if raw else OcrSettings()
    except ValidationError as e:
        raise HTTPException(400, f"Neispravne postavke: {e}")


@app.get("/api/settings/defaults")
def default_settings():
    return OcrSettings().model_dump()


@app.post("/api/documents")
async def upload_document(file: UploadFile, settings: str | None = Form(None), job: str | None = Form(None)):
    ocr_settings = _parse_settings(settings)
    data = await file.read()
    if len(data) > MAX_UPLOAD_MB * 1024 * 1024:
        raise HTTPException(413, f"Datoteka je veća od {MAX_UPLOAD_MB} MB")
    if not data.startswith(b"%PDF"):
        raise HTTPException(400, "Datoteka nije PDF")

    doc_id = str(uuid.uuid4())
    doc_dir = DOCS_DIR / doc_id
    doc_dir.mkdir(parents=True)
    (doc_dir / "original.pdf").write_bytes(data)
    return await _process(doc_dir, file.filename or "dokument.pdf", ocr_settings, job)


@app.post("/api/documents/{doc_id}/reprocess")
async def reprocess_document(doc_id: str, settings: OcrSettings, job: str | None = None):
    """Ponovno obradi već učitani PDF s drugim postavkama (bez ponovnog uploada)."""
    doc_dir = _doc_dir(doc_id)
    previous = json.loads((doc_dir / "result.json").read_text(encoding="utf-8"))
    return await _process(doc_dir, previous.get("filename", "dokument.pdf"), settings, job)


# ---------------------------------------------------------------------------
# Predlošci stavki (po dobavljaču)
# ---------------------------------------------------------------------------

class Template(BaseModel):
    supplier: str = Field(min_length=1)       # naziv dobavljača
    name: str = ""                            # opcionalni opis predloška
    anchor_field: str                         # polje po kojem se traži početak stavke (npr. šifra)
    # sidro: bbox riječi-sidra u izvornoj stavci (normalizirano) i "oblik" teksta (9 = znamenka, A = slovo)
    anchor: dict
    # za svako polje popis okvira RELATIVNO na gornji lijevi kut sidra: [dx0, dy0, dx1, dy1]
    fields: dict[str, list[list[float]]]
    # tip polja: {"kolicina": {"type": "number"}, "pdv": {"type": "list", "options": ["B1", "B2"]}}
    types: dict[str, dict] = {}


def _template_path(template_id: str) -> Path:
    try:
        uuid.UUID(template_id)
    except ValueError:
        raise HTTPException(404, "Predložak ne postoji")
    return TEMPLATES_DIR / f"{template_id}.json"


@app.get("/api/templates")
def list_templates():
    if not TEMPLATES_DIR.is_dir():
        return []
    items = [json.loads(p.read_text(encoding="utf-8")) for p in TEMPLATES_DIR.glob("*.json")]
    return sorted(items, key=lambda t: (t["supplier"].lower(), t.get("created", 0)))


@app.post("/api/templates")
def create_template(tpl: Template):
    TEMPLATES_DIR.mkdir(parents=True, exist_ok=True)
    data = {"id": str(uuid.uuid4()), "created": int(time.time()), **tpl.model_dump()}
    _template_path(data["id"]).write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
    return data


@app.put("/api/templates/{template_id}")
def update_template(template_id: str, tpl: Template):
    path = _template_path(template_id)
    if not path.is_file():
        raise HTTPException(404, "Predložak ne postoji")
    old = json.loads(path.read_text(encoding="utf-8"))
    data = {"id": template_id, "created": old.get("created"), "updated": int(time.time()), **tpl.model_dump()}
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
    return data


@app.delete("/api/templates/{template_id}")
def delete_template(template_id: str):
    path = _template_path(template_id)
    if path.is_file():
        path.unlink()
    return {"ok": True}


# ---------------------------------------------------------------------------
# Stavke dodane na dokumentu (da se ne izgube kod osvježavanja stranice)
# ---------------------------------------------------------------------------

@app.get("/api/documents/{doc_id}/items")
def get_items(doc_id: str):
    path = _doc_dir(doc_id) / "items.json"
    if not path.is_file():
        return {"template_id": None, "items": [], "cursor": None}
    return json.loads(path.read_text(encoding="utf-8"))


@app.put("/api/documents/{doc_id}/items")
def save_items(doc_id: str, payload: dict):
    path = _doc_dir(doc_id) / "items.json"
    old = _read_saved(path.parent)
    # ključevi koje preglednik ne šalje (npr. kad je dokument izvezen) ostaju sačuvani
    path.write_text(json.dumps({**old, **payload}, ensure_ascii=False, indent=2), encoding="utf-8")
    return {"ok": True}


def _read_saved(doc_dir: Path) -> dict:
    path = doc_dir / "items.json"
    return json.loads(path.read_text(encoding="utf-8")) if path.is_file() else {}


def _mark_exported(doc_dir: Path, saved: dict):
    saved = {**saved, "exported_at": int(time.time())}
    (doc_dir / "items.json").write_text(json.dumps(saved, ensure_ascii=False, indent=2), encoding="utf-8")


def _status(saved: dict) -> str:
    if saved.get("exported_at"):
        return "izvezeno"
    if saved.get("items") or any((v or {}).get("value") for v in (saved.get("header") or {}).values()):
        return "u tijeku"
    return "novo"


@app.get("/api/documents")
def list_documents(page: int = 1, size: int = 10):
    """Učitani računi, najnoviji prvi, po stranicama (paginacija)."""
    size = max(1, min(size, 100))
    docs = []
    templates = {t.stem: t for t in TEMPLATES_DIR.glob("*.json")} if TEMPLATES_DIR.is_dir() else {}
    for d in DOCS_DIR.glob("*/result.json") if DOCS_DIR.is_dir() else []:
        doc_dir = d.parent
        pdf = doc_dir / "original.pdf"
        docs.append((pdf.stat().st_mtime if pdf.is_file() else d.stat().st_mtime, doc_dir))
    docs.sort(key=lambda x: x[0], reverse=True)
    total = len(docs)
    out = []
    for created, doc_dir in docs[(page - 1) * size: page * size]:
        result = json.loads((doc_dir / "result.json").read_text(encoding="utf-8"))
        saved = _read_saved(doc_dir)
        header = saved.get("header") or {}
        supplier = (header.get("dobavljac") or {}).get("value", "")
        tpl_id = saved.get("template_id")
        if not supplier and tpl_id in templates:
            supplier = json.loads(templates[tpl_id].read_text(encoding="utf-8")).get("supplier", "")
        out.append({
            "id": doc_dir.name,
            "filename": result.get("filename", ""),
            "created": int(created),
            "pages": len(result.get("pages", [])),
            "supplier": supplier,
            "invoice_no": (header.get("broj_racuna") or {}).get("value", ""),
            "items": len(saved.get("items") or []),
            "status": _status(saved),
            "exported_at": saved.get("exported_at"),
        })
    return {"total": total, "page": page, "size": size, "documents": out}


class ReadFieldsRequest(BaseModel):
    page: int
    fields: dict[str, list[list[float]]]   # polje -> okviri (normalizirano 0-1)
    types: dict[str, dict] = {}            # polje -> tip (vidi pipeline/fieldtypes.py)


@app.post("/api/documents/{doc_id}/read-fields")
async def read_item_fields(doc_id: str, req: ReadFieldsRequest):
    """Ponovno pročitaj samo okvire polja jedne stavke (preciznije od OCR-a cijele stranice)."""
    doc_dir = _doc_dir(doc_id)
    result = json.loads((doc_dir / "result.json").read_text(encoding="utf-8"))
    if not 0 <= req.page < len(result["pages"]):
        raise HTTPException(404, "Stranica ne postoji")
    page = result["pages"][req.page]
    img = None  # tekstualni PDF: tekst iz PDF-a je već točan, samo se svede na tip polja
    if page["source"] == "ocr":
        img = cv2.imread(str(doc_dir / f"page-{req.page}.jpg"), cv2.IMREAD_GRAYSCALE)
    fields = await run_in_threadpool(read_fields, img, req.fields, page.get("words", []), req.types)
    return {"fields": fields}


@app.get("/api/documents/{doc_id}/export.xlsx")
def export_document(doc_id: str):
    """Excel s podacima dokumenta: 1. list zaglavlje, 2. list stavke."""
    doc_dir = _doc_dir(doc_id)
    result = json.loads((doc_dir / "result.json").read_text(encoding="utf-8"))
    items_path = doc_dir / "items.json"
    saved = json.loads(items_path.read_text(encoding="utf-8")) if items_path.is_file() else {}
    filename = result.get("filename", "dokument.pdf")
    data = build_xlsx(filename, saved)
    _mark_exported(doc_dir, saved)
    return Response(data, media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                    headers={"Content-Disposition": _disposition(filename, "xlsx")})


def _disposition(filename: str, ext: str) -> str:
    stem = Path(filename).stem or "racun"
    ascii_name = stem.encode("ascii", "ignore").decode() or "racun"
    return f'attachment; filename="{ascii_name}.{ext}"; filename*=UTF-8\'\'{quote(stem)}.{ext}'


@app.get("/api/documents/{doc_id}/export.csv")
def export_document_csv(doc_id: str):
    """CSV sa stavkama (podaci zaglavlja su ponovljeni u svakom retku), za Excel s ; i UTF-8."""
    doc_dir = _doc_dir(doc_id)
    result = json.loads((doc_dir / "result.json").read_text(encoding="utf-8"))
    saved = _read_saved(doc_dir)
    filename = result.get("filename", "dokument.pdf")
    data = build_csv(saved)
    _mark_exported(doc_dir, saved)
    return Response(data, media_type="text/csv; charset=utf-8",
                    headers={"Content-Disposition": _disposition(filename, "csv")})


@app.get("/api/documents/{doc_id}")
def get_document(doc_id: str):
    return json.loads((_doc_dir(doc_id) / "result.json").read_text(encoding="utf-8"))


@app.get("/api/documents/{doc_id}/pages/{index}/image")
def get_page_image(doc_id: str, index: int):
    path = _doc_dir(doc_id) / f"page-{index}.jpg"
    if not path.is_file():
        raise HTTPException(404, "Stranica ne postoji")
    return FileResponse(path, media_type="image/jpeg")


# Izgrađeni frontend (u Dockeru) poslužuje se s iste adrese.
if FRONTEND_DIR.is_dir():
    app.mount("/", StaticFiles(directory=FRONTEND_DIR, html=True), name="frontend")
