import { MemberTag } from './MemberPicker'
import { useEffect, useState } from 'react'
import { supabase } from '../supabase'
import { useTable } from '../useTable'
import { MEMBER_COLORS } from '../lib/defaults'
import Hint from './Hint'
import Sheet from './Sheet'
import Icon from './Icon'
import Expand from './Expand'
import WatchSettings from './Watch'
import { getTheme, setTheme } from '../lib/theme'
import { CustodyEditor } from './Custody'
import { AvatarUpload, AccentPicker, PlacePicker, Guests, ExportData } from './FamilyExtras'
import { PUSH_KINDS, morningHour, toggleKind } from '../lib/pushKinds'
import { errorText } from '../lib/errors'
import { pushSupport, currentSubscription, enablePush, disablePush } from '../lib/push'
import { linkInviteVerdict, isMissingFunction } from '../lib/linkInvite'

export default function Family({ me, householdId, members, membersTable, household, households, linked, custody, custodyTable, custodyExc, guests, guestsTable, extra }) {
  const [childName, setChildName] = useState('')
  const [adding, setAdding] = useState(false)
  const templates = useTable('chore_templates', householdId)
  const [naming, setNaming] = useState(null) // { m, own, real, nick }
  const [homeName, setHomeName] = useState(null)

  const addChild = (e) => {
    e.preventDefault()
    if (!childName.trim()) return
    membersTable.insert({ name: childName.trim(), role: 'child', color: MEMBER_COLORS[members.length % MEMBER_COLORS.length] })
    setChildName('')
    setAdding(false)
  }

  // Flytta upp/ner: sparas för hushållet och styr ordningen överallt
  const move = (i, dir) => {
    const ids = members.map((m) => m.id); const j = i + dir
    if (j < 0 || j >= ids.length || !household) return
    ;[ids[i], ids[j]] = [ids[j], ids[i]]
    households.update(household.id, { member_order: ids })
  }
  // Smeknamn som bara visas för mig
  const meRow = members.find((m) => m.id === me.id)
  const nickname = (m) => {
    setNaming({ m, own: m.household_id === householdId, real: m.realName || m.name, nick: m.realName ? m.name : '' })
  }
  const saveNames = async (e) => {
    e.preventDefault()
    const { m, own } = naming, was = m.realName || m.name
    const real = naming.real.trim() || was, v = naming.nick.trim()
    if (own && real !== was && !(await membersTable.update(m.id, { name: real }))) return
    const next = { ...(meRow?.nicknames || {}) }
    if (v && v !== real) next[m.id] = v; else delete next[m.id]
    if (meRow && (next[m.id] || '') !== (meRow.nicknames?.[m.id] || '') && !(await membersTable.update(me.id, { nicknames: next }))) return
    setNaming(null)
  }
  const NameEdit = ({ m }) => (
    <button type="button" className="link name-edit" onClick={() => nickname(m)} aria-label={`Ändra namn på ${m.name}`}>
      {m.name}{m.id === me.id && ' (du)'}{m.realName && <span className="muted small"> ({m.realName})</span>} <span className="muted small">✏️</span>
    </button>
  )
  const Order = ({ i }) => (
    <span className="order-btns">
      <button className="icon-btn" disabled={i === 0} onClick={() => move(i, -1)} aria-label="Flytta upp">↑</button>
      <button className="icon-btn" disabled={i === members.length - 1} onClick={() => move(i, 1)} aria-label="Flytta ner">↓</button>
    </span>
  )
  return (
    <section>
      <h2><button type="button" className="link name-edit h2-edit" onClick={() => household && setHomeName(household.name || '')} aria-label="Ändra familjens namn">{household?.name || 'Familjen'} <span className="muted small">✏️</span></button></h2>
      {/* Varje inställning är en kort rad som växer ut på plats. Det man ändrar oftast ligger först. */}
      <Expand title="Medlemmar" icon="users" summary={members.map((m) => m.name).join(', ')}>
      <div className="card stack">
        <h3>Medlemmar</h3>
        <ul className="list">
          {members.map((m, i) => m.household_id !== householdId ? (
            <li key={m.id} className="col">
              <div className="row between w100">
                <span className="row"><MemberTag member={m} size={26} /><NameEdit m={m} /></span>
                <span className="meta"><span className="muted small">Delas med {linked?.households.find((h) => h.household_id === m.household_id)?.name || 'andra hushållet'}</span><Order i={i} /></span>
              </div>
              <CustodyEditor child={m} custody={custody} table={custodyTable} me={me} linked={linked} excTable={custodyExc} />
            </li>
          ) : (
            <li key={m.id} className="col">
              <div className="row between w100">
                <span className="row">
                  <AvatarUpload member={m} householdId={householdId} membersTable={membersTable} size={36} />
                  <input type="color" value={m.color} onChange={(e) => membersTable.update(m.id, { color: e.target.value })} aria-label="Färg" />
                  <NameEdit m={m} />
                </span>
                <span className="meta">
                  <span className="muted small">{m.role === 'child' ? 'Barn' : 'Förälder'}</span>
                  {m.role === 'child' && <button className="icon-btn" onClick={() => confirm(`Ta bort ${m.name}?`) && membersTable.remove(m.id)} aria-label="Ta bort">✕</button>}
                  <Order i={i} />
                </span>
              </div>
              {m.role === 'parent' && (
                <input type="tel" inputMode="tel" placeholder="Mobilnummer (för Swish)" defaultValue={m.phone || ''}
                  onBlur={(e) => e.target.value !== (m.phone || '') && membersTable.update(m.id, { phone: e.target.value || null })} />
              )}
              {m.role === 'child' && <CustodyEditor child={m} custody={custody} table={custodyTable} me={me} linked={linked} excTable={custodyExc} />}
            </li>
          ))}
        </ul>
        <button onClick={() => setAdding(true)}>+ Lägg till barn</button>
      </div>
      </Expand>

      <Expand title="Notiser" icon="bell" summary="Morgon och påminnelser">
        <Notifications me={me} meRow={meRow} membersTable={membersTable} household={household} households={households} />
      </Expand>
      <Expand title="Utseende" icon="sun" summary={{ auto: 'Som telefonen', light: 'Ljust', dark: 'Mörkt' }[getTheme()] || ''}>
        <ThemePicker household={household} households={households} />
      </Expand>
      <Expand title="Delad vårdnad" icon="repeat" summary={linked?.households.length ? linked.households.map((h) => h.name).join(', ') : 'Inte ihopkopplad'}>
        <SharedCustody members={members} householdId={householdId} linked={linked} membersTable={membersTable} />
      </Expand>

      {household && (
        <Expand title="Bjud in förälder" icon="plus" summary={household.invite_code}>
        <div className="card stack">
          <h3>Bjud in den andra föräldern</h3>
          <p>Hen skapar ett konto i appen, väljer <em>Gå med i min familj</em> och skriver:</p>
          <p className="code">{household.invite_code}</p>
          <button className="link" onClick={() => confirm('Göra en ny kod? Den gamla slutar fungera. De som redan är med påverkas inte.') &&
            households.update(household.id, { invite_code: Array.from(crypto.getRandomValues(new Uint8Array(4)), (b) => b.toString(16).padStart(2, '0')).join('').toUpperCase() })}>Gör en ny kod</button>
        </div>
        </Expand>
      )}

      <Expand title="Gäster" icon="users" summary={guests?.length ? `${guests.length} st` : 'Inga'}>
        <Guests guests={guests || []} guestsTable={guestsTable} />
      </Expand>
      <Expand title="Väder" icon="sun" summary={household?.place_name || 'Ingen ort'}>
        <PlacePicker household={household} households={households} />
      </Expand>
      {templates.rows.length > 0 && (
        <Expand title="Våra egna vanliga sysslor" icon="checks" summary={`${templates.rows.length} st`}>
        <div className="card stack">
          <h3>Våra egna vanliga sysslor</h3>
          <ul className="list">
            {templates.rows.map((t) => (
              <li key={t.id}><span>{t.title}</span>
                <button className="icon-btn" onClick={() => templates.drop(t.id, `${t.title} är borttagen`)} aria-label="Ta bort">✕</button></li>
            ))}
          </ul>
        </div>
        </Expand>
      )}
      <WatchSettings me={me} />
      <Expand title="Exportera" icon="bag" summary="Kopia av allt, kalender som .ics">
        <ExportData householdId={householdId} household={household} />
      </Expand>

      {extra && (
        <>
          <h4 className="more-group settings-group">På den här telefonen</h4>
          <ul className="list">{extra}</ul>
          <p className="muted small">I testläget räknas inget du gör i statistiken eller i barnens stjärnor. Gäller bara den här telefonen.</p>
        </>
      )}

      <button className="wide" onClick={() => supabase.auth.signOut()}>Logga ut</button>
      {naming && (
        <Sheet title={naming.own ? 'Ändra namn' : `Smeknamn för ${naming.real}`} onClose={() => setNaming(null)}>
          <form className="stack" onSubmit={saveNames}>
            {naming.own && <label className="field"><span className="muted small">Namn, syns för alla</span><input value={naming.real} onChange={(e) => setNaming({ ...naming, real: e.target.value })} required /></label>}
            <label className="field"><span className="muted small">Smeknamn, syns bara för dig (valfritt)</span><input value={naming.nick} placeholder={naming.real} onChange={(e) => setNaming({ ...naming, nick: e.target.value })} /></label>
            <button className="primary">Spara</button>
          </form>
        </Sheet>
      )}
      {homeName !== null && (
        <Sheet title="Familjens namn" onClose={() => setHomeName(null)}>
          <form className="stack" onSubmit={async (e) => { e.preventDefault(); if (homeName.trim() && await households.update(household.id, { name: homeName.trim() })) setHomeName(null) }}>
            <input value={homeName} onChange={(e) => setHomeName(e.target.value)} aria-label="Familjens namn" required />
            {linked?.households.length > 0 && <p className="muted small">Det andra hemmet ser också namnet.</p>}
            <button className="primary">Spara</button>
          </form>
        </Sheet>
      )}
      {adding && (
        <Sheet title="Lägg till barn" onClose={() => setAdding(false)}>
          <form className="row" onSubmit={addChild}>
            <input placeholder="Namn" value={childName} onChange={(e) => setChildName(e.target.value)} autoFocus />
            <button className="primary">Spara</button>
          </form>
          <p className="muted small mt">Barnet får inget eget konto men kan få sysslor, händelser och stjärnor.</p>
        </Sheet>
      )}
    </section>
  )
}

function Notifications({ me, meRow, membersTable, household, households }) {
  const support = pushSupport()
  const [on, setOn] = useState(false)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  useEffect(() => { currentSubscription().then((s) => setOn(Boolean(s))).catch(() => {}) }, [])

  const toggle = async () => {
    setBusy(true); setMsg('')
    try {
      if (on) { await disablePush(); setOn(false) } else { await enablePush(me); setOn(true); setMsg('Notiser är på!') }
    } catch (e) { setMsg(e.code ? errorText(e) : e.message) }
    setBusy(false)
  }
  const test = async () => {
    const { error } = await supabase.rpc('send_test_push')
    setMsg(error ? errorText(error) : 'Testnotis skickad, den kommer om några sekunder.')
  }

  return (
    <div className="card stack">
      <h3 className="row"><Icon name="bell" size={18} /> Notiser</h3>
      {support === 'install' && <p>För notiser på iPhone: öppna appen i Safari, tryck på dela-knappen och välj <strong>Lägg till på hemskärmen</strong>. Öppna sedan appen från hemskärmen och slå på notiser här.</p>}
      {support === 'unsupported' && <p className="muted">Den här webbläsaren stöder inte notiser.</p>}
      {support === 'ok' && (
        <>
          <p className="muted small">Du får en sammanfattning varje morgon (händelser, sysslor och middag) och en påminnelse innan händelser i kalendern.</p>
          <div className="row wrap">
            <button className={on ? '' : 'primary'} onClick={toggle} disabled={busy}>{on ? 'Stäng av notiser' : 'Slå på notiser'}</button>
            {on && <button onClick={test}>Skicka testnotis</button>}
          </div>
          {meRow && 'push_prefs' in meRow ? <PushPrefs meRow={meRow} membersTable={membersTable} household={household} /> : household && (
            <label className="row between">
              <span>Morgonsammanfattning kl</span>
              <select value={household.morning_push_hour} onChange={(e) => households.update(household.id, { morning_push_hour: Number(e.target.value) })} style={{ maxWidth: 100 }}>
                {[5, 6, 7, 8, 9, 10].map((h) => <option key={h} value={h}>{String(h).padStart(2, '0')}:00</option>)}
              </select>
            </label>
          )}
        </>
      )}
      {msg && <p className="muted">{msg}</p>}
    </div>
  )
}

// Egna val: när morgonnotisen kommer och vilka sorters notiser man vill ha. Gäller alla ens telefoner.
function PushPrefs({ meRow, membersTable, household }) {
  const [open, setOpen] = useState(false)
  const prefs = meRow.push_prefs || {}
  const save = (v) => membersTable.update(meRow.id, { push_prefs: v })
  const hour = morningHour(prefs, household)
  const off = prefs.off || []
  return (
    <>
      <label className="row between">
        <span>Din morgonsammanfattning</span>
        <select value={hour ?? ''} onChange={(e) => save({ ...prefs, morning: e.target.value === '' ? null : Number(e.target.value) })} style={{ maxWidth: 110 }}>
          <option value="">Ingen</option>
          {[5, 6, 7, 8, 9, 10].map((h) => <option key={h} value={h}>kl {String(h).padStart(2, '0')}</option>)}
        </select>
      </label>
      <button type="button" className="link small" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Dölj valen' : `Välj vilka notiser du får${off.length ? ` (${off.length} avstängda)` : ''}`}</button>
      {open && (
        <ul className="list push-kinds">
          {PUSH_KINDS.map(([id, label, when]) => (
            <li key={id}><label className="check grow"><input type="checkbox" checked={!off.includes(id)} onChange={() => save(toggleKind(prefs, id))} /><span>{label}{when && <span className="muted small"> · {when}</span>}</span></label></li>
          ))}
        </ul>
      )}
    </>
  )
}

function ThemePicker({ household, households }) {
  const [theme, set] = useState(getTheme())
  const pick = (t) => { set(t); setTheme(t) }
  return (
    <div className="card stack">
      <h3 className="row"><Icon name="sun" size={18} /> Utseende</h3>
      <div className="seg">
        {[['auto', 'Som telefonen'], ['light', 'Ljust'], ['dark', 'Mörkt']].map(([v, l]) => (
          <button key={v} className={theme === v ? 'active' : ''} onClick={() => pick(v)}>{l}</button>
        ))}
      </div>
      <AccentPicker household={household} households={households} />
    </div>
  )
}

// Delad vårdnad: koppla ihop med andra vårdnadshavarens hushåll så att barnets kalender, VAB, schema och bil delas
function SharedCustody({ members, householdId, linked, membersTable }) {
  const kids = members.filter((m) => m.role === 'child' && m.household_id === householdId)
  const [pick, setPick] = useState(null)
  const [code, setCode] = useState('')
  const [input, setInput] = useState('')
  const [msg, setMsg] = useState('')
  const chosen = pick || kids.map((k) => k.id)
  const create = async () => {
    setMsg('')
    const { data, error } = await supabase.rpc('create_link_invite', { children: chosen })
    if (error) setMsg(errorText(error)); else setCode(data)
  }
  const accept = async (e) => {
    e.preventDefault(); setMsg('')
    const { data: check, error: checkError } = await supabase.rpc('check_link_invite', { code: input })
    if (checkError && !isMissingFunction(checkError)) return setMsg(errorText(checkError))
    const verdict = linkInviteVerdict(check)
    if (verdict.error) return setMsg(verdict.error)
    if (verdict.warning && !confirm(verdict.warning)) return
    const { error } = await supabase.rpc('accept_link_invite', { code: input })
    if (error) return setMsg(errorText(error))
    setInput(''); setMsg('Klart! Nu delar ni kalender, schema, bil och barnets VAB.')
    linked.reload(); membersTable.reload()
  }
  const unlink = async (h) => {
    if (!confirm(`Sluta dela med ${h.name}? Båda hushållen behåller det de själva har lagt in.`)) return
    await supabase.from('household_links').delete().eq('id', h.link_id)
    linked.reload(); membersTable.reload()
  }
  return (
    <div className="card stack">
      <h3 className="row"><Icon name="repeat" size={18} /> Delad vårdnad</h3>
      <Hint id="custody">Delas med det andra hemmet: barnets kalender, växelvisa schemat med byten och lov, packlistan, VAB, barnets medicin, den gemensamma bilen, sysslor ni markerar som delade och meddelanden mellan hemmen. Era egna: kalender, inköpslistor, middagar, ekonomi, lämna och hämta, övriga sysslor, stjärnor, rutiner och egna sjukdagar.</Hint>
      {linked?.households.length > 0 && (
        <ul className="list">
          {linked.households.map((h) => (
            <li key={h.link_id}><span>🔗 {h.name}</span><button className="chip" onClick={() => unlink(h)}>Sluta dela</button></li>
          ))}
        </ul>
      )}
      {kids.length > 0 && (
        <>
          {kids.length > 1 && (
            <div className="chips">{kids.map((k) => (
              <button key={k.id} className={`chip ${chosen.includes(k.id) ? 'on' : ''}`}
                onClick={() => setPick(chosen.includes(k.id) ? chosen.filter((x) => x !== k.id) : [...chosen, k.id])}>{k.name}</button>
            ))}</div>
          )}
          {!code && <button onClick={create} disabled={!chosen.length}>Skapa kod till andra vårdnadshavaren</button>}
          {code && (
            <>
              <p>Hen skapar ett eget konto i appen, väljer <em>Delad vårdnad</em> och skriver:</p>
              <p className="code">{code}</p>
              <p className="muted small">Har hen redan en egen familj i appen skriver hen koden under Familj → Delad vårdnad. Koden gäller i 30 dagar.</p>
            </>
          )}
        </>
      )}
      <form className="row" onSubmit={accept}>
        <input placeholder="Har du fått en kod? (D…)" value={input} onChange={(e) => setInput(e.target.value)} autoCapitalize="characters" />
        <button disabled={!input.trim()}>Koppla</button>
      </form>
      {msg && <p className="muted">{msg}</p>}
    </div>
  )
}
