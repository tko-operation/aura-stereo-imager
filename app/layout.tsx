import type { Metadata, Viewport } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'AURA — 5-Band AI Stereo Imager Pro',
  description:
    'AURA is a 5-band AI stereo imager: per-band Width and Depth, Phase Limiter, Band Deletion, Delta listening, LRMSA monitoring and a track-aware AI assistant.',
};

export const viewport: Viewport = {
  themeColor: '#080b12',
  width: 'device-width',
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
