import { afterEach, describe, expect, it, vi } from 'vitest';
import { changeSince, currentSha, forgetTour, MAX_SAVED_TOURS, rememberTour, savedTourFor, type SavedTours } from './saved-tours';
import type { TourState } from './tour';

const OLD = 'a'.repeat(40);
const NEW = 'b'.repeat(40);

const state = (owner: string, repo: string, extra: Partial<TourState> = {}, meta: Record<string, unknown> = {}): TourState => ({
  owner, repo, sha: OLD, partial: false, currentIndex: 3,
  steps: [{ path: 'README.md', title: 't', what: 'w', why_it_matters: 'y' }],
  result: {
    tour: { summary: '', stack: [], steps: [], how_to_run: '', how_to_contribute: '', good_first_issue_tips: [] },
    meta: { owner, repo, sha: OLD, partial: false, cached: false, provider: '', repaired: false, droppedSteps: [], unreadableFiles: 0, ...meta },
  },
  ...extra,
});

describe('saved tours', () => {
  it('saves and restores a repo tour at its step, case-insensitively', () => {
    const all = rememberTour({}, state('Acme', 'Web'), 1);
    expect(savedTourFor(all, 'acme', 'web')?.currentIndex).toBe(3);
  });

  it('skips tours still streaming and issue or PR walkthroughs', () => {
    expect(rememberTour({}, state('a', 'b', { streaming: true }), 1)).toEqual({});
    expect(rememberTour({}, state('a', 'b', {}, { issue: { number: 1, title: '', url: '', labels: [] } }), 1)).toEqual({});
    expect(rememberTour({}, state('a', 'b', {}, { pr: { number: 2, title: '', url: '' } }), 1)).toEqual({});
  });

  it('keeps only the most recent repos', () => {
    let all: SavedTours = {};
    for (let i = 0; i < MAX_SAVED_TOURS + 3; i++) all = rememberTour(all, state('o', `r${i}`), i);
    expect(Object.keys(all)).toHaveLength(MAX_SAVED_TOURS);
    expect(savedTourFor(all, 'o', 'r0')).toBeNull();
    expect(savedTourFor(all, 'o', `r${MAX_SAVED_TOURS + 2}`)).not.toBeNull();
  });

  it('forgets a finished or exited tour', () => {
    const all = rememberTour(rememberTour({}, state('a', 'b'), 1), state('c', 'd'), 2);
    const left = forgetTour(all, state('A', 'B'));
    expect(savedTourFor(left, 'a', 'b')).toBeNull();
    expect(savedTourFor(left, 'c', 'd')).not.toBeNull();
  });
});

describe('replacing a saved tour', () => {
  const old = state('a', 'b');
  const newer = (extra: Partial<TourState> = {}): TourState => state('a', 'b', { sha: NEW, currentIndex: 0, ...extra });
  const all = rememberTour({}, old, 1);

  it('keeps the saved tour while the new one is being written, and replaces it once that is complete', () => {
    expect(savedTourFor(rememberTour(all, newer({ streaming: true }), 2), 'a', 'b')).toBe(old);
    expect(savedTourFor(rememberTour(all, newer(), 2), 'a', 'b')?.sha).toBe(NEW);
  });

  it('keeps the saved tour when the server fails partway through the new one', () => {
    expect(savedTourFor(rememberTour(all, newer({ unfinished: true }), 2), 'a', 'b')).toBe(old);
  });

  it('saves an unfinished tour when there is no complete one, and lets a complete one replace it', () => {
    const partial = rememberTour({}, newer({ unfinished: true }), 1);
    expect(savedTourFor(partial, 'a', 'b')?.unfinished).toBe(true);
    expect(savedTourFor(rememberTour(partial, newer({ unfinished: true, currentIndex: 2 }), 2), 'a', 'b')?.currentIndex).toBe(2);
    expect(savedTourFor(rememberTour(partial, newer(), 2), 'a', 'b')?.unfinished).toBeUndefined();
    expect(savedTourFor(forgetTour(partial, newer({ unfinished: true })), 'a', 'b')).toBeNull();
  });

  it('keeps the saved tour when the reader leaves the new one before it is complete', () => {
    expect(forgetTour(all, newer({ streaming: true }))).toBe(all);
    expect(forgetTour(all, newer({ unfinished: true }))).toBe(all);
    // the same goes for a new tour of the same commit
    expect(forgetTour(all, state('a', 'b', { streaming: true }))).toBe(all);
    expect(forgetTour(all, state('a', 'b', { unfinished: true }))).toBe(all);
  });

  it('keeps the saved tour when the reader leaves an issue or PR walkthrough of the repo', () => {
    expect(forgetTour(all, state('a', 'b', {}, { issue: { number: 1, title: '', url: '', labels: [] } }))).toBe(all);
    expect(forgetTour(all, state('a', 'b', {}, { pr: { number: 2, title: '', url: '' } }))).toBe(all);
  });
});

describe('changeSince', () => {
  it('reports nothing at the same commit', () => {
    expect(changeSince(state('a', 'b'), OLD)).toBeNull();
  });

  it('shows both short commits and a compare link once the branch has moved', () => {
    expect(changeSince(state('Acme', 'Web'), NEW)).toEqual({
      from: 'aaaaaaa',
      to: 'bbbbbbb',
      compareUrl: `https://github.com/Acme/Web/compare/${OLD}...${NEW}`,
    });
  });

  it('reports nothing when either commit is unknown', () => {
    expect(changeSince(state('a', 'b'), null)).toBeNull();
    expect(changeSince(state('a', 'b'), '')).toBeNull();
    expect(changeSince(state('a', 'b', { sha: 'main' }), NEW)).toBeNull();
    expect(changeSince(state('a', 'b', { sha: undefined as unknown as string }), NEW)).toBeNull();
  });
});

describe('currentSha', () => {
  afterEach(() => vi.unstubAllGlobals());
  const answer = (body: string, status = 200): void => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(body, { status })));
  };

  it('reads the commit of the default branch', async () => {
    answer(`${NEW}\n`);
    expect(await currentSha('a', 'b', 'dev/next')).toBe(NEW);
    expect(vi.mocked(fetch).mock.calls[0]?.[0]).toBe('https://api.github.com/repos/a/b/commits/dev%2Fnext');
  });

  it('is unknown when GitHub refuses, answers something else or is unreachable', async () => {
    answer('rate limit exceeded', 403);
    expect(await currentSha('a', 'b')).toBeNull();
    answer('<html>');
    expect(await currentSha('a', 'b')).toBeNull();
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch'); }));
    expect(await currentSha('a', 'b')).toBeNull();
  });
});
