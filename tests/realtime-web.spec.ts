import { expect, test } from '@playwright/test';

test('direct WebRTC proves duplex audio, interruption, tool relay, and clean termination', async ({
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
  await page.getByRole('button', { name: 'Start spike' }).click();

  await expect(page.getByText('connected', { exact: true })).toBeVisible();
  await expect(page.getByText(/Remote audio track received/)).toBeVisible();
  await expect(page.getByText(/Remote audio playback started/)).toBeVisible();
  await expect(page.getByText(/Learner speech started/)).toBeVisible();
  await expect(page.getByText(/Tutor response completed/)).toBeVisible();
  await expect(
    page.getByText(/Interruption detected while tutor was responding/),
  ).toBeVisible();
  await expect(
    page.getByText(/Function call validated by application backend/),
  ).toBeVisible();

  await page.getByRole('button', { name: 'End cleanly' }).click();
  await expect(
    page.getByText(/Application session ended cleanly/),
  ).toBeVisible();
  await expect(page.getByText('ended', { exact: true })).toBeVisible();
});
