// Jedna stranica: slika + obojeni okviri blokova + okviri polja stavke.
// Koordinate su normalizirane (0-1), pa se okviri skaliraju zajedno sa slikom.
import { useRef, useState } from 'react'
import Icon from './Icon.jsx'

const pos = ([x0, y0, x1, y1]) => ({
  left: `${x0 * 100}%`, top: `${y0 * 100}%`, width: `${(x1 - x0) * 100}%`, height: `${(y1 - y0) * 100}%`,
})

/**
 * overlays: [{ bbox, color, label, id? }]  okviri polja (mapiranje ili pregled stavke)
 * marks:    [{ bbox, text }]               oznake već dodanih stavki (kvačica uz sidro)
 * done:     [bbox]                         područja već dodanih stavki (blago zeleno)
 * drawMode: korisnik povlači vlastiti okvir mišem -> onDraw(pageIndex, bbox)
 */
export default function PageView({ page, onBlockClick, overlays = [], marks = [], done = [], completed, dimBlocks, drawMode, onDraw }) {
  const canvasRef = useRef(null)
  const [drag, setDrag] = useState(null)
  // labela polja vidljiva samo dok je miš iznad okvira; okviri ostaju pointer-events:none
  // da klik i dalje pada na OCR blokove ispod, pa hover računamo iz pozicije miša
  const [hover, setHover] = useState(-1)
  function onCanvasMove(e) {
    if (!overlays.length) return
    const [x, y] = point(e)
    let hit = -1
    overlays.forEach((o, i) => { const [x0, y0, x1, y1] = o.bbox; if (x >= x0 && x <= x1 && y >= y0 && y <= y1) hit = i })
    if (hit !== hover) setHover(hit)
  }

  function point(e) {
    const r = canvasRef.current.getBoundingClientRect()
    return [Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (e.clientY - r.top) / r.height))]
  }
  const dragBox = drag && [
    Math.min(drag.start[0], drag.end[0]), Math.min(drag.start[1], drag.end[1]),
    Math.max(drag.start[0], drag.end[0]), Math.max(drag.start[1], drag.end[1]),
  ]

  return (
    <section className="page" id={`page-${page.index}`}>
      <div className="page-title">
        Stranica {page.index + 1} · {page.source === 'ocr' ? `skenirano (OCR), ispravljeno ${page.rotation}°${page.shear ? `, crte izravnane ${page.shear}°` : ''}` : 'tekstualni PDF'}
        {' '}· {page.blocks.length} blokova
        {completed && <span className="page-done"> · <Icon name="check" size={13} /> sve stavke dodane</span>}
      </div>
      <div className={`page-canvas${dimBlocks ? ' dim' : ''}`} ref={canvasRef}
        onMouseMove={onCanvasMove} onMouseLeave={() => setHover(-1)}>
        <img src={page.image_url} alt={`Stranica ${page.index + 1}`} draggable={false} />
        {/* OCR okviri su diskretno sivi; boje su rezervirane za polja zaglavlja i stavki */}
        {page.blocks.map((b) => (
          <div
            key={b.id}
            className={b.conf < 70 ? 'block low-conf' : 'block'}
            title={`${b.text}\n(pouzdanost ${b.conf}%${b.conf < 70 ? ', provjeri!' : ''})`}
            onClick={() => onBlockClick(page.index, b)}
            style={pos(b.bbox)}
          />
        ))}

        {done.map((bbox, i) => (
          <div key={`d${i}`} className="done-area" style={pos(bbox)} />
        ))}

        {marks.map((m, i) => (
          <div key={`m${i}`} className="done-mark" style={pos(m.bbox)} title={m.text}><Icon name="check" size={18} /></div>
        ))}

        {overlays.map((o, i) => (
          <div key={`o${i}`} id={o.id} className={i === hover ? 'field-box hover' : 'field-box'} style={{ ...pos(o.bbox), borderColor: o.color, background: o.color + '26' }}>
            <span className="field-label" style={{ background: o.color }}>{o.label}</span>
          </div>
        ))}

        {drawMode && (
          <div
            className="draw-layer"
            onMouseDown={(e) => { const p = point(e); setDrag({ start: p, end: p }) }}
            onMouseMove={(e) => drag && setDrag({ ...drag, end: point(e) })}
            onMouseUp={() => {
              if (dragBox && dragBox[2] - dragBox[0] > 0.003 && dragBox[3] - dragBox[1] > 0.003) onDraw(page.index, dragBox)
              setDrag(null)
            }}
            onMouseLeave={() => setDrag(null)}
          >
            {dragBox && <div className="drag-box" style={pos(dragBox)} />}
          </div>
        )}
      </div>
    </section>
  )
}
