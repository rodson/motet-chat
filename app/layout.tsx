import type { Metadata } from 'next'
import './globals.css'

export const metadata: Metadata = {
  title: 'Motet Chat',
  description: 'A minimal streaming chat agent built with motet-ui and six AI SDK providers',
}

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  )
}
