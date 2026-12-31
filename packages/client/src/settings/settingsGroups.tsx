import type { SettingsView } from '@workmate/core'
import { t } from '../i18n.js'
import { SchedulesSection } from '../schedules/SchedulesSection.js'
import { AutopilotSection } from './AutopilotSection.js'
import { AzureDevOpsSection } from './AzureDevOpsSection.js'
import { BackupSection } from './BackupSection.js'
import { ConnectionsSection } from './ConnectionsSection.js'
import { DevTunnelSection } from './DevTunnelSection.js'
import { GeneralSection } from './GeneralSection.js'
import { GuideSection } from './GuideSection.js'
import { HolidaysSection } from './HolidaysSection.js'
import { NoticeRoutingSection } from './NoticeRoutingSection.js'
import { NoticesSection } from './NoticesSection.js'
import { ReadOnlyArea } from './ReadOnlyArea.js'
import { RemoteSection } from './RemoteSection.js'
import { TeamsSection } from './TeamsSection.js'
import { TimesheetSection } from './TimesheetSection.js'
import { ThisDeviceSection } from './ThisDeviceSection.js'
import { VersionSection } from './VersionSection.js'
import { VpnSection } from './VpnSection.js'
import { WorkspaceSection } from './WorkspaceSection.js'
import { plainText } from '../textSearch.js'
import { navigateToSettings, type SettingsEntryId, type SettingsGroupId } from './settingsNav.js'

export { navigateToSettings, type SettingsEntryId, type SettingsGroupId }

// 'on' = set up and switched on, 'off' = not set up or switched off; no status = nothing to connect.
export type EntryStatus = 'on' | 'off'

export interface SettingsEntry {
  readonly id: SettingsEntryId
  readonly title: string
  readonly keywords: string // words the search also matches beyond the title, in both languages
  readonly render: (settings: SettingsView) => React.JSX.Element
  readonly status?: (settings: SettingsView) => EntryStatus
  readonly pcOnly?: boolean // a paired phone may read it but not change it (tokens, access, the workspace)
}

function onOff(on: boolean): EntryStatus {
  return on ? 'on' : 'off'
}

export interface SettingsGroup {
  readonly id: SettingsGroupId
  readonly label: string
  readonly entries: readonly SettingsEntry[]
}

export const DEFAULT_GROUP: SettingsGroupId = 'general'

// Built on each render so the labels follow the UI language; isRemote adds this device's card and moves the
// PC-only entries to a last group, so a phone lists first what it can change.
export function settingsGroups(isRemote = false): readonly SettingsGroup[] {
  const groups: readonly SettingsGroup[] = [
    {
      id: 'general',
      label: t('settings.general'),
      entries: [
        {
          id: 'appearance',
          title: t('settings.appearance'),
          keywords:
            'theme dark light language english vietnamese giao diện tối sáng nền ngôn ngữ tiếng việt',
          render: (settings) => <GeneralSection settings={settings} />,
        },
        {
          id: 'version',
          title: t('version.title'),
          keywords: 'version update latest build restart phiên bản cập nhật mới nhất khởi động lại',
          render: (settings) => <VersionSection settings={settings} />,
        },
        {
          id: 'backup',
          pcOnly: true,
          title: t('settings.backupMoveToAnotherPc'),
          keywords:
            'backup export import restore move transfer password file machine sao lưu khôi phục nhập xuất chuyển máy mật khẩu',
          render: () => (
            <ReadOnlyArea>
              <BackupSection />
            </ReadOnlyArea>
          ),
        },
      ],
    },
    {
      id: 'notices',
      label: t('settings.notices'),
      entries: [
        {
          id: 'notices',
          title: t('settings.notices'),
          keywords: 'notification toast sound topic bell alert thông báo chuông âm thanh',
          render: (settings) => <NoticesSection settings={settings} />,
        },
        {
          id: 'noticeRouting',
          title: t('settings.phoneAndPc'),
          keywords: 'phone away idle teams presence push mobile điện thoại rời thông báo',
          render: (settings) => <NoticeRoutingSection settings={settings} />,
        },
      ],
    },
    {
      id: 'integrations',
      label: t('settings.integrations'),
      entries: [
        {
          id: 'jira',
          pcOnly: true,
          title: 'Jira',
          keywords:
            'connections url email api token project key eta dev priority jql poll kết nối ticket tích hợp địa chỉ',
          render: (settings) => (
            <ReadOnlyArea>
              <ConnectionsSection settings={settings} />
            </ReadOnlyArea>
          ),
          status: (settings) =>
            onOff(settings.config.jira !== null && settings.jiraTokenSource !== null),
        },
        {
          id: 'ado',
          pcOnly: true,
          title: 'Azure DevOps',
          keywords: 'ado pull request pr pat organization repo devops tích hợp',
          render: (settings) => (
            <ReadOnlyArea>
              <AzureDevOpsSection settings={settings} />
            </ReadOnlyArea>
          ),
          status: (settings) =>
            onOff(settings.config.azureDevOps !== null && settings.adoPatSource !== null),
        },
        {
          id: 'teams',
          pcOnly: true,
          title: 'Teams',
          keywords:
            'microsoft chat channel browser profile sign in nhắn tin kênh đăng nhập tích hợp',
          render: (settings) => (
            <ReadOnlyArea>
              <TeamsSection settings={settings} />
            </ReadOnlyArea>
          ),
          status: (settings) => onOff(settings.config.teams.watchedChannels.length > 0),
        },
        {
          id: 'timesheet',
          pcOnly: true,
          title: t('settings.timesheet2'),
          keywords:
            'hrm tsc log time hours reminder sign in work log timesheet bảng công chấm công giờ log đăng nhập',
          render: (settings) => (
            <ReadOnlyArea>
              <TimesheetSection settings={settings} />
            </ReadOnlyArea>
          ),
          status: (settings) =>
            onOff(settings.config.timesheet.hrm !== null || settings.config.timesheet.tsc !== null),
        },
      ],
    },
    {
      id: 'work',
      label: t('settings.work'),
      entries: [
        {
          id: 'workspace',
          pcOnly: true,
          title: t('settings.workspace'),
          keywords:
            'dev repo folder worktree clean up slim claude terminal model không gian làm việc thư mục dọn worktree',
          render: (settings) => <WorkspaceSection settings={settings} />,
        },
        {
          id: 'holidays',
          title: t('settings.holidays'),
          keywords: 'holiday day off tet public ngày lễ nghỉ ngày lễ nghỉ tết',
          render: (settings) => <HolidaysSection settings={settings} />,
        },
        {
          id: 'schedules',
          title: t('settings.schedules'),
          keywords: 'knowledge scan jobs cron run now in-app lịch chạy quét công việc nhật ký',
          render: () => <SchedulesSection />,
        },
        {
          id: 'autopilot',
          pcOnly: true,
          title: t('autopilot.title'),
          keywords:
            'agent autopilot pr-refresh branch git behind conflict approve tự động duyệt tác vụ',
          render: (settings) => <AutopilotSection settings={settings} />,
          status: (settings) => onOff(settings.config.autopilot.enabled),
        },
      ],
    },
    {
      id: 'remote',
      label: t('settings.remoteAccess'),
      entries: [
        {
          id: 'thisDevice',
          title: t('remote.device'),
          keywords: 'this device push notifications phone thiết bị này điện thoại',
          render: () => <ThisDeviceSection />,
        },
        {
          id: 'vpn',
          pcOnly: true,
          title: t('settings.vpnAccess'),
          keywords:
            'vpn https certificate firewall ip range iphone device pair phone revoke port cổng mạng điện thoại ghép thiết bị chứng chỉ tường lửa',
          render: (settings) => (
            <>
              <ReadOnlyArea>
                <VpnSection settings={settings} />
              </ReadOnlyArea>
              <RemoteSection settings={settings} via="vpn" />
            </>
          ),
          status: (settings) => onOff(settings.config.vpn?.enabled === true),
        },
        {
          id: 'devTunnel',
          pcOnly: true,
          title: t('settings.devTunnelsTitle'),
          keywords:
            'dev tunnels devtunnel microsoft entra tunnel phone device pair revoke điện thoại ghép thiết bị đường hầm',
          render: (settings) => (
            <>
              <ReadOnlyArea>
                <DevTunnelSection settings={settings} />
              </ReadOnlyArea>
              <RemoteSection settings={settings} via="devTunnel" />
            </>
          ),
          status: (settings) => onOff(settings.config.devTunnel?.enabled === true),
        },
      ],
    },
    {
      id: 'guide',
      label: t('settings.guide'),
      entries: [
        {
          id: 'guide',
          title: t('settings.guide'),
          keywords: 'help how to setup hướng dẫn trợ giúp',
          render: () => <GuideSection />,
        },
      ],
    },
  ]
  if (!isRemote) {
    return groups.map((group) => ({
      ...group,
      entries: group.entries.filter((entry) => entry.id !== 'thisDevice'),
    }))
  }
  const personal = groups
    .map((group) => ({ ...group, entries: group.entries.filter((entry) => entry.pcOnly !== true) }))
    .filter((group) => group.entries.length !== 0)
  const pcOnly = groups.flatMap((group) => group.entries.filter((entry) => entry.pcOnly === true))
  return [...personal, { id: 'pcOnly', label: t('settings.onThePcOnly'), entries: pcOnly }]
}

export interface SettingsLocation {
  readonly group: SettingsGroup
  readonly entry: SettingsEntry
  readonly picked: boolean // false = the hash names nothing, so the default entry stands in
}

// "#/settings/jira" opens that entry, "#/settings/work" the group's first entry; anything else the first entry.
export function settingsLocation(groups: readonly SettingsGroup[], hash: string): SettingsLocation {
  const name = hash.replace(/^#\/?/, '').split('?')[0]?.split('/')[1]
  for (const group of groups) {
    const entry = group.entries.find((candidate) => candidate.id === name)
    if (entry !== undefined) {
      return { group, entry, picked: true }
    }
  }
  const named = groups.find((group) => group.id === name)
  const group = named ?? groups.find((candidate) => candidate.id === DEFAULT_GROUP) ?? groups[0]
  const entry = group?.entries[0]
  if (group === undefined || entry === undefined) {
    throw new Error('Settings has no entries')
  }
  return { group, entry, picked: named !== undefined }
}

// Every entry whose title or keywords have a word starting with each word of the query, accents aside; none for a
// blank query. Whole beginnings only: "port" is the VPN's port, not "export".
export function searchEntries(
  groups: readonly SettingsGroup[],
  query: string,
): readonly SettingsEntry[] {
  const wordsOf = (text: string): readonly string[] =>
    plainText(text)
      .split(/\s+/)
      .filter((word) => word !== '')
  const terms = wordsOf(query)
  if (terms.length === 0) {
    return []
  }
  return groups
    .flatMap((group) => group.entries)
    .filter((entry) => {
      const words = wordsOf(`${entry.title} ${entry.keywords}`)
      return terms.every((term) => words.some((word) => word.startsWith(term)))
    })
}
