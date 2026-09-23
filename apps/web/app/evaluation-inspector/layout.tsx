import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Evaluation workbench',
  description:
    'Inspect and compare versioned post-session language evaluations.',
};

export default function EvaluationInspectorLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}
