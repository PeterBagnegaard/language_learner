import { test, expect } from '@playwright/test';
import {
  matchDictionary,
  type DictionaryEntry,
} from '../packages/backend/src/dictionary/dictionary';

test('child-first tabs show separate notes, connected words, and expandable main entries', async ({
  page,
}) => {
  const entry = (
    number: number,
    name: string,
    description: string,
    parts: string[],
    parentId: string | null = null,
  ): DictionaryEntry => ({
    id: `00000000-0000-4000-8000-${String(number).padStart(12, '0')}`,
    revision: 1,
    language: 'de',
    name,
    description,
    parentId,
    forms: [{ parts, maxGap: 8 }],
  });
  const haben = entry(1, 'haben', 'to have', ['haben']);
  const sehen = entry(2, 'sehen', 'to see', ['sehen']);
  const entries = [
    haben,
    sehen,
    entry(3, 'habe', 'First-person present', ['habe'], haben.id),
    entry(4, 'habe … gesehen', 'Perfect tense', ['habe', 'gesehen'], sehen.id),
    entry(5, 'auxiliary usage', 'General auxiliary note', ['habe']),
  ];
  await page.route('**/v1/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    let result: unknown;
    if (path.endsWith('/me/learner-profile'))
      result = { primaryLanguage: 'en', targetLanguage: 'de' };
    else if (path === '/v1/dictionary') result = { items: entries };
    else if (path === '/v1/dictionary/matches') {
      const body = route.request().postDataJSON();
      result = matchDictionary(body.text, body.language, entries);
    } else if (path.endsWith('/media')) result = { items: [] };
    else if (path.endsWith('/evaluation'))
      result = {
        evaluation: {
          status: 'completed',
          observations: [],
          transcript: [
            {
              id: 'segment',
              speaker: 'learner',
              text: 'Ich habe es gesehen',
              startMs: 0,
              endMs: 2000,
              turnId: null,
            },
          ],
        },
      };
    else
      result = {
        id: 'sample',
        task: { title: 'Hierarchy test', targetLanguage: 'de', criteria: [] },
        turns: [],
        completedCriterionIds: [],
      };
    await route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify(result),
    });
  });
  await page.goto('/sessions/sample/review');
  await page.getByRole('button', { name: 'habe', exact: true }).click();
  const tabs = page.getByRole('tab');
  await expect(tabs).toHaveText([
    'habe · haben',
    'habe … gesehen',
    'habe · auxiliary usage',
  ]);
  await expect(tabs.nth(0)).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('tabpanel')).toContainText(
    'First-person present',
  );
  await expect(page.getByRole('tabpanel')).not.toContainText('Perfect tense');
  await page.getByText('Main entry: haben', { exact: true }).click();
  await expect(page.getByText('to have', { exact: true })).toBeVisible();
  await tabs.nth(1).click();
  await expect(page.getByRole('tabpanel')).toContainText('Perfect tense');
  await expect(
    page.getByText('Main entry: sehen', { exact: true }),
  ).toBeVisible();
  await expect(page.locator('.dictionary-word.linked')).toHaveText([
    'habe',
    'gesehen',
  ]);
  await tabs.nth(1).press('ArrowLeft');
  await expect(tabs.nth(0)).toBeFocused();
  await expect(page.getByRole('tabpanel')).toContainText(
    'First-person present',
  );
  await page.getByRole('button', { name: 'Edit habe', exact: true }).click();
  await expect(
    page.getByRole('combobox', { name: 'Main entry', exact: true }),
  ).toHaveValue(haben.id);
  await expect(
    page
      .getByRole('combobox', { name: 'Main entry', exact: true })
      .locator('option'),
  ).toHaveText(['Independent main entry', 'haben', 'sehen', 'auxiliary usage']);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect
    .poll(() =>
      page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    )
    .toBe(true);
});
