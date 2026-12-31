import { setHash } from '../shell/appHash.js'

// Kept apart from settingsGroups.tsx so a link into Settings does not pull every Settings card into the main bundle.
export type SettingsGroupId =
  'general' | 'notices' | 'integrations' | 'work' | 'remote' | 'guide' | 'pcOnly'

export type SettingsEntryId =
  | 'appearance'
  | 'version'
  | 'notices'
  | 'noticeRouting'
  | 'backup'
  | 'jira'
  | 'ado'
  | 'teams'
  | 'timesheet'
  | 'holidays'
  | 'workspace'
  | 'schedules'
  | 'autopilot'
  | 'thisDevice'
  | 'vpn'
  | 'devTunnel'
  | 'guide'

// A group opens its first entry.
export function navigateToSettings(target: SettingsGroupId | SettingsEntryId): void {
  setHash(`#/settings/${target}`)
}
