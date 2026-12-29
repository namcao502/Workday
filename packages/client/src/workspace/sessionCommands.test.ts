import type { AgentCommand, AgentModel } from '@workmate/core'
import { expect, it } from 'vitest'
import { commandGroups, currentModel } from './sessionCommands.js'

function command(name: string, description = '', builtin = false): AgentCommand {
  return { name, description, hint: '', builtin }
}

function model(value: string, resolved: string): AgentModel {
  return { value, label: value, description: '', resolved, efforts: [] }
}

it('groups the commands, the user own first, without those that have a control or are gone', () => {
  const groups = commandGroups(
    [
      command('recap', 'One line', true),
      command('postman:flows'),
      command('ship'),
      command('model', '', true),
      command('__remote-workflow', '', true),
      command('agents', '(removed) Ask Claude', true),
      command('extra-usage', 'Renamed to /usage-credits', true),
    ],
    '',
  )
  expect(groups.map(({ id, commands }) => [id, commands.map((item) => item.name)])).toEqual([
    ['yours', ['ship']],
    ['plugins', ['postman:flows']],
    ['claude', ['recap']],
  ])
})

it('finds a command by words of its name or description', () => {
  const commands = [command('ship', 'Run the whole ticket flow'), command('worktree', 'Isolated')]
  expect(commandGroups(commands, 'TICKET run')[0]?.commands).toEqual([commands[0]])
  expect(commandGroups(commands, 'nothing')).toEqual([])
})

it('knows the row of the model a session reports', () => {
  const models = [
    model('default', 'claude-opus-5-6'),
    model('opus', 'claude-opus-5-6[1m]'),
    model('sonnet', 'claude-sonnet-5-6'),
  ]
  expect(currentModel(models, 'claude-opus-5-6')?.value).toBe('opus')
  expect(currentModel(models, 'default')?.value).toBe('default')
  expect(currentModel(models, 'claude-sonnet-5-5')?.value).toBe('sonnet')
  expect(currentModel(models, 'claude-other-1')).toBeNull()
  expect(currentModel(models, null)).toBeNull()
})
