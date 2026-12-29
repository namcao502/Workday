import type { TeamsMessage } from '@workmate/core'
import { expect, it } from 'vitest'
import {
  draftFromEditor,
  insertImageAbovePrs,
  loadMessage,
  type PickedImage,
} from './teamsComposerDom.js'

const IMAGE: PickedImage = {
  id: 1,
  dataUrl: 'data:image/png;base64,AA==',
  data: 'AA==',
  contentType: 'image/png',
  fileName: 'shot.png',
  width: 1,
  height: 1,
}

function blocksAfterInsert(html: string): (string | null)[] {
  const editor = document.createElement('div')
  editor.innerHTML = html
  insertImageAbovePrs(editor, IMAGE)
  return [...editor.children].map((block) =>
    block.querySelector('img') === null ? block.textContent : 'IMAGE',
  )
}

it('a PR block named with a space, such as [FE Mobile], still takes the image above it', () => {
  expect(
    blocksAfterInsert('<p>e update</p><p>[FE Mobile]<br>main: https://x/pullrequest/1</p>'),
  ).toEqual(['e update', 'IMAGE', '[FE Mobile]main: https://x/pullrequest/1'])
})

it('a description that only mentions brackets later is not taken for the PR block', () => {
  expect(blocksAfterInsert('<p>e update [BE] logic</p>')).toEqual(['e update [BE] logic', 'IMAGE'])
})

it('an image the message already had loads through the proxy and keeps its AMS address for the save', () => {
  const ams = 'https://eu-api.asm.skype.com/v1/objects/0-weu-d3-abc/views/imgo'
  const message: TeamsMessage = {
    id: 'm1',
    senderId: 'me',
    senderName: 'Me',
    sentAt: '2026-12-09T08:00:00Z',
    content: `<p>see</p><p><img itemtype="http://schema.skype.com/AMSImage" src="${ams}" width="250" height="125" id="0-weu-d3-abc"></p>`,
    isPlainText: false,
    subject: null,
    editedAt: null,
    mentionMris: {},
    hasFiles: false,
    reactions: [],
    rootMessageId: null,
    files: [],
  }
  const editor = document.createElement('div')
  editor.innerHTML = loadMessage(message).html
  const image = editor.querySelector('img')
  expect(image?.getAttribute('src')).toBe(`/api/teams/image?url=${encodeURIComponent(ams)}`)
  expect(image?.getAttribute('data-ams-src')).toBe(ams)
  expect(draftFromEditor(editor, []).html).toContain(`data-ams-src="${ams}"`)
})
