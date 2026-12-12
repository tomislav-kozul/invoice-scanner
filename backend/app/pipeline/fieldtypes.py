"""Tipovi polja predloška: korisnik u predlošku kaže što polje sadrži, pa se OCR rezultat svede na to.

- text   : tekst točno kako ga OCR pročita (zadano)
- number : broj, npr. količina ("2n" -> "2")
- amount : iznos, npr. "5.607,00"
- date   : datum, uvijek kao dd.mm.gggg
- list   : jedna od zadanih vrijednosti (npr. B1, B2); uzme se najsličnija pročitanom tekstu

normalize() vraća (vrijednost, status): ok = pročitano je točno to, changed = pročitano je
svedeno na tip (npr. maknuto slovo), doubt = pročitano se ne uklapa dobro, treba provjeriti.
"""
from __future__ import annotations

import re

TYPES = ("text", "number", "amount", "date", "list")

# znakovi koje OCR smije vidjeti kod čitanja izreza (za list se slažu iz zadanih vrijednosti)
WHITELIST = {
    "number": "0123456789,.",
    "amount": "0123456789,.-",
    "date": "0123456789./-",
}

# znakovi koje OCR često zamijeni jedan za drugi (velika slova, jer se uspoređuje bez obzira na veličinu)
_LOOKALIKE = ["1LI|!J", "0OD", "5S", "8B", "2Z", "6G"]
_GROUP = {ch: i for i, grp in enumerate(_LOOKALIKE) for ch in grp}


def _sub_cost(a: str, b: str) -> float:
    if a == b:
        return 0.0
    ga, gb = _GROUP.get(a), _GROUP.get(b)
    return 0.3 if ga is not None and ga == gb else 1.0


def distance(a: str, b: str) -> float:
    """Udaljenost dva teksta (Levenshtein), zamjena sličnih znakova (l/1, O/0, B/8...) je jeftina."""
    a, b = _key(a), _key(b)
    prev = [float(j) for j in range(len(b) + 1)]
    for i, ca in enumerate(a, 1):
        cur = [float(i)]
        for j, cb in enumerate(b, 1):
            cur.append(min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + _sub_cost(ca, cb)))
        prev = cur
    return prev[-1]


def _key(s: str) -> str:
    return re.sub(r"\s+", "", s).upper()


def list_whitelist(options: list[str]) -> str:
    chars = {ch for o in options for ch in o if not ch.isspace()}
    # dodaj i znakove koji im sliče, da OCR ne mora "pogoditi" baš zadani znak
    for ch in list(chars):
        g = _GROUP.get(ch.upper())
        if g is not None:
            chars.update(_LOOKALIKE[g].replace("|", "").replace("!", ""))
    return "".join(sorted(chars))


def _status(value: str, raw: str) -> str:
    return "ok" if _key(value) == _key(raw) else "changed"


def normalize(kind: str, raw: str, options: list[str] | None = None) -> tuple[str, str]:
    raw = (raw or "").strip()
    if kind == "number":
        nums = re.findall(r"\d+(?:[.,]\d+)*", raw)
        if not nums:
            return "", "doubt" if raw else "ok"
        return nums[0], ("doubt" if len(nums) > 1 else _status(nums[0], raw))

    if kind == "amount":
        s = re.sub(r"[^0-9.,\-]", "", raw).strip(".,")
        s = ("-" if s.startswith("-") else "") + s.replace("-", "")
        if not re.search(r"\d", s):
            return "", "doubt" if raw else "ok"
        # nepoznat znak u iznosu (npr. "§" umjesto 5) znači da možda fali znamenka
        junk = re.sub(r"[0-9.,\-\s€]|EUR|HRK|KN", "", raw.upper())
        ok = not junk and re.fullmatch(r"-?\d{1,3}(?:[.,]?\d{3})*(?:[.,]\d{1,2})?", s)
        return s, (_status(s, raw) if ok else "doubt")

    if kind == "date":
        groups = re.findall(r"\d+", raw)
        if len(groups) == 1 and len(groups[0]) == 8:  # 01082027
            g = groups[0]
            groups = [g[:2], g[2:4], g[4:]]
        if len(groups) < 3:
            return raw, "doubt" if raw else "ok"
        if len(groups[0]) == 4:  # 2027-08-01
            y, m, d = groups[:3]
        else:
            d, m, y = groups[:3]
        if len(y) == 2:
            y = "20" + y
        value = f"{int(d):02d}.{int(m):02d}.{y}"
        valid = 1 <= int(d) <= 31 and 1 <= int(m) <= 12 and len(y) == 4
        return value, (_status(value, raw) if valid else "doubt")

    if kind == "list":
        opts = [o.strip() for o in (options or []) if o.strip()]
        if not opts:
            return raw, "ok"
        if not raw:
            return opts[0], "changed"  # ništa nije pročitano: zadana (prva) vrijednost
        scored = sorted((distance(raw, o) / max(len(_key(o)), 1), i, o) for i, o in enumerate(opts))
        score, _, best = scored[0]
        tie = len(scored) > 1 and scored[1][0] - score < 0.15
        if score > 0.5 or tie:
            return best, "doubt"
        return best, _status(best, raw)

    return raw, "ok"


def candidate_score(kind: str, raw: str, conf: float, options: list[str] | None = None) -> tuple:
    """Koje od više čitanja istog okvira je najbolje za taj tip (veće = bolje)."""
    value, status = normalize(kind, raw, options)
    rank = {"ok": 2, "changed": 1, "doubt": 0}[status] if value else -1
    if kind == "list" and value and raw:
        return rank, -distance(raw, value), conf
    return rank, conf
