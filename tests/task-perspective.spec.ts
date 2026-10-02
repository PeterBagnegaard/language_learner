import { test, expect } from '@playwright/test';

test('task authoring explains learner and AI pronouns and uses first-person examples', async ({
  page,
}) => {
  await page.route('**/v1/me/learner-profile', (route) =>
    route.fulfill({
      json: {
        id: 'learner',
        primaryLanguage: 'en',
        targetLanguage: 'es',
        approximateLevel: 'beginner',
        tutorSpeechSpeed: 'slow',
        correctionPreference: 'balanced',
      },
    }),
  );
  await page.goto('/tasks/create');
  const scenario = page.getByPlaceholder(
    'I arrive at a hotel and speak with the receptionist at the front desk.',
  );
  await expect(scenario).toBeVisible();
  await expect(scenario).toHaveAttribute(
    'aria-describedby',
    'task-perspective-help',
  );
  await expect(page.locator('#task-perspective-help')).toContainText(
    '“I” means you, the learner; “you” or “tutor” means the AI',
  );
  await expect(page.getByPlaceholder('I am a hotel guest')).toBeVisible();
  await expect(
    page.getByPlaceholder('You are the hotel receptionist'),
  ).toBeVisible();
  await expect(
    page.getByPlaceholder(
      'I want to check in, confirm my reservation, and ask about breakfast.',
    ),
  ).toBeVisible();
  await scenario.fill(
    'I need to know the time. You are a stranger who knows the time.',
  );
  await expect(page.locator('#task-perspective-help')).toBeVisible();
});
