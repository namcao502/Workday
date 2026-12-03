import QRCode from 'qrcode'
import { useEffect, useState } from 'react'

export const QR_WIDTH = 180

// A PNG data URL of the link's QR code, or null until it is drawn (and while the link is null).
export function useQrDataUrl(link: string | null): string | null {
  const [image, setImage] = useState<{ readonly link: string; readonly url: string } | null>(null)
  useEffect(() => {
    if (link === null) {
      return undefined
    }
    let live = true
    QRCode.toDataURL(link, { margin: 1, width: QR_WIDTH }).then(
      (url) => {
        if (live) {
          setImage({ link, url })
        }
      },
      () => undefined,
    )
    return () => {
      live = false
    }
  }, [link])
  return image !== null && image.link === link ? image.url : null
}
