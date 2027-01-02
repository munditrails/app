import { describe, it, expect } from 'vitest';
import { readFeedback, issueFor, readTriage, feedbackEmail, buildTriagePrompt } from '../../../server/feedback';

const png = 'data:image/png;base64,iVBORw0KGgo=';

describe('feedback', () => {
  it('checks and trims what arrives, keeping up to 3 screenshots', () => {
    expect(readFeedback({ text: '   ' })).toBeNull();
    expect(readFeedback({ kind: 'weird', text: 'hi' })).toMatchObject({ kind: 'other', text: 'hi', images: [] });
    expect(readFeedback({ kind: 'plan', text: 'x', image: 'javascript:alert(1)' })?.images).toEqual([]);
    expect(readFeedback({ kind: 'bug', text: 'x', image: png })?.images).toEqual([png]);
    expect(readFeedback({ kind: 'bug', text: 'x', images: [png, 'nope', png, png, png] })?.images).toHaveLength(3);
  });
  it('makes an issue with the AI reading, the words, where they were, their trip and the screenshots', () => {
    const f = readFeedback({ kind: 'plan', text: 'Day 3 goes up a dead end\nand back', context: { view: 'route', trip: { origin: 'Les Houches' } } })!;
    const triage = readTriage({ category: 'plan', severity: 'medium', area: 'route map', summary: 'Day 3 routes into a dead-end valley and back.', steps: 'Plan Les Houches loop', reply: 'Obrigado!' }, f);
    const issue = issueFor(f, { email: 'friend@example.com', uid: 'u1', plan: 'pro' }, ['https://github.com/x/y/blob/main/s.jpg?raw=true'], triage);
    expect(issue.title).toBe('[plan] Day 3 routes into a dead-end valley and back.');
    expect(issue.labels).toEqual(['feedback', 'new', 'plan', 'medium']);
    expect(issue.body).toContain('### First reading (AI)');
    expect(issue.body).toContain('> Day 3 goes up a dead end\n> and back');
    expect(issue.body).toContain('"view": "route"');
    expect(issue.body).toContain('### Their trip');
    expect(issue.body).toContain('![screenshot](https://github.com/x/y/blob/main/s.jpg?raw=true)');
  });
  it('falls back to the chosen kind when the AI answer is odd', () => {
    const f = readFeedback({ kind: 'idea', text: 'dark mode please' })!;
    expect(readTriage({ category: 'nonsense', severity: 'urgent' }, f)).toMatchObject({ category: 'idea', severity: 'medium' });
  });
  it('emails the admin with the screenshots attached and the text escaped', () => {
    const f = readFeedback({ kind: 'bug', text: '<b>map</b> is blank', images: [png], context: { view: 'route' } })!;
    const mail = feedbackEmail(f, { plan: 'anonymous' });
    expect(mail.subject).toBe('Feedback [bug]: <b>map</b> is blank');
    expect(mail.html).toContain('&lt;b&gt;map&lt;/b&gt;');
    expect(mail.html).toContain('a visitor');
    expect(mail.attachments).toEqual([{ filename: 'screenshot-1.png', content: 'iVBORw0KGgo=' }]);
  });
  it('asks the AI to reply in the person\'s language and mentions the screenshots', () => {
    const p = buildTriagePrompt(readFeedback({ kind: 'bug', text: 'x', images: [png] })!, 'pt-BR');
    expect(p).toContain('in pt-BR');
    expect(p).toContain('1 screenshot(s) attached');
  });
});
