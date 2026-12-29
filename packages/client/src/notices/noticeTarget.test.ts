import { afterEach, expect, it } from 'vitest'
import { openNoticeTarget } from './noticeTarget.js'

afterEach(() => {
  window.location.hash = ''
})

it('an auto-log notice opens the timesheet, on a phone too', () => {
  openNoticeTarget({ kind: 'timesheet' }, false)
  expect(window.location.hash).toBe('#/timesheet')
  window.location.hash = ''
  openNoticeTarget({ kind: 'timesheet' }, true)
  expect(window.location.hash).toBe('#/timesheet')
})

it('a Jira ticket-update notice asks for the comparison instead of leaving the page', () => {
  const opened: string[] = []
  const listen = (event: Event): void => {
    if (event instanceof CustomEvent && typeof event.detail === 'string') {
      opened.push(event.detail)
    }
  }
  window.addEventListener('workmate:ticket-update', listen)
  window.location.hash = '#/timesheet'
  openNoticeTarget({ kind: 'ticketUpdate', key: 'MDP-7' }, false)
  window.removeEventListener('workmate:ticket-update', listen)
  expect(opened).toEqual(['MDP-7'])
  expect(window.location.hash).toBe('#/timesheet')
})

it('an agent notice opens its requests over the page, on a phone too', () => {
  let opened = 0
  const listen = (): void => {
    opened += 1
  }
  window.addEventListener('workmate:autopilot', listen)
  window.location.hash = '#/timesheet'
  openNoticeTarget({ kind: 'autopilot' }, false)
  openNoticeTarget({ kind: 'autopilot' }, true)
  window.removeEventListener('workmate:autopilot', listen)
  expect(opened).toBe(2)
  expect(window.location.hash).toBe('#/timesheet')
})

it('a Claude notice opens its session, on a phone too', () => {
  openNoticeTarget({ kind: 'workspace', tab: 'MDP-1', session: 'MDP-1~2' }, true)
  expect(window.location.hash).toBe('#/workspace/MDP-1/MDP-1~2')
})
