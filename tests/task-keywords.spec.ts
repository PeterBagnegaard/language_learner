import { expect, test } from '@playwright/test';
import { matchDictionary } from '../packages/backend/src/dictionary/dictionary';
const id = '11111111-1111-4111-8111-111111111111';
const task = {
  id,
  version: 1,
  type: 'roleplay',
  title: 'Buy ice cream',
  scenario: 'I am buying ice cream from a vendor.',
  primaryLanguage: 'en',
  targetLanguage: 'de',
  approximateLevel: 'beginner',
  learnerRole: 'Customer',
  tutorRole: 'Vendor',
  objective: 'Order ice cream',
  criteria: [
    {
      id,
      key: 'flavour',
      description: 'Choose a flavour',
      required: true,
      position: 1,
    },
  ],
  targetConcepts: [],
  published: true,
  keywords: [],
};
const pair = { target: 'Eis / Eiscreme', meaning: 'ice cream' };
test('optional draft keywords and session dictionary meanings', async ({
  page,
}) => {
  let items: { target: string; meaning: string }[] = [];
  let saved: Record<string, unknown> | undefined;
  let created: Record<string, unknown> | undefined;
  const session = {
    id,
    task,
    learnerId: id,
    ownerUserId: id,
    status: 'created',
    version: 1,
    turns: [],
    events: [],
    completedCriterionIds: [],
    startedAt: null,
    endedAt: null,
    taskOutcome: null,
  };
  await page.route('http://localhost:3001/**', async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname;
    const method = route.request().method();
    const json = (value: unknown, status = 200) =>
      route.fulfill({ status, json: value });
    if (path === '/v1/me/learner-profile')
      return json({
        id,
        ownerUserId: id,
        primaryLanguage: 'en',
        targetLanguage: 'de',
        approximateLevel: 'beginner',
        tutorSpeechSpeed: 'slow',
        correctionPreference: 'balanced',
      });
    if (path === '/v1/tasks') {
      if (method === 'POST') {
        created = route.request().postDataJSON();
        return json({ ...task, ...created }, 201);
      }
      return json({ items: [task] });
    }
    if (path === '/v1/task-keywords/generate') {
      const body = route.request().postDataJSON();
      return json(
        {
          items: body.meaning
            ? [{ target: 'der Becher', meaning: body.meaning }]
            : [pair],
        },
        201,
      );
    }
    if (path === '/v1/sessions' && method === 'POST') return json(session, 201);
    if (path.endsWith('/keywords')) {
      if (method === 'POST') {
        const body = route.request().postDataJSON();
        items = body.meaning
          ? [...items, { target: 'der Becher', meaning: body.meaning }]
          : [pair];
      }
      return json({ items }, method === 'POST' ? 201 : 200);
    }
    if (path.endsWith('/realtime/connection'))
      return json({ error: { message: 'No live audio in this UI test' } }, 503);
    if (path.endsWith('/end'))
      return json({ ...session, status: 'failed' }, 201);
    if (path.endsWith('/evaluation'))
      return json({ sessionId: id, sessionStatus: 'failed', evaluation: null });
    if (path === '/v1/dictionary/matches') {
      const body = route.request().postDataJSON();
      return json({
        ...matchDictionary(body.text, body.language, []),
        entries: [],
        truncated: false,
        continuation: null,
      });
    }
    if (path === '/v1/dictionary' && method === 'POST') {
      saved = route.request().postDataJSON();
      return json({ id, revision: 1, ...saved }, 201);
    }
    return json(
      { error: { message: `Unexpected test request: ${path}` } },
      404,
    );
  });
  await page.goto('/tasks/create');
  await page.getByLabel('Task name', { exact: true }).fill(task.title);
  await page.getByLabel('Situation', { exact: true }).fill(task.scenario);
  await page
    .getByLabel('My role (learner)', { exact: true })
    .fill(task.learnerRole);
  await page
    .getByLabel('AI tutor’s role', { exact: true })
    .fill(task.tutorRole);
  await page.getByLabel('My objective', { exact: true }).fill(task.objective);
  await page.getByLabel('Goal 1', { exact: true }).fill('Choose a flavour');
  await page.getByRole('button', { name: 'Generate helpful phrases' }).click();
  await expect(page.getByText(pair.target, { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Add a keyword' }).click();
  await page
    .getByRole('textbox', { name: 'Meaning in English' })
    .fill('ice cream cup');
  await page.getByRole('button', { name: 'Translate to German' }).click();
  await expect(page.getByText('der Becher', { exact: true })).toBeVisible();
  await page.screenshot({
    path: '/tmp/task-keywords-create.png',
    fullPage: true,
  });
  await page.getByRole('button', { name: /Create and practise/ }).click();
  await expect(page).toHaveURL(/practice\?taskId=/);
  expect(created?.keywords).toEqual([
    pair,
    { target: 'der Becher', meaning: 'ice cream cup' },
  ]);
  await page.getByRole('button', { name: 'Start roleplay' }).click();
  const toggle = page.getByRole('button', { name: /Helpful phrases/ });
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await toggle.click();
  await page.getByRole('button', { name: 'Generate helpful phrases' }).click();
  await expect(
    page.getByRole('button', { name: 'Eis', exact: true }),
  ).toBeVisible();
  await toggle.click();
  await expect(
    page.getByRole('button', { name: 'Eis', exact: true }),
  ).toBeHidden();
  await toggle.click();
  await page.getByRole('button', { name: 'Eis', exact: true }).click();
  await expect(
    page.getByRole('textbox', { name: 'Description and notes' }),
  ).toHaveValue('ice cream');
  await page.getByRole('button', { name: 'Save entry' }).click();
  await expect.poll(() => saved?.description).toBe('ice cream');
  expect(saved?.name).toBe('Eis');
  await page.getByRole('button', { name: 'Add a keyword' }).click();
  await page
    .getByRole('textbox', { name: 'Meaning in English' })
    .fill('ice cream cup');
  await page.getByRole('button', { name: 'Translate to German' }).click();
  await expect(page.getByText('ice cream cup', { exact: true })).toBeVisible();
  const goals = await page.locator('.practice-goals').boundingBox();
  const keywords = await page.locator('.keyword-box').boundingBox();
  expect(keywords!.y).toBeGreaterThan(goals!.y + goals!.height);
  await page.screenshot({
    path: '/tmp/task-keywords-session.png',
    fullPage: true,
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(toggle).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.screenshot({ path: '/tmp/task-keywords-mobile.png', fullPage: true });
});
