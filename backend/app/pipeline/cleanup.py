"""Čišćenje slike prije OCR-a i popravci prepoznatog teksta."""
from __future__ import annotations

import re

import cv2
import numpy as np


def remove_table_lines(gray: np.ndarray) -> np.ndarray:
    """Pronađe duge vodoravne i okomite crte (rubove tablice) i obriše ih (oboji u bijelo).

    Slova su kratka, pa ih morfološko "otvaranje" s dugim tankim elementom ne dira;
    ostaju samo crte duže od ~1/40 širine/visine stranice.
    """
    bw = cv2.adaptiveThreshold(gray, 255, cv2.ADAPTIVE_THRESH_MEAN_C, cv2.THRESH_BINARY_INV, 25, 15)
    h, w = gray.shape
    horiz = cv2.morphologyEx(bw, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_RECT, (max(40, w // 40), 1)))
    vert = cv2.morphologyEx(bw, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_RECT, (1, max(40, h // 40))))
    lines = cv2.dilate(horiz | vert, np.ones((5, 5), np.uint8))
    out = gray.copy()
    out[lines > 0] = 255
    return out


# Slova koja OCR često pročita umjesto znamenki
_DIGIT_LOOKALIKES = str.maketrans({"O": "0", "o": "0", "D": "0", "Q": "0", "B": "8", "l": "1", "I": "1",
                                   "S": "5", "s": "5", "Z": "2", "z": "2", "G": "6"})
_DIGITISH = re.compile(r"^[\d.,\-]*$")


def fix_number(token: str) -> str:
    """'9.425,B4' -> '9.425,84', '30|.601,33' -> '30.601,33'.

    Dira samo riječi koje su većinom znamenke i imaju točku ili zarez (iznosi, datumi).
    """
    digits = sum(c.isdigit() for c in token)
    if digits < 2 or digits / len(token) < 0.6:
        return token
    if not any(c in ".," for c in token):
        # samo iznosi i datumi (imaju točku ili zarez); šifre i lotovi poput "B40178" ostaju netaknuti
        return token
    fixed = token.replace("|", "").translate(_DIGIT_LOOKALIKES)  # "|" je obično ostatak crte tablice
    return fixed if _DIGITISH.match(fixed) else token
