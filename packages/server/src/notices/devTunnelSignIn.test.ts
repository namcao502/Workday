import { describe, expect, it } from 'vitest'
import { devTunnelSignInNotice, devTunnelSignInPush } from './devTunnelSignIn.js'

const CODE = { url: 'https://microsoft.com/devicelogin', code: 'ABCD1234' }

describe('devTunnelSignIn', () => {
  it('a notice at the PC that opens the sign-in page', () => {
    expect(devTunnelSignInNotice(CODE)).toEqual({
      topic: 'other',
      tone: 'error',
      event: { type: 'devTunnelSignIn', url: CODE.url, code: 'ABCD1234' },
      target: { kind: 'url', url: CODE.url },
      place: 'devTunnelSignIn',
    })
  })

  it('a push whose tap opens the sign-in page, not the app the tunnel no longer reaches; a new code replaces it', () => {
    const push = devTunnelSignInPush(CODE, 'vi')
    expect(push.url).toBe(CODE.url)
    expect(push.tag).toBe('devtunnel-signin')
    expect(push.body).toContain('ABCD1234')
    expect(push.body).toContain('điện thoại')
  })
})
