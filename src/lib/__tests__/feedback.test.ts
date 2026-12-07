import { describe, it, expect } from 'vitest';
import { readFeedback, issueFor } from '../../../server/feedback';

describe('tester feedback', () => {
  it('checks and trims what arrives', () => {
    expect(readFeedback({ text: '   ' })).toBeNull();
    expect(readFeedback({ kind: 'weird', text: 'hi' })).toMatchObject({ kind: 'other', text: 'hi' });
    expect(readFeedback({ kind: 'plan', text: 'x', image: 'javascript:alert(1)' })?.image).toBeUndefined();
    expect(readFeedback({ kind: 'bug', text: 'x', image: 'data:image/png;base64,iVBORw0KGgo=' })?.image).toBe('data:image/png;base64,iVBORw0KGgo=');
  });
  it('makes an issue with the words, where they were, their trip and the screenshot', () => {
    const f = readFeedback({ kind: 'plan', text: 'Day 3 goes up a dead end\nand back', context: { view: 'route', trip: { origin: 'Les Houches' } } })!;
    const issue = issueFor(f, { email: 'friend@example.com', uid: 'u1', plan: 'pro' }, 'https://github.com/x/y/blob/main/s.jpg?raw=true');
    expect(issue.title).toBe('[plan] Day 3 goes up a dead end');
    expect(issue.labels).toEqual(['feedback', 'new', 'plan']);
    expect(issue.body).toContain('> Day 3 goes up a dead end\n> and back');
    expect(issue.body).toContain('"view": "route"');
    expect(issue.body).toContain('### Their trip');
    expect(issue.body).toContain('![screenshot](https://github.com/x/y/blob/main/s.jpg?raw=true)');
    expect(issue.body).toContain('friend@example.com (pro)');
  });
});
