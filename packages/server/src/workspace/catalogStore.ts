import { join } from 'node:path'
import {
  isAgentEffort,
  type AgentCatalog,
  type AgentCommand,
  type AgentModel,
} from '@workmate/core'
import { isRecord, readJson, writeJsonAtomic } from '../jsonFile.js'

// The models and commands Claude last offered: only a running session can tell them, and the session settings
// show them before one runs.
const CATALOG_FILE = 'claude-catalog.json'

function parseModel(raw: unknown): readonly AgentModel[] {
  if (!isRecord(raw)) {
    return []
  }
  const { value, label, description, resolved, efforts } = raw
  return typeof value === 'string' && typeof label === 'string'
    ? [
        {
          value,
          label,
          description: typeof description === 'string' ? description : '',
          resolved: typeof resolved === 'string' ? resolved : null,
          efforts: Array.isArray(efforts) ? efforts.filter(isAgentEffort) : [],
        },
      ]
    : []
}

function parseCommand(raw: unknown): readonly AgentCommand[] {
  if (!isRecord(raw)) {
    return []
  }
  const { name, description, hint, builtin } = raw
  return typeof name === 'string'
    ? [
        {
          name,
          description: typeof description === 'string' ? description : '',
          hint: typeof hint === 'string' ? hint : '',
          builtin: builtin === true,
        },
      ]
    : []
}

function parseCatalog(raw: unknown): AgentCatalog | null {
  if (!isRecord(raw) || !Array.isArray(raw['models']) || !Array.isArray(raw['commands'])) {
    return null
  }
  return {
    models: raw['models'].flatMap(parseModel),
    commands: raw['commands'].flatMap(parseCommand),
  }
}

export function loadCatalog(dataDir: string): AgentCatalog | null {
  return readJson<AgentCatalog | null>(join(dataDir, CATALOG_FILE), parseCatalog, null)
}

export async function saveCatalog(dataDir: string, catalog: AgentCatalog): Promise<void> {
  await writeJsonAtomic(join(dataDir, CATALOG_FILE), catalog)
}
