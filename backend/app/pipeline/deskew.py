"""Ispravljanje nakošenih skenova (deskew) i okrenutih stranica (90/180/270)."""
from __future__ import annotations

import logging
import re

import cv2
import numpy as np
import pytesseract

log = logging.getLogger(__name__)


def _rotate(img: np.ndarray, angle: float, border: int = 255) -> np.ndarray:
    """Rotira sliku oko središta; povećava platno da se ništa ne odreže."""
    h, w = img.shape[:2]
    m = cv2.getRotationMatrix2D((w / 2, h / 2), angle, 1.0)
    cos, sin = abs(m[0, 0]), abs(m[0, 1])
    nw, nh = int(h * sin + w * cos), int(h * cos + w * sin)
    m[0, 2] += nw / 2 - w / 2
    m[1, 2] += nh / 2 - h / 2
    return cv2.warpAffine(img, m, (nw, nh), flags=cv2.INTER_LINEAR,
                          borderMode=cv2.BORDER_CONSTANT, borderValue=border)


def _profile_score(binary: np.ndarray, angle: float) -> float:
    """Kad su retci teksta vodoravni, zbroj po redovima ima oštre skokove."""
    rot = _rotate(binary, angle, border=0)
    rows = rot.sum(axis=1, dtype=np.float64)
    return float(np.sum(np.diff(rows) ** 2))


def detect_skew(gray: np.ndarray, max_angle: float = 10.0) -> float:
    """Vraća kut (u stupnjevima) za koji treba zarotirati sliku da tekst bude ravan."""
    scale = 1000 / max(gray.shape)
    small = cv2.resize(gray, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA) if scale < 1 else gray
    _, binary = cv2.threshold(small, 0, 255, cv2.THRESH_BINARY_INV + cv2.THRESH_OTSU)
    if binary.mean() < 0.5:  # prazna stranica
        return 0.0

    # grubo pa fino pretraživanje
    coarse = np.arange(-max_angle, max_angle + 0.01, 0.5)
    best = max(coarse, key=lambda a: _profile_score(binary, a))
    fine = np.arange(best - 0.5, best + 0.51, 0.05)
    best = max(fine, key=lambda a: _profile_score(binary, a))
    return float(round(best, 2))


def detect_orientation(gray: np.ndarray) -> int:
    """Koristi Tesseract OSD da otkrije je li stranica okrenuta za 90/180/270°.

    Vraća kut za rotaciju (0, 90, 180, 270). Ako OSD ne uspije ili nije siguran, vraća 0.
    """
    try:
        osd = pytesseract.image_to_osd(gray, config="--psm 0")
    except pytesseract.TesseractError as e:
        log.info("OSD nije uspio (premalo teksta?): %s", e)
        return 0
    rot = re.search(r"Rotate: (\d+)", osd)
    conf = re.search(r"Orientation confidence: ([\d.]+)", osd)
    if not rot or not conf:
        return 0
    angle, confidence = int(rot.group(1)), float(conf.group(1))
    if angle and confidence < 2.0:
        log.info("OSD predlaže %d° ali je nesiguran (%.2f), preskačem", angle, confidence)
        return 0
    return angle


def straighten(gray: np.ndarray, use_osd: bool = True) -> tuple[np.ndarray, float]:
    """Okrene stranicu u pravi smjer i ispravi nagib. Vraća (slika, ukupna rotacija)."""
    total = 0.0
    if use_osd:
        osd_angle = detect_orientation(gray)
        if osd_angle:
            # Tesseract "Rotate: X" = rotiraj X° u smjeru kazaljke na satu
            code = {90: cv2.ROTATE_90_CLOCKWISE, 180: cv2.ROTATE_180,
                    270: cv2.ROTATE_90_COUNTERCLOCKWISE}[osd_angle]
            gray = cv2.rotate(gray, code)
            total += osd_angle

    skew = detect_skew(gray)
    if abs(skew) >= 0.1:
        gray = _rotate(gray, skew)
        total += skew
    return gray, total


def detect_shear(gray: np.ndarray) -> float | None:
    """Nagib okomitih crta tablice u stupnjevima (+ = crta ide udesno prema dnu), ili None ako ih nema.

    Kad papir u skeneru malo prokliže, retci su ravni, a okomite crte nagnute (stranica je
    "paralelogram"). To se ne ispravlja rotacijom nego vodoravnim pomakom (shear).
    """
    from .cleanup import line_masks  # izbjegni kružni import

    h = gray.shape[0]
    _, vert = line_masks(gray)
    n, labels, stats, _ = cv2.connectedComponentsWithStats(vert)
    angles, weights = [], []
    for i in range(1, n):
        if stats[i, cv2.CC_STAT_HEIGHT] < h * 0.15:
            continue  # samo duge crte
        ys, xs = np.nonzero(labels == i)
        k = np.polyfit(ys, xs, 1)[0]
        angles.append(float(np.degrees(np.arctan(k))))
        weights.append(len(ys))
    if not angles:
        return None
    order = np.argsort(angles)  # ponderirani medijan: otporan na pokoju krivo izmjerenu crtu
    cum = np.cumsum(np.array(weights)[order])
    return angles[order[np.searchsorted(cum, cum[-1] / 2)]]


def deshear(gray: np.ndarray) -> tuple[np.ndarray, float]:
    """Učini okomite crte tablice okomitima, a retke ostavi vodoravnima. Vraća (slika, nagib u °)."""
    angle = detect_shear(gray)
    if angle is None or abs(angle) < 0.1 or abs(angle) > 5:
        return gray, 0.0
    h, w = gray.shape
    k = np.tan(np.radians(angle))
    # x' = x - k * (y - h/2): sredina stranice ostaje na mjestu
    m = np.float32([[1, -k, k * h / 2], [0, 1, 0]])
    out = cv2.warpAffine(gray, m, (w, h), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_CONSTANT, borderValue=255)
    log.info("Izravnavanje okomitih crta: %.2f°", angle)
    return out, angle
