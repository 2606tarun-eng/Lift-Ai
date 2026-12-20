"use client";

/* eslint-disable @next/next/no-img-element -- Figma Make export renders local /lifts/*.webp artwork with plain <img>; swap to next/image if image optimisation is needed. */

import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { MODES, useLiftGuardStore } from './state'
import type { Clip, CoachText, Mode } from './state'
import type { AnalysisResult } from '@/types'
import { API_BASE_URL, fetchCoachExplanation, uploadVideo, waitForAnalysis } from '@/services/api'

const paths = {
  lift: 'M2 10v4m3-7v10m3-13v16m8-16v16m3-13v10m3-7v4M8 12h8',
  pulse: 'M2 12h5l3-7 4 14 3-7h5', arrow: 'M4 12h15m-6-6 6 6-6 6',
  diagonal: 'M6 18 18 6M7 6h11v11', chevron: 'm6 9 6 6 6-6',
  coach: 'm3 7 6 6m-6-1V7h5m13 10-6-6m6 1v5h-5',
  chart: 'M3 19h18M5 15l5-5 4 2 6-7m-5 0h5v5', book: 'M12 6v14M3 5h5c2 0 4 1 4 2 0-1 2-2 4-2h5v13h-5c-2 0-4 1-4 2-1-1-2-2-4-2H3z',
  users: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2m20 0v-2a4 4 0 0 0-3-4M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0Zm4-4a4 4 0 0 1 0 8',
  settings: 'M10 3h4l.7 2.5 2.5 1.4 2.5-.6 2 3.4-1.8 1.9v2.8l1.8 1.9-2 3.4-2.5-.6-2.5 1.4L14 23h-4l-.7-2.5-2.5-1.4-2.5.6-2-3.4 1.8-1.9v-2.8L2.3 9.7l2-3.4 2.5.6 2.5-1.4z M15.5 13a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0Z',
  collapse: 'm12 6-6 6 6 6m6-12-6 6 6 6', play: 'm8 5 12 7-12 7z',
  pause: 'M9 5v14m6-14v14', upload: 'M12 16V3m-5 5 5-5 5 5M4 15v5h16v-5',
  refresh: 'M20 7v5h-5M4 17v-5h5m-4-2a7 7 0 0 1 12-4l3 6M4 12l3 6a7 7 0 0 0 12-4',
  check: 'm4 12 5 5L20 6', warn: 'M12 8v5m0 3v.1M10 3 2 18a1 1 0 0 0 1 2h18a1 1 0 0 0 1-2L14 3a2 2 0 0 0-4 0Z',
  camera: 'M3 6h18v13H3zM8 6l2-3h4l2 3m0 6.5a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z',
  calendar: 'M3 5h18v16H3zM7 3v4m10-4v4M3 10h18', expand: 'M8 4H4v4m12-4h4v4M4 16v4h4m12-4v4h-4',
  close: 'm6 6 12 12M18 6 6 18', menu: 'M3 6h18M3 12h18M3 18h18',
  bolt: 'm13 2-9 12h7l-1 8 10-12h-7z', user: 'M20 21v-2a7 7 0 0 0-7-7h-2a7 7 0 0 0-7 7v2m12-15a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z',
  target: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0Zm-5 0a5 5 0 1 1-10 0 5 5 0 0 1 10 0Zm-5 0h.01',
}
type IconName = keyof typeof paths
function Icon({ name, size = 18 }: { name: IconName; size?: number }) {
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className="shrink-0"><path d={paths[name]} /></svg>
}

const lifts = [
  { id: 'deadlift', name: 'Deadlift', short: 'Deadlift', code: 'DL', weight: 120, issue: 'Lumbar rounding during mid-drive', cue: 'Brace your torso before the bar breaks from the floor.' },
  { id: 'squat', name: 'Back Squat', short: 'Squat', code: 'SQ', weight: 100, issue: 'Torso lean out of the bottom', cue: 'Keep the bar over midfoot and drive your upper back into the bar.' },
  { id: 'bench', name: 'Bench Press', short: 'Bench Press', code: 'BP', weight: 75, issue: 'Elbow flare during the press', cue: 'Keep your shoulders set and your wrists stacked over your elbows.' },
] as const
type Lift = typeof lifts[number]
const modes = MODES
const nav = [
  { url: '/dashboard', label: 'Analysis Engine', icon: 'pulse' },
  { url: '/accessory-coach', label: 'Accessory Coach', icon: 'coach' },
  { url: '/progress', label: 'Progress Dashboard', icon: 'chart' },
  { url: '/how-it-works', label: 'How It Works', icon: 'book' },
  { url: '/community', label: 'Community', icon: 'users' },
] as const
type Go = (path: string) => void
const btn = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-md border border-line bg-raised px-3.5 font-medium text-chalk transition-colors hover:border-[#73777a] hover:bg-[#303234]'
const lightBtn = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-md border border-chalk bg-chalk px-4 font-semibold text-obsidian transition-colors hover:border-white hover:bg-white'
const label = 'font-medium uppercase tracking-[.15em] text-muted'
const chip = 'inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-line bg-[#252729] px-2.5 py-1 text-muted'
const sage = 'border-[#465447] bg-[#29342b] text-sage'
const rust = 'border-[#60473f] bg-[#382824] text-rust'
const cardFrame = 'min-w-0 rounded-card border shadow-card'
const card = `${cardFrame} border-card-edge bg-panel`
const insetCard = 'min-w-0 rounded-xl border border-line bg-card-inset'

function Brand({ compact = false }: { compact?: boolean }) {
  return <span className="inline-flex shrink-0 items-center gap-2.5"><span className="grid size-9 place-items-center rounded-md border border-line bg-raised"><Icon name="lift" size={22} /></span>{!compact && <span className="whitespace-nowrap font-display text-[26px] leading-none font-bold tracking-[.045em]">LIFTGUARD<span className="ml-1 text-muted">AI</span></span>}</span>
}

function Panel({ title, icon, subtitle, children, end, compact = false, className = '' }: { title: string; icon?: IconName; subtitle?: string; children: ReactNode; end?: ReactNode; compact?: boolean; className?: string }) {
  return <section className={`${card} ${compact ? 'p-3 sm:p-3.5' : 'p-4 sm:p-5'} ${className}`}>
    <div className={`flex flex-wrap justify-between gap-x-3 ${compact ? 'mb-2.5 items-center gap-y-1' : 'mb-4 items-start gap-y-2'}`}>
      <div><h2 className="flex items-center gap-2.5 text-base font-semibold tracking-tight sm:text-[17px]">{icon && <span className="text-muted"><Icon name={icon} /></span>}{title}</h2>{subtitle && <p className="mt-1.5 text-muted">{subtitle}</p>}</div>{end}
    </div>{children}
  </section>
}

function LiftImage({ lift, asset = lift.id, fit = 'cover', className = '' }: { lift: Lift; asset?: string; fit?: 'cover' | 'contain'; className?: string }) {
  const [failed, setFailed] = useState(false)
  return failed ? <div className="absolute inset-0 grid place-content-center justify-items-center gap-2 bg-raised text-muted"><Icon name="lift" size={32} />{lift.name} preview unavailable</div> :
    <img onError={() => setFailed(true)} className={`absolute inset-0 size-full ${fit === 'contain' ? 'object-contain' : 'object-cover'} ${className}`} src={`/lifts/${asset}.webp?v=3`} alt={`${lift.name} athlete with form landmarks`} />
}

const spineTraces: Record<Lift['id'], { height: number; points: string }> = {
  deadlift: { height: 50.35, points: '45.9,16 55.6,19.9 59.5,23.7' },
  squat: { height: 59.7, points: '49.5,13.3 57.6,32.4 59,34.1' },
  bench: { height: 59.7, points: '46,33.6 60,38.5 69,45.5' },
}
function WarningTrace({ lift }: { lift: Lift }) {
  const { height, points } = spineTraces[lift.id]
  return <svg aria-hidden="true" viewBox={`0 0 100 ${height}`} preserveAspectRatio="xMidYMid meet" className="pointer-events-none absolute inset-0 size-full">
    <polyline points={points} vectorEffect="non-scaling-stroke" fill="none" stroke="#e39783" strokeWidth="3" strokeLinecap="round" />
  </svg>
}

function ParticleField() {
  const canvas = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const surface = canvas.current
    const ctx = surface?.getContext('2d')
    if (!surface || !ctx) return

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)')
    const reach = 155
    const particles = Array.from({ length: 124 }, () => ({
      x: Math.random(), y: Math.random(), phase: Math.random() * Math.PI * 2,
      depth: Math.random(), dx: 0, dy: 0,
    }))
    let pointer: { x: number; y: number } | null = null
    let width = 0, height = 0, frame = 0

    const draw = (time: number) => {
      ctx.clearRect(0, 0, width, height)
      const count = Math.min(particles.length, Math.max(28, Math.round(width * height / 10000)))
      for (let i = 0; i < count; i++) {
        const dot = particles[i]
        const drift = time * .0005 * (.5 + dot.depth) + dot.phase
        const x = dot.x * width + Math.sin(drift) * 12
        const y = dot.y * height + Math.cos(drift * .8) * 9
        const vx = x - (pointer?.x ?? x)
        const vy = y - (pointer?.y ?? y)
        const distance = Math.hypot(vx, vy)
        const proximity = pointer ? Math.max(0, 1 - distance / reach) : 0
        const push = proximity * proximity * 50 / Math.max(distance, 1)
        dot.dx += (vx * push - dot.dx) * .085
        dot.dy += (vy * push - dot.dy) * .085

        ctx.beginPath()
        ctx.arc(x + dot.dx, y + dot.dy, .85 + dot.depth * 1.05 + proximity * .45, 0, Math.PI * 2)
        ctx.fillStyle = `rgba(189, 201, 194, ${.19 + dot.depth * .27 + proximity * .25})`
        ctx.fill()
      }
      frame = requestAnimationFrame(draw)
    }
    const resize = () => {
      const scale = Math.min(window.devicePixelRatio || 1, 1.75)
      width = surface.clientWidth
      height = surface.clientHeight
      surface.width = Math.round(width * scale)
      surface.height = Math.round(height * scale)
      ctx.setTransform(scale, 0, 0, scale, 0, 0)
    }
    const reset = () => {
      cancelAnimationFrame(frame)
      pointer = null
      resize()
      if (!reducedMotion.matches && !document.hidden) frame = requestAnimationFrame(draw)
    }
    const move = (event: PointerEvent) => {
      if (event.pointerType === 'mouse' || event.pointerType === 'pen') pointer = { x: event.clientX, y: event.clientY }
    }
    const clearPointer = () => { pointer = null }

    reset()
    window.addEventListener('resize', resize)
    window.addEventListener('pointermove', move, { passive: true })
    window.addEventListener('blur', clearPointer)
    document.documentElement.addEventListener('pointerleave', clearPointer)
    document.addEventListener('visibilitychange', reset)
    reducedMotion.addEventListener('change', reset)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('resize', resize)
      window.removeEventListener('pointermove', move)
      window.removeEventListener('blur', clearPointer)
      document.documentElement.removeEventListener('pointerleave', clearPointer)
      document.removeEventListener('visibilitychange', reset)
      reducedMotion.removeEventListener('change', reset)
    }
  }, [])

  return <canvas ref={canvas} aria-hidden="true" className="pointer-events-none fixed inset-0 -z-10 size-full motion-reduce:hidden" />
}

function Landing({ choose, signIn }: { choose: (lift: Lift) => void; signIn: () => void }) {
  const features: { icon: IconName; name: string; desc: string }[] = [
    { icon: 'pulse', name: 'Pose tracking', desc: 'MediaPipe pose tracking on a side-on deadlift clip' },
    { icon: 'camera', name: 'Error snapshots', desc: 'Auto-paused rounded-back frame with skeleton overlay' },
    { icon: 'chart', name: 'Strength analytics', desc: 'Explore sample Snowflake strength trends' },
  ]
  return <div className="flex min-h-svh flex-col lg:[@media(min-height:600px)]:h-svh">
    <header className="sticky top-0 z-30 shrink-0 border-b border-line bg-rail">
      <div className="mx-auto flex max-w-[1536px] items-center justify-between gap-x-3 px-5 py-2.5 sm:px-9 lg:px-14 lg:py-2">
        <Link href="/select" className="flex min-h-11 items-center"><Brand /></Link>
        <button className={`${btn} shrink-0`} onClick={signIn}>Sign In <Icon name="diagonal" size={15} /></button>
      </div>
    </header>
    <main className="mx-auto flex w-full max-w-[1320px] flex-1 flex-col px-5 sm:px-9 lg:px-14">
      <section aria-labelledby="landing-title" className="flex flex-col items-center justify-center py-9 text-center sm:py-12 lg:py-5 lg:[@media(min-height:600px)]:flex-1">
        <h1 id="landing-title" className="font-display text-[clamp(3.15rem,7vw,7rem)] leading-[.92] font-bold tracking-[.01em] uppercase lg:text-[clamp(3.75rem,min(7.5vw,12svh),7.5rem)]">Better form.<span className="block text-sage sm:inline"> Stronger lifts.</span></h1>
        <p className="mx-auto mt-4 max-w-md text-base leading-relaxed text-muted">Review your form, rep by rep.</p>
      </section>
      <section id="exercise-library" aria-labelledby="library-title" className="mx-auto w-full shrink-0 scroll-mt-44 md:scroll-mt-32 lg:max-w-[min(100%,calc(145svh+100px))] lg:scroll-mt-20">
        <div className="mb-3 flex items-center gap-3 border-b border-line pb-2.5">
          <h2 id="library-title" className="font-display text-[28px] leading-none font-semibold tracking-wide uppercase">Choose your lift</h2>
        </div>
        <div className="grid gap-5 sm:grid-cols-3 lg:gap-7">
          {lifts.map(lift => <button key={lift.id} aria-label={`Open ${lift.name} analysis`} onClick={() => choose(lift)} className="group relative flex min-w-0 flex-col rounded-lg text-left transition-[translate,scale] duration-200 ease-out hover:z-10 focus-visible:z-10 motion-safe:hover:-translate-y-1.5 motion-safe:hover:scale-[1.018] motion-safe:focus-visible:-translate-y-1.5 motion-safe:focus-visible:scale-[1.018] motion-safe:active:translate-y-0 motion-safe:active:scale-[.985]">
            <span className="relative block aspect-[5/3] w-full overflow-hidden rounded-lg shadow-[0_8px_18px_-9px_#0009] transition-shadow group-hover:shadow-[0_14px_26px_-10px_#000c]"><LiftImage lift={lift} fit="contain" /></span>
            <span className="flex min-h-11 min-w-0 items-center justify-between gap-2 px-0.5 pt-1.5">
              <span className="font-display text-[clamp(1.5rem,2.6vw,2.1rem)] leading-none font-semibold uppercase">{lift.name}</span>
              <span className="text-muted group-hover:text-sage"><Icon name="diagonal" size={19} /></span>
            </span>
          </button>)}
        </div>
      </section>
      <footer id="features" className="mt-2 flex shrink-0 scroll-mt-44 flex-wrap items-center justify-between gap-x-5 gap-y-2 border-t border-line py-3 text-sm text-muted md:scroll-mt-32 lg:scroll-mt-20">
        <ul aria-label="Features" className="flex flex-wrap gap-x-4 gap-y-1.5">{features.map(item => <li key={item.name} className="inline-flex items-center gap-1.5" title={item.desc}><Icon name={item.icon} size={15} />{item.name}</li>)}</ul>
        <span className="hidden sm:inline">Interactive demo</span>
      </footer>
    </main>
  </div>
}

type RealSummary = { reps: number; faultTime: number | null; faultUrl: string | null; coachSource: string; verdicts: string[] }
type Summary = ReturnType<typeof getSummary> & { real?: RealSummary }
/** Backend-served media (snapshots) live on the API origin; bundled sample assets stay relative. */
const media = (url: string) => url.startsWith('/media/') ? `${API_BASE_URL}${url}` : url
function getRealSummary(result: AnalysisResult, coach: { text: string; source: string } | null): Summary {
  const fault = result.errors[0] ?? null
  const good = result.rep_count > 0 && !fault
  const spines = result.frames.map(f => f.spine_angle_deg), hips = result.frames.map(f => f.hip_angle_deg)
  return {
    good, score: Math.round(result.form_score_pct),
    spine: Math.round(spines.length ? Math.max(...spines) : 0), hip: Math.round(hips.length ? Math.min(...hips) : 0), path: 'n/a',
    issue: result.rep_count === 0 ? 'No complete rep detected' : good ? 'No rounded back detected' : 'Rounded back detected',
    cue: coach?.text ?? result.insights[0] ?? '',
    real: { reps: result.rep_count, faultTime: fault?.timestamp_sec ?? null, faultUrl: fault ? media(fault.frame_url) : null, coachSource: coach?.source ?? '', verdicts: result.insights },
  }
}
function getSummary(lift: Lift, mode: Mode) {
  const good = mode === 'Good Lift'
  const index = lifts.indexOf(lift)
  return {
    good, score: (good ? 97 : mode === 'Early Hip Rise' ? 83 : 88) - index,
    spine: good ? 175 : mode === 'Early Hip Rise' ? 169 : 165,
    hip: good ? 87 : mode === 'Early Hip Rise' ? 70 : 82,
    path: good ? '0.01 m' : mode === 'Early Hip Rise' ? '0.05 m' : '0.02 m',
    issue: good ? 'No form error detected' : mode === 'Early Hip Rise' ? (lift.id === 'bench' ? 'Hips lifted off the bench' : 'Hips rising before the shoulders') : lift.issue,
    cue: good ? 'Keep the same tempo and setup on the next set.' : mode === 'Early Hip Rise' ? (lift.id === 'bench' ? 'Keep your hips planted as you press.' : 'Drive through your feet and let your chest and hips rise together.') : lift.cue,
  }
}
const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`

function Analysis({ lift, summary, mode, setMode, time, setTime, clip, setClip, overlay, autoPause, status, statusMessage, onUpload, onSample, onReanalyze, onCancel, onRetry, canReanalyze }: {
  lift: Lift; summary: Summary; mode: Mode; setMode: (mode: Mode) => void; time: number; setTime: (n: number) => void;
  clip: Clip | null; setClip: (clip: Clip | null) => void; overlay: boolean; autoPause: boolean;
  status: 'idle' | 'analyzing' | 'done' | 'error'; statusMessage: string; onUpload: (file: File) => void; onSample: (kind: 'correct' | 'rounded') => void;
  onReanalyze: () => void; onCancel: () => void; onRetry: () => void; canReanalyze: boolean;
}) {
  const [playing,setPlaying] = useState(false)
  const [drop,setDrop] = useState(false)
  const [dragging,setDragging] = useState(false)
  const [notice,setNotice] = useState('')
  const [videoError,setVideoError] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const player = useRef<HTMLDivElement>(null)
  const video = useRef<HTMLVideoElement>(null)
  const timeRef = useRef(time)
  timeRef.current = time
  const crossed = useRef(false)
  useEffect(() => {
    if (!playing || clip) return
    const interval = window.setInterval(() => {
      const next = timeRef.current + .1
      if (autoPause && !summary.good && !crossed.current && next >= 3 && timeRef.current < 3) {
        crossed.current = true; setTime(3); setPlaying(false); setNotice('Auto-paused at the demo breakpoint.')
      } else if (next >= 12) {
        setPlaying(false); setTime(12)
      } else setTime(next)
    }, 100)
    return () => window.clearInterval(interval)
  }, [autoPause, clip, playing, setTime, summary.good])
  function demo(next: Mode) {
    video.current?.pause(); setClip(null); setVideoError(false); setDrop(false); setPlaying(false); setMode(next)
    crossed.current = false; setTime(next === 'Good Lift' ? 0 : 3); setNotice('')
  }
  function receive(file?: File) {
    if (!file) return
    if (!file.type.startsWith('video/') && !/\.(mp4|webm|mov|m4v|ogv)$/i.test(file.name)) { setNotice('Choose a video file such as MP4 or WebM.'); return }
    setPlaying(false); setVideoError(false); setClip({ name: file.name, url: URL.createObjectURL(file) }); setDrop(false); setNotice(lift.id === 'deadlift' ? '' : 'Local playback only. Only the deadlift is analysed so far; squat and bench numbers are demo data.'); if (lift.id === 'deadlift') onUpload(file)
  }
  return <Panel compact title={`${lift.name} Form Analysis`} icon="pulse" className="flex h-full flex-col" end={<span className={`${clip ? `${chip} ${sage}` : 'inline-flex items-center gap-1.5 text-muted'} text-xs font-medium tracking-wide uppercase`}><span aria-hidden="true" className={`size-1.5 rounded-full ${clip ? 'bg-sage' : 'bg-muted'}`} />{clip ? (status === 'analyzing' ? 'Analyzing…' : status === 'done' ? 'Analysed' : status === 'error' ? 'Analysis unavailable' : 'Local video') : 'Demo footage'}</span>}>
    <input ref={input} type="file" accept="video/*" hidden onChange={e => { receive(e.target.files?.[0]); e.target.value = '' }} />
    <div ref={player} className="relative flex aspect-[16/10] min-h-60 w-full flex-auto flex-col overflow-hidden rounded-xl border border-line bg-obsidian sm:aspect-[16/9]">
      {drop ? <div className={`grid flex-1 place-content-center justify-items-center gap-3 p-4 text-center ${dragging ? 'bg-raised' : 'bg-rail'}`} onDragOver={e => { e.preventDefault(); setDragging(true) }} onDragLeave={() => setDragging(false)} onDrop={e => { e.preventDefault(); setDragging(false); receive(e.dataTransfer.files[0]) }}>
        <Icon name="upload" size={28} /><h3 className="text-lg font-semibold">Drop a lift video here</h3><p className="text-muted">Side-profile clips work best. Your file stays in this tab.</p><div className="flex flex-wrap justify-center gap-2"><button className={lightBtn} onClick={() => input.current?.click()}>Browse videos</button><button className={btn} onClick={() => setDrop(false)}>Cancel</button></div>
      </div> : clip ? <>
        {!videoError ? <video key={clip.url} ref={video} controls playsInline src={clip.url} onError={() => setVideoError(true)} className="size-full object-contain" /> : <div className="grid flex-1 place-content-center px-4 text-center text-muted">This video format cannot be played. Try MP4 or WebM.</div>}
        <span className={`${chip} ${sage} pointer-events-none absolute top-3 right-3`}><Icon name="check" size={15} /> Uploaded</span>
      </> : <>
        <div className="absolute inset-x-0 top-0 bottom-[45px] overflow-hidden">
          <LiftImage key={lift.id} lift={lift} asset={lift.id === 'deadlift' ? 'deadlift-dashboard' : lift.id} fit="contain" />
          {overlay && !summary.good && time >= 3 && time < 6 && <WarningTrace lift={lift} />}
          <button aria-label={playing ? 'Pause demo' : 'Play demo'} className={`absolute left-1/2 grid aspect-square w-[max(56px,9%)] -translate-1/2 place-items-center rounded-full border border-[#818382] bg-obsidian hover:bg-raised ${lift.id === 'deadlift' ? 'top-[56.5%]' : 'top-1/2'}`} onClick={() => { if (time >= 12) { setTime(0); crossed.current = false } setPlaying(!playing) }}><Icon name={playing ? 'pause' : 'play'} size={25} /></button>
        </div>
        <div className="absolute inset-x-0 bottom-0 flex items-center gap-1 border-t border-white/10 bg-obsidian px-1 sm:gap-2">
          <button className="grid size-11 shrink-0 place-items-center hover:text-muted" aria-label={playing ? 'Pause demo' : 'Play demo'} onClick={() => { if (time >= 12) { setTime(0); crossed.current = false } setPlaying(!playing) }}><Icon name={playing ? 'pause' : 'play'} /></button>
          <span className="shrink-0">{clock(time)} / 0:12</span>
          <input type="range" min="0" max="12" step=".1" value={time} aria-label="Demo timeline" onChange={e => { setPlaying(false); setTime(Number(e.target.value)) }} className="mx-1 block h-11 min-w-0 flex-1 accent-[#dededb]" />
          <span className="hidden shrink-0 text-muted sm:inline">{time < 3 ? 'Setup' : time < 6 ? 'Drive' : time < 9 ? 'Lockout' : 'Reset'}</span>
          <button className="grid size-11 shrink-0 place-items-center hover:text-muted" aria-label="Toggle fullscreen" onClick={() => { if (document.fullscreenElement) void document.exitFullscreen(); else void player.current?.requestFullscreen().catch(() => setNotice('Fullscreen is unavailable in this preview.')) }}><Icon name="expand" /></button>
        </div>
      </>}
    </div>
    <div className="mt-2 flex flex-wrap items-center gap-1.5">
      <button className={btn} onClick={() => { setDrop(!drop); setPlaying(false); video.current?.pause() }}><Icon name="upload" size={16} /> Change Video</button>
      <button className="inline-flex min-h-11 items-center gap-2 rounded-md px-3 font-medium text-muted transition-colors hover:bg-raised hover:text-chalk" onClick={() => { if (clip) { if (canReanalyze) { if (video.current) video.current.currentTime = 0; setNotice(''); onReanalyze() } else { setDrop(true); setNotice('Choose the video again to re-run the analysis.') } } else { setDrop(false); crossed.current = false; setTime(0); setPlaying(true); setNotice('Replaying demo analysis.') } }}><Icon name="refresh" size={16} /> Re-analyze</button>
      {status === 'analyzing' && <button className={btn} onClick={() => { onCancel(); setNotice('Analysis cancelled.') }}><Icon name="close" size={16} /> Cancel</button>}
      {status === 'error' && <button className={lightBtn} onClick={() => { setNotice(''); onRetry() }}><Icon name="refresh" size={16} /> Retry</button>}
    </div>
    <div role="group" aria-label="Demo Mode" className="mt-2 flex flex-wrap items-center gap-x-1.5 gap-y-1 border-t border-line pt-1.5"><span className="mr-1 text-muted lg:sr-only xl:not-sr-only">Demo Mode</span>{modes.map(m => <button key={m} aria-pressed={m === mode && !clip} onClick={() => demo(m)} className={`min-h-11 rounded-md border px-2 transition-colors hover:border-[#777b7c] ${m === mode && !clip ? 'border-[#5c6163] bg-raised text-chalk' : 'border-transparent text-muted'}`}>{m}</button>)}</div>
    {lift.id === 'deadlift' && <div className="mt-2 flex flex-wrap items-center gap-1.5 border-t border-line pt-1.5"><span className="mr-1 text-muted">Pre-analysed samples</span><button className={btn} onClick={() => onSample('correct')}>Correct rep</button><button className={btn} onClick={() => onSample('rounded')}>Rounded-back rep</button></div>}
    {(statusMessage || notice) && <p role="status" className="mt-2 text-muted">{statusMessage || notice}</p>}
  </Panel>
}

function Insights({ summary, time }: { summary: Summary; time: number }) {
  return <Panel compact title="Form Summary" icon="target" end={<span className={`${chip} ${sage}`}>Form score <strong>{summary.score}%</strong></span>}>
    <dl className="grid grid-cols-2 overflow-hidden rounded-lg border border-line bg-card-inset">
      {(summary.real ? [['Trunk peak',`${summary.spine}°`],['Min hip',`${summary.hip}°`],['Bar Path','n/a'],['Reps',`${summary.real.reps}`]] : [['Spine',`${summary.spine}°`],['Hip',`${summary.hip}°`],['Bar Path',summary.path],['Reps',`${Math.min(5, 1 + Math.floor(time / 1.5))}/5`]]).map(([key,value],i) => <div key={key} className={`flex min-w-0 flex-wrap items-center justify-between gap-x-2 border-line px-2.5 py-1.5 ${i < 2 ? 'border-b' : ''} ${i % 2 === 0 ? 'border-r' : ''}`}><dt className="text-muted">{key}</dt><dd className="font-semibold">{value}</dd></div>)}
    </dl>
    <div className={`mt-2 rounded-lg border px-2.5 py-2 ${summary.good ? sage : rust}`}><div className="flex items-center gap-2 text-xs font-semibold tracking-[.08em]"><Icon name={summary.good ? 'check' : 'warn'} size={15} />{summary.good ? 'CORRECT FORM' : summary.real ? (summary.real.faultTime === null ? 'NO REP FOUND' : `ERROR DETECTED · ${clock(summary.real.faultTime)}`) : 'ERROR DETECTED · 0:03'}</div><p className="mt-1 font-medium">{summary.issue}</p></div>
<<<<<<< HEAD
    <p className="mt-2 text-muted"><strong className="font-semibold text-chalk">Coaching cue:</strong> {summary.cue}{summary.real && ['snowflake_cortex', 'claude', 'gemini'].includes(summary.real.coachSource) && <span className="ml-1 text-xs">(written by {summary.real.coachSource === 'snowflake_cortex' ? 'Snowflake Cortex AI' : summary.real.coachSource === 'claude' ? 'Claude' : 'Gemini'} from the measured angles)</span>}</p>
=======
    <p className="mt-2 text-muted"><strong className="font-semibold text-chalk">Coaching cue:</strong> {summary.cue}{summary.real?.coachSource === 'gemini' && <span className="ml-1 text-xs">(written by Gemini from the measured angles)</span>}</p>
>>>>>>> 54fc4c1 (Switch coaching to Gemini via AICredits)
    {summary.real && <ul className="mt-2 list-disc space-y-1 pl-4 text-muted">{summary.real.verdicts.slice(0, 3).map(line => <li key={line}>{line}</li>)}</ul>}
  </Panel>
}

function Snapshots({ lift, summary, seek }: { lift: Lift; summary: Summary; seek: (n: number) => void }) {
  if (summary.real) return <Panel compact title="Auto-Pause Snapshot" icon="camera" className="flex min-h-0 flex-1 flex-col">
    {summary.real.faultUrl
      ? <><span className="relative block min-h-[160px] flex-1 overflow-hidden rounded-lg border border-line bg-obsidian"><img src={summary.real.faultUrl} alt="Paused fault frame with skeleton overlay" className="absolute inset-0 size-full object-contain" /><span className={`${chip} ${rust} absolute top-1.5 left-1.5 gap-0 px-1.5 text-xs`}>Error</span><strong className="absolute right-1.5 bottom-1 rounded bg-obsidian px-1 whitespace-nowrap text-rust">{summary.spine}°</strong></span><p className="mt-2.5 text-muted">Auto-pause point: {clock(summary.real.faultTime ?? 0)} · skeleton drawn from the tracked pose.</p></>
      : <p className="text-muted">{summary.real.reps === 0 ? 'No fault frame: no complete rep was found.' : 'No fault frame: no rounded back was detected in this video.'}</p>}
  </Panel>
  return <Panel compact title="Auto-Pause Snapshots" icon="camera" className="flex min-h-0 flex-1 flex-col">
    <div className="grid min-h-0 flex-1 grid-cols-2 gap-2">
      {[0,1].map(i => { const warning = i === 0 && !summary.good; return <button key={i} onClick={() => seek(i === 0 ? 3 : 0)} className="flex min-w-0 flex-col overflow-hidden rounded-lg border border-line bg-raised text-left hover:border-[#787d80]">
        <span className="relative block aspect-[1.77] w-full overflow-hidden bg-obsidian md:aspect-auto md:min-h-[96px] md:flex-1"><LiftImage key={`${lift.id}-${warning}`} lift={lift} asset={lift.id === 'deadlift' ? (warning ? 'deadlift-error' : 'deadlift-correct') : lift.id} fit="contain" className="md:object-cover" /><span className={`${chip} ${warning ? rust : sage} absolute top-1.5 left-1.5 gap-0 px-1.5 text-xs`}>{warning ? 'Error' : 'Correct Form'}</span><strong className={`absolute right-1.5 bottom-1 rounded bg-obsidian px-1 whitespace-nowrap ${warning ? 'text-rust' : 'text-sage'}`}>{i === 0 ? summary.spine : 175}°</strong></span>
        <span className="flex h-9 shrink-0 items-center whitespace-nowrap px-2 text-[13px] text-muted">{i === 0 ? '0:03 · Breakpoint' : 'Reference form'}</span>
      </button> })}
    </div>
    <p className="mt-2.5 text-muted">{summary.good ? 'No interruption in this demo.' : `Auto-pause point: 0:03 · ${summary.spine}° spine angle.`}</p>
  </Panel>
}

function getWeek() {
  const monday = new Date()
  monday.setHours(12,0,0,0)
  monday.setDate(monday.getDate() - (monday.getDay() + 6) % 7)
  return Array.from({ length: 7 }, (_,i) => { const date = new Date(monday); date.setDate(monday.getDate() + i); return { date, active: i === 0 || i === 2 || i === 4 } })
}
function Week({ lift, score, expanded = false }: { lift: Lift; score: number; expanded?: boolean }) {
  // Dates are computed after mount so the static prerender and client hydration always match.
  const [days,setDays] = useState<ReturnType<typeof getWeek> | null>(null)
  const [selected,setSelected] = useState<number | null>(null)
  useEffect(() => { setDays(getWeek()) }, [])
  const dayLabel = (date: Date, long = false) => date.toLocaleDateString(undefined, { weekday: long ? 'long' : 'short' })
  const dateLabel = (date: Date) => date.toLocaleDateString(undefined, { month:'short', day:'numeric' })
  if (!days) return <Panel title="1. Weekly Activity Tracker" icon="calendar" subtitle="Sample week"><div className="grid grid-cols-7 gap-1.5" aria-hidden="true">{['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].map(day => <div key={day} className="flex min-h-14 items-center justify-center rounded-md border border-line bg-raised text-muted">{day}</div>)}</div><h3 className="mt-4 font-semibold">Session Summary</h3><p className="mt-1 text-muted">Loading sample week…</p></Panel>
  return <Panel title="1. Weekly Activity Tracker" icon="calendar" subtitle={`Sample week · ${dateLabel(days[0].date)} – ${dateLabel(days[6].date)}`}>
    <div className="grid grid-cols-7 gap-1.5">{days.map(({date,active},i) => <button key={i} aria-pressed={selected === i} aria-label={`${dayLabel(date,true)}, ${dateLabel(date)}: ${active ? 'sample session' : 'rest'}`} onClick={() => setSelected(selected === i ? null : i)} className={`flex min-h-14 min-w-0 flex-col items-center justify-center gap-0.5 rounded-md border ${active ? sage : 'border-line bg-raised text-muted'} ${selected === i ? 'outline outline-2 outline-offset-1 outline-chalk' : 'hover:border-[#7b807e]'}`}><span className="text-xs font-semibold">{dayLabel(date).slice(0,3)}</span><span>{date.getDate()}</span></button>)}</div>
    <h3 className="mt-4 font-semibold">{selected === null ? 'Session Summary' : `${dayLabel(days[selected].date,true)} · ${dateLabel(days[selected].date)}`}</h3>
    <p className="mt-1 text-muted">{selected === null ? `3 sessions · 12 active sets · ${score}% avg. form` : days[selected].active ? `${lift.name} · 4 sets · ${score}% form` : 'Rest day · No demo session'}</p>
    {expanded && <div className="mt-5 divide-y divide-line border-t border-line">{days.filter(day => day.active).map(({date}) => <div key={date.toISOString()} className="flex flex-wrap justify-between gap-2 py-3"><span>{dateLabel(date)} · {lift.name}</span><span className="text-muted">4 sets / {score}% form</span></div>)}</div>}
  </Panel>
}

function Analytics({ lift, score, expanded = false }: { lift: Lift; score: number; expanded?: boolean }) {
  const [range,setRange] = useState(4)
  const strength = Array.from({length:range},(_,i) => lift.weight - (range - 1 - i) * 3 + (i === range - 3 ? 2 : 0))
  const form = Array.from({length:range},(_,i) => score - (range - 1 - i) * 2 - (i === range - 2 ? 3 : 0))
  const x = (i: number) => 42 + i / (range - 1) * 390
  const ys = (weight: number) => 18 + (lift.weight + 8 - weight) * 3.375
  const yf = (value: number) => 18 + (100 - value) * 2.7
  const series = [{ values: strength, y: ys, color: '#f1f0ed', unit: 'kg', name: 'Strength' }, { values: form, y: yf, color: '#a6bba0', unit: '%', name: 'Form' }]
  const marks = (items: typeof series) => items.map(({values,y,color,unit}) => <g key={color}><polyline points={values.map((v,i) => `${x(i)},${y(v)}`).join(' ')} stroke={color} strokeWidth="2.25" fill="none" />{values.map((v,i) => <circle key={i} cx={x(i)} cy={y(v)} r="3.5" fill={color}><title>{`Week ${i+1}: ${v}${unit === 'kg' ? ' kg' : '%'}`}</title></circle>)}</g>)
  const weeks = strength.map((_,i) => (range === 4 || i % 2 === 0 || i === range-1) && <text key={i} x={x(i)} y="151" textAnchor="middle" className="fill-muted text-[15px]">W{i+1}</text>)
  return <Panel title="Progress Dashboard (Snowflake Analytics)" icon="chart" subtitle={expanded ? 'Sample strength and form trends for the selected lift.' : undefined}
    end={<select aria-label="Trend range" className={`${btn} pr-2`} value={range} onChange={e => setRange(Number(e.target.value))}><option value={4}>4 weeks</option><option value={8}>8 weeks</option></select>}>
    <div className="mb-3 flex flex-wrap gap-2">{[`Form score: ${score}%`,`Peak ${lift.short}: ${lift.weight} kg`,'Consistency: 3 / 5 sessions'].map(s => <span key={s} className={chip}>{s}</span>)}</div>
    <div className="grid items-center gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(150px,.45fr)]">
      <div className={`${insetCard} p-3`}>
        <div className="mb-1 flex flex-wrap gap-x-4 gap-y-1 text-muted"><span className="flex items-center gap-1.5"><span className="h-0.5 w-3 bg-chalk" />Strength (kg)</span><span className="flex items-center gap-1.5"><span className="h-0.5 w-3 bg-sage" />Form (%)</span></div>
        <svg role="img" aria-label={`${range}-week sample trend. Current strength ${lift.weight} kilograms, current form ${score} percent.`} viewBox="0 0 475 164" className="w-full">
          {Array.from({length:5},(_,i) => <g key={i} className="fill-muted text-[15px]"><line x1="42" x2="432" y1={18+i*27} y2={18+i*27} stroke="#484b4e" strokeDasharray="4 4" /><text x="34" y={23+i*27} textAnchor="end">{lift.weight + 8 - i*8}</text><text x="440" y={23+i*27}>{100-i*10}%</text></g>)}
          {marks(series)}{weeks}
        </svg>
      </div>
      <div className={`${insetCard} p-3`}><h3 className="font-semibold">Monthly Projection</h3><p className="mt-1 font-display text-3xl font-semibold">{lift.weight + 10} kg</p><p className="mt-1 text-muted">From {lift.weight} kg at +2.5 kg per week. Illustrative estimate.</p></div>
    </div>
    {expanded && <div className="mt-4 grid gap-3 md:grid-cols-2">{series.map((item,j) => <div key={item.name} className="rounded-lg border border-line bg-raised p-3"><h3 className="font-semibold">{item.name} trend <span className="font-normal text-muted">({item.unit})</span></h3><svg role="img" aria-label={`${item.name} trend over ${range} sample weeks`} viewBox="0 0 475 164" className="mt-2 w-full">
      {Array.from({length:5},(_,i) => <g key={i} className="fill-muted text-[15px]"><line x1="42" x2="432" y1={18+i*27} y2={18+i*27} stroke="#484b4e" strokeDasharray="4 4" /><text x="34" y={23+i*27} textAnchor="end">{j === 0 ? lift.weight + 8 - i*8 : 100-i*10}</text></g>)}
      {marks([item])}{weeks}
    </svg></div>)}</div>}
  </Panel>
}

const drills = [
  ['Slack Pull Drills','Setup & bar tension','3 × 5','Set your brace, take the slack out of the bar, then reset without rushing.'],
  ['Romanian Deadlifts (RDLs)','Hip hinge control','3 × 8','Use a light load and lower only as far as you can maintain a controlled hinge.'],
  ['Rack Pulls','Mid-drive position','3 × 4','Start from a comfortable elevated position and drive smoothly through the floor.'],
  ['Back Extensions','Posterior chain endurance','3 × 12','Use a controlled range and finish in a neutral position.'],
]
function Secondary({ path, lift, summary, go, saved, setSaved }: { path: string; lift: Lift; summary: Summary; go: Go; saved: string[]; setSaved: (s: string[]) => void }) {
  const [topic,setTopic] = useState('All topics')
  const topics = [
    { name: 'Form Checks', text: 'Discuss camera angles, setup cues, and how to make a useful form check.', detail: 'A stable side angle at hip height is a good starting point. Keep the bar and your entire body in frame.' },
    { name: 'Training Logs', text: 'Share how you track sessions, consistency, and your next training goal.', detail: 'Start with lift, load, sets, and reps. Add one short note about what changed from last session.' },
    { name: 'Equipment & Setup', text: 'Ask about filming setups, shoes, and the gear you already have.', detail: 'A fixed phone mount helps you compare clips without changing the viewing angle.' },
  ]
  if (path === '/progress') return <div className="grid gap-4"><Analytics key={lift.id} lift={lift} score={summary.score} expanded /><Week lift={lift} score={summary.score} expanded /></div>
  if (path === '/accessory-coach') {
    const priority = summary.good ? -1 : summary.issue.includes('rising') || summary.issue.includes('lifted') ? 0 : summary.issue.includes('Torso') ? 3 : 1
    return <>
    <Panel title={`Coaching focus · ${lift.name}`} icon="target"><p className="text-muted">{summary.issue}. {summary.cue}</p><p className="mt-2 text-muted">{saved.length} saved {saved.length === 1 ? 'drill' : 'drills'} in this session. These are demo drill suggestions, not an individualized program.</p></Panel>
    <div className="mt-4 grid gap-4 md:grid-cols-2">{drills.map(([name,focus,sets,detail],i) => <Panel key={name} title={name} icon="coach" end={<span className={`${chip} ${i === priority ? sage : ''}`}>{i === priority ? 'Suggested' : `0${i+1}`}</span>}><p className="font-medium">{focus} · {sets}</p><p className="mt-2 mb-4 text-muted">{detail}</p><button className={btn} aria-pressed={saved.includes(name)} onClick={() => setSaved(saved.includes(name) ? saved.filter(s => s !== name) : [...saved,name])}>{saved.includes(name) ? 'Remove saved drill' : 'Save drill'}<Icon name={saved.includes(name) ? 'check' : 'arrow'} size={16} /></button></Panel>)}</div>
  </>}
  if (path === '/community') return <>
    <div aria-label="Filter community topics" className="mb-4 flex flex-wrap gap-2">{['All topics', ...topics.map(t => t.name)].map(t => <button key={t} className={topic === t ? lightBtn : btn} aria-pressed={topic === t} onClick={() => setTopic(t)}>{t}</button>)}</div>
    <div className="grid gap-4 lg:grid-cols-3">{topics.filter(t => topic === 'All topics' || topic === t.name).map(t => <Panel key={t.name} icon="users" title={t.name}><p className="text-muted">{t.text}</p><details className="mt-4 rounded-md border border-line px-3"><summary className="min-h-11 content-center">Read example discussion</summary><p className="pb-3 text-muted">{t.detail}</p></details></Panel>)}</div>
    <p className="mt-4 text-muted">Sample discussions only. Posting and shared accounts are not connected.</p>
  </>
  return <><div className="grid gap-4 lg:grid-cols-3">{([
    ['01. Capture a lift','camera','Choose Deadlift and record a steady side-profile clip with your whole body and the barbell in frame, from setup to lockout.'],
    ['02. Review biomechanics','pulse','MediaPipe Pose and OpenCV track your deadlift from the clip: rep count, trunk angle, and an auto-paused rounded-back frame with a skeleton overlay. Squat and bench analysis are coming next.'],
    ['03. Track your progress','chart','Compare snapshots, save a suggested accessory drill, and explore sample strength trends. Coaching cues come from Snowflake Cortex AI (or a built-in template offline), using only your measured angles.'],
  ] as const).map(([title,icon,text]) => <Panel key={title} title={title} icon={icon}><p className="text-muted">{text}</p></Panel>)}</div><button className={`${lightBtn} mt-4`} onClick={() => go('/select')}>Choose an exercise <Icon name="arrow" /></button></>
}

/** Subscribe to a CSS media query (client-only; false during prerender). */
function useMediaQuery(query: string) {
  const [matches, setMatches] = useState(false)
  useEffect(() => {
    const mql = window.matchMedia(query)
    const update = () => setMatches(mql.matches)
    update()
    mql.addEventListener('change', update)
    return () => mql.removeEventListener('change', update)
  }, [query])
  return matches
}

/* -- Last analysed session, kept in this browser so a page refresh does not lose it -- */
type SavedOrigin = { kind: 'sample'; sample: 'correct' | 'rounded' } | { kind: 'upload' }
type SavedSession = { v: 1; analysis: AnalysisResult; coach: CoachText | null; clip: { name: string; url: string }; origin: SavedOrigin }
const SESSION_KEY = 'liftguard:last-session'
function readSavedSession(): SavedSession | null {
  try {
    const raw = window.localStorage.getItem(SESSION_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<SavedSession> | null
    if (!parsed || parsed.v !== 1 || !parsed.analysis || !parsed.clip?.url || !parsed.origin) return null
    return parsed as SavedSession
  } catch { return null }
}
function writeSavedSession(session: SavedSession) {
  try { window.localStorage.setItem(SESSION_KEY, JSON.stringify(session)) } catch { /* storage full or unavailable */ }
}
function clearSavedSession() {
  try { window.localStorage.removeItem(SESSION_KEY) } catch { /* ignore */ }
}

export default function LiftGuardApp() {
  // Next.js owns the URL: usePathname() replaces the Figma export's local path state
  // and useRouter() replaces its window.history.pushState/popstate handling.
  const router = useRouter()
  const rawPath = usePathname()
  const path = (rawPath ?? '/').replace(/\/$/, '') || '/'
  // Workspace state persists across route changes through the provider in src/app/layout.tsx.
  const store = useLiftGuardStore()
  const { mode, setMode, time, setTime, clip, setClip, overlay, setOverlay, autoPause, setAutoPause, particlesOn, setParticlesOn, saved, setSaved, collapsed, setCollapsed, setLiftId } = store
  const lift = lifts.find(l => l.id === store.liftId) ?? lifts[0]
  // Below lg (1024px) the sidebar auto-collapses to its 72px icon rail so the
  // Analysis Engine keeps its video + results two-column arrangement there too.
  const compactViewport = useMediaQuery('(max-width: 1023px)')
  const isCollapsed = collapsed || compactViewport
  const [mobileNav,setMobileNav] = useState(false)
  const [modal,setModal] = useState<'signin' | 'settings' | null>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  const workspaceScroll = useRef<HTMLElement>(null)
  const [seekVersion,setSeekVersion] = useState(0)
  const { analysis, setAnalysis, analysisStatus, setAnalysisStatus, analysisError, setAnalysisError, coach, setCoach } = store
  const summary: Summary = analysis && clip ? getRealSummary(analysis, coach) : getSummary(lift,mode)
  const jobToken = useRef(0)
  const abortRef = useRef<AbortController | null>(null)
  const lastJob = useRef<{ kind: 'upload'; file: File } | { kind: 'sample'; sample: 'correct' | 'rounded' } | null>(null)
  const hadClip = useRef(false)
  // Dropping the local clip (demo mode, lift change) also drops its analysis and the saved session.
  useEffect(() => {
    if (clip) { hadClip.current = true; return }
    if (hadClip.current) { hadClip.current = false; clearSavedSession() }
    setAnalysis(null); setAnalysisStatus('idle'); setAnalysisError(''); setCoach(null)
  }, [clip, setAnalysis, setAnalysisStatus, setAnalysisError, setCoach])
  // Restore the last analysed session after a page refresh (kept in this browser only).
  useEffect(() => {
    if (path !== '/dashboard') return
    const savedSession = readSavedSession()
    if (!savedSession) return
    if (savedSession.origin.kind === 'sample') lastJob.current = { kind: 'sample', sample: savedSession.origin.sample }
    hadClip.current = true
    setLiftId('deadlift')
    setClip({ name: savedSession.clip.name, url: savedSession.clip.url })
    setAnalysis(savedSession.analysis); setCoach(savedSession.coach); setAnalysisStatus('done'); setAnalysisError('')
  }, [path, setAnalysis, setAnalysisStatus, setAnalysisError, setCoach, setClip, setLiftId])
  async function finishAnalysis(result: AnalysisResult, token: number, clipInfo: { name: string; url: string }, origin: SavedOrigin) {
    if (jobToken.current !== token) return
    setAnalysis(result); setAnalysisStatus('done'); setAnalysisError('')
    writeSavedSession({ v: 1, analysis: result, coach: null, clip: clipInfo, origin })
    try {
      const explained = await fetchCoachExplanation(result)
      if (jobToken.current !== token) return
      const nextCoach: CoachText = { text: explained.summary, source: explained.source }
      setCoach(nextCoach)
      writeSavedSession({ v: 1, analysis: result, coach: nextCoach, clip: clipInfo, origin })
    } catch { /* coaching text is optional; the measured results already show */ }
  }
  async function analyseUpload(file: File) {
    lastJob.current = { kind: 'upload', file }
    abortRef.current?.abort()
    const controller = new AbortController(); abortRef.current = controller
    clearSavedSession()
    const token = ++jobToken.current
    setAnalysis(null); setCoach(null); setAnalysisStatus('analyzing'); setAnalysisError('')
    try {
      const accepted = await uploadVideo(file, { exercise: 'deadlift', targetReps: 1, peakWeightKg: 0 }, controller.signal)
      const result = await waitForAnalysis(accepted.job_id, { pollIntervalMs: 800, signal: controller.signal })
      if (jobToken.current !== token) return
      await finishAnalysis(result, token, { name: file.name, url: media(result.video_url) }, { kind: 'upload' })
    } catch (error) {
      if (jobToken.current !== token || controller.signal.aborted) return
      setAnalysisStatus('error'); setAnalysisError(error instanceof Error ? error.message : 'Analysis failed.')
    }
  }
  async function loadSample(kind: 'correct' | 'rounded') {
    lastJob.current = { kind: 'sample', sample: kind }
    abortRef.current?.abort()
    const controller = new AbortController(); abortRef.current = controller
    clearSavedSession()
    const token = ++jobToken.current
    setAnalysis(null); setCoach(null); setAnalysisStatus('analyzing'); setAnalysisError('')
    try {
      const response = await fetch(`/demos/real/${kind}.json`, { signal: controller.signal })
      if (!response.ok) throw new Error('Sample result not found.')
      const result = (await response.json()) as AnalysisResult
      if (jobToken.current !== token) return
      setClip({ name: `${kind}.mp4`, url: `/demos/real/${kind}.mp4` })
      await finishAnalysis(result, token, { name: `${kind}.mp4`, url: `/demos/real/${kind}.mp4` }, { kind: 'sample', sample: kind })
    } catch (error) {
      if (jobToken.current !== token || controller.signal.aborted) return
      setAnalysisStatus('error'); setAnalysisError(error instanceof Error ? error.message : 'Could not load the sample.')
    }
  }
  function cancelAnalysis() {
    abortRef.current?.abort(); abortRef.current = null
    jobToken.current += 1
    setAnalysis(null); setCoach(null); setAnalysisStatus('idle'); setAnalysisError('')
  }
  function rerunLastJob() {
    const job = lastJob.current
    if (!job) return
    if (job.kind === 'upload') void analyseUpload(job.file)
    else void loadSample(job.sample)
  }
  const statusMessage = analysisStatus === 'analyzing' ? 'Analyzing your lift with pose tracking…' : analysisStatus === 'error' ? `Could not analyse this video (${analysisError}). Retry, or upload again — demo numbers are shown until then.` : ''
  const current = nav.find(n => n.url === path) ?? nav[0]

  const go: Go = target => {
    if (path !== target) router.push(target)
    setMobileNav(false); window.scrollTo(0, 0)
    workspaceScroll.current?.scrollTo(0, 0)
  }
  // The Figma export auto-continues from the loading screen to /select after 1.5s.
  useEffect(() => {
    if (path !== '/') return
    const id = window.setTimeout(() => { router.replace('/select') }, 1500)
    return () => window.clearTimeout(id)
  }, [path, router])
  useEffect(() => { if (modal && !dialog.current?.open) dialog.current?.showModal() }, [modal])
  useEffect(() => { document.title = `${path === '/' || path === '/select' ? 'Exercise Selection' : current.label} | LiftGuard AI` }, [path, current.label])
  function pick(next: Lift, navigate = false) {
    if (next.id !== lift.id) { store.setLiftId(next.id); setClip(null); setTime(mode === 'Good Lift' ? 0 : 3) }
    if (navigate) go('/dashboard')
  }
  const page = path === '/dashboard' || !nav.some(n => n.url === path) ? '/dashboard' : path
  return <div className="isolate min-h-screen">
    {particlesOn && <ParticleField />}
    {path === '/' ? <main className="grid min-h-screen place-items-center p-5 text-center"><div className="w-full max-w-sm"><Brand /><div className="mt-7 h-1 overflow-hidden rounded-full bg-raised"><div className="h-full origin-left animate-boot bg-muted" /></div><p className="mt-4 text-muted">Initializing MediaPipe Pose & Biomechanics Engine...</p><button className={`${btn} mt-5`} onClick={() => go('/select')}>Continue <Icon name="arrow" /></button></div></main>
    : path === '/select' ? <Landing choose={next => pick(next,true)} signIn={() => setModal('signin')} />
    : <div className={`flex h-svh flex-col md:grid md:grid-rows-[minmax(0,1fr)] ${isCollapsed ? 'md:grid-cols-[72px_minmax(0,1fr)]' : 'md:grid-cols-[220px_minmax(0,1fr)] xl:grid-cols-[236px_minmax(0,1fr)]'}`}>
      <aside id="workspace-nav" className={`${mobileNav ? 'flex' : 'hidden'} max-h-[45svh] shrink-0 flex-col overflow-y-auto border-b border-line bg-rail md:flex md:max-h-none md:border-r md:border-b-0`}>
        <a href="/select" aria-label="LiftGuard AI exercise selection" onClick={e => { e.preventDefault(); go('/select') }} className="flex min-h-[68px] items-center border-b border-line px-4"><Brand compact={isCollapsed} /></a>
        <p className={`${label} px-4 pt-5 pb-2 text-xs ${isCollapsed ? 'md:sr-only' : ''}`}>Workspace</p>
        <nav aria-label="Workspace" className="grid gap-1 px-2 pb-3">{nav.map(item => <a key={item.url} title={item.label} href={item.url} aria-current={page === item.url ? 'page' : undefined} aria-label={item.label} onClick={e => { e.preventDefault(); go(item.url) }} className={`flex min-h-11 items-center gap-2.5 rounded-md border px-3 ${isCollapsed ? 'md:justify-center' : ''} ${page === item.url ? 'border-[#4d5153] bg-raised font-medium text-chalk' : 'border-transparent text-muted hover:bg-raised hover:text-chalk'}`}><Icon name={item.icon} /><span className={isCollapsed ? 'md:sr-only' : ''}>{item.label}</span></a>)}</nav>
        <div className="mt-auto border-t border-line px-2 py-3">
          <button title="Settings" aria-label="Settings" className={`flex min-h-11 w-full items-center gap-2.5 rounded-md px-3 text-muted hover:bg-raised hover:text-chalk ${isCollapsed ? 'md:justify-center' : ''}`} onClick={() => setModal('settings')}><Icon name="settings" /><span className={isCollapsed ? 'md:sr-only' : ''}>Settings</span></button>
          <button title={isCollapsed ? 'Expand Menu' : 'Collapse Menu'} aria-label={isCollapsed ? 'Expand Menu' : 'Collapse Menu'} aria-expanded={!isCollapsed} className={`hidden min-h-11 w-full items-center gap-2.5 rounded-md px-3 text-muted hover:bg-raised hover:text-chalk lg:flex ${isCollapsed ? 'justify-center' : ''}`} onClick={() => setCollapsed(!collapsed)}><span className={isCollapsed ? 'rotate-180' : ''}><Icon name="collapse" /></span>{!isCollapsed && 'Collapse Menu'}</button>
        </div>
      </aside>
      <div className="contents md:flex md:min-h-0 md:min-w-0 md:flex-col">
        <header className="order-first flex min-h-[68px] shrink-0 flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b border-line bg-rail px-3 py-2 sm:px-6">
          <div className="flex min-w-0 flex-wrap items-center gap-x-2.5"><button className={`${btn} px-3 md:hidden`} aria-label="Toggle workspace navigation" aria-controls="workspace-nav" aria-expanded={mobileNav} onClick={() => setMobileNav(!mobileNav)}><Icon name={mobileNav ? 'close' : 'menu'} /></button>
            <span className="hidden text-muted lg:inline">{current.label}</span><span className="hidden text-muted lg:inline">/</span>
            <select value={lift.id} aria-label="Global exercise" onChange={e => { const next = lifts.find(l => l.id === e.target.value); if (next) pick(next) }} className={`${btn} max-w-full pr-2`}>{lifts.map(l => <option key={l.id} value={l.id}>{l.short}</option>)}</select>
          </div>
          <div className="flex items-center gap-2 sm:gap-3"><button onClick={() => setModal('signin')} className={btn}>Sign In</button><button onClick={() => setModal('signin')} className="flex min-h-11 items-center gap-2 rounded-md px-1.5 hover:bg-raised" aria-label="Alex Rivera, demo profile"><span aria-hidden="true" className="grid size-8 place-items-center rounded-full border border-[#55595d] bg-raised text-xs font-semibold">AR</span><span className="hidden text-muted xl:inline">Alex Rivera</span></button></div>
        </header>
        <main ref={workspaceScroll} tabIndex={0} aria-labelledby="workspace-title" className="min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-y-contain focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-sage">
        <div className={`mx-auto px-3 sm:px-6 ${page === '/dashboard' ? 'max-w-[1480px] py-3.5 lg:px-4' : 'max-w-[1700px] py-5 sm:py-6'}`}>
          <div className={`flex flex-wrap items-center justify-between gap-3 ${page === '/dashboard' ? 'mb-3' : 'mb-5'}`}>
            <div>{page !== '/dashboard' && <p className={`${label} mb-1 text-xs`}>LiftGuard AI / Workspace</p>}<h1 id="workspace-title" className={`font-display leading-none font-bold tracking-wide uppercase ${page === '/dashboard' ? 'text-3xl sm:text-4xl' : 'text-4xl sm:text-5xl'}`}>{current.label}</h1></div>
            <button className={btn} onClick={() => go('/select')}>Exercise library <Icon name="diagonal" size={15} /></button>
          </div>
          {page === '/dashboard' ?
            <div className="grid gap-3 md:grid-cols-[minmax(0,1.65fr)_minmax(300px,1fr)] xl:gap-4">
              <Analysis key={`${lift.id}-${seekVersion}`} lift={lift} summary={summary} mode={mode} setMode={setMode} time={time} setTime={setTime} clip={clip} setClip={setClip} overlay={overlay} autoPause={autoPause} status={analysisStatus} statusMessage={statusMessage} onUpload={analyseUpload} onSample={loadSample} onReanalyze={rerunLastJob} onCancel={cancelAnalysis} onRetry={rerunLastJob} canReanalyze={lastJob.current !== null} />
              <aside aria-label="Analysis results" className="flex min-h-0 min-w-0 flex-col gap-3"><Insights summary={summary} time={time} /><Snapshots lift={lift} summary={summary} seek={n => { setClip(null); setTime(n); setSeekVersion(v => v+1) }} /></aside>
            </div>
          : <Secondary key={page} path={page} lift={lift} summary={summary} go={go} saved={saved} setSaved={setSaved} />}
          {page !== '/dashboard' && <footer className="mt-5 flex flex-wrap justify-between gap-2 border-t border-line py-4 text-muted"><span>LiftGuard AI · Deadlift form coach (demo)</span><span>Sample analytics · Last analysis saved in this browser</span></footer>}
        </div>
        </main>
      </div>
    </div>}
    <dialog ref={dialog} onClose={() => setModal(null)} aria-labelledby="dialog-name" className="fixed inset-0 m-auto w-[calc(100%-2rem)] max-w-md rounded-xl border border-line bg-panel p-5 text-chalk backdrop:bg-black/70">
      {modal && <><div className="flex items-center justify-between gap-3"><h2 id="dialog-name" className="text-lg font-semibold">{modal === 'settings' ? 'Workspace Settings' : 'Demo Profile'}</h2><button className={`${btn} w-11 px-0`} aria-label="Close dialog" onClick={() => dialog.current?.close()}><Icon name="close" /></button></div>
        {modal === 'settings' ? <div className="mt-3 divide-y divide-line">{([
          ['Highlight demo form warnings',overlay,setOverlay],['Auto-pause demo errors',autoPause,setAutoPause],['Background particles',particlesOn,setParticlesOn],
        ] as const).map(([name,value,set]) => <label key={name} className="flex min-h-12 cursor-pointer items-center justify-between gap-3"><span>{name}</span><input type="checkbox" className="size-5 accent-[#cecfcd]" checked={value} onChange={e => set(e.target.checked)} /></label>)}</div>
        : <><p className="my-4 text-muted">You’re previewing the workspace as Alex Rivera. Sign-in and cloud accounts are not connected in this frontend prototype.</p><button className={lightBtn} onClick={() => dialog.current?.close()}>Continue as Alex <Icon name="arrow" /></button></>}
      </>}
    </dialog>
  </div>
}
