import { render, screen } from '@testing-library/react'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { expect, it } from 'vitest'
import { COPY_BLOCKS } from './markdownBlocks.js'

it('a markdown table takes keyboard focus, since it scrolls sideways on a narrow screen', () => {
  render(
    <Markdown remarkPlugins={[remarkGfm]} components={COPY_BLOCKS}>
      {'| File | Change |\n|---|---|\n| `LabelServiceTests.cs` | 3 new tests |'}
    </Markdown>,
  )
  expect(screen.getByRole('table')).toHaveAttribute('tabindex', '0')
})
