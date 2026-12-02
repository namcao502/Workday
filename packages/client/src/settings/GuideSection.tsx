import { Button } from '@heroui/react'
import { useMemo } from 'react'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import guideEn from '../guide/guide.en.md?raw'
import guideVi from '../guide/guide.vi.md?raw'
import { INTRO_ID, splitGuide } from '../guide/guideSections.js'
import { getLanguage, t } from '../i18n.js'
import { openShortcuts } from '../shell/shortcuts.js'
import { COPY_BLOCKS } from '../ui/markdownBlocks.js'
import { Section } from '../ui/Section.js'

function GuideMarkdown({ text }: { readonly text: string }): React.JSX.Element {
  return (
    <div className="markdown-view">
      <Markdown remarkPlugins={[remarkGfm]} components={COPY_BLOCKS}>
        {text}
      </Markdown>
    </div>
  )
}

export function GuideSection(): React.JSX.Element {
  const language = getLanguage()
  const sections = useMemo(() => splitGuide(language === 'vi' ? guideVi : guideEn), [language])
  const intro = sections.find((section) => section.id === INTRO_ID)
  const chapters = sections.filter((section) => section.id !== INTRO_ID)

  const scrollTo = (id: string): void => {
    document.getElementById(`guide-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  return (
    <Section title={t('settings.guide')}>
      {intro === undefined ? null : <GuideMarkdown text={intro.body} />}
      <Button size="sm" variant="secondary" className="self-start" onPress={openShortcuts}>
        {t('shortcuts.keyboardShortcuts')}
      </Button>
      {/* Contents: a bar pinned to the top of the guide while the chapters scroll under it. */}
      <nav
        aria-label={t('settings.contents')}
        className="sticky top-0 z-10 flex flex-col gap-1 bg-surface pb-2 pt-1"
      >
        <p className="text-sm font-semibold">{t('settings.contents')}</p>
        <div className="flex gap-1 overflow-x-auto whitespace-nowrap pb-1">
          {chapters.map((section) => (
            <Button
              key={section.id}
              size="sm"
              variant="secondary"
              className="shrink-0"
              onPress={() => {
                scrollTo(section.id)
              }}
            >
              {section.title}
            </Button>
          ))}
        </div>
      </nav>
      {chapters.map((section) => (
        <section
          key={section.id}
          id={`guide-${section.id}`}
          className="flex scroll-mt-20 flex-col gap-2 rounded-2xl bg-surface-secondary p-4"
        >
          <h3 className="heading-card">{section.title}</h3>
          <GuideMarkdown text={section.body} />
        </section>
      ))}
    </Section>
  )
}
