import { useState } from 'react'
import { useTable } from '../useTable'
import { today, prettyDay } from '../lib/dates'
import { daysUntil } from '../lib/yearly'
import Sheet, { FabMenu } from './Sheet'
import Scanner from './Scanner'
import { useBarcodes } from '../useBarcodes'
import { PANTRY_GROUPS } from '../lib/pantryStaples'
import { pantryToCheck } from '../lib/suggest'
import { confirmSaved } from '../lib/motion'

// Varor någon svarat "finns kvar" om: { id: datum }. Sparas i telefonen.
export const readChecked = () => { try { return JSON.parse(localStorage.getItem('pantryChecked') || '{}') } catch { return {} } }
const writeChecked = (v) => { try { localStorage.setItem('pantryChecked', JSON.stringify(v)) } catch { /* */ } }

const PLACES = [['skafferi', '🥫 Skafferi'], ['kyl', '🧊 Kyl'], ['frys', '❄️ Frys'], ['kryddor', '🌶️ Kryddor']]
const blank = () => ({ name: '', place: 'kyl', qty: '', best_before: '' })

export const bestBeforeText = (d, t = today()) => {
  const n = daysUntil(t, d)
  return n < 0 ? `gick ut ${prettyDay(d)}` : n === 0 ? 'går ut idag' : n === 1 ? 'går ut imorgon' : n <= 7 ? `går ut om ${n} dagar` : `bäst före ${prettyDay(d)}`
}

const SOURCE = {
  known: () => 'Känd vara, ni har skannat den förut.',
  off: (p) => `Hittad i Open Food Facts${p.brand ? ` (${p.brand})` : ''}. Ändra namnet om du vill, appen kommer ihåg det.`,
  unknown: () => 'Okänd streckkod. Skriv vad det är, så känns den igen nästa gång.'
}

// Skafferi, kyl och frys: vad som finns hemma och när det går ut. "Slut" lägger varan på Komplettera.
// Varor kan skannas in med streckkoden. Koderna sparas i barcodes så att de känns igen nästa gång.
export default function Pantry({ householdId, onOut, actions, noFab = false }) {
  const pantry = useTable('pantry_items', householdId, 'best_before')
  const { lookup, remember } = useBarcodes(householdId)
  const [edit, setEdit] = useState(null)
  const [place, setPlace] = useState('alla')
  const [scan, setScan] = useState(false)
  const [looking, setLooking] = useState(false)
  const [note, setNote] = useState('')
  const [info, setInfo] = useState(false)
  const startScan = () => { setNote(''); setScan(true) }
  const startWrite = () => setEdit({ ...blank(), place: place === 'alla' ? 'kyl' : place })
  // På Handla → Hemma delar skafferiet plusknapp med Slut hemma, som når de här via actions
  if (actions) actions.current = { scan: startScan, write: startWrite }
  const t = today()
  const [checked, setChecked] = useState(readChecked)
  const [checking, setChecking] = useState(false)
  const toCheck = pantryToCheck(pantry.rows, t, checked)
  const stillHere = (x) => { const v = { ...checked, [x.id]: t }; writeChecked(v); setChecked(v) }
  const answer = (fn) => { fn(); if (toCheck.length <= 1) { setChecking(false); confirmSaved('Skafferiet är avstämt') } }
  const rows = pantry.rows.filter((x) => place === 'alla' || x.place === place)
    .sort((a, b) => (a.best_before || '9999').localeCompare(b.best_before || '9999') || a.name.localeCompare(b.name))

  const scanned = async (code) => {
    setScan(false)
    setNote('')
    setLooking(true)
    const p = await lookup(code, place === 'alla' ? 'kyl' : place)
    setLooking(false)
    setEdit({ ...blank(), name: p.name, place: p.place, qty: p.qty, code, from: p.from, brand: p.brand })
  }

  const save = async (e, next = false) => {
    e?.preventDefault()
    if (!edit.name.trim()) return
    const v = { name: edit.name.trim(), place: edit.place, qty: edit.qty || null, best_before: edit.best_before || null }
    if (edit.id) await pantry.update(edit.id, v); else await pantry.insert(v)
    if (edit.code) remember(edit.code, v)
    if (next) { setEdit(null); setNote(`${v.name} är tillagd.`); setScan(true); return }
    setEdit(edit.id || edit.code ? null : { ...blank(), place: edit.place })
  }
  // Slut: ligger direkt på Komplettera. Ångra tar tillbaka båda.
  const out = (x) => pantry.drop(x.id, `${x.name} är slut och läggs på Komplettera`, () => onOut(x.name))

  return (
    <div className="mt">
      <div className="chips">
        <button className={`chip ${place === 'alla' ? 'on' : ''}`} onClick={() => setPlace('alla')}>Allt</button>
        {PLACES.map(([v, l]) => <button key={v} className={`chip ${place === v ? 'on' : ''}`} onClick={() => setPlace(v)}>{l}</button>)}
      </div>
      {toCheck.length > 0 && <button className="wide mt" onClick={() => setChecking(true)}>🥫 Finns de kvar? Kolla av {toCheck.length} {toCheck.length === 1 ? 'vara' : 'varor'}</button>}
      {checking && toCheck[0] && (
        <Sheet title="Finns den kvar?" onClose={() => setChecking(false)}>
          <div className="stack">
            <p><strong>{toCheck[0].name}</strong>{toCheck[0].qty ? ` · ${toCheck[0].qty}` : ''}<br /><span className="muted small">{PLACES.find((p) => p[0] === toCheck[0].place)?.[1]} · {toCheck[0].best_before ? bestBeforeText(toCheck[0].best_before, t) : `inlagd ${prettyDay(toCheck[0].created_at.slice(0, 10))}`}{toCheck.length > 1 ? ` · ${toCheck.length} kvar att kolla` : ''}</span></p>
            <button className="primary" onClick={() => answer(() => stillHere(toCheck[0]))}>Finns kvar</button>
            <button onClick={() => answer(() => out(toCheck[0]))}>Slut, lägg på Komplettera</button>
            <button onClick={() => answer(() => pantry.drop(toCheck[0].id, `${toCheck[0].name} är borttagen`))}>Slut eller slängd, köp inte ny</button>
          </div>
        </Sheet>
      )}
      {looking && <p className="muted small mt">Letar upp varan…</p>}
      {note && !looking && <p className="muted small mt">{note}</p>}
      {pantry.rows.length === 0 && <p className="muted">Det ni bockar av på inköpslistan hamnar här av sig självt (mat som sparas, inte frukt, dryck eller hygien). Lägg till mer med +, skanna streckkoden eller skriv själv. Då föreslår Mat-sidan middagar som använder det som snart går ut.</p>}
      {pantry.rows.length > 0 && <p className="muted small mt">Avbockade varor läggs till här. Bäst före är en gissning för färskvaror, tryck på varan för att ändra.</p>}
      <button className="link small" onClick={() => setInfo(true)}>Vad räknas som skafferivaror?</button>
      <ul className="list mt">
        {rows.map((x) => {
          const n = x.best_before ? daysUntil(t, x.best_before) : null
          return (
            <li key={x.id}>
              <span className="tap grow" onClick={() => setEdit({ ...x, qty: x.qty || '', best_before: x.best_before || '' })}>
                <strong>{x.name}</strong>{x.qty ? <span className="muted"> · {x.qty}</span> : ''}
                <div className={`small ${n !== null && n <= 2 ? 'error' : 'muted'}`}>{PLACES.find((p) => p[0] === x.place)?.[1]}{x.best_before ? ` · ${bestBeforeText(x.best_before, t)}` : ''}</div>
              </span>
              <button className="chip" onClick={() => out(x)}>Slut</button>
            </li>
          )
        })}
      </ul>
      {!noFab && <FabMenu label="Lägg till" options={[
        { icon: '📷', label: 'Skanna streckkod', onClick: startScan },
        { icon: '✏️', label: 'Skriv själv', onClick: startWrite }
      ]} />}
      {scan && <Scanner title="Skanna in vara" onCode={scanned} onClose={() => setScan(false)} />}
      {info && (
        <Sheet title="Skafferivaror" onClose={() => setInfo(false)}>
          <p className="muted small">Torrvaror och konserver som håller länge. När ni bockar av en sådan vara på inköpslistan hamnar den här under 🥫 Skafferi, utan bäst före-datum.</p>
          {PANTRY_GROUPS.map((g) => (
            <div key={g.title} className="mt">
              <strong>{g.title}</strong>
              <p className="small">{g.items}</p>
            </div>
          ))}
          <p className="muted small mt">Saknas något? Lägg in varan själv med + och välj Skafferi, eller säg till så läggs den in i listan.</p>
        </Sheet>
      )}
      {edit && (
        <Sheet title={edit.id ? edit.name : 'Finns hemma'} onClose={() => setEdit(null)}>
          <form className="stack" onSubmit={save}>
            {edit.from && <p className={`small ${edit.from === 'unknown' ? 'error' : 'muted'}`}>{SOURCE[edit.from](edit)}</p>}
            <input placeholder="Vad? (t.ex. Mjölk, Kycklingfilé)" value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} autoFocus={!edit.code || !edit.name} />
            <div className="seg compact">{PLACES.map(([v, l]) => <button type="button" key={v} className={edit.place === v ? 'active' : ''} onClick={() => setEdit({ ...edit, place: v })}>{l}</button>)}</div>
            <div className="row">
              <label className="field"><span className="muted small">Hur mycket (valfritt)</span><input placeholder="t.ex. 2 st, 1 liter" value={edit.qty} onChange={(e) => setEdit({ ...edit, qty: e.target.value })} /></label>
              <label className="field"><span className="muted small">Bäst före</span><input type="date" value={edit.best_before} onChange={(e) => setEdit({ ...edit, best_before: e.target.value })} /></label>
            </div>
            <button className="primary">{edit.id ? 'Spara' : 'Lägg till'}</button>
            {edit.code && !edit.id && <button type="button" onClick={(e) => save(e, true)}>Lägg till och skanna nästa</button>}
            {!edit.id && !edit.code && <p className="muted small">Formuläret är kvar så att du kan lägga in flera saker i rad.</p>}
            {edit.id && <button type="button" className="danger" onClick={() => { pantry.drop(edit.id, `${edit.name} är borttagen`); setEdit(null) }}>Ta bort</button>}
          </form>
        </Sheet>
      )}
    </div>
  )
}
