"""Postavke OCR-a koje korisnik može mijenjati u sučelju."""
from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field


class OcrSettings(BaseModel):
    # Riječi s manjom pouzdanošću (0-100) se odbacuju. 0 = zadrži sve.
    min_conf: int = Field(0, ge=0, le=100)
    # Izravnaj okomite crte tablice (kad je papir u skeneru proklizao, pa su crte nagnute, a retci ravni).
    deshear: bool = True
    # Račun u boji (sken s markerom ili kemijskom u boji): prije čitanja se boje neutraliziraju,
    # tekst koji je bio ispod markera se zatamni, a rukom nacrtani kružići oko brojeva obrišu.
    # Isključeno: čisti crno-bijeli originali se čitaju bez te obrade.
    color_invoice: bool = False
    # Prije OCR-a obriši linije tablica (crte kroz brojeve zbunjuju OCR).
    remove_lines: bool = True
    # Kako Tesseract čita stranicu:
    #  3 = automatski raspored, 4 = stupci, 6 = jedan blok teksta, 11 = razbacani komadići teksta
    psm: Literal[3, 4, 6, 11] = 3
    # Rezolucija na kojoj se sken čita. Veća = sitna slova bolje, ali sporije.
    dpi: Literal[200, 300, 400] = 400
    # U "brojevima" zamijeni slova koja liče na znamenke (B->8, O->0, l->1...).
    fix_numbers: bool = True
    # Crte tablice dijele okvire: riječi s dvije strane crte se ne spajaju u isti okvir.
    split_at_lines: bool = True
