import { statSync } from 'node:fs'

function modifiedAt(file: string): number | null {
  // Null while a build is writing it.
  return statSync(file, { throwIfNoEntry: false })?.mtimeMs ?? null
}

// Called at start; the returned check tells whether the file was built again since, so this process runs the old one.
export function watchBuild(file: string): () => boolean {
  const atStart = modifiedAt(file)
  return () => modifiedAt(file) !== atStart
}
