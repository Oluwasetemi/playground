import type { Metadata } from 'next'
import type { ReactNode } from 'react'
import process from 'node:process'
import { FONT_URL } from '../hero/hero-template'
import '@setemiojo/playground-react/styles'
import './globals.css'

const siteUrl = process.env.VERCEL_PROJECT_PRODUCTION_URL
  ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
  : process.env.NEXT_PUBLIC_SITE_URL || 'https://playground-demo-five.vercel.app'

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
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
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link rel="stylesheet" href={FONT_URL} crossOrigin="anonymous" />
      </head>
      <body>{children}</body>
    </html>
  )
}
