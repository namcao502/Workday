import { expect, it } from 'vitest'
import { insertImageAbovePrs, type PickedImage } from './teamsComposerDom.js'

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
