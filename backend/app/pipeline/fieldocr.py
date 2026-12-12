"""Ponovno čitanje samo jednog okvira polja (npr. količina u kružiću, "B1" uz crtu tablice).

OCR cijele stranice griješi kod sitnih polja jer ih vidi zajedno s crtama tablice, rukom
nacrtanim kružićima i susjednim tekstom. Ovdje se izreže samo okvir polja, poveća,
očisti (tanke crte, kružići i mrlje otpadnu) i pročita kao jedan redak teksta.
Tekst se ne mijenja ni na koji način, vraća se točno ono što OCR pročita.
"""
from __future__ import annotations

import os

import cv2
import numpy as np
import pytesseract

from .fieldtypes import TYPES, WHITELIST, candidate_score, list_whitelist, normalize

OCR_LANG = os.getenv("OCR_LANG", "hrv+eng")
SCALE = 3            # povećanje izreza prije čišćenja
INK_THRESHOLD = 120  # tamnije od ovoga je tinta (otisnuti tekst); svijetli kružići i sjene otpadaju
LINE_HEIGHT = 48     # visina retka teksta (px) koju dobije Tesseract
# bez rječnika: čita znak po znak, ne "pogađa" riječi (B1 ne postaje neka riječ)
CONFIG = "--oem 1 -c load_system_dawg=0 -c load_freq_dawg=0"


def _ink_mask(gray: np.ndarray, inner: tuple[int, int, int, int] | None = None) -> np.ndarray | None:
    """Maska otisnutog teksta u izrezu, bez crta tablice, kružića i mrlja.
    inner = sam okvir polja unutar izreza (bez dodanog ruba): znak čija sredina je izvan njega otpada."""
    big = cv2.resize(gray, None, fx=SCALE, fy=SCALE, interpolation=cv2.INTER_CUBIC)
    _, ink = cv2.threshold(big, INK_THRESHOLD, 255, cv2.THRESH_BINARY_INV)
    ink = cv2.morphologyEx(ink, cv2.MORPH_OPEN, np.ones((5, 5), np.uint8))  # tanki potezi (kemijska) nestanu

    n, labels, stats, _ = cv2.connectedComponentsWithStats(ink)
    h, w = ink.shape
    core, outer = [], []
    for i in range(1, n):
        x, y, cw, ch, area = stats[i]
        if area < 60:
            continue  # mrlja
        if cw > w * 0.9 or ch > h * 0.95:
            continue  # crta preko cijelog izreza
        if ch > 4 * cw:
            continue  # komad okomite crte
        if x == 0 or y == 0 or x + cw >= w or y + ch >= h:
            continue  # dira rub izreza: dio susjednog teksta, crte ili kružića
        cx, cy = (x + cw / 2) / SCALE, (y + ch / 2) / SCALE
        if inner is None or (inner[0] <= cx <= inner[2] and inner[1] <= cy <= inner[3]):
            core.append(i)
        else:
            outer.append(i)
    # Znak koji je većim dijelom u dodanom rubu ostaje samo ako je tik uz znak u okviru
    # (dio istog broja, npr. "2" od "20"); udaljeni znak je iz susjednog polja (npr. "0" od šifre).
    keep_ids = list(core)
    for i in outer:
        x, y, cw, ch, _ = stats[i]
        for j in core:
            X, Y, CW, CH, _ = stats[j]
            gap = max(X - (x + cw), x - (X + CW))
            if gap < 0.5 * max(ch, CH) and min(y + ch, Y + CH) > max(y, Y):
                keep_ids.append(i)
                break
    keep = np.zeros_like(ink)
    for i in keep_ids:
        keep[labels == i] = 255
    return keep if keep.any() else None


def _lines(mask: np.ndarray) -> list[tuple[int, int]]:
    """Retci teksta u maski (po vodoravnoj projekciji)."""
    rows = mask.any(axis=1)
    lines, start = [], None
    for y, on in enumerate(rows):
        if on and start is None:
            start = y
        elif not on and start is not None:
            lines.append((start, y))
            start = None
    if start is not None:
        lines.append((start, len(rows)))
    return [(a, b) for a, b in lines if b - a > 6]


def _pad(bbox: list[float]) -> list[float]:
    """Malo proširi okvir, da se znak na rubu okvira ne odreže napola.
    Znakovi susjednih polja koji tako uđu u izrez diraju rub izreza i otpadnu (vidi _ink_mask)."""
    px, py = 0.006, 0.003
    return [bbox[0] - px, bbox[1] - py, bbox[2] + px, bbox[3] + py]


def read_region(page_img: np.ndarray, bbox: list[float], whitelist: str = "") -> tuple[str, float]:
    """Pročitaj tekst u okviru [x0, y0, x1, y1] (normalizirano 0-1). Vraća (tekst, pouzdanost 0-100).
    whitelist = jedini znakovi koje OCR smije pročitati (npr. samo znamenke za količinu)."""
    h, w = page_img.shape[:2]
    orig = bbox
    bbox = _pad(bbox)
    x0, y0 = max(0, int(bbox[0] * w)), max(0, int(bbox[1] * h))
    x1, y1 = min(w, int(np.ceil(bbox[2] * w))), min(h, int(np.ceil(bbox[3] * h)))
    inner = (orig[0] * w - x0, orig[1] * h - y0, orig[2] * w - x0, orig[3] * h - y0)
    if x1 - x0 < 3 or y1 - y0 < 3:
        return "", 0.0
    mask = _ink_mask(page_img[y0:y1, x0:x1], inner)
    if mask is None:
        return "", 0.0
    lines = _lines(mask)
    if not lines:
        return "", 0.0
    ys, xs = np.nonzero(mask)
    crop = mask[ys.min():ys.max() + 1, xs.min():xs.max() + 1]
    line_h = max(b - a for a, b in lines)
    crop = cv2.resize(crop, None, fx=LINE_HEIGHT / line_h, fy=LINE_HEIGHT / line_h, interpolation=cv2.INTER_AREA)
    img = cv2.copyMakeBorder(255 - crop, 25, 25, 25, 25, cv2.BORDER_CONSTANT, value=255)
    psm = 7 if len(lines) == 1 else 6
    config = f"{CONFIG} --psm {psm}"
    if whitelist:
        config += f" -c tessedit_char_whitelist={whitelist}"
    data = pytesseract.image_to_data(img, lang=OCR_LANG, config=config,
                                     output_type=pytesseract.Output.DICT)
    toks = [(t.strip(), float(c)) for t, c in zip(data["text"], data["conf"]) if t.strip() and float(c) >= 0]
    # šum bez slova i znamenki (crtice, navodnici od ostataka crta) se ne čita kao tekst
    toks = [(t, c) for t, c in toks if any(ch.isalnum() for ch in t) or c >= 60]
    if not toks:
        return "", 0.0
    return " ".join(t for t, _ in toks), sum(c for _, c in toks) / len(toks)


def _inside(word: dict, box: list[float]) -> bool:
    x0, y0, x1, y1 = word["bbox"]
    ix = min(x1, box[2]) - max(x0, box[0])
    iy = min(y1, box[3]) - max(y0, box[1])
    return ix > 0 and iy > 0 and ix * iy >= 0.5 * max((x1 - x0) * (y1 - y0), 1e-9)


def read_fields(page_img: np.ndarray | None, fields: dict[str, list[list[float]]], words: list[dict],
                types: dict[str, dict] | None = None) -> dict[str, dict]:
    """Za svako polje usporedi čitanje cijele stranice i ponovno čitanje izreza; uzmi najbolje.

    Ako polje ima tip (broj, iznos, datum, popis), izrez se čita još jednom samo s dopuštenim znakovima,
    a od svih čitanja se uzme ono koje se najbolje uklapa u tip. Vraća za svako polje
    {"value": vrijednost, "raw": što je OCR pročitao, "status": ok | changed | doubt}.
    page_img = None: tekstualni PDF, čitaju se samo riječi stranice.
    """
    types = types or {}
    out = {}
    for key, boxes in fields.items():
        t = types.get(key) or {}
        kind = t.get("type", "text") if t.get("type") in TYPES else "text"
        options = t.get("options") or []
        wl = list_whitelist(options) if kind == "list" else WHITELIST.get(kind, "")
        raws = []
        for box in boxes:
            page_words = [w for w in words if _inside(w, box)]
            page_text = " ".join(w["text"] for w in page_words)
            page_conf = sum(w.get("conf", 0) for w in page_words) / len(page_words) if page_words else 0.0
            if page_img is None:
                raws.append(page_text)
                continue
            crop_text, crop_conf = read_region(page_img, box)
            if kind == "text":
                raws.append(crop_text if crop_text and crop_conf > page_conf else page_text)
                continue
            cands = [(page_text, page_conf), (crop_text, crop_conf)]
            if wl:
                cands.append(read_region(page_img, box, wl))
            cands = [c for c in cands if c[0]] or [("", 0.0)]
            raws.append(max(cands, key=lambda c: candidate_score(kind, c[0], c[1], options))[0])
        raw = " ".join(r for r in raws if r)
        value, status = normalize(kind, raw, options)
        out[key] = {"value": value, "raw": raw, "status": status}
    return out
