"""Zajedničke strukture podataka za pipeline."""
from __future__ import annotations

from dataclasses import dataclass, field, asdict


@dataclass
class Word:
    """Jedna riječ s koordinatama u pikselima slike stranice."""
    text: str
    x0: float
    y0: float
    x1: float
    y1: float
    conf: float = 100.0  # pouzdanost OCR-a (0-100); za tekstualni PDF uvijek 100

    @property
    def h(self) -> float:
        return self.y1 - self.y0

    @property
    def cy(self) -> float:
        return (self.y0 + self.y1) / 2


@dataclass
class Block:
    """Grupa riječi koja zajedno čini jednu cjelinu (adresa, iznos, ćelija...)."""
    id: str
    lines: list[str]
    bbox: list[float]  # [x0, y0, x1, y1], normalizirano 0-1 prema veličini slike
    conf: float

    @property
    def text(self) -> str:
        return "\n".join(self.lines)

    def to_dict(self) -> dict:
        d = asdict(self)
        d["text"] = self.text
        return d


@dataclass
class PageResult:
    index: int
    width: int   # širina slike u pikselima
    height: int
    source: str  # "text" (PDF ima tekst) ili "ocr" (skenirano)
    rotation: float  # koliko je stupnjeva stranica zarotirana (deskew + orijentacija)
    blocks: list[Block] = field(default_factory=list)
    shear: float = 0.0  # za koliko su stupnjeva izravnane okomite crte tablice
    # pojedinačne riječi (normalizirano 0-1); koriste se za izrezivanje polja stavki po predlošku
    words: list[dict] = field(default_factory=list)

    def to_dict(self) -> dict:
        return {
            "index": self.index,
            "width": self.width,
            "height": self.height,
            "source": self.source,
            "rotation": round(self.rotation, 2),
            "shear": round(self.shear, 2),
            "blocks": [b.to_dict() for b in self.blocks],
            "words": self.words,
        }
