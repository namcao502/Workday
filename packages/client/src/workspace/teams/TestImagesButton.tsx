import { Magnifier, Picture } from '@gravity-ui/icons'
import { Button, Checkbox, CheckboxGroup, Label, Popover } from '@heroui/react'
import type { FilesGroupView } from '@workmate/core'
import { useState } from 'react'
import { rawFileUrl } from '../../api/workspaceApi.js'
import { useFiles } from '../../api/useWorkspace.js'
import { t } from '../../i18n.js'
import { ImageViewer, isInImageViewer } from '../../ui/ImageViewer.js'

export interface TestImage {
  readonly name: string // the path under the test folder, shown and used as the file name
  readonly url: string
}

const DOCS_GROUP = 'docs'
const TEST_FOLDER = 'test/'
// The formats a Teams post takes (teamsComposerImages).
const IMAGE_PATH = /\.(png|jpe?g|gif)$/i

// The images under the ticket's docs/<ticket>/test folder, where the skills save the screenshots of a test run.
export function testImagesOf(
  tabId: string,
  groups: readonly FilesGroupView[],
): readonly TestImage[] {
  const docs = groups.find((group) => group.id === DOCS_GROUP)
  return (docs?.paths ?? [])
    .filter((path) => path.startsWith(TEST_FOLDER) && IMAGE_PATH.test(path))
    .map((path) => ({
      name: path.slice(TEST_FOLDER.length),
      url: rawFileUrl(tabId, DOCS_GROUP, path),
    }))
}

export function useTestImages(tabId: string): readonly TestImage[] {
  const files = useFiles(tabId)
  return testImagesOf(tabId, files.data ?? [])
}

interface TestImagesButtonProps {
  readonly images: readonly TestImage[]
  readonly disabled: boolean
  readonly onInsert: (files: readonly File[]) => Promise<void>
  readonly onOpen: () => void // the composer keeps its caret before the picker takes the focus
}

async function fileOf(image: TestImage): Promise<File> {
  const response = await fetch(image.url)
  if (!response.ok) {
    throw new Error(`HTTP ${String(response.status)}`)
  }
  const blob = await response.blob()
  return new File([blob], image.name.split('/').pop() ?? image.name, { type: blob.type })
}

// The screenshots saved while testing the ticket (docs/<ticket>/test), offered for the post.
export function TestImagesButton({
  images,
  disabled,
  onInsert,
  onOpen,
}: TestImagesButtonProps): React.JSX.Element {
  const [open, setOpen] = useState(false)
  const [picked, setPicked] = useState<readonly string[]>([])
  const [failed, setFailed] = useState(false)
  const [viewing, setViewing] = useState<number | null>(null)

  async function insert(): Promise<void> {
    setFailed(false)
    try {
      const files = await Promise.all(
        images.filter((image) => picked.includes(image.name)).map(fileOf),
      )
      setOpen(false)
      setPicked([])
      await onInsert(files)
    } catch {
      setFailed(true)
    }
  }

  return (
    <>
      <Popover
        isOpen={open}
        onOpenChange={(next) => {
          if (next) {
            onOpen()
          }
          setOpen(next)
        }}
      >
        <Button variant="secondary" size="sm" isDisabled={disabled}>
          <Picture aria-hidden="true" />
          {t('teams.testImages')}
        </Button>
        <Popover.Content
          placement="top start"
          // Viewing a picture large keeps the picker open; Escape then closes only the viewer.
          shouldCloseOnInteractOutside={(element) => !isInImageViewer(element)}
          isKeyboardDismissDisabled={viewing !== null}
        >
          <Popover.Dialog className="flex max-h-[60vh] w-96 max-w-[92vw] flex-col gap-2">
            <CheckboxGroup
              // The default box all but vanishes on the popover in the light theme.
              variant="secondary"
              className="min-h-0 overflow-auto"
              aria-label={t('teams.testImages')}
              value={[...picked]}
              onChange={setPicked}
            >
              <div className="grid grid-cols-2 gap-2">
                {images.map((image, index) => (
                  // The magnifier sits beside the checkbox, not in it: a look must not tick the picture.
                  <div key={image.name} className="relative">
                    <Checkbox value={image.name} className="items-start">
                      <Checkbox.Content className="flex-col items-start gap-1">
                        <img
                          src={image.url}
                          alt=""
                          className="max-h-28 w-full rounded-lg bg-surface-secondary object-contain"
                        />
                        <span className="flex items-center gap-1.5">
                          <Checkbox.Control className="border-[1.5px] border-muted/60">
                            <Checkbox.Indicator />
                          </Checkbox.Control>
                          <Label className="break-all text-xs">{image.name}</Label>
                        </span>
                      </Checkbox.Content>
                    </Checkbox>
                    <Button
                      isIconOnly
                      size="sm"
                      variant="secondary"
                      className="absolute right-1 top-1"
                      aria-label={t('teams.previewImage', { name: image.name })}
                      onPress={() => {
                        setViewing(index)
                      }}
                    >
                      <Magnifier aria-hidden="true" />
                    </Button>
                  </div>
                ))}
              </div>
            </CheckboxGroup>
            {failed ? (
              <p className="text-sm text-danger" role="alert">
                {t('teams.couldNotReadTheImage')}
              </p>
            ) : null}
            <Button
              variant="primary"
              size="sm"
              className="self-end"
              isDisabled={picked.length === 0}
              onPress={() => {
                void insert()
              }}
            >
              {t('teams.insertTestImages')}
            </Button>
          </Popover.Dialog>
        </Popover.Content>
      </Popover>
      {viewing === null ? null : (
        <ImageViewer
          images={images.map((image) => ({ src: image.url, fullSrc: null }))}
          startIndex={viewing}
          onClose={() => {
            setViewing(null)
          }}
        />
      )}
    </>
  )
}
