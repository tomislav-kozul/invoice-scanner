"""Glavni pipeline: PDF -> slike stranica -> riječi (iz PDF teksta ili OCR-om) -> blokovi."""
from __future__ import annotations

import logging
import os
from pathlib import Path

import cv2
import numpy as np
import pdfplumber
import pypdfium2 as pdfium
import pytesseract

from .annotations import clean_scan
from .cleanup import LineSplitter, fix_number, remove_table_lines
from .deskew import deshear, straighten
from .grouping import group_words
from .models import PageResult, Word
from .settings import OcrSettings

log = logging.getLogger(__name__)

OCR_LANG = os.getenv("OCR_LANG", "hrv+eng")
DISPLAY_DPI = 150      # rezolucija slike za prikaz kod tekstualnih PDF-ova
MIN_TEXT_CHARS = 20    # ako PDF stranica ima manje znakova od ovoga, tretira se kao sken
JUNK_CONF = 30         # OCR "riječi" bez slova/brojeva s manjom pouzdanošću su šum (crtice, mrlje)


def _render(pdf: pdfium.PdfDocument, index: int, dpi: int, colour: bool = False) -> np.ndarray:
    """Slika stranice: sivo, ili RGB (colour=True) kad treba prepoznati marker po boji."""
    page = pdf[index]
    bitmap = page.render(scale=dpi / 72, grayscale=not colour)
    img = np.array(bitmap.to_pil().convert("RGB" if colour else "L"))
    page.close()
    return img


def _words_from_pdf_text(plumber_page, img_w: int, img_h: int) -> list[Word]:
    sx = img_w / float(plumber_page.width)
    sy = img_h / float(plumber_page.height)
    words = plumber_page.extract_words(keep_blank_chars=False, use_text_flow=False)
    return [Word(w["text"], w["x0"] * sx, w["top"] * sy, w["x1"] * sx, w["bottom"] * sy) for w in words]


def _words_from_ocr(gray: np.ndarray, s: OcrSettings) -> list[Word]:
    data = pytesseract.image_to_data(
        gray, lang=OCR_LANG, config=f"--oem 1 --psm {s.psm}",
        output_type=pytesseract.Output.DICT,
    )
    words = []
    for i, text in enumerate(data["text"]):
        text = (text or "").strip()
        conf = float(data["conf"][i])
        if not text or conf < 0:
            continue
        if conf < JUNK_CONF and not any(c.isalnum() for c in text):
            continue  # šum: crtice, točkice, mrlje
        if conf < s.min_conf:
            continue
        if s.fix_numbers:
            text = fix_number(text)
        x, y, w, h = data["left"][i], data["top"][i], data["width"][i], data["height"][i]
        words.append(Word(text, x, y, x + w, y + h, conf))
    return words


def process_pdf(pdf_path: Path, out_dir: Path, settings: OcrSettings | None = None,
                on_progress=None) -> list[PageResult]:
    """Obradi cijeli PDF. Slike stranica spremi u out_dir kao page-<n>.jpg.
    on_progress(gotovo, ukupno) se pozove prije svake stranice i na kraju (za traku napretka)."""
    s = settings or OcrSettings()
    out_dir.mkdir(parents=True, exist_ok=True)
    results: list[PageResult] = []

    pdf = pdfium.PdfDocument(str(pdf_path))
    with pdfplumber.open(str(pdf_path)) as plumber:
        total = len(plumber.pages)
        for i, plumber_page in enumerate(plumber.pages):
            if on_progress:
                on_progress(i, total)
            text = plumber_page.extract_text() or ""
            has_text = len(text.strip()) >= MIN_TEXT_CHARS

            if has_text:
                img = _render(pdf, i, DISPLAY_DPI)
                h, w = img.shape
                words = _words_from_pdf_text(plumber_page, w, h)
                source, rotation, shear = "text", 0.0, 0.0
            else:
                if s.color_invoice:
                    img = clean_scan(_render(pdf, i, s.dpi, colour=True))  # bez boja, markera i kružića
                else:
                    img = _render(pdf, i, s.dpi)
                img, rotation = straighten(img)
                shear = 0.0
                if s.deshear:
                    img, shear = deshear(img)
                h, w = img.shape
                ocr_img = remove_table_lines(img) if s.remove_lines else img
                words = _words_from_ocr(ocr_img, s)
                source = "ocr"

            log.info("Stranica %d: %s, %d riječi, rotacija %.2f°", i + 1, source, len(words), rotation)
            cv2.imwrite(str(out_dir / f"page-{i}.jpg"), img, [cv2.IMWRITE_JPEG_QUALITY, 85])
            results.append(PageResult(
                index=i, width=w, height=h, source=source, rotation=rotation, shear=shear,
                blocks=group_words(words, w, h, LineSplitter(img) if s.split_at_lines else None),
                words=[{"text": wd.text,
                        "bbox": [round(wd.x0 / w, 5), round(wd.y0 / h, 5), round(wd.x1 / w, 5), round(wd.y1 / h, 5)],
                        "conf": round(wd.conf, 1)} for wd in words if wd.text.strip()],
            ))
    pdf.close()
    if on_progress:
        on_progress(len(results), len(results))
    return results
