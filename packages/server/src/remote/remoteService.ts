import { join } from 'node:path'
import {
  type ActivityEntry,
  type DevTunnelConfig,
  type DevTunnelStatusView,
  type PairingView,
  type PushSubscriptionJson,
  type RemoteDevice,
  type RemoteStatusView,
  type RemoteVia,
  type VpnConfig,
  type VpnStatusView,
} from '@workmate/core'
import type { EventHub } from '../events.js'
import { ActivityLog } from './activityLog.js'
import { DeviceStore, type StoredDevice } from './deviceStore.js'
import { Pairing, type PairingIdentity, type SubmitResult } from './pairing.js'
import { readCaFingerprint } from './lanCertificates.js'
import type { LanListener } from './lanServer.js'
import { localIpv4Addresses } from './lanNetwork.js'
import { PushService, type SendPush } from './pushService.js'
import {
  cliFound,
  createDevTunnelCli,
  createTunnel,
  defaultDevTunnelPath,
  signedInAccount,
  startLogin,
  type DeviceCode,
  type DevTunnelCli,
} from './devTunnelCli.js'
import { TunnelSupervisor, type SpawnTunnel, type TunnelCommand } from './tunnelSupervisor.js'

const DEVICES_FILE = 'devices.json'
const ACTIVITY_FILE = 'remote-activity.json'
const ACTIVITY_SHOWN = 50
// A device code lasts about 15 minutes: four cover an hour, then the codes stop until the next sign-in.
const MAX_AUTO_LOGINS = 4
const SETUP_CHECK_MS = 10_000

export interface RemoteServiceDeps {
  readonly dataDir: string
  readonly events: EventHub
  readonly now: () => Date
  // Tests pass their own; by default web-push and the real devtunnel process.
  readonly sendPush?: SendPush
  readonly localOrigin?: string | undefined // the app's origin on this PC, for local push links
  readonly spawnTunnel?: SpawnTunnel
  // Tests pass a fake; by default the real devtunnel at the resolved path.
  readonly devTunnelCli?: (path: string) => DevTunnelCli
  // A code from a login the server started itself, for a tunnel that went down with the CLI's sign-in.
  readonly onDevTunnelSignIn?: (code: DeviceCode) => void
  readonly logError?: (message: string, error: unknown) => void
}

export interface DeviceChanges {
  readonly name?: string
  readonly pushEnabled?: boolean
}

export type PairingStatus =
  | { readonly status: 'waiting' | 'rejected' }
  | { readonly status: 'approved'; readonly token: string }

const IDLE_DEVICE_MS = 30 * 24 * 60 * 60 * 1000

function isIdle(device: StoredDevice, now: Date): boolean {
  const last = Date.parse(device.lastSeenAt ?? device.createdAt)
  return now.getTime() - last > IDLE_DEVICE_MS
}

export function toRemoteDevice(device: StoredDevice): RemoteDevice {
  const { id, name, via, pushEnabled, hasPushSubscription, createdAt, lastSeenAt } = device
  return { id, name, via, pushEnabled, hasPushSubscription, createdAt, lastSeenAt }
}

const VPN_OFF: VpnStatusView = {
  server: 'off',
  serverDetail: null,
  addresses: [],
  httpsUrl: null,
  setupUrl: null,
  caFingerprint: null,
}

interface DevTunnelTarget {
  readonly path: string
  readonly tunnelId: string
}

export type DevTunnelCreateResult =
  | { readonly ok: true; readonly tunnelId: string; readonly publicHost: string }
  | {
      readonly ok: false
      readonly code: 'devTunnelCliMissing' | 'devTunnelNotSignedIn' | 'devTunnelCreateFailed'
    }

function devTunnelCommand(path: string, tunnelId: string): TunnelCommand {
  return {
    path,
    args: ['host', tunnelId],
    env: { ...process.env },
    readyText: 'Ready to accept connections',
    secret: null,
    name: 'devtunnel',
  }
}

// Owns the paired devices, the pairing window, the activity log, push, the dev tunnel and the VPN listener.
export class RemoteService {
  private vpn: VpnConfig | null = null
  private devTunnel: DevTunnelConfig | null = null
  private devTunnelTarget: DevTunnelTarget | null = null
  // What the CLI last said; the CLI never runs on a status read.
  private devTunnelCliFound = false
  private devTunnelAccount: string | null = null
  private devTunnelLogin: DeviceCode | null = null
  private devTunnelLoginRun: Promise<boolean> | null = null
  private devTunnelCheckedPath: string | null = null
  private autoLogins = 0 // logins the server started since the CLI was last signed in
  private lan: LanListener | null = null
  private setupTimer: NodeJS.Timeout | null = null
  private readonly store: DeviceStore
  private readonly pairing: Pairing
  private readonly activity: ActivityLog
  private readonly devTunnelHost: TunnelSupervisor
  readonly push: PushService

  constructor(private readonly deps: RemoteServiceDeps) {
    this.store = new DeviceStore(join(deps.dataDir, DEVICES_FILE))
    this.pairing = new Pairing(this.store)
    this.activity = new ActivityLog(join(deps.dataDir, ACTIVITY_FILE))
    this.devTunnelHost = new TunnelSupervisor({
      ...(deps.spawnTunnel === undefined ? {} : { spawn: deps.spawnTunnel }),
      onChange: () => {
        this.changed()
        // A lapsed CLI sign-in is one way hosting fails; re-checking lets the settings offer Sign in.
        if (this.devTunnelHost.status().state === 'failed') {
          this.refreshDevTunnel().catch((error: unknown) => {
            this.logError('Checking the devtunnel CLI failed', error)
          })
        }
      },
    })
    this.push = new PushService({
      dataDir: deps.dataDir,
      store: this.store,
      origin: () => this.pushOrigin(),
      localOrigin: deps.localOrigin,
      ...(deps.sendPush === undefined ? {} : { send: deps.sendPush }),
      ...(deps.logError === undefined ? {} : { logError: deps.logError }),
    })
  }

  get vpnConfig(): VpnConfig | null {
    return this.vpn
  }

  get devTunnelConfig(): DevTunnelConfig | null {
    return this.devTunnel
  }

  // apply() runs on every settings save, so only the step from on to off closes the device sockets.
  configureDevTunnel(devTunnel: DevTunnelConfig | null): void {
    const wasOn = this.devTunnel?.enabled === true
    this.devTunnel = devTunnel
    if (wasOn && devTunnel?.enabled !== true) {
      this.deps.events.closeAllDevices('loopback')
    }
    this.applyDevTunnel(devTunnel)
    // Checked with no tunnel too: the first setup step needs to know whether the CLI is there.
    if (this.devTunnelCliPath() !== this.devTunnelCheckedPath) {
      this.refreshDevTunnel().catch((error: unknown) => {
        this.logError('Checking the devtunnel CLI failed', error)
      })
    }
  }

  // Re-checks the CLI and the signed-in account.
  async refreshDevTunnel(): Promise<void> {
    const cli = this.devTunnelCli()
    this.devTunnelCheckedPath = cli.path
    const found = await cliFound(cli)
    const account = found ? await signedInAccount(cli).catch(() => null) : null
    if (found !== this.devTunnelCliFound || account !== this.devTunnelAccount) {
      this.devTunnelCliFound = found
      this.devTunnelAccount = account
      this.changed()
    }
    this.signInIfLapsed()
  }

  // A lapsed sign-in takes the tunnel down, and with it the phone's way to the Sign in button. The server
  // starts the device-code login itself and hands the code on: a push reaches the phone without the tunnel.
  private signInIfLapsed(): void {
    if (this.devTunnelAccount !== null) {
      this.autoLogins = 0
      return
    }
    const waiting = this.devTunnelLoginRun !== null
    if (this.devTunnelTarget === null || !this.devTunnelCliFound || waiting) {
      return
    }
    if (this.autoLogins >= MAX_AUTO_LOGINS) {
      return
    }
    this.autoLogins += 1
    this.startDevTunnelLogin(true).catch((error: unknown) => {
      this.logError('Starting the devtunnel login failed', error)
    })
  }

  // Starts the device-code login; a second call while one waits joins it. auto: the server started it, so the
  // code is handed on rather than only shown in the settings.
  async startDevTunnelLogin(auto = false): Promise<'started' | 'devTunnelCliMissing'> {
    if (this.devTunnelLoginRun !== null) {
      return 'started'
    }
    if (!this.devTunnelCliFound) {
      await this.refreshDevTunnel()
    }
    if (!this.devTunnelCliFound) {
      return 'devTunnelCliMissing'
    }
    const run = startLogin(this.devTunnelCli(), (code) => {
      this.devTunnelLogin = code
      this.changed()
      if (auto) {
        this.deps.onDevTunnelSignIn?.(code)
      }
    }).then(async (signedIn) => {
      this.devTunnelLoginRun = null
      this.devTunnelLogin = null
      this.changed()
      if (signedIn) {
        await this.refreshDevTunnel()
      }
      return signedIn
    })
    this.devTunnelLoginRun = run
    run.catch((error: unknown) => {
      this.logError('The devtunnel login failed', error)
    })
    return 'started'
  }

  // Creates the tunnel; the caller saves the result, nothing is written here.
  async createDevTunnel(port: number): Promise<DevTunnelCreateResult> {
    if (!this.devTunnelCliFound || this.devTunnelAccount === null) {
      await this.refreshDevTunnel()
    }
    if (!this.devTunnelCliFound) {
      return { ok: false, code: 'devTunnelCliMissing' }
    }
    if (this.devTunnelAccount === null) {
      return { ok: false, code: 'devTunnelNotSignedIn' }
    }
    try {
      return { ok: true, ...(await createTunnel(this.devTunnelCli(), port)) }
    } catch (error) {
      this.logError('Creating the dev tunnel failed', error)
      return { ok: false, code: 'devTunnelCreateFailed' }
    }
  }

  // Turning VPN off closes only the sockets that came through it.
  configureVpn(vpn: VpnConfig | null): void {
    this.vpn = vpn
    if (vpn === null || !vpn.enabled) {
      this.deps.events.closeAllDevices('vpn')
    }
    this.applyLan(vpn)
  }

  // Starts the listener from the config loaded before the server was up.
  attachLan(lan: LanListener): void {
    this.lan = lan
    this.applyLan(this.vpn)
  }

  // Waits for the tunnel process to exit; called when the server shuts down.
  async shutdown(): Promise<void> {
    this.devTunnelTarget = null
    this.stopSetupWatch()
    await this.devTunnelHost.stop()
  }

  findDevice(token: string): StoredDevice | null {
    const device = this.store.findByToken(token)
    if (device === null || !isIdle(device, this.deps.now())) {
      return device
    }
    // Unused for a month: a lost phone should not stay a way into the PC.
    this.store
      .remove(device.id)
      .then(() => {
        this.deps.events.closeDevice(device.id)
        this.changed()
      })
      .catch((error: unknown) => {
        this.logError('Removing an idle device failed', error)
      })
    return null
  }

  // A device paired before the way in was kept takes it from this request: its cookie only works on one origin.
  markSeen(device: StoredDevice, via: RemoteVia | null): void {
    const now = this.deps.now()
    const saved =
      device.via === null && via !== null
        ? this.store
            .update(device.id, (current) => ({ ...current, via }))
            .then(() => {
              this.changed()
            })
        : Promise.resolve()
    saved
      .then(() => this.store.touch(device.id, now))
      .catch((error: unknown) => {
        this.logError('Saving lastSeenAt failed', error)
      })
  }

  status(): RemoteStatusView {
    return {
      devices: this.store.list().map(toRemoteDevice),
      pairing: this.pairing.view(this.deps.now()),
      activity: this.activity.latest(ACTIVITY_SHOWN),
      vapidPublicKey: this.push.peekPublicKey(),
      vpn: this.vpnStatus(),
      devTunnel: this.devTunnelStatus(),
    }
  }

  private devTunnelStatus(): DevTunnelStatusView {
    const host = this.devTunnelHost.status()
    return {
      cliFound: this.devTunnelCliFound,
      account: this.devTunnelAccount,
      login: this.devTunnelLogin,
      tunnel: host.state,
      tunnelDetail: host.detail,
    }
  }

  openPairing(): PairingView {
    const now = this.deps.now()
    this.pairing.open(now)
    this.startSetupWatch()
    this.changed()
    return this.pairing.view(now)
  }

  submitPairing(code: string, name: string, identity: PairingIdentity): SubmitResult {
    const result = this.pairing.submit(code, name, this.deps.now(), identity)
    if (result.ok) {
      this.changed()
    }
    return result
  }

  // The token leaves the server once, on the first poll after approval.
  pairingStatus(requestId: string): PairingStatus {
    if (this.pairing.isWaiting(requestId)) {
      return { status: 'waiting' }
    }
    const approved = this.pairing.takeApproved(requestId)
    return approved === null
      ? { status: 'rejected' }
      : { status: 'approved', token: approved.token }
  }

  // False when no request is waiting.
  async approvePairing(): Promise<boolean> {
    const added = await this.pairing.approve(this.deps.now())
    if (added === null) {
      return false
    }
    this.checkSetup()
    this.changed()
    return true
  }

  rejectPairing(): boolean {
    if (this.pairing.pending === null) {
      return false
    }
    this.pairing.reject()
    this.checkSetup()
    this.changed()
    return true
  }

  // False when the device is unknown.
  async updateDevice(id: string, changes: DeviceChanges): Promise<boolean> {
    if (!this.store.list().some((device) => device.id === id)) {
      return false
    }
    if (changes.name !== undefined) {
      await this.store.rename(id, changes.name)
    }
    const { pushEnabled } = changes
    if (pushEnabled !== undefined) {
      await this.store.update(id, (device) => ({ ...device, pushEnabled }))
    }
    this.changed()
    return true
  }

  // This device's push subscription; null turns push off. False when the device is gone.
  async setPushSubscription(
    id: string,
    subscription: PushSubscriptionJson | null,
  ): Promise<boolean> {
    const updated = await this.store.update(id, (device) => ({
      ...device,
      pushSubscription: subscription,
      pushEnabled: subscription !== null,
    }))
    if (updated === null) {
      return false
    }
    this.changed()
    return true
  }

  async revokeDevice(id: string): Promise<boolean> {
    const removed = await this.store.remove(id)
    if (removed) {
      this.deps.events.closeDevice(id)
      this.changed()
    }
    return removed
  }

  record(entry: Omit<ActivityEntry, 'at'>): void {
    this.activity.add({ at: this.deps.now().toISOString(), ...entry }).then(
      () => {
        this.changed()
      },
      (error: unknown) => {
        this.logError('Saving the remote activity failed', error)
      },
    )
  }

  // Runs while the config is enabled with a tunnel id; a failed host is retried on every configure.
  private applyDevTunnel(devTunnel: DevTunnelConfig | null): void {
    const previous = this.devTunnelTarget
    if (devTunnel === null || !devTunnel.enabled || devTunnel.tunnelId === '') {
      if (previous !== null) {
        this.devTunnelTarget = null
        this.devTunnelHost.stop().catch((error: unknown) => {
          this.logError('Stopping the dev tunnel failed', error)
        })
      }
      return
    }
    const path = this.devTunnelCliPath()
    const changed =
      previous === null || previous.path !== path || previous.tunnelId !== devTunnel.tunnelId
    if (changed || this.devTunnelHost.status().state === 'failed') {
      this.devTunnelTarget = { path, tunnelId: devTunnel.tunnelId }
      this.devTunnelHost.start(devTunnelCommand(path, devTunnel.tunnelId))
    }
  }

  private devTunnelCliPath(): string {
    return this.devTunnel?.cliPath ?? defaultDevTunnelPath(process.env)
  }

  private devTunnelCli(): DevTunnelCli {
    return (this.deps.devTunnelCli ?? createDevTunnelCli)(this.devTunnelCliPath())
  }

  private applyLan(vpn: VpnConfig | null): void {
    this.lan?.apply(vpn).catch((error: unknown) => {
      this.logError('Applying the VPN settings failed', error)
    })
  }

  private vpnStatus(): VpnStatusView {
    return this.lan === null
      ? {
          ...VPN_OFF,
          addresses: localIpv4Addresses(),
          caFingerprint: readCaFingerprint(this.deps.dataDir),
        }
      : this.lan.status()
  }

  // Dev Tunnels first, then the VPN address; null when neither is on.
  private pushOrigin(): string | null {
    if (this.devTunnel !== null && this.devTunnel.enabled) {
      return `https://${this.devTunnel.publicHost}`
    }
    if (this.vpn !== null && this.vpn.enabled) {
      return `https://${this.vpn.address}:${String(this.vpn.httpsPort)}`
    }
    return null
  }

  // The setup page is open while a pairing window or a waiting request needs it.
  private startSetupWatch(): void {
    if (this.lan === null) {
      return
    }
    this.setSetupOpen(true)
    if (this.setupTimer === null) {
      this.setupTimer = setInterval(() => {
        this.checkSetup()
      }, SETUP_CHECK_MS)
      this.setupTimer.unref()
    }
  }

  private checkSetup(): void {
    if (this.setupTimer === null) {
      return
    }
    if (!this.pairing.isOpen(this.deps.now()) && this.pairing.pending === null) {
      this.stopSetupWatch()
      this.setSetupOpen(false)
    }
  }

  private stopSetupWatch(): void {
    if (this.setupTimer !== null) {
      clearInterval(this.setupTimer)
      this.setupTimer = null
    }
  }

  private setSetupOpen(open: boolean): void {
    this.lan?.setSetupOpen(open).catch((error: unknown) => {
      this.logError('Changing the VPN setup page failed', error)
    })
  }

  private changed(): void {
    this.deps.events.broadcast({ type: 'remote.changed' })
  }

  private logError(message: string, error: unknown): void {
    const logError = this.deps.logError ?? console.error
    logError(message, error)
  }
}
