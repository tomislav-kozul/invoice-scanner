"""Generira testne račune: jedan tekstualni PDF i jedan "skenirani" (slika, nakošena, sa šumom).

Pokretanje:  python -m tests.make_samples <izlazna_mapa>
"""
from __future__ import annotations

import io
import sys
from pathlib import Path

import cv2
import numpy as np
import pypdfium2 as pdfium
from PIL import Image
from reportlab.lib.pagesizes import A4
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen import canvas

FONT_CANDIDATES = [
    "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
    "C:/Windows/Fonts/arial.ttf",
]


def _font() -> str:
    for path in FONT_CANDIDATES:
        if Path(path).exists():
            pdfmetrics.registerFont(TTFont("Body", path))
            return "Body"
    raise RuntimeError("Nema TTF fonta s hrvatskim znakovima")


def make_text_pdf(path: Path) -> None:
    font = _font()
    c = canvas.Canvas(str(path), pagesize=A4)
    w, h = A4

    def t(x, y, s, size=10):
        c.setFont(font, size)
        c.drawString(x, h - y, s)

    def tr(x, y, s, size=10):  # desno poravnato
        c.setFont(font, size)
        c.drawRightString(x, h - y, s)

    t(50, 60, "Đuro Čavić d.o.o.", 14)
    t(50, 76, "Ulica Žrtava fašizma 12")
    t(50, 89, "10000 Zagreb")
    t(50, 102, "OIB: 12345678901")

    t(350, 60, "Kupac:", 10)
    t(350, 76, "Računovodstvo Šimić j.d.o.o.")
    t(350, 89, "Ćirilometodska 3")
    t(350, 102, "21000 Split")

    t(50, 160, "RAČUN br. 2026-0458", 16)
    t(50, 185, "Datum računa: 03.12.2026")
    t(300, 185, "Datum dospijeća: 17.12.2026")

    y = 230
    for x, s in [(50, "Opis"), (300, "Kol."), (360, "Cijena"), (440, "Iznos")]:
        t(x, y, s)
    c.line(50, h - y - 5, 545, h - y - 5)
    items = [
        ("Uredski papir A4, 500 listova", "10", "4,20", "42,00"),
        ("Toner HP 85A crni", "2", "38,90", "77,80"),
        ("Usluga dostave", "1", "5,00", "5,00"),
    ]
    for i, (opis, kol, cij, izn) in enumerate(items):
        yy = y + 22 + i * 18
        t(50, yy, opis)
        tr(325, yy, kol)
        tr(405, yy, cij)
        tr(490, yy, izn)

    t(330, 340, "Ukupno bez PDV-a:")
    tr(545, 340, "124,80 EUR")
    t(330, 356, "PDV 25%:")
    tr(545, 356, "31,20 EUR")
    t(330, 376, "UKUPNO ZA PLATITI:", 11)
    tr(545, 376, "156,00 EUR", 11)

    t(50, 440, "IBAN: HR1210010051863000160")
    t(50, 455, "Poziv na broj: HR00 2026-0458")
    c.save()


def make_scanned_pdf(text_pdf: Path, path: Path, angle: float = 2.5, dpi: int = 200) -> None:
    pdf = pdfium.PdfDocument(str(text_pdf))
    img = np.array(pdf[0].render(scale=dpi / 72, grayscale=True).to_pil().convert("L"))
    pdf.close()

    hh, ww = img.shape
    m = cv2.getRotationMatrix2D((ww / 2, hh / 2), angle, 1.0)
    img = cv2.warpAffine(img, m, (ww, hh), borderValue=255)
    rng = np.random.default_rng(42)
    noise = rng.normal(0, 12, img.shape)
    img = np.clip(img.astype(np.float64) * 0.95 + 8 + noise, 0, 255).astype(np.uint8)
    img = cv2.GaussianBlur(img, (3, 3), 0)

    buf = io.BytesIO()
    Image.fromarray(img).save(buf, format="PDF", resolution=dpi)
    path.write_bytes(buf.getvalue())


if __name__ == "__main__":
    out = Path(sys.argv[1] if len(sys.argv) > 1 else "samples")
    out.mkdir(parents=True, exist_ok=True)
    make_text_pdf(out / "racun_tekst.pdf")
    make_scanned_pdf(out / "racun_tekst.pdf", out / "racun_sken.pdf")
    print("Gotovo:", out.resolve())
