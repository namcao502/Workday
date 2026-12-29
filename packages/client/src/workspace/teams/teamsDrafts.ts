import type { TeamsMention } from '@workmate/core'
import { createDraftStore } from '../../draftStore.js'
import { isRecord } from '../../json.js'
import type { PickedImage } from './teamsComposerDom.js'
import type { AttachedFile } from './teamsComposerFiles.js'

export interface KeptTeamsDraft {
  readonly html: string // the editor's, its picked images without their data (see editorHtml)
  readonly mentions: readonly TeamsMention[]
  readonly subject: string
  readonly images: readonly PickedImage[]
  readonly files: readonly AttachedFile[]
}

function readMention(value: unknown): TeamsMention | null {
  if (!isRecord(value)) {
    return null
  }
  const { text, mri, displayName } = value
  return typeof text === 'string' && typeof mri === 'string' && typeof displayName === 'string'
    ? { text, mri, displayName }
    : null
}

function readDraft(value: unknown): KeptTeamsDraft | null {
  if (!isRecord(value)) {
    return null
  }
  const { html, subject } = value
  if (
    typeof html !== 'string' ||
    typeof subject !== 'string' ||
    !Array.isArray(value['mentions'])
  ) {
    return null
  }
  // The chips in the text point at the mentions by position, so one bad entry spoils the draft.
  const mentions = value['mentions'].map(readMention)
  return mentions.some((mention) => mention === null)
    ? null
    : {
        html,
        subject,
        mentions: mentions.filter((mention) => mention !== null),
        images: [],
        files: [],
      }
}

// The message of mine being edited, by ticket, so its box is open again with the draft.
export const teamsEditing = createDraftStore<string>({
  prefix: 'workmate.teamsEditing.',
  toStored: (messageId) => messageId,
  fromStored: (value) => (typeof value === 'string' ? value : null),
})

export const teamsDrafts = createDraftStore<KeptTeamsDraft>({
  prefix: 'workmate.teamsDraft.',
  toStored: ({ html, mentions, subject }) => ({ html, mentions, subject }),
  fromStored: readDraft,
})
