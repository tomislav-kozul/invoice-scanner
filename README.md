# Invoice Scanner

Alat za čitanje ulaznih računa (PDF) bez AI-ja: učita PDF, ispravi nakošene skenove,
prepozna tekst (OCR) i grupira ga u blokove. Klik na obojeni okvir kopira tekst bloka.

Ovo je prvi korak. Kasnije dolaze: dodjela polja klikom, mapiranje stavki,
predlošci po dobavljaču i izvoz XML-a za SVAM OperaOpus.

## Pokretanje (preporučeno: Docker)

Potrebno je samo **Docker Desktop** (mora biti upaljen, ikona kitića u traci dolje desno).

1. Otvori PowerShell u mapi projekta (`invoice-scanner`).
2. Pokreni:

   ```powershell
   docker compose up --build
   ```

   Prvi put traje nekoliko minuta (skida Python, Node i Tesseract). Kasnije je brzo.
3. U pregledniku otvori **http://localhost:8000**
4. Klikni *Učitaj PDF račun*, odaberi PDF. Klik na okvir kopira tekst, zalijepi s Ctrl+V.

Gašenje: u istom prozoru `Ctrl+C`, ili `docker compose down`.

Učitani računi i rezultati spremaju se u mapu `data/documents` (nije u gitu).

## Struktura projekta

```
backend/                 Python (FastAPI)
  app/main.py            API: upload PDF-a, slike stranica, rezultat
  app/pipeline/
    extract.py           PDF -> slika -> riječi (tekst iz PDF-a ili Tesseract OCR)
    deskew.py            okretanje stranice (90/180°) i ispravljanje nagiba
    grouping.py          grupiranje riječi u blokove (fraze, adrese, ćelije)
    models.py            strukture podataka
  tests/                 testovi + generator testnih računa
frontend/                React (Vite)
  src/App.jsx            ekran: upload, poruke, kopiranje
  src/PageView.jsx       stranica s obojenim okvirima
data/                    uploadani računi (lokalno, ne ide u git)
Dockerfile               gradi frontend i backend u jednu sliku
docker-compose.yml       pokretanje jednom naredbom
```

## Kako radi

1. Za svaku stranicu provjeri ima li PDF pravi tekst. Ako ima (račun iz programa),
   uzima riječi s koordinatama direktno iz PDF-a (pdfplumber), bez OCR-a.
2. Ako nema (sken), stranicu pretvori u sliku od 300 DPI, okrene je ako je naopako
   (Tesseract OSD), ispravi nagib i pusti Tesseract s hrvatskim jezikom (`hrv+eng`).
3. Riječi grupira u retke, retke razbije na fraze gdje su veliki razmaci (stupci),
   a fraze jednu ispod druge spoji u blok (npr. adresa). Iznosi i oznake s dvotočkom
   ostaju zasebni blokovi.

## Mapiranje stavki (predlošci po dobavljaču)

Desno je panel **Predložak stavki**, lijevo popis dodanih stavki.

1. **Mapiraj novu stavku**: klikni polje (Količina, Šifra, Lot...), pa okvir na dokumentu.
   Za isto polje možeš kliknuti više okvira; ponovni klik ga makne. Ako OCR okvir ne
   odgovara, uključi **Nacrtaj okvir** i povuci mišem svoj. Označi jedno polje kao
   **sidro** (zadano: šifra) – po njemu se traži početak svake stavke.
2. Upiši dobavljača i klikni **Spremi predložak** (stavka se pritom ne dodaje).
3. **Dodaj stavke** predloži prvu stavku, a nakon Dodaj ili Preskoči odmah iduću po redu. Polja su obojena isto kao okviri na dokumentu.
   **Dodaj** je sprema, **Ispravi** omogućuje ponovno označavanje polja (i
   **Ažuriraj predložak**), **Preskoči** preskače redak koji nije stavka.
4. Kad na stranici nema više stavki, aplikacija to javi. Klikni **Odaberi sidro** i
   klikni šifru prve stavke na idućoj stranici.
5. Klik na stavku u lijevom popisu otvara je za uređivanje, ✕ je briše.

**Tip polja** (padajući izbornik uz svako označeno polje kod mapiranja):

| Tip | Što radi | Primjer |
|---|---|---|
| Tekst | čita točno kako piše (zadano) | opis, lot |
| Broj | samo broj | `2n` → `2` |
| Iznos | znamenke, točka i zarez | `6.843,20` |
| Datum | uvijek dd.mm.gggg | `01.08,2027` → `01.08.2027` |
| Popis vrijednosti | najsličnija od upisanih vrijednosti, prva je zadana | `Bl` → `B1` |

Za broj, iznos, datum i popis OCR okvir čita još jednom samo s dopuštenim znakovima.
U pregledu stavke ispod polja piše što je OCR stvarno pročitao kad se razlikuje od
rezultata, a crveno kad treba provjeriti (npr. pročitano se ne sliči ni jednoj vrijednosti s popisa).

Predlošci se spremaju u `data/templates`, stavke dokumenta u `data/documents/<id>/items.json`.

Kako se traži iduća stavka: iz sidra se pamti "oblik" teksta (npr. šifra `066701101`
→ 9 znamenki) i stupac. Iduća stavka je prva riječ istog oblika ispod, u istom stupcu.
Ostala polja se izrežu na istom položaju u odnosu na sidro.

## Postavke prepoznavanja

Iznad računa je traka s postavkama (pamte se u pregledniku). Nakon promjene klikni
**Obradi ponovno**, pa se isti PDF obradi bez novog uploada. Vrijede samo za skenove.

- **Min. pouzdanost**: odbacuje riječi u koje je OCR manje siguran. 0 = prikaži sve.
  Okviri s prosječnom pouzdanošću ispod 70% imaju isprekidan rub (provjeri ih).
- **Ukloni linije tablice**: briše crte tablice prije čitanja (uključeno; jako pomaže
  kad crta prolazi kroz broj ili kad OCR preskoči cijeli dio tablice).
- **Popravi brojeve**: u riječima koje su većinom brojke ispravi B→8, O→0, l→1 i makne `|`.
- **Način čitanja**: automatski / stupci / jedan blok / razbacani komadići.
- **Rezolucija**: 200, 300 ili 400 DPI (veća je sporija).

Adresa `http://localhost:8000/?doc=<id>` ponovno otvara već obrađeni dokument.

## Za razvoj (bez Dockera)

Treba Python 3.12, Node 20 i Tesseract s hrvatskim jezikom
(Windows instalacija: https://github.com/UB-Mannheim/tesseract/wiki, pri instalaciji
označi *Croatian*, i dodaj `C:\Program Files\Tesseract-OCR` u PATH).

Backend (PowerShell, mapa `backend`):

```powershell
python -m venv .venv
.venv\Scripts\pip install -r requirements-dev.txt
.venv\Scripts\uvicorn app.main:app --reload
```

Frontend (drugi prozor, mapa `frontend`):

```powershell
npm install
npm run dev
```

Zatim otvori http://localhost:5173 (promjene u kodu vide se odmah).

Testovi (mapa `backend`): `.venv\Scripts\pytest`
Testni računi: `.venv\Scripts\python -m tests.make_samples ..\data\samples`
