# Future work

- [ ] Improve alignment for interrupted tutor speech. The simple evaluator now
  retains the recorded tutor transcript with `timingUncertain: true`, instead of
  replacing it with a placeholder. In future, identify the confirmed spoken
  portion so generated words that were never played do not affect evaluation.
  Preserve the original transcript and avoid inferring playback from text alone.
