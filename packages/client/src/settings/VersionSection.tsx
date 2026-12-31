import { Button } from '@heroui/react'
import type { SettingsView, VersionView } from '@workmate/core'
import { useState } from 'react'
import { isLatest, useVersion } from '../api/useVersion.js'
import { formatShortDate, t } from '../i18n.js'
import {
  canShellUpdate,
  isDesktopShell,
  requestServerRestart,
  requestServerUpdate,
} from '../shell/desktopHost.js'
import { ConfirmDialog } from '../ui/ConfirmDialog.js'
import { Section } from '../ui/Section.js'

function RestartButton(): React.JSX.Element {
  const [confirming, setConfirming] = useState(false)
  return (
    <>
      <Button
        size="sm"
        variant="secondary"
        className="self-start"
        onPress={() => {
          setConfirming(true)
        }}
      >
        {t('app.restartServer')}
      </Button>
      {confirming ? (
        <ConfirmDialog
          tone="primary"
          message={t('version.restartConfirm')}
          confirmLabel={t('app.restartServer')}
          onConfirm={() => {
            setConfirming(false)
            requestServerRestart()
          }}
          onCancel={() => {
            setConfirming(false)
          }}
        />
      ) : null}
    </>
  )
}

type Remedy = 'update' | 'restart' | 'manual'

// The shell's one button covers everything a clone lacks; a restart alone only loads a finished build.
function remedyFor({ source, outdated }: VersionView): Remedy {
  const isSourceBehind = !isLatest({ version: '', builtAt: null, outdated: false, source })
  if (isSourceBehind) {
    return canShellUpdate() ? 'update' : 'manual'
  }
  return outdated && isDesktopShell() ? 'restart' : 'manual'
}

// What is missing, the biggest step first, and how to get it when no button does it.
function missingSteps({ outdated, source }: VersionView, remedy: Remedy): readonly string[] {
  const commits = source?.commitsBehind ?? 0
  const packages = source?.packagesBehind ?? 0
  const step = (what: string, how: string): string =>
    remedy === 'manual' ? `${what} ${how}` : what
  return [
    ...(commits === 0
      ? []
      : [step(t('version.commits', { count: String(commits) }), t('version.commitsHow'))]),
    ...(source === null || packages === 0
      ? []
      : [
          step(
            t('version.packages', { count: String(packages) }),
            t('version.packagesHow', { dir: source.dir }),
          ),
        ]),
    ...(source?.unbuilt === true ? [step(t('version.unbuilt'), t('version.restartHow'))] : []),
    ...(outdated ? [step(t('version.restart'), t('version.restartHow'))] : []),
  ]
}

function versionText({ version, source }: VersionView): string {
  const release = source?.release ?? null // a server from before this field sends none
  if (release === null) {
    return version
  }
  return release.commitsSince === 0
    ? release.version
    : t('version.sinceRelease', {
        version: release.version,
        count: String(release.commitsSince),
      })
}

function VersionDetails({
  view,
  formatDate,
}: {
  readonly view: VersionView
  readonly formatDate: (iso: string) => string
}): React.JSX.Element {
  const { builtAt, source } = view
  const version = versionText(view)
  const remedy = remedyFor(view)
  const fetchedAt = source?.fetchedAt ?? null
  // Only a clone that was compared with GitHub can be called the latest version.
  const isCompared = fetchedAt !== null && source?.commitsBehind === 0
  return (
    <>
      {version === '' ? null : (
        <p className="text-sm">
          {builtAt === null
            ? t('version.runningPlain', { version })
            : t('version.running', { version, date: formatDate(builtAt) })}
        </p>
      )}
      {isLatest(view) ? (
        <p className="text-sm text-success">
          {t(isCompared ? 'version.latest' : 'version.latestBuild')}
        </p>
      ) : (
        <ul className="flex list-disc flex-col gap-1 pl-5 text-sm text-warning">
          {missingSteps(view, remedy).map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ul>
      )}
      {remedy === 'restart' ? <RestartButton /> : null}
      {remedy === 'update' ? (
        <Button size="sm" variant="primary" className="self-start" onPress={requestServerUpdate}>
          {t('version.update')}
        </Button>
      ) : null}
      {fetchedAt === null ? null : (
        <p className="text-xs text-muted">
          {t('version.fetchedAt', { date: formatDate(fetchedAt) })}
        </p>
      )}
    </>
  )
}

export function VersionSection({
  settings,
}: {
  readonly settings: SettingsView
}): React.JSX.Element {
  const { data, isError } = useVersion()
  const { language, timeZone } = settings.config
  return (
    <Section title={t('version.title')}>
      {isError ? <p className="text-sm text-danger">{t('version.checkFailed')}</p> : null}
      {data === undefined ? null : (
        <VersionDetails
          view={data}
          formatDate={(iso) => formatShortDate(new Date(iso), language, timeZone)}
        />
      )}
    </Section>
  )
}
