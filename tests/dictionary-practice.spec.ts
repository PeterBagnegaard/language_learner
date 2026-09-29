import { test, expect } from '@playwright/test';
import {
  matchDictionary,
  type DictionaryEntry,
} from '../packages/backend/src/dictionary/dictionary';

test('practice enables the shared dictionary only after ending the conversation', async ({
  page,
}) => {
  const entry: DictionaryEntry = {
    id: 'saved',
    revision: 1,
    parentId: null,
    language: 'de',
    name: 'sehen',
    description: 'to see',
    forms: [{ parts: ['habe', 'gesehen'], maxGap: 8 }],
  };
  const task = {
    id: 'task',
    title: 'Practice test',
    primaryLanguage: 'en',
    targetLanguage: 'de',
    scenario: 'Describe yesterday',
    learnerRole: 'learner',
    tutorRole: 'tutor',
    objective: 'Speak',
    criteria: [],
  };
  let session = {
    id: 'session',
    task,
    status: 'active',
    turns: [],
    completedCriterionIds: [],
  };
  let dictionaryRequests = 0;
  await page.route('**/v1/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    let result: unknown = session;
    if (path.includes('/dictionary')) dictionaryRequests++;
    if (path.endsWith('/me/learner-profile'))
      result = {
        primaryLanguage: 'en',
        targetLanguage: 'de',
        approximateLevel: 'beginner',
        tutorSpeechSpeed: 'slow',
        correctionPreference: 'balanced',
      };
    else if (path === '/v1/tasks') result = { items: [task] };
    else if (path.endsWith('/realtime/connection'))
      result = { clientSecret: 'test-only' };
    else if (path.endsWith('/end')) {
      session = { ...session, status: 'awaiting_evaluation' };
      result = session;
    } else if (path.endsWith('/evaluation'))
      result = { evaluation: { status: 'completed' } };
    else if (path === '/v1/dictionary') result = { items: [entry] };
    else if (path === '/v1/dictionary/matches') {
      const body = route.request().postDataJSON();
      result = {
        ...matchDictionary(body.text, body.language, [entry]),
        entries: [{ ...entry, parentName: null, childCount: 0 }],
        continuation: null,
      };
    }
    await route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify(result),
    });
  });
  await page.route('https://api.openai.com/v1/realtime/calls', (route) =>
    route.fulfill({ body: 'fake-sdp' }),
  );
  await page.addInitScript(() => {
    Object.defineProperty(window, 'MediaRecorder', { value: undefined });
    navigator.mediaDevices.getUserMedia = async () => new MediaStream();
    class FakePeer {
      connectionState = 'new';
      onconnectionstatechange?: () => void;
      channel = {
        onmessage: null as null | ((event: { data: string }) => void),
        close() {},
        send() {},
        readyState: 'open',
      };
      addTrack() {}
      createDataChannel() {
        return this.channel;
      }
      async createOffer() {
        return { sdp: 'fake-sdp' };
      }
      async setLocalDescription() {}
      async setRemoteDescription() {
        this.connectionState = 'connected';
        this.onconnectionstatechange?.();
        this.channel.onmessage?.({
          data: JSON.stringify({
            type: 'conversation.item.input_audio_transcription.completed',
            event_id: 'event',
            item_id: 'turn',
            transcript: 'Ich habe es gesehen',
          }),
        });
      }
      close() {}
    }
    Object.defineProperty(window, 'RTCPeerConnection', { value: FakePeer });
  });
  await page.goto('/practice');
  await page
    .getByRole('button', { name: 'Start roleplay', exact: true })
    .click();
  await expect(
    page.getByText('Ich habe es gesehen', { exact: true }),
  ).toBeVisible();
  await expect(page.locator('.dictionary-word')).toHaveCount(0);
  expect(dictionaryRequests).toBe(0);
  await page.getByRole('button', { name: 'Leave task', exact: true }).click();
  const habe = page.getByRole('button', { name: 'habe', exact: true });
  await expect(habe).toHaveClass(/known/);
  await expect(habe).toHaveAttribute('title', 'sehen — to see');
  await expect(
    page.getByRole('button', { name: 'es', exact: true }),
  ).not.toHaveClass(/known/);
  await habe.click();
  await expect(
    page.getByRole('complementary', { name: 'Dictionary lookup' }),
  ).toBeVisible();
  await expect(page.locator('.dictionary-word.linked')).toHaveText([
    'habe',
    'gesehen',
  ]);
  await page
    .getByRole('button', { name: 'Add to dictionary', exact: true })
    .click();
  await expect(
    page.getByRole('heading', { name: 'New dictionary entry', exact: true }),
  ).toBeVisible();
});
