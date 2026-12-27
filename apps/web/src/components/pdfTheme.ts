// PharmIQ fonts and colours for @react-pdf documents.
// react-pdf cannot read CSS variables, so these mirror brand-identity/design-tokens.css.
// Fonts are bundled from @fontsource (react-pdf reads WOFF2).

import { Font } from '@react-pdf/renderer';
import regular from '@fontsource/atkinson-hyperlegible-next/files/atkinson-hyperlegible-next-latin-400-normal.woff2?url';
import bold from '@fontsource/atkinson-hyperlegible-next/files/atkinson-hyperlegible-next-latin-700-normal.woff2?url';

export const PDF_FONT = 'Atkinson Hyperlegible Next';

Font.register({
  family: PDF_FONT,
  fonts: [
    { src: regular, fontWeight: 400 },
    { src: bold, fontWeight: 700 },
  ],
});

export const PDF_COLOURS = {
  teal: '#0F766E',
  ink: '#0F172A',
  inkMuted: '#57534E',
  inkMeta: '#716B66',
  surface1: '#FFFFFF',
  surface3: '#F5F5F4',
  surface4: '#E7E5E4',
  border: '#8A837E',
} as const;
