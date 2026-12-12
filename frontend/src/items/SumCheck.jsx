// Kontrola zbroja: zbroj iznosa dodanih stavki prema osnovici iz zaglavlja.
import { formatAmount, sumCheck } from './amount.js'
import Icon from '../Icon.jsx'

export default function SumCheck({ w, compact }) {
  const c = sumCheck(w.items, w.header)
  const state = c.base == null ? 'unknown' : c.ok ? 'ok' : 'bad'
  const title = state === 'unknown'
    ? 'Upiši osnovicu u zaglavlje da se zbroj stavki može provjeriti.'
    : state === 'ok' ? 'Zbroj iznosa stavki je jednak osnovici iz zaglavlja.'
      : `Razlika ${formatAmount(c.diff)}: neka stavka nedostaje ili je iznos krivo pročitan.`
  if (compact) {
    return <span className={`sum-check ${state}`} title={title}>
      Σ {formatAmount(c.sum)}{c.base != null && <> / {formatAmount(c.base)} <Icon name={c.ok ? 'check' : 'x'} size={12} /></>}
    </span>
  }
  return (
    <div className={`sum-box ${state}`} title={title}>
      <div><span>Zbroj stavki</span><b>{formatAmount(c.sum)}</b></div>
      <div><span>Osnovica (zaglavlje)</span><b>{formatAmount(c.base)}</b></div>
      {state === 'bad' && <div className="sum-diff"><span>Razlika</span><b>{formatAmount(c.diff)}</b></div>}
      <div className="sum-state">
        {state === 'ok' && <><Icon name="check" size={13} /> Zbroj se slaže</>}
        {state === 'bad' && <><Icon name="x" size={13} /> Zbroj se ne slaže</>}
        {state === 'unknown' && 'Upiši osnovicu u zaglavlje za provjeru'}
        {c.missing > 0 && ` · ${c.missing} stavki bez iznosa`}
      </div>
    </div>
  )
}
