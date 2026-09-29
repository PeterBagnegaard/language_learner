import { test, expect } from '@playwright/test';
import {
  matchDictionary,
  dictionaryInputSchema,
  type DictionaryEntry,
} from '../packages/backend/src/dictionary/dictionary';

test('dictionary forms, previews, editing, reload and discontinuous transcript lookup', async ({
  page,
}) => {
  page.setDefaultTimeout(15000);
  let entries: DictionaryEntry[] = [];
  await page.route('**/v1/**', async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const body = request.postDataJSON();
    let result: unknown;
    if (path.endsWith('/me/learner-profile'))
      result = {
        id: 'learner',
        primaryLanguage: 'en',
        targetLanguage: 'de',
        approximateLevel: 'beginner',
        tutorSpeechSpeed: 'slow',
        correctionPreference: 'balanced',
      };
    else if (path === '/v1/dictionary/preview')
      result = matchDictionary(body.text, body.language, [
        {
          id: 'preview',
          revision: 1,
          name: '',
          description: '',
          ...body,
        },
      ]);
    else if (path === '/v1/dictionary/matches')
      result = matchDictionary(body.text, body.language, entries);
    else if (path === '/v1/dictionary' && request.method() === 'POST') {
      const entry = {
        ...dictionaryInputSchema.parse(body),
        id: '00000000-0000-4000-8000-000000000001',
        revision: 1,
      };
      entries.push(entry);
      result = entry;
    } else if (
      path.startsWith('/v1/dictionary/') &&
      request.method() === 'PUT'
    ) {
      const id = path.split('/').at(-1)!;
      const { revision, ...input } = body;
      const entry = {
        ...dictionaryInputSchema.parse(input),
        id,
        revision: revision + 1,
      };
      entries = entries.map((old) => (old.id === id ? entry : old));
      result = entry;
    } else if (
      path.startsWith('/v1/dictionary/') &&
      request.method() === 'DELETE'
    ) {
      entries = entries.filter((entry) => entry.id !== path.split('/').at(-1));
      result = { deleted: true };
    } else if (path === '/v1/dictionary') result = { items: entries };
    else if (path.endsWith('/media')) result = { items: [] };
    else if (path.endsWith('/evaluation'))
      result = {
        sessionId: 'sample',
        sessionStatus: 'review_ready',
        evaluation: {
          id: 'evaluation',
          status: 'completed',
          version: 1,
          observations: [],
          proposals: [],
          transcript: [
            {
              id: 'segment',
              speaker: 'learner',
              text: 'Guten Tag. Ich habe es gesehen. Bis bald.',
              turnId: null,
              startMs: 0,
              endMs: 2000,
              source: 'audio_transcription',
            },
          ],
        },
      };
    else if (path === '/v1/sessions/sample')
      result = {
        id: 'sample',
        status: 'review_ready',
        task: {
          title: 'A German conversation',
          targetLanguage: 'de',
          criteria: [],
        },
        completedCriterionIds: [],
        turns: [],
      };
    else result = { items: [] };
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(result),
    });
  });
  await page.goto('/dictionary');
  await expect(page.getByPlaceholder('Search')).toBeVisible();
  await expect(page.getByLabel('Filter language')).toHaveCount(0);
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(page.locator('.dictionary-editor-cancel')).toHaveText('Cancel');
  await expect(
    page.getByRole('button', { name: 'Add', exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole('button', { name: 'About Language' }),
  ).toHaveCount(0);
  await page.locator('.dictionary-editor-cancel').click();
  await expect(page.locator('.dictionary-editor')).toHaveCount(0);
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(page.getByLabel('Examples (one per line)')).toHaveCount(0);
  const help = page.getByRole('button', {
    name: 'About Description and notes',
    exact: true,
  });
  await help.hover();
  await expect(page.getByRole('tooltip')).toContainText('translation');
  await page.getByRole('heading', { name: 'New dictionary entry' }).hover();
  await expect(page.getByRole('tooltip')).toHaveCount(0);
  await help.click();
  await expect(page.getByRole('tooltip')).toBeVisible();
  await help.press('Escape');
  await expect(page.getByRole('tooltip')).toHaveCount(0);
  await page
    .getByRole('textbox', { name: 'Entry name', exact: true })
    .fill('sehen');
  await page
    .getByRole('textbox', { name: 'Description and notes', exact: true })
    .fill('to see');
  await page.getByRole('button', { name: 'Add form', exact: true }).click();
  await page.getByLabel('Form 1', { exact: true }).fill('habe … gesehen');
  await page
    .getByRole('textbox', { name: 'Test sentence', exact: true })
    .fill('Ich habe es gesehen');
  await page.getByRole('button', { name: 'Preview matches' }).click();
  await expect(page.getByText('1 matches', { exact: true })).toBeVisible();
  await expect(page.locator('mark')).toHaveText(['habe', 'gesehen']);
  await page.getByRole('button', { name: 'Save entry', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: 'sehen', exact: true }),
  ).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await page
    .getByRole('textbox', { name: 'Description and notes', exact: true })
    .fill('to see — shared notes');
  await page.getByRole('button', { name: 'Save entry', exact: true }).click();
  await expect(
    page.getByText('to see — shared notes', { exact: true }),
  ).toBeVisible();
  await page.goto('/sessions/sample/review');
  await expect(
    page.getByRole('button', { name: 'habe', exact: true }),
  ).toHaveClass(/known/);
  await expect(
    page.getByRole('button', { name: 'habe', exact: true }),
  ).toHaveAttribute('title', 'sehen — to see — shared notes');
  await expect(
    page.getByRole('button', { name: 'es', exact: true }),
  ).not.toHaveClass(/known/);
  await page.getByRole('button', { name: 'habe', exact: true }).click();
  await expect(page.locator('.dictionary-word.linked')).toHaveText([
    'habe',
    'gesehen',
  ]);
  await expect(
    page.getByRole('button', { name: 'es', exact: true }),
  ).not.toHaveClass(/linked/);
  await expect(
    page.getByText('to see — shared notes', { exact: true }),
  ).toBeVisible();
  await page.getByLabel('Select multiple words').check();
  await page.getByRole('button', { name: 'gesehen', exact: true }).click();
  await expect(
    page.getByText('Selected: habe … gesehen', { exact: true }),
  ).toBeVisible();
  await page
    .getByRole('button', { name: 'Add to dictionary', exact: true })
    .click();
  await expect(page.getByLabel('Form 1', { exact: true })).toHaveValue(
    'habe … gesehen',
  );
  await expect(
    page.getByRole('textbox', { name: 'Description and notes', exact: true }),
  ).toHaveValue('Example: Ich habe es gesehen.');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: 'About Forms', exact: true }).click();
  await expect(page.getByRole('tooltip')).toContainText('Alternative forms');
  await page
    .getByRole('button', { name: 'About Forms', exact: true })
    .press('Escape');
  await expect(
    page.getByRole('button', { name: 'Save entry', exact: true }),
  ).toBeVisible();
  await page.screenshot({
    path: '/tmp/language-learner-dictionary-mobile.png',
    fullPage: true,
  });

  await expect
    .poll(() =>
      page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    )
    .toBe(true);
  await page.screenshot({
    path: '/tmp/language-learner-dictionary-mobile.png',
    fullPage: true,
  });
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await page.getByLabel('Select multiple words').uncheck();
  await page.getByRole('button', { name: 'gesehen', exact: true }).click();
  await page
    .getByLabel('Attach to existing entry')
    .selectOption('00000000-0000-4000-8000-000000000001');
  await page
    .getByRole('button', { name: 'Add form to entry', exact: true })
    .click();
  await expect(
    page.getByRole('textbox', { name: 'Description and notes', exact: true }),
  ).toHaveValue('to see — shared notes');
  await expect(page.getByLabel('Form 2', { exact: true })).toHaveValue(
    'gesehen',
  );
  await page.getByRole('button', { name: 'Save entry', exact: true }).click();
  await expect(page.getByLabel('Form 2', { exact: true })).toHaveCount(0);
  await page.reload();
  await page.getByRole('button', { name: 'gesehen', exact: true }).click();
  await expect(
    page.getByRole('tab', { name: 'gesehen', exact: true }),
  ).toBeVisible();
  await page.goto('/dictionary');
  await expect(
    page.getByRole('button', { name: 'Delete', exact: true }),
  ).toHaveCount(0);
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await expect(
    page.locator('.dictionary-compose .dictionary-editor'),
  ).toHaveCount(0);
  await expect(
    page.locator('.dictionary-entry-card .dictionary-editor'),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(page.getByText(/Are you sure you want to delete/)).toBeVisible();
  await page.getByRole('button', { name: 'Keep entry', exact: true }).click();
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await page.getByRole('button', { name: 'Yes, delete', exact: true }).click();
  await expect(page.getByText(/Your dictionary is empty/)).toBeVisible();
});
