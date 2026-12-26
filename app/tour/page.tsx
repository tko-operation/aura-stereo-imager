import type { Metadata } from 'next';
import TourApp from '@/components/tour/TourApp';

export const metadata: Metadata = {
  title: 'AURA — Guided Tour | 5-Band AI Stereo Imager Pro',
  description:
    'Follow AURA in 90 seconds: five bands, Width × Depth, Phase Limiter, AI Assist, Delta listening, Deep Dive and the platform roadmap — an animated walkthrough of the live stereo imager.',
};

export default function TourPage() {
  return <TourApp />;
}
