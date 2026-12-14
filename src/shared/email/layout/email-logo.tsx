import { Img } from '@react-email/components'
import { emailDesign } from '../theme/email-design-tokens'
import type { EmailBrand } from '../types'
import {
  EMAIL_THEMED_LOGO_CLASS_DARK,
  EMAIL_THEMED_LOGO_CLASS_LIGHT,
} from './email-themed-logo-styles'

type Props = {
  brand: EmailBrand
  brandName: string
}

export function EmailLogo({ brand, brandName }: Props) {
  if (brand.kind === 'none') {
    return null
  }

  const alt = brand.alt ?? brandName
  const width = brand.width
  const height = brand.height
  const scale =
    width && height
      ? Math.min(
          1,
          emailDesign.layout.logoMaxWidth / width,
          emailDesign.layout.logoMaxHeight / height
        )
      : 1
  const displayWidth = width ? Math.round(width * scale) : undefined
  const displayHeight = height ? Math.round(height * scale) : undefined
  const imageStyle = {
    display: 'block',
    height: displayHeight ? `${displayHeight}px` : 'auto',
    margin: '0 auto',
    maxHeight: `${emailDesign.layout.logoMaxHeight}px`,
    maxWidth: `${emailDesign.layout.logoMaxWidth}px`,
    width: displayWidth ? `${displayWidth}px` : 'auto',
  }

  if (brand.srcDark) {
    return (
      <>
        <Img
          src={brand.src}
          alt={alt}
          width={displayWidth}
          height={displayHeight}
          className={EMAIL_THEMED_LOGO_CLASS_LIGHT}
          style={{ ...imageStyle, display: 'block' }}
        />
        <Img
          src={brand.srcDark}
          alt={alt}
          width={displayWidth}
          height={displayHeight}
          className={EMAIL_THEMED_LOGO_CLASS_DARK}
          style={{ ...imageStyle, display: 'none' }}
        />
      </>
    )
  }

  return (
    <Img src={brand.src} alt={alt} width={displayWidth} height={displayHeight} style={imageStyle} />
  )
}
