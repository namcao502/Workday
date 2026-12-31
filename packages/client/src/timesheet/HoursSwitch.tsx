import { t } from '../i18n.js'
import { navigateTo, type PageId } from '../shell/pages.js'
import { Segmented } from '../ui/Segmented.js'

type HoursView = Extract<PageId, 'timesheet' | 'insights'>

// The week to log and the report over it are two views of one page, each with its own address.
export function HoursSwitch({ view }: { readonly view: HoursView }): React.JSX.Element {
  return (
    <Segmented<HoursView>
      label={t('timesheet.view')}
      value={view}
      options={[
        { value: 'timesheet', label: t('timesheet.weekView') },
        { value: 'insights', label: t('timesheet.reportView') },
      ]}
      onChange={navigateTo}
      tabs
    />
  )
}
