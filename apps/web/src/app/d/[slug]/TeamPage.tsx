'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useLive, useMyTeam } from '@/lib/useLive'
import { SUITS, TEAM_COLORS, teamName, type LiveTeam } from '@/lib/live-types'
import { checkScore, type ScoreRules } from '@rebelote/tournament/validate-score'
import { toAB } from '@rebelote/tournament/score-flow'
import { Empty, Header, NumPad, Spinner, SuitBadge, TablePlate, api, uuid, useToast } from '@/components/ui'
import { useTeamMap } from '@/components/tournament'
import PinPad from '@/components/PinPad'
import { CLink, useConcours } from '@/components/ConcoursContext'

type UsThem = { us: number; them: number }
type MatchView = {
  id: string; bracket: string; label: string; table: number | null; tableLabel: string; side: 'A' | 'B'
  opponentId: string | null; status: 'PENDING' | 'SUBMITTED' | 'DISPUTED' | 'VALIDATED'; isBye: boolean; isForfeit: boolean
  rules: ScoreRules; mine: UsThem | null; theirs: UsThem | null; final: UsThem | null
}
type Me = { team: LiveTeam; current: MatchView | null; history: MatchView[] }

export default function TeamPage({ params }: { params: { slug: string } }) {
  const concours = useConcours()
  const { data, live, stale } = useLive()
  const [, setMyTeam] = useMyTeam()
  const [me, setMe] = useState<Me | null | 'locked'>(null)
  const toast = useToast()

  const load = useCallback(async () => {
    const res = await api<Me>(concours.api('/team/me'))
    if (res.ok && res.data.team.slug === params.slug) setMe(res.data)
    else if (res.status === 401 || res.ok) setMe('locked')
    // erreur réseau : on garde l'état précédent, le prochain tick live réessaiera
  }, [params.slug])

  useEffect(() => { load() }, [load, data?.generatedAt])

  const teams = useTeamMap(data)
  const team = data?.teams.find((t) => t.slug === params.slug)
  if (!data || me === null) return <><Header data={data} live={live} stale={stale} compact /><Spinner /></>
  if (!team) return <><Header data={data} live={live} stale={stale} compact /><Empty title="Doublette introuvable" hint="Vérifiez le QR code ou demandez au comptoir." /></>

  return (
    <>
      <Header data={data} live={live} stale={stale} compact />
      {toast.node}
      <main className="mx-auto max-w-md space-y-5 px-4 pb-16 pt-5">
        <div className="flex items-center gap-3">
          <SuitBadge suit={team.suit} color={team.color} size={52} />
          <div className="min-w-0">
            <h1 className="truncate font-display text-3xl leading-tight">{teamName(team)}</h1>
            {(team.player1 || team.player2) && <p className="truncate text-sm text-rb-paper/60">{[team.player1, team.player2].filter(Boolean).join(' & ')}</p>}
          </div>
        </div>

        {me === 'locked' ? (
          <div className="card-felt px-4 py-6">
            <PinPad
              slug={params.slug}
              title="Code de la doublette"
              hint="Pour encoder vos scores et personnaliser votre doublette."
              onUnlocked={() => { setMyTeam(params.slug); load() }}
            />
          </div>
        ) : (
          <>
            <CurrentMatch me={me} teams={teams} onChange={load} toast={toast.show} />
            <Customize team={me.team} onSaved={() => { toast.show('Enregistré ✓'); load() }} />
            <History me={me} teams={teams} />
            <button
              onClick={async () => { await api(concours.api('/team/logout'), 'POST'); setMe('locked') }}
              className="block w-full text-center text-xs text-rb-paper/40 underline"
            >
              Verrouiller cette page
            </button>
          </>
        )}
        <p className="text-center text-xs text-rb-paper/40"><CLink href="/" className="underline">← Classement et parties</CLink></p>
      </main>
    </>
  )
}

// --- Partie en cours ---------------------------------------------------------------------

function useSender(onDone: () => void, toast: (m: string, k?: 'ok' | 'error') => void) {
  const concours = useConcours()
  const [busy, setBusy] = useState(false)
  const [retry, setRetry] = useState<null | (() => void)>(null)
  const send = useCallback(async (matchId: string, body: Record<string, unknown>) => {
    // Le même clientRequestId est renvoyé à chaque essai : le serveur ne rejoue jamais deux fois.
    const payload = { ...body, clientRequestId: (body.clientRequestId as string) ?? uuid() }
    setBusy(true)
    setRetry(null)
    for (let attempt = 0; attempt < 3; attempt++) {
      const res = await api<{ status: string; duplicate: boolean }>(concours.api(`/matches/${matchId}/score`), 'POST', payload)
      if (res.ok) {
        setBusy(false)
        toast(res.data.status === 'VALIDATED' ? 'Score validé ✓' : res.data.status === 'DISPUTED' ? 'Scores différents : litige signalé' : 'Score envoyé ✓')
        onDone()
        return true
      }
      if (!res.network) {
        setBusy(false)
        toast(res.data.error ?? 'Erreur', 'error')
        onDone()
        return false
      }
      await new Promise((r) => setTimeout(r, 1200 * (attempt + 1)))
    }
    setBusy(false)
    setRetry(() => () => send(matchId, payload))
    return false
  }, [onDone, toast])
  return { busy, retry, send }
}

function CurrentMatch({ me, teams, onChange, toast }: {
  me: Me; teams: Map<string, LiveTeam>; onChange: () => void; toast: (m: string, k?: 'ok' | 'error') => void
}) {
  const m = me.current
  const [editing, setEditing] = useState(false)
  const { busy, retry, send } = useSender(() => { setEditing(false); onChange() }, toast)
  const lastStatus = useRef(m?.status)
  useEffect(() => { if (m?.status !== lastStatus.current) { lastStatus.current = m?.status; setEditing(false) } }, [m?.status])

  if (!m) return <div className="card-felt p-5"><Empty icon="♠" title="Pas de partie en cours" hint="Votre table s'affichera ici dès que le tour sera publié." /></div>
  const opp = m.opponentId ? teams.get(m.opponentId) : undefined

  const head = (
    <div className="flex items-center gap-3 px-4 pt-4">
      {m.tableLabel && <TablePlate label={m.tableLabel} size="lg" />}
      <div className="min-w-0 flex-1">
        <p className="text-xs font-bold uppercase tracking-wider text-rb-ink/50">{m.label}</p>
        <p className="truncate text-lg font-bold">contre {teamName(opp)}</p>
      </div>
    </div>
  )

  if (m.isBye) {
    return <div className="card-paper p-5 text-center"><p className="text-4xl">☕</p><p className="mt-2 font-display text-2xl">Exempts ce tour</p><p className="text-sm text-rb-ink/60">Victoire offerte. Profitez du bar, on vous rappelle au prochain tour.</p></div>
  }

  if (m.status === 'VALIDATED' && m.final) {
    const won = m.final.us > m.final.them
    const draw = m.final.us === m.final.them
    return (
      <div key={`v-${m.id}`} className="card-paper flip-in overflow-hidden">
        {head}
        <div className="px-4 pb-4 pt-3">
          <Score us={m.final.us} them={m.final.them} tone="green" />
          <p className="mt-2 text-center font-display text-2xl">{draw ? 'Match nul' : won ? 'Victoire !' : 'Défaite… la revanche au prochain tour'}</p>
          <p className="text-center text-xs text-rb-ink/50">Score validé{m.isForfeit ? ' (forfait)' : ''}. Attendez l’annonce du tour suivant.</p>
        </div>
      </div>
    )
  }

  const entry = (initial?: UsThem, cta = 'Valider le score') => (
    <ScoreEntry key={`${m.id}-${m.status}-${initial?.us ?? ''}`} rules={m.rules} side={m.side} initial={initial} busy={busy} cta={cta}
      onSubmit={(s) => send(m.id, { action: 'SUBMIT', us: s.us, them: s.them })} />
  )
  const retryBox = retry && (
    <div className="mx-4 mb-4 rounded-lg bg-rb-amber/20 p-3 text-sm">
      <p className="font-bold">Réseau perdu : le score n’est peut-être pas parti.</p>
      <button onClick={retry} className="btn-brass mt-2 w-full">Réessayer l’envoi</button>
      <p className="mt-1 text-xs text-rb-ink/60">Sans risque : un renvoi n’est jamais compté deux fois.</p>
    </div>
  )

  // Ils ont encodé, pas nous : confirmer ou contester.
  if (m.theirs && !m.mine && m.status === 'SUBMITTED') {
    return (
      <div className="card-paper glow-amber overflow-hidden">
        {head}
        <div className="space-y-3 px-4 pb-4 pt-3">
          <p className="text-center text-sm font-bold">{teamName(opp)} a encodé :</p>
          <Score us={m.theirs.us} them={m.theirs.them} tone="amber" />
          {!editing ? (
            <div className="grid grid-cols-2 gap-2">
              <button disabled={busy} onClick={() => send(m.id, { action: 'CONFIRM' })} className="btn-green">✅ Confirmer</button>
              <button disabled={busy} onClick={() => setEditing(true)} className="btn-red">❌ Contester</button>
            </div>
          ) : (
            <>
              <p className="text-center text-sm text-rb-ink/60">Encodez le bon score :</p>
              {entry(undefined, 'Envoyer notre score')}
              <button onClick={() => setEditing(false)} className="w-full text-sm text-rb-ink/50 underline">Annuler</button>
            </>
          )}
        </div>
        {retryBox}
      </div>
    )
  }

  if (m.status === 'DISPUTED' && m.mine && m.theirs) {
    return (
      <div className="card-paper overflow-hidden ring-2 ring-rb-red">
        {head}
        <div className="space-y-3 px-4 pb-4 pt-3">
          <p className="text-center font-display text-2xl text-rb-red">Litige</p>
          <div className="grid grid-cols-2 gap-2 text-center text-sm">
            <div className="rounded-lg bg-rb-ink/[0.05] p-2"><p className="text-xs text-rb-ink/55">Vous</p><p className="font-score text-xl">{m.mine.us} – {m.mine.them}</p></div>
            <div className="rounded-lg bg-rb-ink/[0.05] p-2"><p className="text-xs text-rb-ink/55">Eux</p><p className="font-score text-xl">{m.theirs.us} – {m.theirs.them}</p></div>
          </div>
          <p className="text-center text-xs text-rb-ink/55">(scores vus de votre côté : Nous – Eux) · Un arbitre va passer trancher.</p>
          {!editing ? (
            <div className="grid grid-cols-2 gap-2">
              <button disabled={busy} onClick={() => send(m.id, { action: 'CONFIRM' })} className="btn-ink">Ils ont raison</button>
              <button disabled={busy} onClick={() => setEditing(true)} className="btn-ink">Corriger le nôtre</button>
            </div>
          ) : entry(m.mine, 'Renvoyer notre score')}
        </div>
        {retryBox}
      </div>
    )
  }

  if (m.mine && !editing) {
    return (
      <div className="card-paper overflow-hidden">
        {head}
        <div className="space-y-3 px-4 pb-4 pt-3">
          <Score us={m.mine.us} them={m.mine.them} tone="amber" />
          <p className="text-center text-sm">⏳ En attente de la confirmation de <b>{teamName(opp)}</b></p>
          <p className="text-center text-xs text-rb-ink/55">Ils confirment depuis leur téléphone (ou encodent le même score).</p>
          <button onClick={() => setEditing(true)} className="btn-ink w-full">Corriger notre score</button>
        </div>
        {retryBox}
      </div>
    )
  }

  return (
    <div className="card-paper overflow-hidden">
      {head}
      <div className="px-4 pb-4 pt-3">{entry(m.mine ?? undefined)}</div>
      {retryBox}
    </div>
  )
}

function Score({ us, them, tone }: { us: number; them: number; tone: 'green' | 'amber' }) {
  return (
    <div className={`grid grid-cols-2 gap-2 rounded-xl p-3 text-center ${tone === 'green' ? 'bg-rb-green/20' : 'bg-rb-amber/15'}`}>
      <div><p className="text-xs font-bold uppercase tracking-wider text-rb-ink/55">Nous</p><p className="font-score text-4xl">{us}</p></div>
      <div><p className="text-xs font-bold uppercase tracking-wider text-rb-ink/55">Eux</p><p className="font-score text-4xl">{them}</p></div>
    </div>
  )
}

/** Deux champs « Nous / Eux » + pavé numérique + contrôle de vraisemblance. */
function ScoreEntry({ rules, side, initial, busy, cta, onSubmit }: {
  rules: ScoreRules; side: 'A' | 'B'; initial?: UsThem; busy: boolean; cta: string; onSubmit: (s: UsThem) => void
}) {
  const [us, setUs] = useState(initial ? String(initial.us) : '')
  const [them, setThem] = useState(initial ? String(initial.them) : '')
  const [field, setField] = useState<'us' | 'them'>('us')
  const [warnings, setWarnings] = useState<string[] | null>(null)
  const [error, setError] = useState('')

  const onKey = (k: string) => {
    setWarnings(null)
    setError('')
    const [val, set] = field === 'us' ? [us, setUs] : [them, setThem]
    if (k === '⌫') set(val.slice(0, -1))
    else if (k === 'C') set('')
    else if (val.length < 5) set((val === '0' ? '' : val) + k)
  }

  const validate = () => {
    if (us === '' || them === '') return setError('Remplissez les deux scores.')
    const s = toAB(side, Number(us), Number(them))
    const c = checkScore(s.scoreA, s.scoreB, rules)
    if (c.errors.length) return setError(c.errors[0])
    if (c.warnings.length && !warnings) return setWarnings(c.warnings)
    onSubmit({ us: Number(us), them: Number(them) })
  }

  const box = (key: 'us' | 'them', label: string, value: string) => (
    <button type="button" onClick={() => setField(key)}
      className={`rounded-xl border-2 p-2 text-center transition ${field === key ? 'border-rb-brass bg-white' : 'border-rb-ink/10 bg-white/50'}`}>
      <span className="block text-xs font-bold uppercase tracking-wider text-rb-ink/55">{label}</span>
      <span className="block h-11 font-score text-4xl text-rb-ink">{value || <span className="text-rb-ink/20">0</span>}</span>
    </button>
  )

  return (
    <div className="space-y-3">
      <p className="text-center text-xs text-rb-ink/55">
        {rules.mode === 'DONNES' ? `Partie en ${rules.donnes} donnes` : `Premier à ${rules.target} points`} · Nous = votre doublette
      </p>
      <div className="grid grid-cols-2 gap-2">{box('us', 'Nous', us)}{box('them', 'Eux', them)}</div>
      {error && <p className="text-center text-sm font-bold text-rb-red">{error}</p>}
      {warnings && (
        <div className="rounded-lg bg-rb-amber/25 p-3 text-sm">
          <p className="font-bold">Vous êtes sûrs ?</p>
          <ul className="list-inside list-disc text-rb-ink/75">{warnings.map((w) => <li key={w}>{w}</li>)}</ul>
          <div className="mt-2 grid grid-cols-2 gap-2">
            <button onClick={() => setWarnings(null)} className="btn-ink py-2">Corriger</button>
            <button disabled={busy} onClick={() => onSubmit({ us: Number(us), them: Number(them) })} className="btn-brass py-2">Oui, envoyer</button>
          </div>
        </div>
      )}
      <div className="rounded-xl bg-rb-felt p-2"><NumPad onKey={onKey} disabled={busy} /></div>
      {!warnings && <button disabled={busy} onClick={validate} className="btn-brass w-full text-lg">{busy ? 'Envoi…' : cta}</button>}
    </div>
  )
}

// --- Personnalisation & historique ---------------------------------------------------------------

function Customize({ team, onSaved }: { team: LiveTeam; onSaved: () => void }) {
  const concours = useConcours()
  const [open, setOpen] = useState(!team.name)
  const [form, setForm] = useState({ name: team.name, player1: team.player1, player2: team.player2, suit: team.suit, color: team.color })
  const [busy, setBusy] = useState(false)
  const save = async () => {
    setBusy(true)
    const res = await api(concours.api(`/teams/${team.id}`), 'PATCH', form)
    setBusy(false)
    if (res.ok) { setOpen(false); onSaved() }
  }
  if (!open) {
    return <button onClick={() => setOpen(true)} className="btn-ghost w-full">✏️ Personnaliser la doublette</button>
  }
  return (
    <section className="card-felt space-y-4 p-4">
      <div className="flex items-center gap-3">
        <SuitBadge suit={form.suit} color={form.color} size={48} />
        <p className="font-display text-xl">{form.name || 'Votre doublette'}</p>
      </div>
      <div>
        <label className="label">Nom de la doublette</label>
        <input value={form.name} maxLength={40} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="ex : Les Valets de Cœur" className="input" />
      </div>
      <div>
        <label className="label">Votre couleur de carte</label>
        <div className="grid grid-cols-4 gap-2">
          {SUITS.map((s) => (
            <button key={s} onClick={() => setForm({ ...form, suit: s })}
              className={`h-14 rounded-lg bg-rb-paper text-3xl ${s === '♥' || s === '♦' ? 'text-rb-red' : 'text-rb-ink'} ${form.suit === s ? 'ring-4 ring-rb-brass' : 'opacity-70'}`}>{s}</button>
          ))}
        </div>
      </div>
      <div>
        <label className="label">Couleur</label>
        <div className="grid grid-cols-6 gap-2">
          {TEAM_COLORS.map((c) => (
            <button key={c} onClick={() => setForm({ ...form, color: c })} aria-label={c}
              className={`h-10 rounded-full ${form.color === c ? 'ring-4 ring-rb-brass ring-offset-2 ring-offset-rb-felt2' : ''}`} style={{ background: c }} />
          ))}
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <div><label className="label">Joueur 1</label><input value={form.player1} maxLength={40} onChange={(e) => setForm({ ...form, player1: e.target.value })} className="input" placeholder="facultatif" /></div>
        <div><label className="label">Joueur 2</label><input value={form.player2} maxLength={40} onChange={(e) => setForm({ ...form, player2: e.target.value })} className="input" placeholder="facultatif" /></div>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <button onClick={() => setOpen(false)} className="btn-ghost">Fermer</button>
        <button disabled={busy} onClick={save} className="btn-brass">Enregistrer</button>
      </div>
    </section>
  )
}

function History({ me, teams }: { me: Me; teams: Map<string, LiveTeam> }) {
  if (me.history.length === 0) return null
  return (
    <section>
      <h2 className="mb-2 font-display text-xl">Nos parties</h2>
      <ul className="space-y-1.5">
        {me.history.map((h) => {
          const res = h.isBye ? 'E' : !h.final ? '?' : h.final.us > h.final.them ? 'V' : h.final.us < h.final.them ? 'D' : 'N'
          return (
            <li key={h.id} className="card-paper flex items-center gap-3 px-3 py-2">
              <span className={`flex h-8 w-8 items-center justify-center rounded-md font-score font-bold ${res === 'V' || res === 'E' ? 'bg-rb-green/30' : res === 'D' ? 'bg-rb-red/15 text-rb-red' : 'bg-rb-ink/10'}`}>{res}</span>
              <span className="min-w-0 flex-1">
                <span className="block text-xs text-rb-ink/50">{h.label}</span>
                <span className="block truncate font-semibold">{h.isBye ? 'Exempt' : `contre ${teamName(h.opponentId ? teams.get(h.opponentId) : undefined)}`}</span>
              </span>
              {h.final && !h.isBye && <span className="font-score">{h.final.us} – {h.final.them}</span>}
            </li>
          )
        })}
      </ul>
    </section>
  )
}
