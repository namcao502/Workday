// A single newline inside a paragraph is a line break, as in the WPF viewer (plain markdown folds it into a space).
// Not after a long line: a file wrapped by hand or by a formatter would break in the middle of its sentences.
const WRAPPED_FROM = 60

interface MdNode {
  type: string
  value?: string
  children?: MdNode[]
  position?: { start: { column: number } }
}

function splitLines(node: MdNode): MdNode[] {
  const lines = (node.value ?? '').split('\n')
  const startColumn = (node.position?.start.column ?? 1) - 1
  return lines.flatMap((line, index): MdNode[] => {
    const text: MdNode[] = line === '' ? [] : [{ type: 'text', value: line }]
    if (index === 0) {
      return text
    }
    const before = (lines[index - 1] ?? '').length + (index === 1 ? startColumn : 0)
    return [before >= WRAPPED_FROM ? { type: 'text', value: ' ' } : { type: 'break' }, ...text]
  })
}

function walk(node: MdNode): void {
  if (node.children === undefined || node.type === 'code' || node.type === 'inlineCode') {
    return
  }
  node.children = node.children.flatMap((child) =>
    child.type === 'text' && (child.value ?? '').includes('\n') ? splitLines(child) : [child],
  )
  node.children.forEach(walk)
}

export function remarkBreaks(): (tree: MdNode) => void {
  return (tree) => {
    walk(tree)
  }
}
