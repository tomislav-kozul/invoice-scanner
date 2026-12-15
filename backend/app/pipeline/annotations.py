"""Uklanjanje oznaka koje knjigovođe dodaju na račun prije skeniranja: markeri i kružići.

Markeri (zeleni, žuti, rozi...) i kemijska u boji su obojeni, a otisnuti tekst je crn.
Zato se skenirana stranica prvo pretvori u sivo tako da se za svaki piksel uzme najsvjetliji
kanal boje: obojena pozadina markera postane gotovo bijela, a crni tekst ostane crn.
Ono što od markera ostane (sjena, rub) se izravna s pozadinom, pa tekst ispod markera
postane jednako taman kao ostali tekst.

Rukom nacrtani kružići (oko količine i sl.) se prepoznaju po obliku: tanka zatvorena crta
puno veća od slova, s tekstom unutra. Takav prsten se izbriše, tekst unutra ostaje.

Tekst koji je bio ispod markera nakon toga ostane siv (marker ga je zasjenio), pa se na kraju
samo unutar površina markera pojača kontrast: taj tekst postane crn, a ostatak markera bijel.
Ostatak stranice se ne dira.

Sve ovo radi samo kad je u postavkama uključeno "Račun u boji".
"""
from __future__ import annotations

import cv2
import numpy as np


def _background(channel: np.ndarray, k: int) -> np.ndarray:
    """Pozadina kanala: tekst (tanji od k) se zatvori, ostane papir i marker."""
    bg = cv2.morphologyEx(channel, cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_RECT, (k, k)))
    return cv2.medianBlur(bg, 21)


def remove_marker(rgb: np.ndarray) -> np.ndarray:
    """RGB sken -> sivo u kojem su marker i kemijska u boji nestali, a tekst je crn.

    Svaki kanal boje se podijeli svojom pozadinom (papir i marker postanu bijeli), pa se uzme
    najsvjetliji kanal: crni tekst je taman u svim kanalima i ostane, a kemijska u boji je svijetla
    barem u jednom kanalu i nestane."""
    k = max(31, (rgb.shape[1] // 80) | 1)          # ~40 px na 400 DPI: šire od poteza slova
    flat = [cv2.divide(rgb[:, :, c], _background(rgb[:, :, c], k), scale=255) for c in range(3)]
    return np.maximum(np.maximum(flat[0], flat[1]), flat[2])


def marker_areas(rgb: np.ndarray) -> np.ndarray:
    """Maska površina markera: obojeni dijelovi stranice, zajedno s tekstom unutar njih."""
    sat = cv2.cvtColor(rgb, cv2.COLOR_RGB2HSV)[:, :, 1]
    mask = (sat > 50).astype(np.uint8)
    return cv2.morphologyEx(mask, cv2.MORPH_CLOSE, np.ones((25, 25), np.uint8))  # rupe = slova u markeru


PAPER = 235.0   # svjetlije od ovoga (nakon neutralizacije) je papir
MIN_SPAN = 40   # ako u markeru nema ničeg tamnijeg od papira za barem ovoliko, nema teksta: ne dirati


def darken_marked_text(gray: np.ndarray, areas: np.ndarray) -> np.ndarray:
    """Tekst ispod markera je nakon neutralizacije siv (~150-180), a ostali tekst crn (~50).
    Za svaku površinu markera posebno: njen najtamniji tekst postane crn, papir bijel, između linearno.
    Izvan markera se ništa ne mijenja."""
    out = gray.copy()
    n, labels, stats, _ = cv2.connectedComponentsWithStats(areas, 8)
    for i in range(1, n):
        x, y, w, h, area = stats[i]
        if area < 2000:
            continue  # mrlja, ne marker
        region = labels[y:y + h, x:x + w] == i
        patch = out[y:y + h, x:x + w]
        vals = patch[region].astype(np.float32)
        lo = float(np.percentile(vals, 1))
        if PAPER - lo < MIN_SPAN:
            continue
        patch[region] = np.clip((vals - lo) / (PAPER - lo) * 255.0, 0, 255).astype(np.uint8)
    return out


def char_height(gray: np.ndarray) -> float:
    """Tipična visina slova u pikselima."""
    ink = (gray < 160).astype(np.uint8)
    _, _, st, _ = cv2.connectedComponentsWithStats(ink, 8)
    heights = [h for (_, _, _, h, a) in st[1:] if a > 20 and h < gray.shape[0] // 20]
    return float(np.median(heights)) if heights else 30.0


def remove_rings(gray: np.ndarray, th: float) -> np.ndarray:
    """Izbriši rukom nacrtane kružiće (prstenove) oko teksta. Slova, crte tablice i okviri ostaju.

    Kružić je velika cjelina tinte (puno viša od slova) kojoj je tinta uz vanjski rub, a unutra je tekst.
    Briše se samo tinta te cjeline uz njen vanjski rub; slova unutra su zasebne cjeline i ostaju."""
    ink = (gray < 170).astype(np.uint8)
    # potez kemijske zna biti isprekidan: zatvori male rupe
    joined = cv2.morphologyEx(ink, cv2.MORPH_CLOSE, np.ones((5, 5), np.uint8))
    n, labels, stats, _ = cv2.connectedComponentsWithStats(joined, 8)
    out = gray.copy()
    band = max(6, int(0.4 * th))
    shrink = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * band + 1, 2 * band + 1))
    for i in range(1, n):
        x, y, w, h, _ = stats[i]
        if h < 1.8 * th or w < 1.8 * th or h > 12 * th or w > 30 * th:
            continue  # premalo (slovo) ili preveliko (okvir stranice)
        comp = ((labels[y:y + h, x:x + w] == i) & (ink[y:y + h, x:x + w] == 1)).astype(np.uint8)
        total = int(comp.sum())
        if total == 0:
            continue
        # tiskani okvir ili crta tablice: neki redak ili stupac je skoro cijeli tinta
        if comp.sum(axis=1).max() > 0.7 * w or comp.sum(axis=0).max() > 0.7 * h:
            continue
        hull = np.zeros_like(comp)
        cv2.fillConvexPoly(hull, cv2.convexHull(cv2.findNonZero(comp)), 1)
        if total > 0.35 * hull.sum():
            continue  # puno tinte: blok teksta ili debelo slovo, a ne tanki prsten
        inner = cv2.erode(hull, shrink)
        ring = (comp == 1) & (inner == 0)
        if ring.sum() < 0.5 * total:
            continue  # većina tinte mora biti uz rub (prsten), ne u sredini
        if ((ink[y:y + h, x:x + w] == 1) & (inner == 1) & (comp == 0)).sum() < 0.02 * inner.sum():
            continue  # unutra nema teksta (npr. veliko tiskano slovo O): ne dirati
        out[y:y + h, x:x + w][ring] = 255
    return out


def clean_scan(rgb: np.ndarray) -> np.ndarray:
    """Skenirana stranica (RGB) -> sivo bez boja, markera i kružića, spremno za OCR."""
    gray = remove_marker(rgb)
    gray = remove_rings(gray, char_height(gray))
    return darken_marked_text(gray, marker_areas(rgb))
