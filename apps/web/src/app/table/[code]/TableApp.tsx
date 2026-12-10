'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import type { Seat } from '@rebelote/engine'
import type { PublicEvent } from '@rebelote/shared'
import { useGame, type Snapshot } from '@/lib/game/useGame'
import { NameForm, fetchPlayer, type GamePlayer } from '@/components/game/NameForm'
import { Lobby } from '@/components/game/Lobby'
import { GameTable } from '@/components/game/GameTable'
import { CardBack, CardFace } from '@/components/game/cards'

type Handlers = { onEvent: (e: PublicEvent, s: Snapshot) => void; onNudge: (seat: Seat) => void }

/** /table/{code} : prénom (si besoin) → salle d'attente → partie. */
export function TableApp({ code, exists, hostName }: { code: string; exists: boolean; hostName: string | null }) {
  const [player, setPlayer] = useState<GamePlayer | null | undefined>(undefined)
  useEffect(() => {
    void fetchPlayer().then(setPlayer)
  }, [])

  if (!exists) return <Empty title="Cette table n’existe pas" text="Le lien est peut-être incomplet. Demande-le à nouveau à celui qui t’a invité, ou crée ta propre table." />
  if (player === undefined) return <Loading text="On installe la table…" />
  if (!player)
    return (
      <div className="mx-auto flex min-h-[100dvh] max-w-sm flex-col justify-center px-5 py-8">
        <div className="mb-6 flex justify-center" aria-hidden>
          <CardFace card={{ rank: 'Q', suit: 'H' }} className="h-32 w-[92px] -rotate-6 drop-shadow-2xl" label={false} />
          <CardFace card={{ rank: 'K', suit: 'H' }} className="-ml-8 mt-2 h-32 w-[92px] rotate-6 drop-shadow-2xl" label={false} />
        </div>
        <h1 className="font-display text-center text-[2.1rem] leading-tight">{hostName ? `${hostName} t’invite à sa table` : 'On t’attend à la table'}</h1>
        <p className="mb-6 mt-2 text-center text-rb-paper/65">Une partie de belote entre amis. Pas besoin de compte : ton prénom suffit.</p>
        <NameForm cta="M’asseoir à la table" onDone={setPlayer} />
      </div>
    )
  return <GameRoot code={code} />
}

function GameRoot({ code }: { code: string }) {
  const handlers = useRef<Handlers | null>(null)
  const game = useGame(code, {
    onEvent: (e, s) => handlers.current?.onEvent(e, s),
    onNudge: (seat) => handlers.current?.onNudge(seat),
  })
  const bindEvents = useCallback((h: Handlers | null) => {
    handlers.current = h
  }, [])
  const { snap } = game

  if (game.fatal === 'NOT_FOUND') return <Empty title="Cette table n’existe plus" text="Elle a peut-être été fermée. Crée une nouvelle table depuis l’accueil." />
  if (game.fatal === 'NO_IDENTITY') return <Empty title="Qui es-tu ?" text="Ton prénom n’a pas été retenu par ce navigateur. Recharge la page pour le saisir à nouveau." />
  if (!snap) return <Loading text={game.link === 'offline' ? 'Pas de réseau…' : 'Connexion à la table…'} />

  if (snap.table.status === 'LOBBY' || !snap.view)
    return <Lobby table={snap.table} mySeat={snap.mySeat} meId={game.me?.playerId ?? null} sit={game.sit} setBot={game.setBot} start={game.start} notice={game.notice} />

  if (snap.mySeat === null)
    return <Empty title="La partie a déjà commencé" text="Les quatre places sont prises. Tu pourras rejoindre la revanche ou créer ta propre table." />

  return (
    <GameTable
      snap={snap as Snapshot & { view: NonNullable<Snapshot['view']>; mySeat: Seat }}
      link={game.link}
      pending={game.pending}
      chats={game.chats}
      notice={game.notice}
      bindEvents={bindEvents}
      api={{ play: game.play, pass: game.pass, take: game.take, cont: game.cont, chat: game.chat, rematch: game.rematch }}
    />
  )
}

function Loading({ text }: { text: string }) {
  return (
    <div className="flex min-h-[100dvh] flex-col items-center justify-center gap-4" role="status">
      <div className="relative h-24 w-16" aria-hidden>
        <CardBack className="deal-bounce absolute inset-0 h-24 w-16" />
      </div>
      <p className="text-sm text-rb-paper/65">{text}</p>
    </div>
  )
}

function Empty({ title, text }: { title: string; text: string }) {
  return (
    <div className="mx-auto flex min-h-[100dvh] max-w-sm flex-col items-center justify-center px-6 text-center">
      <CardBack className="mb-5 h-28 w-20 -rotate-6 drop-shadow-2xl" />
      <h1 className="font-display text-3xl leading-tight">{title}</h1>
      <p className="mt-2 text-rb-paper/65">{text}</p>
      <Link href="/" className="btn-brass mt-6 w-full">
        Créer une table
      </Link>
    </div>
  )
}
