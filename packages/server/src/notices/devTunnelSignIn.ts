import { noticeText, type NoticeEvent } from '@workmate/core'
import type { DeviceCode } from '../remote/devTunnelCli.js'
import type { PushMessage } from '../remote/pushService.js'
import type { NoticeInput } from './noticeService.js'

function eventOf(code: DeviceCode): NoticeEvent {
  return { type: 'devTunnelSignIn', url: code.url, code: code.code }
}

// At the PC: the bell and a Windows notification, opening the sign-in page.
export function devTunnelSignInNotice(code: DeviceCode): NoticeInput {
  return {
    topic: 'other',
    tone: 'error',
    event: eventOf(code),
    target: { kind: 'url', url: code.url },
    place: 'devTunnelSignIn',
  }
}

// To the paired phones whatever the notice routing says: a push needs no tunnel, and the phone is who needs it.
// A tap opens the sign-in page, since the app is out of reach; a later code replaces it by the tag.
export function devTunnelSignInPush(code: DeviceCode, language: 'en' | 'vi'): PushMessage {
  return {
    title: 'Workmate',
    body: noticeText(eventOf(code), language),
    url: code.url,
    tag: 'devtunnel-signin',
  }
}
