import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { TutorMarkdown } from './tutor-markdown';

describe('TutorMarkdown', () => {
  it('renders tutor emphasis and lists as formatted content', () => {
    const html = renderToStaticMarkup(
      <TutorMarkdown
        content={'Use **Ich möchte bar bezahlen.**\n\n- concise\n- natural'}
      />,
    );

    expect(html).toContain('<strong>Ich möchte bar bezahlen.</strong>');
    expect(html).toContain('<ul>');
    expect(html).not.toContain('**');
  });

  it('does not render model-provided HTML', () => {
    const html = renderToStaticMarkup(
      <TutorMarkdown content={'Safe\n\n<script>alert("no")</script>'} />,
    );

    expect(html).not.toContain('<script>');
    expect(html).toContain('Safe');
  });
});
