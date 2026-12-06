import { describe, expect, it } from 'vitest';
import { webLink } from '../../apps/web/src/services/links';

describe('links in received messages', () => {
  it('keeps ordinary HTTP links clickable without allowing executable or local-file URLs', () => {
    expect(webLink('https://example.org/help?q=hello#next')).toBe(
      'https://example.org/help?q=hello#next',
    );
    for (const value of [
      'javascript:alert(1)',
      'data:text/html,hello',
      'file:///etc/passwd',
      'https://user:password@example.org',
      'ordinary text',
    ]) {
      expect(webLink(value)).toBeUndefined();
    }
  });
});
