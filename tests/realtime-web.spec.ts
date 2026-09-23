import { expect, test } from '@playwright/test';

test('durable roleplay persists realtime turns, audio, and clean termination', async ({
  page,
}) => {
  test.skip(
    !process.env.PLAYWRIGHT_FAKE_AUDIO_FILE,
    'PLAYWRIGHT_FAKE_AUDIO_FILE must point to a spoken PCM WAV fixture',
  );

  const audioFixture = process.env.PLAYWRIGHT_FAKE_AUDIO_FILE!;
  await page.route('**/realtime-spike.wav', async (route) => {
    await route.fulfill({
      path: audioFixture,
      contentType: 'audio/wav',
    });
  });
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      const context = new AudioContext();
      await context.resume();
      const audio = await fetch('/realtime-spike.wav').then((response) =>
        response.arrayBuffer(),
      );
      const source = context.createBufferSource();
      source.buffer = await context.decodeAudioData(audio);
      const destination = context.createMediaStreamDestination();
      source.connect(destination);
      source.start();
      return destination.stream;
    };
  });

  await page.goto('/');
  let ended = false;
  try {
    await page.getByRole('button', { name: 'Start roleplay' }).click();

    await expect(page.getByText('connected', { exact: true })).toBeVisible();
    await expect(page.getByText(/Tutor audio connected/)).toBeVisible();
    await expect(page.getByText(/Learner speech started/)).toBeVisible();
    await expect(
      page.getByText(/Tutor response (completed|incomplete)/),
    ).toBeVisible();
    await expect(page.getByText(/learner turn persisted/)).toBeVisible();
    await expect(page.getByText(/tutor turn persisted/)).toBeVisible();
    await expect(
      page.getByText(
        /Recorded (hint_used|task_criterion_completed|user_saved_vocabulary|language_switch|task_completion_requested)/,
      ),
    ).toBeVisible();

    const leave = page.getByRole('button', { name: 'Leave task' });
    if (await leave.isEnabled()) await leave.click();
    await expect(
      page.getByText(/learner_audio recording finalized/),
    ).toBeVisible();
    await expect(
      page.getByText(/tutor_audio recording finalized/),
    ).toBeVisible();
    await expect(page.getByText(/Session ended:/)).toBeVisible();
    await expect(page.getByText('ended', { exact: true })).toBeVisible();
    ended = true;
  } finally {
    if (!ended) {
      const leave = page.getByRole('button', { name: 'Leave task' });
      if (await leave.isEnabled().catch(() => false)) {
        await leave.click().catch(() => undefined);
      }
    }
  }
});
