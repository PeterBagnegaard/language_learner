import type { Metadata } from 'next';
import { LearnerLanguageProvider } from './i18n/learner-language-provider';
import { SiteNavigation } from './site-navigation';
import './styles.css';

export const metadata: Metadata = {
  title: 'Language Learner',
  description: 'Practice real conversations and review what you learned.',
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body>
        <LearnerLanguageProvider>
          <SiteNavigation />
          {children}
        </LearnerLanguageProvider>
      </body>
    </html>
  );
}
