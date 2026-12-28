// "src/app/main.ts" -> its name and its folder; the folder is '' for a file at the root.
export function splitPath(path: string): { readonly name: string; readonly folder: string } {
  const at = path.lastIndexOf('/')
  return { name: path.slice(at + 1), folder: at === -1 ? '' : path.slice(0, at) }
}
