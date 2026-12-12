"""Grupiranje riječi u blokove (fraze, adrese, ćelije tablice...).

Radi isto za tekstualne PDF-ove i za OCR, jer oboje daju riječi s koordinatama.

Koraci:
1. riječi -> retci (riječi koje se vertikalno preklapaju)
2. retci -> fraze (unutar retka prekid tamo gdje je veliki razmak, npr. između stupaca)
3. fraze -> blokovi (fraze jedna ispod druge, poravnate lijevo, spajaju se,
   npr. više redaka adrese). Čisto brojčane fraze (iznosi, količine) se NE spajaju
   okomito, da stupci u tablici stavki ostanu odvojene ćelije.
"""
from __future__ import annotations

import re
from statistics import median

from .models import Block, Word

# Parametri, izraženi kao višekratnik visine retka. Po potrebi ih se može fino podesiti.
WORD_GAP = 1.0        # razmak između riječi veći od ovoga = nova fraza
LINE_GAP = 0.75       # razmak između redaka manji od ovoga = isti blok
LEFT_ALIGN = 1.2      # koliko lijevi rubovi smiju odstupati da se smatraju poravnatima

_CURRENCY = re.compile(r"\b(EUR|HRK|USD|GBP|CHF|kn|kom|kg|m)\b\.?", re.IGNORECASE)
_NUMERIC = re.compile(r"^[\s\d.,:%€$+\-/()]*\d[\s\d.,:%€$+\-/()]*$")


def _is_numeric(text: str) -> bool:
    """Iznos, količina, datum... (broj, uz eventualnu valutu ili jedinicu mjere)."""
    return bool(_NUMERIC.match(_CURRENCY.sub("", text)))


class _Phrase:
    def __init__(self, words: list[Word]):
        self.words = words
        self.x0 = min(w.x0 for w in words)
        self.y0 = min(w.y0 for w in words)
        self.x1 = max(w.x1 for w in words)
        self.y1 = max(w.y1 for w in words)
        self.text = " ".join(w.text for w in words)
        self.h = median(w.h for w in words)


def _to_lines(words: list[Word]) -> list[list[Word]]:
    lines: list[list[Word]] = []
    for w in sorted(words, key=lambda w: w.cy):
        placed = False
        for line in reversed(lines[-3:]):  # dovoljno je gledati zadnjih par redaka
            ly0 = min(x.y0 for x in line)
            ly1 = max(x.y1 for x in line)
            overlap = min(ly1, w.y1) - max(ly0, w.y0)
            if overlap > 0.5 * min(w.h, ly1 - ly0):
                line.append(w)
                placed = True
                break
        if not placed:
            lines.append([w])
    return lines


def _to_phrases(line: list[Word], splitter=None) -> list[_Phrase]:
    line = sorted(line, key=lambda w: w.x0)
    h = median(w.h for w in line)
    phrases, current = [], [line[0]]
    for prev, w in zip(line, line[1:]):
        crossed = splitter is not None and splitter.vertical_between(
            prev.x1, w.x0, max(prev.y0, w.y0), min(prev.y1, w.y1))
        if w.x0 - prev.x1 > WORD_GAP * h or crossed:
            phrases.append(_Phrase(current))
            current = []
        current.append(w)
    phrases.append(_Phrase(current))
    return phrases


def _should_merge(upper: _Phrase, lower: _Phrase, splitter=None) -> bool:
    h = max(upper.h, lower.h)
    gap = lower.y0 - upper.y1
    if gap < -0.3 * h or gap > LINE_GAP * h:
        return False
    if abs(upper.x0 - lower.x0) > LEFT_ALIGN * h:
        return False
    if _is_numeric(upper.text) or _is_numeric(lower.text):
        return False
    if upper.text.endswith(":") or lower.text.endswith(":"):
        return False  # "Ukupno:", "PDV:"... su oznake polja, svaka za sebe
    if splitter is not None and splitter.horizontal_between(
            upper.y1, lower.y0, max(upper.x0, lower.x0), min(upper.x1, lower.x1)):
        return False  # vodoravna crta tablice između redaka
    return True


def group_words(words: list[Word], img_w: int, img_h: int, splitter=None) -> list[Block]:
    """splitter: LineSplitter (crte tablice dijele okvire) ili None."""
    words = [w for w in words if w.text.strip() and w.h > 0]
    if not words:
        return []

    phrases: list[_Phrase] = []
    for line in _to_lines(words):
        phrases.extend(_to_phrases(line, splitter))
    phrases.sort(key=lambda p: (p.y0, p.x0))

    # union-find: spoji fraze koje su jedna ispod druge
    parent = list(range(len(phrases)))

    def find(i: int) -> int:
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    for i, upper in enumerate(phrases):
        for j in range(i + 1, len(phrases)):
            lower = phrases[j]
            if lower.y0 - upper.y1 > LINE_GAP * max(upper.h, lower.h):
                break  # sortirano po y, dalje su samo još niže fraze
            if _should_merge(upper, lower, splitter):
                # spoji samo s najbližom frazom ispod (ne preskakati retke)
                parent[find(j)] = find(i)
                break

    groups: dict[int, list[_Phrase]] = {}
    for i, p in enumerate(phrases):
        groups.setdefault(find(i), []).append(p)

    blocks: list[Block] = []
    for members in groups.values():
        members.sort(key=lambda p: p.y0)
        all_words = [w for p in members for w in p.words]
        x0 = min(p.x0 for p in members)
        y0 = min(p.y0 for p in members)
        x1 = max(p.x1 for p in members)
        y1 = max(p.y1 for p in members)
        blocks.append(Block(
            id="",
            lines=[p.text for p in members],
            bbox=[round(x0 / img_w, 5), round(y0 / img_h, 5),
                  round(x1 / img_w, 5), round(y1 / img_h, 5)],
            conf=round(sum(w.conf for w in all_words) / len(all_words), 1),
        ))

    # redoslijed čitanja: odozgo prema dolje, slijeva nadesno
    blocks.sort(key=lambda b: (round(b.bbox[1], 2), b.bbox[0]))
    for n, b in enumerate(blocks):
        b.id = f"b{n}"
    return blocks
