// Repo tours saved in chrome.storage.local so they can be resumed after the browser restarts.
import { compareUrl } from './github-page';
import type { TourState } from './tour';

export const SAVED_TOURS_KEY = 'kitty:saved-tours';
export const MAX_SAVED_TOURS = 10;

export interface SavedTour {
  state: TourState;
  savedAt: number;
}
export type SavedTours = Record<string, SavedTour>;

const SHA = /^[0-9a-f]{40}$/;

const keyOf = (owner: string, repo: string): string => `${owner}/${repo}`.toLowerCase();

/** Only repo tours are saved (not issue or PR walkthroughs, and not one still being written). */
export const isResumable = (s: TourState): boolean => !s.streaming && !s.result.meta.issue && !s.result.meta.pr && s.steps.length > 0;

const wouldLoseWholeTour = (all: SavedTours, s: TourState): boolean => {
  const saved = all[keyOf(s.owner, s.repo)]?.state;
  return Boolean(s.unfinished && saved && !saved.unfinished);
};

/**
 * Save (or update) a repo's tour, keeping the most recent MAX_SAVED_TOURS repos.
 * A tour the server couldn't finish never replaces a complete one.
 */
export function rememberTour(all: SavedTours, s: TourState, now: number): SavedTours {
  if (!isResumable(s) || wouldLoseWholeTour(all, s)) return all;
  const next: SavedTours = { ...all, [keyOf(s.owner, s.repo)]: { state: s, savedAt: now } };
  const keep = Object.entries(next).sort((a, b) => b[1].savedAt - a[1].savedAt).slice(0, MAX_SAVED_TOURS);
  return Object.fromEntries(keep);
}

/**
 * Forget a tour the reader finished or left. Leaving a walkthrough, or a newer tour before it was complete,
 * keeps the one saved earlier.
 */
export function forgetTour(all: SavedTours, s: TourState): SavedTours {
  if (!isResumable(s) || wouldLoseWholeTour(all, s)) return all;
  const rest = { ...all };
  delete rest[keyOf(s.owner, s.repo)];
  return rest;
}

export const savedTourFor = (all: SavedTours, owner: string, repo: string): TourState | null => all[keyOf(owner, repo)]?.state ?? null;

export interface TourChange {
  from: string;
  to: string;
  compareUrl: string;
}

/**
 * What the default branch did since a tour was saved, or null when there is nothing to report: it is still at the
 * same commit, or one of the two commits is unknown (e.g. GitHub's rate limit), which says nothing about the tour.
 */
export function changeSince(saved: TourState, currentSha: string | null): TourChange | null {
  if (currentSha === null || currentSha === saved.sha || !SHA.test(currentSha) || !SHA.test(saved.sha)) return null;
  return { from: saved.sha.slice(0, 7), to: currentSha.slice(0, 7), compareUrl: compareUrl(saved, saved.sha, currentSha) };
}

async function loadAll(): Promise<SavedTours> {
  return ((await chrome.storage.local.get(SAVED_TOURS_KEY))[SAVED_TOURS_KEY] as SavedTours | undefined) ?? {};
}

export async function saveTourForLater(s: TourState): Promise<void> {
  if (!isResumable(s)) return;
  await chrome.storage.local.set({ [SAVED_TOURS_KEY]: rememberTour(await loadAll(), s, Date.now()) });
}

export async function dropSavedTour(s: TourState): Promise<void> {
  await chrome.storage.local.set({ [SAVED_TOURS_KEY]: forgetTour(await loadAll(), s) });
}

export async function loadSavedTour(owner: string, repo: string): Promise<TourState | null> {
  return savedTourFor(await loadAll(), owner, repo);
}

/** The default branch's current commit, or null when GitHub can't be asked. */
export async function currentSha(owner: string, repo: string, branch = 'HEAD'): Promise<string | null> {
  try {
    const r = await fetch(`https://api.github.com/repos/${owner}/${repo}/commits/${encodeURIComponent(branch)}`, { headers: { Accept: 'application/vnd.github.sha' } });
    if (!r.ok) return null;
    const sha = (await r.text()).trim();
    return SHA.test(sha) ? sha : null;
  } catch {
    return null;
  }
}
