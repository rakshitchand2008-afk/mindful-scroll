import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react'
import {
  Activity,
  ArrowRight,
  Check,
  Clock3,
  Database,
  Download,
  Eye,
  Info,
  Play,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Upload,
} from 'lucide-react'
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { DateFilter } from './components/DateFilter'
import { Banner, Button, Card, controlClass, Field, JournalTitle, Logo, PageHeader } from './components/ui'
import { useApp, useBundle, type ImportResult } from './context/AppState'
import {
  clearPasswordRecoverySession,
  hasPasswordRecoveryMarker,
  initialAuthCallbackUrl,
  isPasswordRecoverySession,
  markPasswordRecoverySession,
} from './lib/auth'
import { resolveAuthCallback, type AuthCallbackClient } from './lib/auth-callback'
import { analyzeAttention } from './lib/attention'
import { formatDay, formatDuration, formatPercent, localDateKey } from './lib/dates'
import { summarizeExtensionData } from './lib/extension-metrics'
import { buildInterventions } from './lib/interventions'
import { summarize } from './lib/metrics'
import { rangeBounds } from './lib/range'
import { buildReport, downloadText, reportToCsv, type ReportPeriod } from './lib/reports'
import { getSupabase } from './lib/supabase'
import {
  CATEGORIES,
  CATEGORY_LABELS,
  type Category,
  type ContentFormat,
  type RangeKey,
} from './lib/types'

const chartTooltipStyle = {
  contentStyle: {
    background: '#ffffff',
    border: '1px solid #ece8f1',
    borderRadius: 12,
    color: '#282433',
    fontSize: 12,
  },
  labelStyle: { color: '#777181' },
}

function usePageRange() {
  const [key, setKey] = useState<RangeKey>('7d')
  const [custom, setCustom] = useState(() => {
    const end = new Date()
    const start = new Date(end)
    start.setDate(start.getDate() - 6)
    return { start: localDateKey(start), end: localDateKey(end) }
  })
  const [now] = useState(() => new Date())
  const range = useMemo(() => rangeBounds(key, now, custom), [key, now, custom])
  return { key, setKey, custom, setCustom, now, range }
}

function RangeControls({
  value,
  custom,
  onChange,
  onCustom,
}: {
  value: RangeKey
  custom: { start: string; end: string }
  onChange: (value: RangeKey) => void
  onCustom: (custom: { start: string; end: string }) => void
}) {
  return (
    <div className="mb-6 flex flex-col gap-3 border-b border-line pb-5 sm:flex-row sm:items-center sm:justify-between">
      <p className="text-sm text-muted">Explore recorded activity</p>
      <DateFilter value={value} custom={custom} onChange={onChange} onCustom={onCustom} />
    </div>
  )
}

function DataModeNotice() {
  const bundle = useBundle()
  const { cloudActivity, cloudStatus, authMode } = useApp()
  const { dataMode } = bundle
  const cloudHasRecords = Boolean(cloudActivity?.sessions.length || cloudActivity?.activities.length)
  if (dataMode === 'demo') {
    return (
      <Banner>
        <span className="font-semibold">Sample data</span> · Fictional activity for exploring Mind Scroll. This is not your browsing history.
      </Banner>
    )
  }
  if (dataMode === 'imported') {
    return (
      <Banner>
        <span className="font-semibold">{bundle.importedData?.source === 'extension' ? 'Extension-format activity' : 'Imported activity'}</span>
        {' · '}
        {bundle.importedData?.source === 'extension'
          ? `This workspace may include manually imported records${cloudHasRecords ? ' and extension records synced to your account' : ''}. Session-active time and video playback are separate measurements.`
          : 'These records came from your import and are stored locally in this dashboard.'}
      </Banner>
    )
  }
  return (
    <Banner>
      <span className="font-semibold">No activity yet</span>
      {' · '}
      {authMode === 'supabase' && cloudStatus === 'ready'
        ? 'Pair the Chrome extension in Settings to sync activity, or import an activity file.'
        : 'Explore fictional sample data or import an activity file. Extension sync requires a configured Supabase project and deployed backend functions.'}
    </Banner>
  )
}

function hasExtensionData(bundle: ReturnType<typeof useBundle>): boolean {
  return Boolean(bundle.dataMode === 'imported' && bundle.importedData?.source === 'extension')
}

function hasImportedData(bundle: ReturnType<typeof useBundle>): boolean {
  return Boolean(bundle.importedData
    ? bundle.importedData.source === 'extension' || bundle.importedData.events.length
      || bundle.importedData.sessions.length || bundle.importedData.activities.length
    : bundle.dataMode === 'imported' && bundle.events.length > 0)
}

function EmptyChart({ children = 'No recorded activity in this period.' }: { children?: ReactNode }) {
  return (
    <div className="grid h-full min-h-44 place-items-center rounded-xl border border-dashed border-line px-5 text-center text-sm text-muted">
      {children}
    </div>
  )
}

function MetricCard({
  label,
  value,
  note,
  icon,
}: {
  label: string
  value: string
  note: string
  icon: ReactNode
}) {
  return (
    <Card className="relative overflow-hidden">
      <div className="mb-5 flex items-center justify-between">
        <p className="text-sm text-muted">{label}</p>
        <span className="grid h-9 w-9 place-items-center rounded-xl border border-line bg-sand text-accent">{icon}</span>
      </div>
      <p className="font-serif text-3xl tracking-tight text-ink sm:text-[2rem]">{value}</p>
      <p className="mt-2 text-xs leading-5 text-muted">{note}</p>
    </Card>
  )
}

function SectionTitle({ title, note }: { title: string; note?: string }) {
  return (
    <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
      <h2 className="font-serif text-xl text-ink">{title}</h2>
      {note ? <p className="journal-section-note text-xs text-muted">{note}</p> : null}
    </div>
  )
}

function LoadingView() {
  return (
    <div className="journal-auth grid min-h-screen place-items-center text-sm text-muted">
      <span className="journal-loading"><span aria-hidden="true" />Preparing your workspace…</span>
    </div>
  )
}

function SectionTabs({ items }: { items: { to: string; label: string; end?: boolean }[] }) {
  return (
    <nav aria-label="Section pages" className="journal-tabs mb-6 flex gap-1 overflow-x-auto border-b border-line">
      {items.map((item) => (
        <NavLink
          key={item.to}
          end={item.end}
          to={item.to}
          className={({ isActive }) => `journal-paper-tab shrink-0 ${isActive ? 'font-medium text-[#51416b]' : 'text-muted'}`}
        >
          {item.label}
        </NavLink>
      ))}
    </nav>
  )
}

export function InsightsLayout() {
  return (
    <>
      <SectionTabs items={[
        { to: '/app/insights/attention', label: 'Attention' },
        { to: '/app/insights/reports', label: 'Reports & export' },
      ]} />
      <Outlet />
    </>
  )
}

export function SettingsLayout() {
  return (
    <>
      <SectionTabs items={[
        { to: '/app/settings/preferences', label: 'Preferences' },
        { to: '/app/settings/interventions', label: 'Prompts' },
        { to: '/app/settings/account', label: 'Account & data' },
      ]} />
      <Outlet />
    </>
  )
}

export function AuthCallbackPage() {
  const { user } = useApp()
  const navigate = useNavigate()
  const processing = useRef(false)
  const [message, setMessage] = useState('Checking your secure sign-in link…')
  const [error, setError] = useState('')
  const [destination, setDestination] = useState<{ path: '/app' | '/reset'; userId: string } | null>(null)

  useEffect(() => {
    if (!destination || user?.id !== destination.userId) return
    navigate(destination.path, { replace: true })
  }, [destination, navigate, user?.id])

  useEffect(() => {
    if (processing.current) return
    processing.current = true

    async function processCallback() {
      const callbackUrl = initialAuthCallbackUrl()
      const supabase = getSupabase()
      if (!callbackUrl || !supabase) {
        window.history.replaceState(window.history.state, '', '/auth/callback')
        setError('This sign-in link cannot be processed here. Check the app configuration, then request a new link.')
        return
      }

      window.history.replaceState(window.history.state, '', '/auth/callback')
      try {
        const auth: AuthCallbackClient = {
          getSession: async () => {
            const { data, error: authError } = await supabase.auth.getSession()
            return { session: data.session ? { user: { id: data.session.user.id } } : null, error: authError }
          },
          verifyOtp: async (input) => {
            const { data, error: authError } = await supabase.auth.verifyOtp(input)
            return { session: data.session ? { user: { id: data.session.user.id } } : null, error: authError }
          },
          exchangeCodeForSession: async (code) => {
            const { data, error: authError } = await supabase.auth.exchangeCodeForSession(code)
            return { session: data.session ? { user: { id: data.session.user.id } } : null, error: authError }
          },
          setSession: async (tokens) => {
            const { data, error: authError } = await supabase.auth.setSession(tokens)
            return { session: data.session ? { user: { id: data.session.user.id } } : null, error: authError }
          },
          getUser: async () => {
            const { data, error: authError } = await supabase.auth.getUser()
            return { user: data.user ? { id: data.user.id } : null, error: authError }
          },
        }
        const result = await resolveAuthCallback(auth, callbackUrl)
        if (result.kind === 'confirmed') {
          navigate('/login', {
            replace: true,
            state: { authMessage: 'Email confirmed. You can now sign in.' },
          })
          return
        }

        if (result.recovery) {
          if (!markPasswordRecoverySession(result.userId)) {
            throw new Error('This browser could not save the recovery session. Enable session storage or request a new link.')
          }
          setMessage('Your recovery session is ready. Taking you to choose a new password…')
          setDestination({ path: '/reset', userId: result.userId })
        } else {
          clearPasswordRecoverySession()
          setMessage('Your account is verified. Opening your Mind Scroll workspace…')
          setDestination({ path: '/app', userId: result.userId })
        }
      } catch {
        setError('This sign-in link is invalid, expired, or has already been used. Request a new link and try again.')
      }
    }

    void processCallback()
  }, [navigate])

  return (
    <div className="journal-auth min-h-screen px-5 py-8 text-ink">
      <div className="mx-auto max-w-md pt-12">
        <Logo to="/login" />
        <Card className="mt-8 p-6 sm:p-8">
          <h1 className="font-serif text-3xl text-ink"><JournalTitle>Finishing your sign-in</JournalTitle></h1>
          <p className="mt-3 text-sm leading-6 text-muted">{error ? 'We could not verify this link.' : message}</p>
          {error ? <div className="mt-4"><Banner tone="warn">{error}</Banner></div> : null}
          <div className="mt-6 flex flex-col gap-3">
            {error ? (
              <>
                <Link className="text-center text-sm text-accent hover:text-ink" to="/reset">Request a new password reset link</Link>
                <Link className="text-center text-sm text-accent hover:text-ink" to="/login">Back to sign in</Link>
              </>
            ) : null}
          </div>
        </Card>
      </div>
    </div>
  )
}

export function AccessPage({ mode }: { mode: 'login' | 'signup' }) {
  const { authMode, configError, signIn, signUp, startDemo } = useApp()
  const navigate = useNavigate()
  const location = useLocation()
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const initialMessage = location.state && typeof location.state === 'object'
    && 'authMessage' in location.state && typeof location.state.authMessage === 'string'
    ? location.state.authMessage
    : ''
  const [feedback, setFeedback] = useState(initialMessage)
  const [busy, setBusy] = useState(false)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setFeedback('')
    setBusy(true)
    const message = mode === 'signup'
      ? await signUp({ name, email, password })
      : await signIn({ email, password })
    setBusy(false)
    if (message) {
      setFeedback(message)
      return
    }
    navigate('/app')
  }

  function exploreDemo() {
    startDemo()
    navigate('/app')
  }

  return (
    <div className="journal-auth min-h-screen px-5 py-8 text-ink sm:px-8 sm:py-12">
      <div className="mx-auto grid min-h-[calc(100vh-4rem)] max-w-6xl items-center gap-12 lg:grid-cols-[1fr_430px]">
        <section className="max-w-2xl">
          <Logo />
          <p className="mt-16 text-[11px] font-semibold tracking-[0.2em] text-accent uppercase">A calmer view of your attention</p>
          <h1 className="mt-5 max-w-xl font-serif text-5xl leading-[1.05] tracking-tight text-ink sm:text-6xl">
            <JournalTitle>Notice your patterns. Choose your next move.</JournalTitle>
          </h1>
          <p className="mt-6 max-w-lg text-base leading-7 text-muted">
            Mind Scroll helps you understand recorded viewing time and notice patterns, so you can make more intentional choices without judgment.
          </p>
          <p className="mt-7 max-w-lg border-l-2 border-[#d6c8e8] pl-4 text-sm leading-6 text-muted">
            Pair the companion Chrome extension from Settings to sync its local YouTube activity when the configured backend is deployed. You can also explore fictional sample data or import an activity file.
          </p>
        </section>

        <Card className="p-6 sm:p-8">
          <p className="text-xs font-semibold tracking-[0.17em] text-accent uppercase">
            {mode === 'signup' ? 'Create workspace' : 'Welcome back'}
          </p>
          <h2 className="mt-2 font-serif text-3xl text-ink">
            {mode === 'signup' ? 'Start with intention.' : 'Make space to reflect.'}
          </h2>
          <p className="mt-2 text-sm leading-6 text-muted">
            {authMode === 'supabase' ? 'Your account uses the configured Supabase project.' : 'Your account stays in this browser unless you configure Supabase.'}
          </p>
          {configError ? <div className="mt-4"><Banner tone="warn">{configError}</Banner></div> : null}
          {feedback ? <div className="mt-4"><Banner tone="warn">{feedback}</Banner></div> : null}
          <form className="mt-6 space-y-4" onSubmit={(event) => void submit(event)}>
            {mode === 'signup' ? (
              <Field label="Name">
                <input autoComplete="name" className={controlClass} maxLength={80} required value={name} onChange={(event) => setName(event.target.value)} />
              </Field>
            ) : null}
            <Field label="Email">
              <input autoComplete="email" className={controlClass} required type="email" value={email} onChange={(event) => setEmail(event.target.value)} />
            </Field>
            <Field label="Password" hint={mode === 'signup' ? 'Use at least 8 characters.' : undefined}>
              <input autoComplete={mode === 'signup' ? 'new-password' : 'current-password'} className={controlClass} minLength={8} required type="password" value={password} onChange={(event) => setPassword(event.target.value)} />
            </Field>
            <Button className="w-full" disabled={busy} type="submit">
              {busy ? 'Please wait…' : mode === 'signup' ? 'Create account' : 'Sign in'}
              <ArrowRight size={16} aria-hidden="true" />
            </Button>
          </form>
          <div className="mt-5 text-center text-sm text-muted">
            {mode === 'signup' ? 'Already have a workspace? ' : 'New to Mind Scroll? '}
            <Link className="font-medium text-accent hover:text-ink" to={mode === 'signup' ? '/login' : '/signup'}>
              {mode === 'signup' ? 'Sign in' : 'Create one'}
            </Link>
          </div>
          {mode === 'login' ? (
            <div className="mt-2 text-center">
              <Link className="text-sm text-accent hover:text-ink" to="/reset">Forgot your password?</Link>
            </div>
          ) : null}
          <div className="my-6 flex items-center gap-3 text-[10px] tracking-[0.16em] text-muted uppercase">
            <span className="h-px flex-1 bg-line" /> or explore privately <span className="h-px flex-1 bg-line" />
          </div>
          <Button className="w-full" onClick={exploreDemo} variant="secondary">
            <Sparkles size={16} aria-hidden="true" />
            Explore sample workspace
          </Button>
          <p className="mt-3 text-center text-xs leading-5 text-muted">
            Fictional demo records only. Nothing is sent to a server or presented as your browsing history.
          </p>
        </Card>
      </div>
    </div>
  )
}

export function ResetPage() {
  const { ready, authMode, user, resetPassword, updatePassword, signOut } = useApp()
  const navigate = useNavigate()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [feedback, setFeedback] = useState('')
  const [busy, setBusy] = useState(false)
  const recoveryMarker = hasPasswordRecoveryMarker()
  const recoveryAuthorized = Boolean(user && isPasswordRecoverySession(user.id))
  const canUpdatePassword = authMode === 'local' ? Boolean(user) : recoveryAuthorized
  const awaitingSession = authMode === 'supabase' && recoveryMarker && !user && !ready

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setFeedback('')
    if (canUpdatePassword) {
      const error = await updatePassword(password)
      setBusy(false)
      if (error) {
        setFeedback(error)
        return
      }
      clearPasswordRecoverySession()
      if (authMode === 'supabase') {
        const signOutError = await signOut()
        if (signOutError) {
          setFeedback(`Password updated, but sign-out failed: ${signOutError}`)
          return
        }
        navigate('/login', {
          replace: true,
          state: { authMessage: 'Password updated. Sign in with your new password.' },
        })
      } else {
        setFeedback('Password updated.')
      }
      return
    }
    const message = await resetPassword(email)
    setBusy(false)
    setFeedback(message ?? 'If the account exists, password reset instructions will be sent.')
  }

  return (
    <div className="journal-auth min-h-screen px-5 py-8 text-ink">
      <div className="mx-auto max-w-md pt-12">
        <Logo to="/login" />
        <Card className="mt-8 p-6 sm:p-8">
          <h1 className="font-serif text-3xl text-ink"><JournalTitle>{user ? 'Choose a new password' : 'Reset your password'}</JournalTitle></h1>
          <p className="mt-2 text-sm leading-6 text-muted">
            {canUpdatePassword
              ? 'Enter a new password for your account.'
              : authMode === 'supabase'
                ? 'We will send a secure password reset link if the address is registered.'
                : 'Local accounts can only be reset in this browser.'}
          </p>
          {feedback ? <div className="mt-4"><Banner>{feedback}</Banner></div> : null}
          {awaitingSession ? (
            <p className="mt-6 text-sm text-muted">Restoring the password recovery session…</p>
          ) : authMode === 'supabase' && user && !recoveryAuthorized ? (
            <div className="mt-6 space-y-3">
              <Banner tone="warn">A password recovery link is required here. To change a password from a signed-in account, use Account &amp; data settings.</Banner>
              <Link className="block text-center text-sm text-accent hover:text-ink" to="/app/settings/account">Open account settings</Link>
            </div>
          ) : (
            <form className="mt-6 space-y-4" onSubmit={(event) => void submit(event)}>
              {canUpdatePassword ? (
                <Field label="New password" hint="Use at least 8 characters.">
                  <input autoComplete="new-password" className={controlClass} minLength={8} required type="password" value={password} onChange={(event) => setPassword(event.target.value)} />
                </Field>
              ) : (
                <>
                  <Field label="Email">
                    <input autoComplete="email" className={controlClass} required type="email" value={email} onChange={(event) => setEmail(event.target.value)} />
                  </Field>
                  {authMode === 'local' ? <Field label="New password" hint="Use at least 8 characters."><input autoComplete="new-password" className={controlClass} minLength={8} required type="password" value={password} onChange={(event) => setPassword(event.target.value)} /></Field> : null}
                </>
              )}
              <Button className="w-full" disabled={busy} type="submit">{busy ? 'Please wait…' : canUpdatePassword || authMode === 'local' ? 'Update password' : 'Send reset link'}</Button>
            </form>
          )}
          <div className="mt-5 text-center text-sm"><Link className="text-accent hover:text-ink" to="/login">Back to sign in</Link></div>
        </Card>
      </div>
    </div>
  )
}

export function OverviewPage() {
  const { loadDemo, setIntervention } = useApp()
  const bundle = useBundle()
  const { key, setKey, custom, setCustom, range, now } = usePageRange()
  const extensionMode = hasExtensionData(bundle)
  const summary = useMemo(() => summarize(bundle.events, range, bundle.preferences, now), [bundle.events, bundle.preferences, range, now])
  const extensionSummary = useMemo(() => summarizeExtensionData(
    bundle.importedData?.sessions ?? [],
    bundle.importedData?.activities ?? [],
    range,
  ), [bundle.importedData, range])
  const attention = useMemo(() => analyzeAttention(bundle.events, range, bundle.preferences), [bundle.events, bundle.preferences, range])
  const interventions = useMemo(() => buildInterventions(
    attention,
    bundle.preferences,
    bundle.settings.interventionNotices,
    bundle.interventionOverrides,
    range,
    now,
  ), [attention, bundle.preferences, bundle.settings.interventionNotices, bundle.interventionOverrides, range, now])
  const featuredIntervention = extensionMode ? undefined : interventions.find((item) => item.status === 'open')
  const playbackTotal = extensionMode ? extensionSummary.playbackSeconds : summary.totalSeconds
  const shortsSeconds = extensionMode ? extensionSummary.shortsPlaybackSeconds : summary.shortsSeconds
  const longFormSeconds = extensionMode ? extensionSummary.longFormPlaybackSeconds : summary.longFormSeconds
  const hasActivity = extensionMode
    ? extensionSummary.activeSeconds > 0 || playbackTotal > 0
    : summary.totalSeconds > 0
  const shortsShare = playbackTotal ? shortsSeconds / playbackTotal : 0
  const longFormShare = playbackTotal ? longFormSeconds / playbackTotal : 0

  return (
    <>
      <PageHeader
        eyebrow="Overview"
        title="Your week, at a glance."
        text="Recorded watch time, content mix, and one gentle note to help you reflect."
      />
      <div className="mb-5"><DataModeNotice /></div>
      <RangeControls value={key} custom={custom} onChange={setKey} onCustom={setCustom} />

      {!hasActivity ? (
        <Card className="mb-6 flex flex-col items-start gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="font-serif text-xl text-ink">See how your dashboard works</h2>
            <p className="mt-1 max-w-xl text-sm leading-6 text-muted">Explore a fictional week of activity. Sample records are not your browsing history.</p>
          </div>
          <Button onClick={loadDemo}><Play size={15} aria-hidden="true" /> Explore sample data</Button>
        </Card>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-3">
        <MetricCard
          label={extensionMode ? 'Active YouTube time' : 'Watch time'}
          value={formatDuration(extensionMode ? extensionSummary.activeSeconds : summary.totalSeconds)}
          note={extensionMode ? 'Time the extension recorded a focused, visible YouTube tab while playing or receiving input. OS idle is not reliably detected.' : 'Total recorded in this period.'}
          icon={<Clock3 size={17} />}
        />
        <MetricCard label="Short-form playback" value={formatDuration(shortsSeconds)} note={`${formatPercent(shortsShare)} of playback time`} icon={<Activity size={17} />} />
        <MetricCard label="Long-form playback" value={formatDuration(longFormSeconds)} note={`${formatPercent(longFormShare)} of playback time`} icon={<Eye size={17} />} />
      </div>

      <Card className="mt-4">
          <SectionTitle title="Weekly activity" note={extensionMode ? 'Measured active YouTube session time · minutes' : 'Playback minutes by format'} />
          {hasActivity ? (
            <div className="h-56 w-full sm:h-64">
              <ResponsiveContainer width="100%" height="100%">
                {extensionMode ? (
                  <AreaChart data={extensionSummary.dailyActive} margin={{ top: 8, right: 6, left: -18, bottom: 0 }}>
                    <CartesianGrid stroke="#ece8f1" strokeDasharray="3 5" vertical={false} />
                    <XAxis dataKey="label" tick={{ fill: '#777181', fontSize: 11 }} tickLine={false} axisLine={false} />
                    <YAxis tick={{ fill: '#777181', fontSize: 11 }} tickLine={false} axisLine={false} />
                    <Tooltip {...chartTooltipStyle} formatter={(value) => [`${value} min`, 'Active YouTube time']} />
                    <Area type="monotone" dataKey="minutes" name="Active YouTube time" stroke="#8870b5" strokeWidth={2} fill="#e8dff7" fillOpacity={0.65} />
                  </AreaChart>
                ) : (
                <AreaChart data={summary.byDay} margin={{ top: 8, right: 6, left: -18, bottom: 0 }}>
                  <defs>
                    <linearGradient id="shortsFill" x1="0" x2="0" y1="0" y2="1">
                      <stop offset="0%" stopColor="#a78bce" stopOpacity={0.28} />
                      <stop offset="95%" stopColor="#a78bce" stopOpacity={0} />
                    </linearGradient>
                    <linearGradient id="longFill" x1="0" x2="0" y1="0" y2="1">
                      <stop offset="0%" stopColor="#d7c8e9" stopOpacity={0.48} />
                      <stop offset="95%" stopColor="#d7c8e9" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid stroke="#ece8f1" strokeDasharray="3 5" vertical={false} />
                  <XAxis dataKey="label" tick={{ fill: '#777181', fontSize: 11 }} tickLine={false} axisLine={false} />
                  <YAxis tick={{ fill: '#777181', fontSize: 11 }} tickLine={false} axisLine={false} />
                  <Tooltip {...chartTooltipStyle} formatter={(value) => [`${value} min`, '']} />
                  <Area type="monotone" dataKey="shortsMinutes" name="Short-form" stroke="#8870b5" strokeWidth={2} fill="url(#shortsFill)" />
                  <Area type="monotone" dataKey="longFormMinutes" name="Long-form" stroke="#c3b0dc" strokeWidth={2} fill="url(#longFill)" />
                </AreaChart>
                )}
              </ResponsiveContainer>
            </div>
          ) : <EmptyChart />}
          <div className="mt-4 flex flex-wrap gap-4 text-xs text-muted">
            {extensionMode
              ? <span className="flex items-center gap-2"><i className="h-2 w-2 rounded-full bg-[#8870b5]" /> Active YouTube session time (not playback time)</span>
              : <>
                  <span className="flex items-center gap-2"><i className="h-2 w-2 rounded-full bg-[#8870b5]" /> Short-form</span>
                  <span className="flex items-center gap-2"><i className="h-2 w-2 rounded-full bg-[#c3b0dc]" /> Long-form</span>
                </>}
          </div>
      </Card>

      <div className="mt-4 grid gap-4 xl:grid-cols-[1.35fr_1fr]">
        <Card>
          <SectionTitle title="Recent records" note="Latest activity in this range" />
          {summary.recent.length ? (
            <div className="overflow-x-auto">
              <table className="journal-table w-full min-w-[560px] text-left text-sm">
                <thead className="border-b border-line text-xs text-muted">
                  <tr><th className="pb-3 font-medium">Content</th><th className="pb-3 font-medium">Category</th><th className="pb-3 font-medium">Format</th><th className="pb-3 text-right font-medium">Time</th></tr>
                </thead>
                <tbody className="divide-y divide-line/70">
                  {summary.recent.slice(0, 6).map((event) => (
                    <tr key={event.id}>
                      <td className="py-3 pr-4"><p className="max-w-[260px] truncate text-ink">{event.title}</p><p className="mt-0.5 text-xs text-muted">{event.channel || 'Unknown source'} · <span className="journal-date-label">{formatDay(event.timestamp)}</span></p></td>
                      <td className="py-3 text-muted">{event.source === 'extension' ? 'Unclassified' : CATEGORY_LABELS[event.category]}</td>
                      <td className="py-3 text-muted">{event.contentType === 'long_form' ? 'Long-form' : event.contentType}</td>
                      <td className="py-3 text-right text-ink">{formatDuration(event.durationSeconds)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <EmptyChart />}
        </Card>
        <div className="space-y-4">
          <Card>
            <SectionTitle title="Worth a moment" note="A descriptive signal" />
            {attention.indicators.filter((item) => item.observed && !extensionMode).slice(0, 1).map((item) => (
              <div key={item.id} className="rounded-xl border border-[#e8dff7] bg-[#faf8fd] p-4">
                <p className="text-sm font-medium text-ink">{item.title}</p>
                <p className="mt-1 text-sm leading-6 text-muted">{item.summary}</p>
                <p className="mt-3 text-xs text-muted">A note about recorded timestamps, not a diagnosis or an assumption about intent.</p>
              </div>
            ))}
            {extensionMode
              ? <p className="text-sm leading-6 text-muted">The extension export aggregates playback by video and session. Sequence-based signals are unavailable and are not inferred.</p>
              : !attention.indicators.some((item) => item.observed) ? <p className="text-sm leading-6 text-muted">No attention signal stood out in this period. Your preferences set what feels worth noticing.</p> : null}
            <Link className="mt-4 inline-flex items-center gap-2 text-sm font-medium text-accent hover:text-ink" to="/app/insights/attention">View insights <ArrowRight size={15} /></Link>
          </Card>
          <Card>
            <SectionTitle title="A gentle prompt" />
            {featuredIntervention ? (
              <>
                <p className="text-sm leading-6 text-ink">{featuredIntervention.message}</p>
                <p className="mt-2 text-xs leading-5 text-muted">{featuredIntervention.reason}</p>
                <div className="mt-4 flex flex-wrap gap-2">
                  <Button onClick={() => setIntervention(featuredIntervention.id, 'snooze')} variant="secondary">Snooze</Button>
                  <Button onClick={() => setIntervention(featuredIntervention.id, 'dismiss')} variant="ghost">Dismiss</Button>
                </div>
              </>
            ) : (
              <p className="text-sm leading-6 text-muted">
                {extensionMode
                  ? 'Pattern-based prompts are unavailable because imported activity is aggregated by video and session.'
                  : 'No prompt for this period. Adjust what you want to notice in Preferences.'}
              </p>
            )}
            <Link className="mt-4 inline-flex items-center gap-2 text-sm font-medium text-accent hover:text-ink" to="/app/settings/preferences">Manage preferences <ArrowRight size={15} /></Link>
          </Card>
        </div>
      </div>
    </>
  )
}

export function AttentionPage() {
  const bundle = useBundle()
  const { key, setKey, custom, setCustom, range, now } = usePageRange()
  const extensionMode = hasExtensionData(bundle)
  const summary = useMemo(() => summarize(bundle.events, range, bundle.preferences, now), [bundle.events, bundle.preferences, range, now])
  const extensionSummary = useMemo(() => summarizeExtensionData(
    bundle.importedData?.sessions ?? [],
    bundle.importedData?.activities ?? [],
    range,
  ), [bundle.importedData, range])
  const report = useMemo(() => analyzeAttention(bundle.events, range, bundle.preferences), [bundle.events, bundle.preferences, range])
  const hasActivity = extensionMode
    ? extensionSummary.activeSeconds > 0 || extensionSummary.playbackSeconds > 0
    : summary.totalSeconds > 0
  const playbackTotal = extensionMode ? extensionSummary.playbackSeconds : report.activeSeconds
  const shortsPlayback = extensionMode ? extensionSummary.shortsPlaybackSeconds : report.shortsSeconds
  const longFormPlayback = extensionMode ? extensionSummary.longFormPlaybackSeconds : report.longFormSeconds

  return (
    <>
      <PageHeader eyebrow="Attention" title="Patterns, without judgment." text="Explore the sequence and timing in your recorded sessions. These measures are descriptive, not medical or psychological assessments." />
      <div className="mb-5"><DataModeNotice /></div>
      <RangeControls value={key} custom={custom} onChange={setKey} onCustom={setCustom} />
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <MetricCard label="Recorded sessions" value={String(extensionMode ? extensionSummary.sessionCount : report.sessionCount)} note={`Average ${formatDuration(extensionMode ? extensionSummary.averageSessionActiveSeconds : report.averageSessionSeconds)} active time per recorded session.`} icon={<Activity size={17} />} />
        <MetricCard label="Repeated Shorts" value={extensionMode ? 'Unavailable' : String(report.repeatedShortIds)} note={extensionMode ? 'Playback is aggregated by video ID within each session; individual repeats cannot be reconstructed.' : 'Distinct short-form items recorded more than once.'} icon={<RotateCcw size={17} />} />
        <MetricCard label="Format switches" value={extensionMode ? 'Unavailable' : String(report.formatSwitches)} note={extensionMode ? 'The export does not preserve the order of individual plays.' : 'Changes between formats within two minutes in the same session.'} icon={<ArrowRight size={17} />} />
        <MetricCard label="Scroll events" value={extensionMode ? 'Unavailable' : String(report.scrollEvents)} note={extensionMode ? 'The active extension does not export scroll events.' : report.scrollEvents ? `${Math.round(report.scrollDistancePx).toLocaleString()} px recorded; sample values may be illustrative.` : 'No scroll events were included in these records.'} icon={<Eye size={17} />} />
      </div>
      <div className="mt-4 grid gap-4 xl:grid-cols-[1.35fr_1fr]">
        <Card>
          <SectionTitle title={extensionMode ? 'Active YouTube time by day' : 'Viewing by hour'} note={extensionMode ? 'Session start day · minutes' : 'Local clock time · minutes'} />
          {extensionMode && hasActivity ? (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={extensionSummary.dailyActive} margin={{ top: 8, right: 6, left: -18, bottom: 0 }}>
                  <CartesianGrid stroke="#ece8f1" strokeDasharray="3 5" vertical={false} />
                  <XAxis dataKey="label" tick={{ fill: '#777181', fontSize: 10 }} tickLine={false} axisLine={false} />
                  <YAxis tick={{ fill: '#777181', fontSize: 10 }} tickLine={false} axisLine={false} />
                  <Tooltip {...chartTooltipStyle} formatter={(value) => [`${value} min`, 'Active YouTube time']} />
                  <Bar dataKey="minutes" fill="#a78bce" radius={[4, 4, 0, 0]} barSize={18} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : !extensionMode && hasActivity ? (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={report.byHour} margin={{ top: 8, right: 6, left: -18, bottom: 0 }}>
                  <CartesianGrid stroke="#ece8f1" strokeDasharray="3 5" vertical={false} />
                  <XAxis dataKey="hour" interval={2} tick={{ fill: '#777181', fontSize: 10 }} tickLine={false} axisLine={false} />
                  <YAxis tick={{ fill: '#777181', fontSize: 10 }} tickLine={false} axisLine={false} />
                  <Tooltip {...chartTooltipStyle} formatter={(value) => [`${value} min`, 'Recorded']} />
                  <Bar dataKey="minutes" fill="#a78bce" radius={[4, 4, 0, 0]} barSize={12} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : <EmptyChart>{extensionMode ? 'No extension session data is available in this date range.' : undefined}</EmptyChart>}
        </Card>
        <Card>
          <SectionTitle title="Format balance" note="For this date range" />
          <div className="space-y-5 pt-2">
            {[
              { label: 'Short-form playback', seconds: shortsPlayback, color: 'bg-[#8870b5]' },
              { label: 'Long-form playback', seconds: longFormPlayback, color: 'bg-[#c3b0dc]' },
            ].map((item) => {
              const share = playbackTotal ? item.seconds / playbackTotal : 0
              return (
                <div key={item.label}>
                  <div className="mb-2 flex justify-between text-sm"><span className="text-muted">{item.label}</span><span className="text-ink">{formatDuration(item.seconds)} · {formatPercent(share)}</span></div>
                  <div className="h-2 overflow-hidden rounded-full bg-sand"><div className={`h-full rounded-full ${item.color}`} style={{ width: `${Math.min(share * 100, 100)}%` }} /></div>
                </div>
              )
            })}
          </div>
          <div className="mt-6 rounded-xl border border-line bg-sand/40 p-3 text-xs leading-5 text-muted">
            Time is summed from recorded content durations. It does not show attention, intent, or what was happening away from the screen.
          </div>
        </Card>
      </div>
      <Card className="mt-4">
        <SectionTitle title="Indicators" note="Descriptive patterns, not diagnoses" />
        {extensionMode ? (
          <p className="text-sm leading-6 text-muted">Sequence-based indicators are unavailable because extension records aggregate playback by video and session. Mind Scroll does not infer individual viewing sequences or mental states from these totals.</p>
        ) : <div className="grid gap-3 md:grid-cols-2">
          {report.indicators.map((indicator) => (
            <article key={indicator.id} className="rounded-xl border border-line bg-sand/30 p-4">
              <div className="flex items-start gap-3">
                <span className={`mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-lg ${indicator.observed ? 'bg-[#f1ecfa] text-[#705991]' : 'bg-[#edf4ee] text-[#52715d]'}`}>
                  {indicator.observed ? <Activity size={14} /> : <Check size={14} />}
                </span>
                <div>
                  <h3 className="text-sm font-medium text-ink">{indicator.title}</h3>
                  <p className="mt-1 text-xs leading-5 text-muted">{indicator.summary}</p>
                  <ul className="mt-3 space-y-1">
                    {indicator.signals.map((signal) => <li className="text-xs leading-5 text-muted" key={signal.label}><span className="text-ink">{signal.label}:</span> {signal.detail}</li>)}
                  </ul>
                </div>
              </div>
            </article>
          ))}
        </div>}
        {!extensionMode ? <p className="mt-4 border-t border-line pt-4 text-xs leading-5 text-muted">{report.indicators[0]?.disclaimer}</p> : null}
      </Card>
    </>
  )
}

export function ContentPage() {
  const bundle = useBundle()
  const { correct } = useApp()
  const { key, setKey, custom, setCustom, range, now } = usePageRange()
  const extensionMode = hasExtensionData(bundle)
  const [category, setCategory] = useState<Category | 'all'>('all')
  const [format, setFormat] = useState<ContentFormat | 'all'>('all')
  const summary = useMemo(() => summarize(bundle.events, range, bundle.preferences, now), [bundle.events, bundle.preferences, range, now])
  const extensionSummary = useMemo(() => summarizeExtensionData(
    bundle.importedData?.sessions ?? [],
    bundle.importedData?.activities ?? [],
    range,
  ), [bundle.importedData, range])
  const events = useMemo(() => bundle.events
    .filter((event) => event.eventType === 'content_view' && new Date(event.timestamp) >= range.start && new Date(event.timestamp) <= range.end)
    .filter((event) => category === 'all' || event.category === category)
    .filter((event) => format === 'all' || event.contentType === format)
    .sort((a, b) => b.timestamp.localeCompare(a.timestamp)), [bundle.events, range, category, format])

  return (
    <>
      <PageHeader eyebrow="Content" title="What was in the mix?" text="Review content records and adjust category labels when a title-based estimate misses the mark." />
      <div className="mb-5"><DataModeNotice /></div>
      <RangeControls value={key} custom={custom} onChange={setKey} onCustom={setCustom} />
      <Card className="mb-4">
        <SectionTitle title="Formats and categories" note="Recorded time in this date range" />
        <div className="grid gap-5 md:grid-cols-2">
          {[
            { label: 'Short-form playback', seconds: extensionMode ? extensionSummary.shortsPlaybackSeconds : summary.shortsSeconds, color: 'bg-[#8870b5]' },
            { label: 'Long-form playback', seconds: extensionMode ? extensionSummary.longFormPlaybackSeconds : summary.longFormSeconds, color: 'bg-[#c3b0dc]' },
          ].map((item) => {
            const totalPlayback = extensionMode ? extensionSummary.playbackSeconds : summary.totalSeconds
            const share = totalPlayback ? item.seconds / totalPlayback : 0
            return (
              <div key={item.label}>
                <div className="mb-2 flex justify-between text-sm"><span className="text-muted">{item.label}</span><span className="text-ink">{formatDuration(item.seconds)} · {formatPercent(share)}</span></div>
                <div className="h-2 overflow-hidden rounded-full bg-sand"><div className={`h-full rounded-full ${item.color}`} style={{ width: `${Math.min(share * 100, 100)}%` }} /></div>
              </div>
            )
          })}
        </div>
        <div className="mt-5 flex flex-wrap gap-2 border-t border-line pt-4">
          {summary.byCategory.slice(0, 5).map((item) => (
            <span key={item.category} className="rounded-full border border-line bg-paper px-3 py-1.5 text-xs text-muted">
              {extensionMode ? 'Unclassified' : item.label} <span className="ml-1 font-medium text-ink">{formatDuration(extensionMode ? extensionSummary.playbackSeconds : item.seconds)}</span>
            </span>
          ))}
          {!summary.byCategory.length ? <span className="text-xs text-muted">Category totals appear when activity is available.</span> : null}
        </div>
      </Card>
      <Card>
        <div className="mb-5 flex flex-col gap-3 border-b border-line pb-5 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h2 className="font-serif text-xl text-ink">Activity records</h2>
            <p className="mt-1 text-xs text-muted">{events.length} content records · {extensionMode ? 'extension exports do not include titles or category metadata' : 'categories are metadata-based estimates'}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <label className="sr-only" htmlFor="category-filter">Filter by category</label>
            <select id="category-filter" className="rounded-xl border border-line bg-paper px-3 py-2 text-sm text-ink" value={category} onChange={(event) => setCategory(event.target.value as Category | 'all')}>
              <option value="all">All categories</option>
              {CATEGORIES.map((item) => <option key={item} value={item}>{extensionMode && item === 'other' ? 'Unclassified' : CATEGORY_LABELS[item]}</option>)}
            </select>
            <label className="sr-only" htmlFor="format-filter">Filter by format</label>
            <select id="format-filter" className="rounded-xl border border-line bg-paper px-3 py-2 text-sm text-ink" value={format} onChange={(event) => setFormat(event.target.value as ContentFormat | 'all')}>
              <option value="all">All formats</option>
              <option value="shorts">Short-form</option>
              <option value="long_form">Long-form</option>
              <option value="page">Page</option>
            </select>
          </div>
        </div>
        {events.length ? (
          <div className="overflow-x-auto">
            <table className="journal-table w-full min-w-[780px] text-left text-sm">
              <thead className="border-b border-line text-xs text-muted">
                <tr><th className="pb-3 pr-3 font-medium">Content</th><th className="pb-3 pr-3 font-medium">Format</th><th className="pb-3 pr-3 font-medium">Duration</th><th className="pb-3 pr-3 font-medium">Recorded</th><th className="pb-3 font-medium">Category label</th></tr>
              </thead>
              <tbody className="divide-y divide-line/70">
                {events.slice(0, 100).map((event) => (
                  <tr key={event.id}>
                    <td className="py-3 pr-3"><p className="max-w-[290px] truncate text-ink">{event.title}</p><p className="mt-0.5 text-xs text-muted">{event.channel || 'Unknown source'} · {event.source}</p></td>
                    <td className="py-3 pr-3 text-muted">{event.contentType === 'long_form' ? 'Long-form' : event.contentType === 'shorts' ? 'Short-form' : 'Page'}</td>
                    <td className="py-3 pr-3 text-ink">{formatDuration(event.durationSeconds)}</td>
                    <td className="journal-date-label py-3 pr-3 text-muted">{new Date(event.timestamp).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</td>
                    <td className="py-3">
                      <label className="sr-only" htmlFor={`category-${event.id}`}>Correct category for {event.title}</label>
                      <select id={`category-${event.id}`} className="max-w-48 rounded-lg border border-line bg-paper px-2 py-1.5 text-xs text-ink" value={event.category} onChange={(change) => correct(event.contentId, change.target.value as Category)}>
                        {CATEGORIES.map((item) => <option key={item} value={item}>{CATEGORY_LABELS[item]}</option>)}
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {events.length > 100 ? <p className="mt-4 text-xs text-muted">Showing the latest 100 matching records.</p> : null}
          </div>
        ) : <EmptyChart>Nothing matches this date range and filter combination.</EmptyChart>}
        <p className="mt-4 border-t border-line pt-4 text-xs leading-5 text-muted">{extensionMode ? 'The extension stores video IDs and playback only. No titles, channels, or categories are inferred; category corrections are stored in this workspace.' : 'Automatic labels use title/channel word lists only; they do not assess video content. Your corrections are stored in this workspace.'}</p>
      </Card>
    </>
  )
}

function CategoryChecks({
  label,
  selected,
  onToggle,
}: {
  label: string
  selected: Category[]
  onToggle: (category: Category, enabled: boolean) => void
}) {
  return (
    <fieldset>
      <legend className="text-sm font-medium text-ink">{label}</legend>
      <div className="mt-3 grid gap-2 sm:grid-cols-2">
        {CATEGORIES.map((category) => (
          <label key={category} className="flex items-center gap-3 rounded-xl border border-line bg-paper px-3 py-2.5 text-sm text-muted hover:text-ink">
            <input className="accent-[#8870b5]" type="checkbox" checked={selected.includes(category)} onChange={(event) => onToggle(category, event.target.checked)} />
            {CATEGORY_LABELS[category]}
          </label>
        ))}
      </div>
    </fieldset>
  )
}

export function PreferencesPage() {
  const bundle = useBundle()
  const { updatePreferences } = useApp()
  const prefs = bundle.preferences
  function patch(changes: Partial<typeof prefs>) {
    updatePreferences({ ...prefs, ...changes })
  }
  function toggle(list: 'preferredCategories' | 'reduceCategories', category: Category, enabled: boolean) {
    const current = prefs[list]
    patch({ [list]: enabled ? [...new Set([...current, category])] : current.filter((item) => item !== category) })
  }

  return (
    <>
      <PageHeader eyebrow="Preferences" title="Set your own reference points." text="Choose what feels useful to keep visible and what you want to review. These settings label your dashboard; they do not change YouTube recommendations." />
      <div className="mb-5"><DataModeNotice /></div>
      <div className="grid gap-4 xl:grid-cols-[1.2fr_0.8fr]">
        <div className="space-y-4">
          <Card className="space-y-6">
            <SectionTitle title="Categories" note="Used in summaries and optional notes" />
            <CategoryChecks label="Categories I want to prioritize" selected={prefs.preferredCategories} onToggle={(category, enabled) => toggle('preferredCategories', category, enabled)} />
            <CategoryChecks label="Categories I want to reduce" selected={prefs.reduceCategories} onToggle={(category, enabled) => toggle('reduceCategories', category, enabled)} />
            <label className="flex items-start gap-3 border-t border-line pt-5 text-sm text-muted">
              <input className="mt-1 accent-[#8870b5]" type="checkbox" checked={prefs.prioritizeEducationCareer} onChange={(event) => patch({ prioritizeEducationCareer: event.target.checked })} />
              Include education and career in priority-category summaries
            </label>
          </Card>
          <Card>
            <SectionTitle title="Your intention" />
            <Field label="A small reminder for yourself" hint="Shown as a personal goal in reports; it is not a prediction or a rule.">
              <textarea className={`${controlClass} min-h-24 resize-y`} maxLength={280} value={prefs.intentionalGoal} onChange={(event) => patch({ intentionalGoal: event.target.value })} />
            </Field>
          </Card>
        </div>
        <div className="space-y-4">
          <Card>
            <SectionTitle title="Personal thresholds" />
            <div className="space-y-5">
              <Field label={`Daily short-form reference · ${prefs.dailyShortsLimitMinutes} min`}>
                <input className="w-full accent-[#8870b5]" type="range" min="0" max="180" step="5" value={prefs.dailyShortsLimitMinutes} onChange={(event) => patch({ dailyShortsLimitMinutes: Number(event.target.value) })} />
                <div className="mt-1 flex justify-between text-xs text-muted"><span>0 min</span><span>180 min</span></div>
              </Field>
              <Field label={`Long-session reference · ${prefs.distractionSessionMinutes} min`}>
                <input className="w-full accent-[#8870b5]" type="range" min="15" max="180" step="5" value={prefs.distractionSessionMinutes} onChange={(event) => patch({ distractionSessionMinutes: Number(event.target.value) })} />
                <div className="mt-1 flex justify-between text-xs text-muted"><span>15 min</span><span>180 min</span></div>
              </Field>
              <Field label={`Snooze intervention notes · ${prefs.snoozeMinutes} min`}>
                <input className="w-full accent-[#8870b5]" type="range" min="5" max="120" step="5" value={prefs.snoozeMinutes} onChange={(event) => patch({ snoozeMinutes: Number(event.target.value) })} />
                <div className="mt-1 flex justify-between text-xs text-muted"><span>5 min</span><span>120 min</span></div>
              </Field>
            </div>
          </Card>
          <Card>
            <SectionTitle title="Attention notes" />
            <div className="space-y-3">
              {([
                ['shortsStreak', 'Several short-form items in sequence'],
                ['shortsBudget', 'Short-form time above your reference'],
                ['longSession', 'A session above your time reference'],
                ['priorityMismatch', 'Activity differs from selected priorities'],
              ] as const).map(([id, label]) => (
                <label key={id} className="flex items-center justify-between gap-4 border-b border-line pb-3 last:border-0 last:pb-0">
                  <span className="text-sm text-muted">{label}</span>
                  <input aria-label={label} className="h-4 w-4 accent-[#8870b5]" type="checkbox" checked={prefs.interventions[id]} onChange={(event) => patch({ interventions: { ...prefs.interventions, [id]: event.target.checked } })} />
                </label>
              ))}
            </div>
          </Card>
        </div>
      </div>
      <div className="mt-4"><Banner><Info className="mr-2 inline-block" size={15} /> “Filtering” preferences are recorded for dashboard context only. This web app does not modify YouTube recommendations.</Banner></div>
    </>
  )
}

export function InterventionsPage() {
  const bundle = useBundle()
  const { setIntervention } = useApp()
  const { key, setKey, custom, setCustom, range, now } = usePageRange()
  const attention = useMemo(() => analyzeAttention(bundle.events, range, bundle.preferences), [bundle.events, bundle.preferences, range])
  const items = useMemo(() => buildInterventions(
    attention,
    bundle.preferences,
    bundle.settings.interventionNotices,
    bundle.interventionOverrides,
    range,
    now,
  ), [attention, bundle.preferences, bundle.settings.interventionNotices, bundle.interventionOverrides, range, now])
  const extensionMode = hasExtensionData(bundle)

  return (
    <>
      <PageHeader eyebrow="Interventions" title="Gentle prompts, on your terms." text="Review optional prompts based on recorded patterns and the thresholds you choose. Dismissal and snooze actions stay in this workspace." />
      <div className="mb-5"><DataModeNotice /></div>
      <RangeControls value={key} custom={custom} onChange={setKey} onCustom={setCustom} />
      {extensionMode ? (
        <Card><p className="text-sm leading-6 text-muted">Pattern-based prompts are not generated from this import. The extension export aggregates playback by video and session and cannot support reliable sequence-based prompts.</p></Card>
      ) : !bundle.settings.interventionNotices ? (
        <Card><p className="text-sm text-muted">Intervention notices are turned off in Settings. You can still review descriptive indicators in Insights.</p></Card>
      ) : items.length ? (
        <div className="space-y-3">
          {items.map((item) => (
            <Card key={item.id} className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
              <div className="max-w-2xl">
                <div className="flex items-center gap-2">
                  <span className={`h-2 w-2 rounded-full ${item.status === 'open' ? 'bg-[#a78bce]' : item.status === 'snoozed' ? 'bg-[#c3b0dc]' : 'bg-[#78977f]'}`} />
                  <p className="text-xs font-medium text-muted capitalize">{item.status}</p>
                </div>
                <h2 className="mt-2 font-serif text-xl text-ink">{item.message}</h2>
                <p className="mt-2 text-sm leading-6 text-muted">{item.reason}</p>
                <ul className="mt-3 space-y-1">{item.signals.map((signal) => <li className="text-xs leading-5 text-muted" key={signal}>{signal}</li>)}</ul>
                {item.snoozeUntil && item.status === 'snoozed' ? <p className="mt-2 text-xs text-muted">Snoozed until {new Date(item.snoozeUntil).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}.</p> : null}
              </div>
              {item.status === 'open' ? (
                <div className="flex shrink-0 gap-2">
                  <Button onClick={() => setIntervention(item.id, 'snooze')} variant="secondary">Snooze</Button>
                  <Button onClick={() => setIntervention(item.id, 'dismiss')} variant="ghost">Dismiss</Button>
                </div>
              ) : null}
            </Card>
          ))}
        </div>
      ) : (
        <Card>
          <div className="flex items-start gap-4">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-sand text-accent"><ShieldCheck size={19} /></span>
            <div><h2 className="font-serif text-xl text-ink">No prompts for this range</h2><p className="mt-2 max-w-2xl text-sm leading-6 text-muted">Either no configured pattern was observed, or the relevant prompt is disabled. Prompts are based only on the activity records and preferences in this workspace.</p></div>
          </div>
        </Card>
      )}
      <p className="mt-4 text-xs leading-5 text-muted">These prompts are not diagnoses and do not infer why content was played. Thresholds can be changed in Preferences.</p>
    </>
  )
}

export function ReportsPage() {
  const bundle = useBundle()
  const [period, setPeriod] = useState<ReportPeriod>('week')
  const [now] = useState(() => new Date())
  const extensionMode = hasExtensionData(bundle)
  const report = useMemo(() => buildReport(
    period,
    bundle.events,
    bundle.preferences,
    now,
    extensionMode ? bundle.importedData?.sessions ?? [] : undefined,
    extensionMode ? bundle.importedData?.activities ?? [] : undefined,
  ), [period, bundle.events, bundle.preferences, bundle.importedData, extensionMode, now])
  const hasActivity = report.totalSeconds > 0 || (report.activeSeconds ?? 0) > 0

  function exportReport() {
    const filename = `mind-scroll-${period}-${report.end}.csv`
    downloadText(filename, reportToCsv(report, bundle.events, extensionMode ? bundle.importedData?.activities : undefined))
  }

  return (
    <>
      <PageHeader eyebrow="Reports" title="A review you can take with you." text="Summaries compare recorded time across matching periods and export the underlying records as CSV." />
      <div className="mb-5"><DataModeNotice /></div>
      <div className="mb-6 flex flex-col gap-3 border-b border-line pb-5 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-muted">{report.label} · {report.start} — {report.end}</p>
        <div className="flex flex-wrap gap-2">
          {(['day', 'week', 'month'] as const).map((value) => (
            <button key={value} aria-pressed={period === value} className={`journal-paper-tab journal-filter-tab rounded-lg px-3 py-2 text-sm capitalize transition-colors ${period === value ? 'font-medium text-[#51416b]' : 'text-muted hover:text-ink'}`} onClick={() => setPeriod(value)} type="button">{value}</button>
          ))}
          <Button disabled={!hasActivity} onClick={exportReport} variant="secondary"><Download size={15} /> Export CSV</Button>
        </div>
      </div>
      {!hasActivity ? <div className="mb-4"><Banner>No recorded activity is available for this report period. Load demo data on Overview or import records in Settings.</Banner></div> : null}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {extensionMode && report.activeSeconds !== null
          ? <MetricCard label="Active YouTube time" value={formatDuration(report.activeSeconds)} note="Measured from extension session activeMs; separate from video playback." icon={<Clock3 size={17} />} />
          : null}
        <MetricCard label={extensionMode ? 'Playback time' : 'Total recorded'} value={formatDuration(report.totalSeconds)} note={report.comparisonNote} icon={<Clock3 size={17} />} />
        <MetricCard label="Short-form" value={formatDuration(report.shortsSeconds)} note={`${report.shortsViewed} distinct Shorts${extensionMode ? ' IDs' : ''} in this period.`} icon={<Activity size={17} />} />
        <MetricCard label="Long-form" value={formatDuration(report.longFormSeconds)} note="Recorded long-form viewing." icon={<Eye size={17} />} />
        <MetricCard label="Recorded sessions" value={String(report.sessionCount)} note={extensionMode ? 'Counted from the extension session records.' : `Priority categories: ${formatDuration(report.productiveSeconds ?? 0)}.`} icon={<Sparkles size={17} />} />
      </div>
      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card>
          <SectionTitle title="Patterns in the records" />
          <ul className="space-y-3">
            {report.patterns.map((pattern) => <li className="flex gap-3 text-sm leading-6 text-muted" key={pattern}><span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-accent" />{pattern}</li>)}
          </ul>
          <p className="mt-5 border-t border-line pt-4 text-xs leading-5 text-muted">Patterns describe timestamps and durations. They do not establish cause, intent, or health status.</p>
        </Card>
        <Card>
          <SectionTitle title="Category totals" note="Recorded seconds" />
          {report.categories.length ? (
            <div className="space-y-3">
              {report.categories.slice(0, 8).map((item) => {
                const share = report.totalSeconds ? item.seconds / report.totalSeconds : 0
                return <div key={item.label}><div className="mb-1 flex justify-between gap-3 text-xs"><span className="text-muted">{item.label}</span><span className="text-ink">{formatDuration(item.seconds)}</span></div><div className="h-1.5 overflow-hidden rounded-full bg-sand"><div className="h-full rounded-full bg-[#a78bce]" style={{ width: `${Math.max(share * 100, 1)}%` }} /></div></div>
              })}
            </div>
          ) : <EmptyChart />}
        </Card>
      </div>
      <Card className="mt-4">
        <SectionTitle title="Your intention" />
        <p className="text-sm leading-6 text-muted">“{report.goal}”</p>
        <p className="mt-3 text-xs text-muted">This is the reminder saved in Preferences, not an automatically generated recommendation.</p>
      </Card>
    </>
  )
}

export function SettingsPage() {
  const { user, authMode, configError, notice, clearNotice, cloudStatus, cloudError, devices, refreshCloudData, createDevice, revokeDevice, updateProfile, updateSettings, updatePassword, loadDemo, showImportedData, clearEvents, clearImportedData, importJson, checkDatabase, deleteLocalAccount } = useApp()
  const bundle = useBundle()
  const [name, setName] = useState(user?.name ?? '')
  const [password, setPassword] = useState('')
  const [json, setJson] = useState('')
  const [selectedFile, setSelectedFile] = useState<File | null>(null)
  const [importStrategy, setImportStrategy] = useState<'merge' | 'replace'>('merge')
  const [importResult, setImportResult] = useState<ImportResult | null>(null)
  const [feedback, setFeedback] = useState('')
  const [databaseStatus, setDatabaseStatus] = useState('')
  const [busy, setBusy] = useState(false)
  const [deviceName, setDeviceName] = useState('My Chrome browser')
  const [pairingText, setPairingText] = useState('')
  const [pairingExpiresAt, setPairingExpiresAt] = useState('')
  const [deviceFeedback, setDeviceFeedback] = useState('')

  async function saveName(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const result = await updateProfile(name)
    setFeedback(result ?? 'Profile updated.')
  }

  async function savePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const result = await updatePassword(password)
    setFeedback(result ?? 'Password updated.')
    if (!result) setPassword('')
  }

  async function testDatabase() {
    setBusy(true)
    setDatabaseStatus(await checkDatabase())
    setBusy(false)
  }

  async function generatePairingCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setDeviceFeedback('')
    setPairingText('')
    try {
      const result = await createDevice(deviceName)
      setPairingText(result.pairingText)
      setPairingExpiresAt(result.expiresAt)
      setDeviceFeedback('Pairing code created. It expires in five minutes and can be used once.')
    } catch (error) {
      setDeviceFeedback(error instanceof Error ? error.message : String(error))
    } finally {
      setBusy(false)
    }
  }

  async function copyPairingCode() {
    try {
      await navigator.clipboard.writeText(pairingText)
      setDeviceFeedback('Pairing code copied. Paste it into the extension popup before it expires.')
    } catch {
      setDeviceFeedback('Clipboard access is unavailable. Select and copy the pairing code manually.')
    }
  }

  async function removeDevice(id: string) {
    if (!window.confirm('Revoke this extension device? It will stop syncing immediately.')) return
    const result = await revokeDevice(id)
    setDeviceFeedback(result ?? 'The extension device was revoked.')
  }

  async function importActivity(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setImportResult(null)
    if (selectedFile && selectedFile.size > 1024 * 1024) {
      setImportResult({
        ok: false,
        message: 'This JSON file is larger than the 1 MB import limit.',
        sessionsImported: null,
        activitiesImported: null,
        activeMs: null,
        playbackMs: null,
        coverageStart: null,
        coverageEnd: null,
        duplicatesSkipped: 0,
        recordsUpdated: 0,
      })
      return
    }
    const hasImportedRecords = hasImportedData(bundle)
    if (importStrategy === 'replace' && hasImportedRecords
      && !window.confirm('Replace all imported dashboard activity with this payload? Sample data is kept. This will not delete data stored by the extension.')) {
      return
    }
    let raw = json
    if (selectedFile) {
      try {
        raw = await selectedFile.text()
      } catch (error) {
        setImportResult({
          ok: false,
          message: `Could not read the selected file: ${error instanceof Error ? error.message : String(error)}`,
          sessionsImported: null,
          activitiesImported: null,
          activeMs: null,
          playbackMs: null,
          coverageStart: null,
          coverageEnd: null,
          duplicatesSkipped: 0,
          recordsUpdated: 0,
        })
        return
      }
    }
    const result = importJson(raw, importStrategy)
    setImportResult(result)
    if (result.ok) {
      setSelectedFile(null)
      setJson('')
    }
  }

  async function removeAccount() {
    if (!window.confirm('Delete this account and its cloud records, plus this dashboard’s local profile? This cannot be undone. Activity still stored by the Chrome extension on each device will not be erased.')) return
    const result = await deleteLocalAccount()
    if (result) setFeedback(result)
  }

  return (
    <>
      <PageHeader eyebrow="Settings" title="Your workspace, your terms." text="Manage account details, paired devices, local imports, and data preferences." />
      <div className="mb-5"><DataModeNotice /></div>
      {configError ? <div className="mb-4"><Banner tone="warn">{configError}</Banner></div> : null}
      {notice ? <div className="mb-4"><Banner>{notice} <button className="ml-2 text-accent underline" onClick={clearNotice} type="button">Dismiss</button></Banner></div> : null}
      {feedback ? <div className="mb-4"><Banner>{feedback}</Banner></div> : null}
      {importResult ? <div className="mb-4"><Banner tone={importResult.ok ? 'info' : 'warn'}>{importResult.message}</Banner></div> : null}
      <div className="grid gap-4 xl:grid-cols-2">
        <Card>
          <SectionTitle title="Profile" />
          <form className="space-y-4" onSubmit={(event) => void saveName(event)}>
            <Field label="Display name"><input className={controlClass} maxLength={80} required value={name} onChange={(event) => setName(event.target.value)} /></Field>
            <div className="text-xs text-muted">Signed in as {user?.isDemo ? 'a local sample workspace' : user?.email || 'unknown user'}.</div>
            <Button type="submit" variant="secondary">Save display name</Button>
          </form>
        </Card>
        <Card>
          <SectionTitle title="Data and connection" />
          <div className="space-y-3 text-sm">
            <div className="flex justify-between gap-4 border-b border-line pb-3"><span className="text-muted">Account mode</span><span className="text-ink">{user?.isDemo ? 'Local demo' : authMode === 'supabase' ? 'Supabase authentication' : 'Local browser account'}</span></div>
            <div className="flex justify-between gap-4 border-b border-line pb-3"><span className="text-muted">Current records</span><span className="text-ink">{bundle.events.length.toLocaleString()} · {bundle.dataMode}</span></div>
            <p className="text-xs leading-5 text-muted">Sample and imported workspaces remain local. When Supabase is configured and its migration/functions are deployed, paired extension activity is stored in your account and loaded under your authenticated session.</p>
            {user?.isDemo ? <p className="rounded-xl border border-line bg-sand/50 p-3 text-xs leading-5 text-muted">This demo workspace is held only in memory for this session and is not sent to Supabase.</p> : null}
            {hasImportedData(bundle) ? (
              <div className="flex flex-wrap gap-2 border-t border-line pt-3">
                {bundle.dataMode !== 'imported' ? <Button onClick={showImportedData} type="button" variant="secondary">View imported YouTube data</Button> : null}
                {bundle.dataMode !== 'demo' ? <Button onClick={loadDemo} type="button" variant="ghost"><Sparkles size={15} /> Explore sample data</Button> : null}
                <p className="w-full text-xs leading-5 text-muted">Switching sources changes the displayed records only. Imported records and sample data remain separate.</p>
              </div>
            ) : null}
            {!user?.isDemo ? <Button disabled={busy} onClick={() => void testDatabase()} variant="secondary"><Database size={15} /> {busy ? 'Checking…' : 'Check database connection'}</Button> : null}
            {databaseStatus ? <p role="status" className="rounded-xl border border-line bg-sand/50 p-3 text-xs leading-5 text-muted">{databaseStatus}</p> : null}
          </div>
        </Card>
        <Card className="xl:col-span-2">
          <SectionTitle title="Connected Chrome devices" note="Secure one-time pairing · local-first sync" />
          <p className="mb-4 text-sm leading-6 text-muted">
            Pairing uses a random, five-minute, single-use code. The extension receives a revocable device token, not your account password. Activity stays in extension storage and is uploaded over HTTPS when connected.
          </p>
          {user?.isDemo || authMode !== 'supabase' ? (
            <Banner tone="warn">Connect a Supabase-authenticated account before pairing an extension. Sample and local browser accounts cannot sync to a cloud account.</Banner>
          ) : (
            <form className="mb-5 flex flex-wrap items-end gap-3" onSubmit={(event) => void generatePairingCode(event)}>
              <Field label="Device name">
                <input className={controlClass} maxLength={80} value={deviceName} onChange={(event) => setDeviceName(event.target.value)} />
              </Field>
              <Button disabled={busy} type="submit">{busy ? 'Creating code…' : 'Connect Chrome Extension'}</Button>
            </form>
          )}
          {pairingText ? (
            <div className="mb-5 rounded-xl border border-line bg-paper p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-semibold text-ink">Pairing code</p>
                  <p className="mt-1 text-xs text-muted">Expires {new Date(pairingExpiresAt).toLocaleTimeString()} · one use only</p>
                </div>
                <Button onClick={() => void copyPairingCode()} type="button" variant="secondary"><Check size={15} /> Copy code</Button>
              </div>
              <textarea aria-label="One-time extension pairing code" className={`${controlClass} mt-3 min-h-20 resize-y font-mono text-xs`} readOnly value={pairingText} />
              <p className="mt-2 text-xs leading-5 text-muted">Open the Mind Scroll extension popup and paste this code into Dashboard sync. Do not share it; anyone holding it can pair a device to your account until it expires.</p>
            </div>
          ) : null}
          {deviceFeedback ? <p className="mb-4 rounded-xl border border-line bg-paper p-3 text-xs leading-5 text-muted" role="status">{deviceFeedback}</p> : null}
          {cloudError ? <Banner tone="warn">{cloudError}</Banner> : null}
          <div className="mb-3 flex items-center justify-between gap-3">
            <span className="text-xs text-muted">
              {cloudStatus === 'loading' ? 'Refreshing devices…' : cloudStatus === 'ready' ? `${devices.length} device${devices.length === 1 ? '' : 's'} found` : cloudStatus === 'error' ? 'Device status unavailable' : 'Cloud account required'}
            </span>
            {!user?.isDemo && authMode === 'supabase' ? <Button disabled={cloudStatus === 'loading'} onClick={() => void refreshCloudData()} type="button" variant="ghost">Refresh status</Button> : null}
          </div>
          {devices.length ? (
            <ul className="divide-y divide-line border-y border-line">
              {devices.map((device) => (
                <li className="flex flex-wrap items-center justify-between gap-3 py-3" key={device.id}>
                  <div>
                    <p className="text-sm font-medium text-ink">{device.name}</p>
                    <p className="mt-1 text-xs leading-5 text-muted">
                      {device.revokedAt ? `Revoked ${new Date(device.revokedAt).toLocaleString()}` : device.lastSuccessfulSyncAt ? `Last synced ${new Date(device.lastSuccessfulSyncAt).toLocaleString()}` : 'Paired · waiting for the first successful sync'}
                      {device.extensionVersion ? ` · Extension ${device.extensionVersion}` : ''}
                    </p>
                  </div>
                  {device.revokedAt ? <span className="text-xs text-muted">Revoked</span> : <Button onClick={() => void removeDevice(device.id)} type="button" variant="danger">Revoke device</Button>}
                </li>
              ))}
            </ul>
          ) : cloudStatus === 'ready' ? <p className="rounded-xl border border-dashed border-line p-4 text-sm text-muted">No extension devices are paired with this account yet.</p> : null}
          <p className="mt-3 text-xs leading-5 text-muted">
            Sync status is reported by the backend after records are acknowledged. If a device is offline, its local queue is retained and retried. Revocation disables that device token; local records are not deleted.
          </p>
        </Card>
        <Card>
          <SectionTitle title="Password" />
          {user?.isDemo ? <p className="text-sm leading-6 text-muted">A demo workspace has no account password. Create a local account if you want to save a private profile in this browser.</p> : (
            <form className="space-y-4" onSubmit={(event) => void savePassword(event)}>
              <Field label="New password" hint="Use at least 8 characters."><input autoComplete="new-password" className={controlClass} minLength={8} required type="password" value={password} onChange={(event) => setPassword(event.target.value)} /></Field>
              <Button type="submit" variant="secondary">Update password</Button>
            </form>
          )}
        </Card>
        <Card>
          <SectionTitle title="Notices" />
          <div className="space-y-4">
            <label className="flex items-center justify-between gap-4">
              <span><span className="block text-sm text-ink">Intervention notices</span><span className="mt-1 block text-xs text-muted">Show optional prompts based on your recorded activity.</span></span>
              <input aria-label="Intervention notices" className="h-4 w-4 accent-[#8870b5]" type="checkbox" checked={bundle.settings.interventionNotices} onChange={(event) => updateSettings({ ...bundle.settings, interventionNotices: event.target.checked })} />
            </label>
            <label className="flex items-center justify-between gap-4 border-t border-line pt-4">
              <span><span className="block text-sm text-ink">Product updates</span><span className="mt-1 block text-xs text-muted">Save your preference for product update messages.</span></span>
              <input aria-label="Product updates" className="h-4 w-4 accent-[#8870b5]" type="checkbox" checked={bundle.settings.productUpdates} onChange={(event) => updateSettings({ ...bundle.settings, productUpdates: event.target.checked })} />
            </label>
          </div>
        </Card>
        <Card className="xl:col-span-2">
          <SectionTitle title="Connect Your YouTube Activity" note="Local JSON import · not a live connection" />
          <ol className="mb-4 list-inside list-decimal space-y-1 text-sm leading-6 text-muted">
            <li>Install or load the Mind Scroll Chrome extension.</li>
            <li>Open its popup and choose <span className="font-medium text-ink">Export My Activity Data</span>.</li>
            <li>Return here and select the downloaded JSON file.</li>
            <li>Choose how to apply the imported records and confirm.</li>
          </ol>
          <p className="mb-4 text-xs leading-5 text-muted">The extension export contains YouTube video IDs and measured durations, but no titles, channels, or categories. Files are limited to 1 MB and 50,000 records of each type to fit browser-local storage. Imported data stays in this browser, separate from sample activity.</p>
          <form className="space-y-4" onSubmit={importActivity}>
            <label className="block text-sm font-medium text-ink" htmlFor="activity-file">Import Activity Data
              <input
                id="activity-file"
                accept="application/json,.json"
                className="mt-2 block w-full rounded-xl border border-line bg-paper px-3 py-2 text-sm text-muted file:mr-3 file:rounded-lg file:border-0 file:bg-sand file:px-3 file:py-2 file:text-sm file:font-medium file:text-ink"
                onChange={(event) => setSelectedFile(event.target.files?.[0] ?? null)}
                type="file"
              />
            </label>
            {selectedFile ? <p className="text-xs text-muted">Selected: {selectedFile.name} · {(selectedFile.size / 1024).toFixed(1)} KB</p> : null}
            <fieldset className="flex flex-wrap gap-x-5 gap-y-2 text-sm text-muted">
              <legend className="mb-2 font-medium text-ink">Import behavior</legend>
              <label className="flex items-center gap-2">
                <input checked={importStrategy === 'merge'} className="accent-[#8870b5]" name="import-strategy" onChange={() => setImportStrategy('merge')} type="radio" />
                Merge (incoming records update matching IDs)
              </label>
              <label className="flex items-center gap-2">
                <input checked={importStrategy === 'replace'} className="accent-[#8870b5]" name="import-strategy" onChange={() => setImportStrategy('replace')} type="radio" />
                Replace imported data (sample data is kept)
              </label>
            </fieldset>
            <details className="rounded-xl border border-line bg-paper p-3">
              <summary className="cursor-pointer text-sm font-medium text-ink">Or paste a supported JSON payload</summary>
              <label className="sr-only" htmlFor="activity-json">Activity JSON</label>
              <textarea id="activity-json" className={`${controlClass} mt-3 min-h-32 resize-y font-mono text-xs`} placeholder='{"application":"Mind Scroll","schemaVersion":1,...}' value={json} onChange={(event) => setJson(event.target.value)} />
            </details>
            <Button disabled={!selectedFile && !json.trim()} type="submit" variant="secondary"><Upload size={15} /> Import Activity Data</Button>
          </form>
        </Card>
        <Card className="xl:col-span-2">
          <SectionTitle title="Activity data" />
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <p className="max-w-2xl text-sm leading-6 text-muted">Deleting imported dashboard data does not delete the extension’s local records or cloud-synced copies. Removing your Supabase account deletes its cloud records; extension data stored on each device remains local.</p>
            <div className="flex flex-wrap gap-2">
              {hasImportedData(bundle) ? (
                <Button onClick={() => {
                  if (window.confirm('Delete the local dashboard copy of imported activity? This does not delete Chrome extension records or cloud-synced account records.')) {
                    clearImportedData()
                    setImportResult(null)
                    setFeedback('The local dashboard copy was deleted. Chrome and cloud-synced copies are unchanged.')
                  }
                }} variant="danger">Delete local imported copy</Button>
              ) : null}
              <Button onClick={() => {
                if (window.confirm('Clear the activity currently displayed in this browser? Preferences and other data sources will be kept. Cloud-synced records may return on the next refresh.')) {
                  clearEvents()
                  setFeedback('Displayed activity cleared.')
                }
              }} variant="secondary"><RotateCcw size={15} /> Clear displayed activity</Button>
              <Button onClick={() => void removeAccount()} variant="danger">Remove account data</Button>
            </div>
          </div>
        </Card>
      </div>
    </>
  )
}

export { LoadingView }
