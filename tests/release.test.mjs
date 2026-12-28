import { expect, it } from 'vitest';
import { releaseVersion } from '../scripts/release-version.mjs';

it('increments the highest patch, including across branches and two digit patches', () => {
  expect(releaseVersion('0.6.0', [], [])).toBe('0.6.0');
  expect(releaseVersion('0.6.0', ['v0.6.9','v0.6.10','test','v1.0.0-beta'], [])).toBe('0.6.11');
  expect(releaseVersion('0.7.0', ['v0.6.10'], [])).toBe('0.7.0');
});
it('reuses the latest tag on retry and avoids rolling back', () => {
  const tags = ['v0.6.0','v0.6.1'];
  expect(releaseVersion('0.6.0', tags, ['v0.6.1'])).toBe('0.6.1');
  expect(()=>releaseVersion('0.6.0',tags,['v0.6.0'])).toThrow(/newer/);
});
