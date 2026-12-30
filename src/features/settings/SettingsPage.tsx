import { useEffect, useRef, useState } from 'react'
import { clearAuthLanding, peekAuthLanding, type AuthLanding } from '../../app/authLanding'
import { localDate } from '../../core/date'
import { formatInt } from '../../core/format'
import { cancelImmediateApply, checkForUpdate, requestImmediateApply, type UpdateCheck } from '../../app/updates'
import { APP_VERSION, BUILD_TIME, describeBuild } from '../../app/version'
import { BackupError, exportAll, readBackup, restoreBackup, type Backup } from '../../db/backup'
import { useSession } from '../../sync/auth'
import { setTranslationEnabled, translationEnabled } from '../../translate/translate'
import { ChevronRight } from '../shared/icons'
import { AccountSection } from './AccountSection'
import { Button, Group, PageHeader, Sheet } from '../shared/ui'

const plural = (n: number, one: string, many = `${one}s`) => `${formatInt(n)} ${n === 1 ? one : many}`

type Status = { tone: 'ok' | 'error'; text: string } | null

const errorName = (e: unknown) => (typeof e === 'object' && e !== null && 'name' in e ? String(e.name) : '')

/**
 * Offers the iOS share sheet (Save to Files, iCloud) when possible, else a normal download.
 * If sharing fails for any reason other than the owner dismissing it (for example
 * `NotAllowedError` when iOS no longer counts the tap as a user gesture), it downloads instead.
 */
async function saveFile(blob: Blob, name: string): Promise<void> {
  const file = new File([blob], name, { type: 'application/json' })
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: 'Gym backup' })
      return
    } catch (e) {
      if (errorName(e) === 'AbortError') throw e
    }
  }
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

const UPDATE_TEXT: Record<UpdateCheck, string> = {
  current: "You're on the latest version.",
  updating: 'A new version is downloading. The app restarts by itself when it is ready.',
  offline: 'No connection. Try again when you are online.',
  unsupported: "Updates aren't available here.",
}

const rowClass = 'flex min-h-14 w-full items-center justify-between gap-3 border-b border-divider py-2.5 text-left'

const LANDING_TEXT: Record<AuthLanding, string> = {
  confirmed: 'Email confirmed. Open the app from your home screen and sign in.',
  link_error:
    'That confirmation link has expired or was already used. Try signing in; if it says to confirm, create the account again.',
}

export function SettingsPage() {
  // Per device, like the rest of the Settings switches.
  const [translate, setTranslate] = useState(translationEnabled)
  const session = useSession()
  // Left by the confirmation link (see app/authLanding). Shown once.
  const [landing] = useState(peekAuthLanding)
  useEffect(() => clearAuthLanding(), [])
  const input = useRef<HTMLInputElement>(null)
  const [status, setStatus] = useState<Status>(null)
  const [pending, setPending] = useState<Backup | null>(null)
  const [busy, setBusy] = useState(false)
  const [update, setUpdate] = useState<UpdateCheck | 'checking' | null>(null)

  async function onCheckUpdate() {
    setUpdate('checking')
    // The owner asked, so a found update restarts the app at once instead of waiting.
    requestImmediateApply()
    const result = await checkForUpdate()
    if (result !== 'updating') cancelImmediateApply()
    setUpdate(result)
  }

  async function onExport() {
    setStatus(null)
    try {
      await saveFile(await exportAll(), `gym-backup-${localDate()}.json`)
      setStatus({ tone: 'ok', text: 'Backup saved. Keep it somewhere off this phone, like iCloud Drive.' })
    } catch (e) {
      if (errorName(e) === 'AbortError') return // share sheet dismissed
      setStatus({ tone: 'error', text: 'The backup could not be saved.' })
    }
  }

  async function onPick(file: File | undefined) {
    setStatus(null)
    if (!file) return
    try {
      setPending(await readBackup(file))
    } catch (e) {
      setStatus({ tone: 'error', text: e instanceof BackupError ? e.message : 'The file could not be read.' })
    } finally {
      if (input.current) input.current.value = ''
    }
  }

  async function onRestore() {
    if (!pending) return
    setBusy(true)
    try {
      await restoreBackup(pending)
      setStatus({ tone: 'ok', text: 'Backup restored.' })
    } catch (e) {
      setStatus({
        tone: 'error',
        text: e instanceof BackupError ? e.message : 'The backup could not be restored. Nothing was changed.',
      })
    } finally {
      setBusy(false)
      setPending(null)
    }
  }

  return (
    <>
      <PageHeader title="Settings" />
      <div className="px-5 pb-6">
        {landing && (
          <p role="status" className="mt-4 rounded-xl bg-raised px-3.5 py-3 text-[14px]">
            {LANDING_TEXT[landing]}
          </p>
        )}
        <AccountSection />
        <Group title="Your data">
          <button type="button" onClick={() => void onExport()} className={rowClass}>
            <div>
              <div className="font-semibold">Export a backup</div>
              <div className="text-[13px] text-muted">All foods, meals and days as one file</div>
            </div>
            <ChevronRight size={16} className="text-muted" />
          </button>
          <label className={`${rowClass} cursor-pointer`}>
            <div>
              <div className="font-semibold">Restore from a backup</div>
              <div className="text-[13px] text-muted">Replaces everything on this phone</div>
            </div>
            <ChevronRight size={16} className="text-muted" />
            <input
              ref={input}
              type="file"
              accept="application/json,.json"
              className="sr-only"
              onChange={(e) => void onPick(e.target.files?.[0])}
            />
          </label>
        </Group>
        {session.status !== 'signed_in' && (
          <p className="mt-2 px-1 text-[12px] text-muted">
            Your data lives only on this phone for now. Export a backup now and then, until sync arrives.
          </p>
        )}
        <Group title="Food names">
          <div className={rowClass}>
            <div>
              <div id="translate-names" className="font-semibold">
                Translate food names to English
              </div>
              <div className="text-[13px] text-muted">For foods whose name is only in Bulgarian</div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={translate}
              aria-labelledby="translate-names"
              onClick={() => {
                setTranslationEnabled(!translate)
                setTranslate(!translate)
              }}
              className={`relative h-[31px] w-[51px] shrink-0 rounded-full transition-colors ${translate ? 'bg-accent' : 'bg-chip'}`}
            >
              <span
                aria-hidden="true"
                className={`absolute top-[2px] left-[2px] size-[27px] rounded-full bg-white shadow transition-transform ${translate ? 'translate-x-5' : ''}`}
              />
            </button>
          </div>
        </Group>
        <p className="mt-2 px-1 text-[12px] text-muted">
          Food names with Cyrillic letters are sent to MyMemory (Translated srl, Italy) over HTTPS to get an English
          name. MyMemory sees the name and your IP address and may keep the text. Photos and nutrition values never
          leave the phone.
        </p>
        <Group title="App">
          <button type="button" onClick={() => void onCheckUpdate()} disabled={update === 'checking'} className={rowClass}>
            <div>
              <div className="font-semibold">Check for updates</div>
              <div className="text-[13px] text-muted">{describeBuild(APP_VERSION, BUILD_TIME)}</div>
            </div>
            <ChevronRight size={16} className="text-muted" />
          </button>
        </Group>
        {update && update !== 'checking' && (
          <p role="status" className="mt-2 px-1 text-[12px] text-muted">
            {UPDATE_TEXT[update]}
          </p>
        )}
        {status && (
          <p role="status" className={`mt-4 rounded-xl bg-raised px-3.5 py-3 text-[14px] ${status.tone === 'error' ? 'text-warn' : 'text-text'}`}>
            {status.text}
          </p>
        )}
      </div>

      {pending && (
        <Sheet label="Replace your data?" onClose={() => setPending(null)}>
          <h2 className="text-[19px] font-bold">Replace your data?</h2>
          <p className="mt-1 text-[14px] text-secondary">
            The backup has {plural(pending.foods.length, 'food')}, {plural(pending.meals.length, 'meal')} and{' '}
            {plural(pending.dayLogs.length, 'day')}. Everything on this phone now is replaced by it.
          </p>
          <div className="mt-4 flex flex-col gap-2">
            <Button variant="secondary" disabled={busy} onClick={() => void onExport()}>
              Export current data first
            </Button>
            <Button variant="danger" disabled={busy} onClick={() => void onRestore()}>
              Replace my data
            </Button>
            <Button variant="ghost" onClick={() => setPending(null)}>
              Cancel
            </Button>
          </div>
        </Sheet>
      )}
    </>
  )
}
