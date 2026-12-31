import { appendFileSync, readFileSync } from 'node:fs';
import { explainFailure, run } from './tour.mjs';

try {
  const { repository } = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8'));
  const { url, badge, sha } = await run(repository, process.env['INPUT_GENERATE-TOUR']);
  const source = `https://github.com/${repository.owner.login}/${repository.name}/tree/${sha}`;
  appendFileSync(process.env.GITHUB_OUTPUT, `tour-url=${url}\nbadge=${badge}\ntour-sha=${sha}\n`);
  appendFileSync(process.env.GITHUB_STEP_SUMMARY,
    `### [Open the GitKitty tour](${url})\n\n[Browse the files at ${sha.slice(0, 7)}](${source})\n\nCopy this badge into your README once. The link stays the same across runs.\n\n\`\`\`md\n${badge}\n\`\`\`\n`);
  console.log(`Tour available at ${url}`);
} catch (error) {
  process.exitCode = 1;
  const known = explainFailure(error);
  console.error(known ? `${known.reason} ${known.nextStep}` : error.message);
  // Other messages can quote the event file or a response, so they stay in the log.
  const { reason, nextStep } = known ?? {
    reason: 'The Action stopped before the tour was ready.',
    nextStep: 'Check the log of this step for the error.',
  };
  appendFileSync(process.env.GITHUB_STEP_SUMMARY,
    `### GitKitty could not provide a tour\n\n${reason}\n\n**Next step:** ${nextStep}\n`);
}
