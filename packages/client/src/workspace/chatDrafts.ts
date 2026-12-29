import type { AgentImage } from '@workmate/core'
import { createDraftStore } from '../draftStore.js'

export interface PastedImage extends AgentImage {
  readonly id: number
}

export interface ChatDraft {
  readonly text: string
  readonly images: readonly PastedImage[]
}

// The prompt being written in each Claude session, by session name.
export const chatDrafts = createDraftStore<ChatDraft>({
  prefix: 'workmate.chatDraft.',
  toStored: ({ text }) => (text === '' ? null : text),
  fromStored: (value) => (typeof value === 'string' ? { text: value, images: [] } : null),
})
