import { test, expect } from '@playwright/test';
import { matchDictionary } from '../packages/backend/src/dictionary/dictionary';

test('review waits for all dictionary pages and offers retry after a later page fails', async ({
  page,
}) => {
  const text = 'Ich habe es gesehen';
  const root = {
    id: 'root',
    name: 'haben',
    description: 'to have',
    language: 'de',
    parentId: null,
    forms: [{ parts: ['habe'], maxGap: 0 }],
    revision: 1,
    parentName: null,
    childCount: 1,
  };
  const child = {
    id: 'child',
    name: 'habe … gesehen',
    description: 'Perfect tense',
    language: 'de',
    parentId: 'root',
    forms: [{ parts: ['habe', 'gesehen'], maxGap: 8 }],
    revision: 1,
    parentName: 'haben',
    childCount: 0,
  };
  let fail = true;
  let calls = 0;
  await page.route('**/v1/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    let result: unknown;
    if (path === '/v1/dictionary/matches') {
      calls++;
      const body = route.request().postDataJSON();
      if (body.continuation) {
        if (fail) {
          await route.fulfill({
            status: 503,
            contentType: 'application/json',
            body: JSON.stringify({
              error: { code: 'unavailable', message: 'Lookup interrupted' },
            }),
          });
          return;
        }
        result = {
          ...matchDictionary(text, 'de', [child]),
          entries: [root, child],
          continuation: null,
        };
      } else
        result = {
          ...matchDictionary(text, 'de', [root]),
          entries: [root],
          truncated: true,
          continuation: 'next',
        };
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
              text,
              startMs: 0,
              endMs: 2000,
              turnId: null,
            },
          ],
        },
      };
    else if (path.endsWith('/me/learner-profile'))
      result = { primaryLanguage: 'en', targetLanguage: 'de' };
    else
      result = {
        id: 'sample',
        task: { title: 'Dictionary test', targetLanguage: 'de', criteria: [] },
        turns: [],
        completedCriterionIds: [],
      };
    await route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify(result),
    });
  });
  await page.goto('/sessions/sample/review');
  const retry = page.getByRole('button', { name: 'Retry dictionary lookup' });
  await expect(retry).toBeVisible();
  await expect(page.locator('.dictionary-word')).toHaveCount(0);
  expect(calls).toBeGreaterThanOrEqual(2);
  fail = false;
  await retry.click();
  const habe = page.getByRole('button', { name: 'habe', exact: true });
  await expect(habe).toHaveClass(/known/);
  await expect(
    page.getByRole('button', { name: 'gesehen', exact: true }),
  ).toHaveClass(/known/);
  await expect(
    page.getByRole('button', { name: 'es', exact: true }),
  ).not.toHaveClass(/known/);
  await expect(retry).toHaveCount(0);
  await habe.click();
  await expect(page.getByRole('tabpanel')).toContainText('Perfect tense');
  await expect(page.getByRole('tab').first()).toHaveAttribute(
    'aria-selected',
    'true',
  );
});
