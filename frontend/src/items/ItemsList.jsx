// Lijevi popis dodanih stavki. Klik na stavku je otvara za uređivanje.
export default function ItemsList({ w }) {
  return (
    <aside className="side left">
      <h3>Stavke ({w.items.length})</h3>
      {w.items.length === 0 && <p className="hint">Još nema dodanih stavki.</p>}
      <ol className="items">
        {w.items.map((it, i) => (
          <li key={it.id} className={w.editingId === it.id ? 'editing' : ''} onClick={() => w.editItem(it)} title="Klikni za uređivanje">
            <div className="item-head">
              <b>{i + 1}.</b> {it.values.sifra || it.anchor.text}
              <span className="item-page">str. {it.page + 1}</span>
              <button type="button" className="link danger" title="Obriši stavku"
                onClick={(e) => { e.stopPropagation(); w.deleteItem(it.id) }}>✕</button>
            </div>
            <div className="item-desc">{it.values.opis}</div>
            <div className="item-nums">
              {it.values.kolicina && <span>kol. {it.values.kolicina}</span>}
              {it.values.lot && <span>lot {it.values.lot}</span>}
              {it.values.iznos && <span>iznos {it.values.iznos}</span>}
            </div>
          </li>
        ))}
      </ol>
    </aside>
  )
}
