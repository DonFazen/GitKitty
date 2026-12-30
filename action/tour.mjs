const server = 'https://kitty-server.vercel.app';

const nextSteps = {
  rateLimit: 'Wait a few minutes, then re-run the job.',
  githubRateLimit: 'Wait an hour, then re-run the job.',
  timeout: 'Re-run the job.',
  visibility: 'Check that the repository is public. GitKitty does not support private or internal repositories.',
  notPublished: "Set `generate-tour` to `'true'`, then run the workflow again.",
  page: 'Re-run the job in a few minutes.',
  service: 'Re-run the job later. If it keeps failing, [open an issue](https://github.com/Krish6115/GitKitty/issues).',
  input: "Set `generate-tour` to `'true'` or `'false'` in the workflow file.",
};

/** The message goes into the public run summary, so it must never contain response text or repository names. */
class TourError extends Error {
  constructor(category, message) {
    super(message);
    this.category = category;
  }
}

const rateLimited = () => new TourError('rateLimit', 'GitKitty rate limit reached.');
const timedOut = () => new TourError('timeout', 'GitKitty timed out.');

/** What went wrong and what to do next, in fixed text. Undefined for errors this file did not create. */
export function explainFailure(error) {
  const known = error?.name === 'TimeoutError' ? timedOut() : error;
  if (known instanceof TourError) return { reason: known.message, nextStep: nextSteps[known.category] };
}

function checkResponse(response, category = 'service') {
  if (response.status === 429) throw rateLimited();
  if (response.status === 504) throw timedOut();
  if (!response.ok) throw new TourError(category, `GitKitty returned HTTP ${response.status}.`);
}

function streamError(data) {
  let code;
  try {
    code = JSON.parse(data)?.code;
  } catch {
    // An unreadable error event is still an error.
  }
  if (code === 'rate_limited') return rateLimited();
  if (code === 'github_rate_limited') return new TourError('githubRateLimit', 'GitKitty reached the GitHub API rate limit.');
  if (code === 'timeout') return timedOut();
  if (code === 'github_not_found') return new TourError('visibility', 'GitKitty could not find the repository on GitHub.');
  return new TourError('service', 'GitKitty could not generate the tour.');
}

// Progress and heartbeat events can precede a terminal error, even on HTTP 200.
function readResult(body) {
  for (const block of body.split(/\r?\n\r?\n/)) {
    const event = /^event: *(\w+)/m.exec(block)?.[1];
    if (event !== 'error' && event !== 'result') continue;
    const data = block.split(/\r?\n/).filter(line => line.startsWith('data:'))
      .map(line => line.slice(5)).join('\n');
    if (event === 'error') throw streamError(data);
    try {
      return JSON.parse(data);
    } catch {
      throw new TourError('service', 'Invalid tour result from GitKitty.');
    }
  }
  throw new TourError('service', 'GitKitty closed the stream before returning a tour.');
}

export async function run(repository, generate = 'true', request = fetch) {
  if (repository?.private !== false || repository.visibility !== 'public') {
    throw new TourError('visibility', 'GitKitty requires a public repository in the workflow event.');
  }
  const { name: repo, owner: { login: owner } } = repository;
  if (![owner, repo].every(s => typeof s === 'string' && /^(?!\.{1,2}$)[\w.-]{1,100}$/.test(s))) {
    throw new Error('Invalid GitHub repository name.');
  }
  if (!['true', 'false'].includes(generate)) throw new TourError('input', 'generate-tour must be true or false.');
  const url = `${server}/tour/${owner}/${repo}`;
  const options = { signal: AbortSignal.timeout(300_000), redirect: 'error' };
  let revision;
  if (generate === 'true') {
    const response = await request(`${server}/tour`, {
      ...options, method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ owner, repo }),
    });
    checkResponse(response);
    const { meta, tour } = readResult(await response.text()) ?? {};
    if (!Array.isArray(tour?.steps) || !tour.steps.length || !meta || meta.modelFailed ||
        (meta.described !== undefined && meta.described !== tour.steps.length)) {
      throw new TourError('service', 'GitKitty returned an incomplete tour.');
    }
    // A cached tour can refer to an earlier commit whose files still match.
    revision = meta.basedOn ?? meta.sha;
    if (!/^[a-f0-9]{40}$/.test(revision)) throw new TourError('service', 'Missing tour commit.');
  }

  const page = await request(url, options);
  if (page.status === 404) {
    throw new TourError(revision ? 'page' : 'notPublished', 'No published tour found.');
  }
  checkResponse(page, 'page');
  const html = await page.text();
  const prefix = `https://github.com/${owner}/${repo}/blob/`.toLowerCase();
  const commits = new Set();
  for (const [, href] of html.matchAll(/<a\s+[^>]*?\bhref="([^"]+)"/gi)) {
    if (!href.toLowerCase().startsWith(prefix)) continue;
    const match = /^([a-f0-9]{40})\/.+/.exec(href.slice(prefix.length));
    if (match) commits.add(match[1]);
  }
  const [sha] = commits;
  if (commits.size !== 1 || (revision && sha !== revision)) {
    throw new TourError('page', 'The public page does not contain the expected tour.');
  }
  return { url, sha, badge: `[![Tour this repo with GitKitty](https://img.shields.io/badge/tour%20this%20repo-GitKitty-1f883d)](${url})` };
}
