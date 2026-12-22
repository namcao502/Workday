import { afterEach, describe, expect, it } from 'vitest'
import { menuItemsFor, menuTargetOf } from './contextMenu.js'

function mount(html: string): HTMLElement {
  document.body.innerHTML = html
  return document.body
}

function selectText(node: Node): void {
  const range = document.createRange()
  range.selectNodeContents(node)
  const selection = window.getSelection()
  selection?.removeAllRanges()
  selection?.addRange(range)
}

afterEach(() => {
  window.getSelection()?.removeAllRanges()
  document.body.innerHTML = ''
})

describe('menuItemsFor', () => {
  it('offers only refresh on plain text with nothing selected', () => {
    const body = mount('<p id="p">Hello</p>')
    const target = menuTargetOf(body.querySelector('#p'))
    expect(menuItemsFor(target)).toEqual([['refresh']])
  })

  it('offers copy when page text is selected', () => {
    const body = mount('<p id="p">Hello</p>')
    const paragraph = body.querySelector('#p')
    selectText(paragraph as Node)
    const target = menuTargetOf(paragraph)
    expect(target.selectedText).toBe('Hello')
    expect(menuItemsFor(target)).toEqual([['copy'], ['refresh']])
  })

  it('offers the link items on a link, from a child of the anchor too', () => {
    const body = mount('<a id="a" href="https://example.com/x"><span id="s">go</span></a>')
    const target = menuTargetOf(body.querySelector('#s'))
    expect(target.link?.href).toBe('https://example.com/x')
    expect(menuItemsFor(target)).toEqual([['openLink', 'copyLink'], ['refresh']])
  })

  it('offers Explorer and VS Code on a row of a Files or Changes tree, a folder too', () => {
    const body = mount(
      '<section data-file-tab="MDP-1" data-file-group="wt0">' +
        '<button data-file-path="src"><span id="d">src</span></button>' +
        '<button data-file-path="src/a.ts"><span id="f">a.ts</span></button>' +
        '<h2 id="h">group</h2></section>',
    )

    const file = menuTargetOf(body.querySelector('#f'))
    expect(file.file).toEqual({ tabId: 'MDP-1', group: 'wt0', path: 'src/a.ts' })
    expect(menuItemsFor(file)).toEqual([['revealFile', 'openFileInVsCode'], ['refresh']])
    expect(menuTargetOf(body.querySelector('#d')).file?.path).toBe('src')
    expect(menuTargetOf(body.querySelector('#h')).file).toBeNull()
  })

  it('offers copy image on an image', () => {
    const body = mount('<img id="i" src="https://example.com/a.png" alt="" />')
    const target = menuTargetOf(body.querySelector('#i'))
    expect(menuItemsFor(target)).toEqual([['copyImage'], ['refresh']])
  })

  it('offers cut, copy, paste and select all in a field with a selection', () => {
    const body = mount('<input id="f" type="text" value="abcdef" />')
    const field = body.querySelector('#f') as HTMLInputElement
    field.setSelectionRange(1, 4)
    const target = menuTargetOf(field)
    expect(target.selectedText).toBe('bcd')
    expect(target.editable?.start).toBe(1)
    expect(menuItemsFor(target)).toEqual([['cut', 'copy', 'paste', 'selectAll'], ['refresh']])
  })

  it('offers paste and select all in an empty selection, and no paste in a read-only field', () => {
    const body = mount('<textarea id="t">abc</textarea><textarea id="r" readonly>abc</textarea>')
    const field = body.querySelector('#t') as HTMLTextAreaElement
    field.setSelectionRange(1, 1)
    expect(menuItemsFor(menuTargetOf(field))).toEqual([['paste', 'selectAll'], ['refresh']])
    const readOnly = body.querySelector('#r') as HTMLTextAreaElement
    readOnly.setSelectionRange(0, 2)
    expect(menuItemsFor(menuTargetOf(readOnly))).toEqual([['copy', 'selectAll'], ['refresh']])
  })

  it('treats a checkbox as the page, not a field', () => {
    const body = mount('<input id="c" type="checkbox" />')
    expect(menuTargetOf(body.querySelector('#c')).editable).toBeNull()
  })
})
