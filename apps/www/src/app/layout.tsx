import type { Metadata } from 'next'
import type { ReactNode } from 'react'
import { FONT_URL } from '../hero/hero-template'
import '@setemiojo/playground-react/styles'
import './globals.css'

export const metadata: Metadata = {
  title: 'Playground: a dev environment you can embed',
  description: 'Editor, files, terminal and live preview as React or Vue components, running in the browser.',
}

const APPLY_STORED_SCHEME = `try{document.querySelector('meta[name="color-scheme"]').content=localStorage.getItem('color-scheme')||'light dark'}catch{}`

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <meta name="color-scheme" content="light dark" suppressHydrationWarning />
        <script dangerouslySetInnerHTML={{ __html: APPLY_STORED_SCHEME }} />
        <link rel="stylesheet" href={FONT_URL} crossOrigin="anonymous" />
      </head>
      <body>{children}</body>
    </html>
  )
}
