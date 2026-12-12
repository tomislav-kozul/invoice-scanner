import SumCheck from './SumCheck.jsx'
import Icon from '../Icon.jsx'

// Popis dodanih stavki (skroz desno). Klik na stavku je otvara za uređivanje. Može se sakriti.
export default function ItemsList({ w, visible, onToggle }) {
  if (!visible) {
    return (
      <aside className="side list-collapsed" onClick={onToggle} title="Prikaži popis stavki">
        <Icon name="chevronLeft" />
        <span className="vertical">Stavke ({w.items.length})</span>
      </aside>
    )
  }
  return (
    <aside className="side left">
      <h3 className="list-head">Stavke ({w.items.length})
        <button type="button" className="icon-btn" onClick={onToggle} title="Sakrij popis stavki"><Icon name="chevronRight" /></button>
      </h3>
      <SumCheck w={w} />
      {w.items.length === 0 && <p className="hint">Još nema dodanih stavki.</p>}
      <ol className="items">
        {w.items.map((it, i) => (
          <li key={it.id} className={w.editingId === it.id ? 'editing' : ''} onClick={() => w.editItem(it)} title="Klikni za uređivanje">
            <div className="item-head">
              <b>{i + 1}.</b> {it.values.sifra || it.anchor.text}
              <span className="item-page">str. {it.page + 1}</span>
              <button type="button" className="icon-btn sm danger" title="Obriši stavku"
                onClick={(e) => { e.stopPropagation(); w.deleteItem(it.id) }}><Icon name="x" size={14} /></button>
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
