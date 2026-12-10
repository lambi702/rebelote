'use client'

import Link from 'next/link'
import { useNow } from '@/lib/useLive'
import { Spinner } from '@/components/ui'
import { useStaff } from '@/components/staff/StaffContext'
import { Alerts, PrimaryAction, ProgressBar, Section, TimerControls } from '@/components/staff/widgets'
import { CLink } from '@/components/ConcoursContext'

export default function Dashboard() {
  const { live, overview } = useStaff()
  const now = useNow(30000)
  if (!live || !overview) return <Spinner />
  const n = overview.counts.active
  const s = overview.suggestions
  const checks: Array<{ ok: boolean | 'warn'; label: string; hint?: string; href?: string }> = [
    { ok: n >= 4 ? true : 'warn', label: `${n} doublettes actives`, hint: n < 8 ? 'Moins de 8 : des revanches seront probablement nécessaires en fin de Mêlée.' : undefined, href: '/staff/doublettes' },
    { ok: 'warn', label: 'Fiches QR + PIN imprimées et distribuées', hint: 'À vérifier à la main.', href: '/qrcodes' },
    { ok: !overview.simulation, label: overview.simulation ? 'Mode simulation ACTIF : il invente des scores !' : 'Mode simulation désactivé', href: '/staff/config' },
    { ok: live.prizes.warnings.filter((w) => !w.includes('prorata')).length === 0, label: `Grille de cagnotte : ${live.prizes.totalPct} %`, hint: live.prizes.warnings[0], href: '/staff/config' },
    { ok: s.effectiveSwissRounds <= Math.max(1, overview.counts.teams - 1), label: `${s.effectiveSwissRounds} tours de Mêlée (conseillé : ${s.swissRounds})`, href: '/staff/config' },
    { ok: s.effectiveMainSize >= 2 || n < 4 ? true : 'warn', label: `Tableau d'Atout : ${s.effectiveMainSize} · Rebelote : ${s.effectiveLosersSize}`, href: '/staff/config' },
    { ok: overview.counts.referees > 0 ? true : 'warn', label: `${overview.counts.referees} compte(s) arbitre`, href: '/staff/comptes' },
  ]
  const recent = live.activity.slice(0, 12)
  return (
    <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1fr)_22rem]">
      <div className="space-y-6">
        <Section title={live.stage.label}>
          <ProgressBar data={live} />
          <PrimaryAction />
          <Alerts />
        </Section>
        <TimerControls />
        <Section title="Fil de la soirée">
          {recent.length === 0 ? <p className="text-sm text-rb-paper/50">Rien pour l’instant.</p> : (
            <ul className="space-y-1">
              {recent.map((a) => (
                <li key={a.id} className="flex gap-3 rounded-lg px-2 py-1.5 text-sm hover:bg-white/5">
                  <span className="w-12 shrink-0 font-score text-xs text-rb-paper/45">{new Date(a.at).toLocaleTimeString('fr-BE', { hour: '2-digit', minute: '2-digit' })}</span>
                  <span><b>{a.title}</b> <span className="text-rb-paper/60">{a.detail}</span></span>
                </li>
              ))}
            </ul>
          )}
        </Section>
      </div>
      <aside className="space-y-6">
        <Section title="Check-list jour J">
          <ul className="space-y-1.5">
            {checks.map((c) => (
              <li key={c.label}>
                <Link href={c.href ?? '#'} className="flex gap-2 rounded-lg bg-black/20 px-3 py-2 text-sm hover:bg-black/30">
                  <span>{c.ok === true ? '✅' : c.ok === 'warn' ? '🟡' : '❌'}</span>
                  <span><span className={c.ok === false ? 'font-bold text-[#ff8a8a]' : ''}>{c.label}</span>{c.hint && <span className="block text-xs text-rb-paper/50">{c.hint}</span>}</span>
                </Link>
              </li>
            ))}
          </ul>
          <p className="text-xs text-rb-paper/45">Durée estimée : ~{Math.round(s.estimatedMin / 60 * 10) / 10} h ({s.estimatedMin} min){live.timer ? '' : ''}.</p>
        </Section>
        <Section title="Raccourcis">
          <div className="grid grid-cols-2 gap-2 text-sm">
            <CLink href="/ecran" target="_blank" className="btn-ghost py-2">Écran TV ↗</CLink>
            <CLink href="/qrcodes" className="btn-ghost py-2">QR & PIN</CLink>
            <CLink href="/" target="_blank" className="btn-ghost py-2">Page publique ↗</CLink>
            <CLink href="/staff/parties" className="btn-ghost py-2">Saisir un score</CLink>
          </div>
          <p className="text-xs text-rb-paper/35">Mis à jour {new Date(now).toLocaleTimeString('fr-BE')}</p>
        </Section>
      </aside>
    </div>
  )
}
