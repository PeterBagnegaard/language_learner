import type { Metadata } from 'next';
import './styles.css';

export const metadata: Metadata = {
  title: 'Realtime transport spike',
  description: 'Minimal OpenAI Realtime WebRTC validation',
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
