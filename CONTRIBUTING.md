# Contributing

Small fixes are as welcome as features.

## Choose a first contribution

Start with [open, unassigned good first issues](https://github.com/Krish6115/GitKitty/issues?q=is%3Aissue+is%3Aopen+no%3Aassignee+label%3A%22good+first+issue%22). Read the comments and check for linked pull requests before starting. Leave a short comment describing what you plan to try.

| What you want to learn | A place to start | How to check your change |
| --- | --- | --- |
| Git and technical writing | [Practice mode](kitty/extension/src/sidepanel/PracticeView.tsx) | Try an exercise in the simulator. Write down what changes after each command so another learner can follow along. |
| TypeScript and Git internals | [Simulated commands](kitty/extension/src/shared/git-sim-commands.ts) | Trace what happens to staged edits, commits and HEAD. Run the simulator tests below. |
| Accessibility and Preact | [Tour quiz](kitty/extension/src/sidepanel/TourQuiz.tsx) | Try answering with the keyboard. Can you tell which file was correct without relying on color? |
| Browser APIs | [Chat code blocks](kitty/extension/src/shared/Markdown.tsx) | Try copying a command with clipboard access both allowed and denied. |
| HTML and CSS | [Public tours](kitty/server/src/routes/tour-page.ts) | Compare a long walkthrough on a small screen and in print preview. |

For a first TypeScript change, run this from the repository root after cloning. Use Node.js 22.12 or newer.

```bash
cd kitty
npm ci
npm test -- git-sim.test.ts
```

The simulator runs in memory. You can experiment with a reset or a rebase there without changing your checkout. For a browser change, follow the [local setup instructions](kitty/README.md) and use the default mock model.

## Other ways to help

- Fix a typo or an unclear explanation in the notes or scenarios
- Add a missing command or scenario
- Add Windows examples (most examples assume macOS or Linux)
- Pick up an open [issue](https://github.com/Krish6115/GitKitty/issues), especially ones labelled `good first issue`

## Workflow

```bash
git clone https://github.com/YOUR_USERNAME/GitKitty.git   # after forking on GitHub
cd GitKitty
git switch -c fix/short-description
# make your change
git add path/to/changed-file
git diff --cached
git commit -m "docs: clarify the rebase scenario"
git push -u origin fix/short-description
```

Then open a pull request against `main`. Every PR needs a review from the maintainer before it's merged.

## Working on Kitty

Setup is in [kitty/README.md](kitty/README.md). To skip local setup, open the repo in a Codespace (Code > Codespaces > Create codespace): dependencies install automatically and the server runs with the mock model, so no API key is needed.

Before opening a PR, run:

```bash
cd kitty
npm run build && npm test && npm run eval -w ingest
```

- Use [Conventional Commits](https://www.conventionalcommits.org/) (`feat:`, `fix:`, `docs:`), one change per commit.
- TypeScript is strict. Validate anything from outside (request bodies, model output, GitHub responses) with zod.
- If you change the PDFs or `*/references/`, run `npm run ingest` and commit the updated `kitty/server/data/index.json`. CI checks that it's current.
- Don't commit API keys or `.env` files.

Contributions are licensed under the [MIT License](LICENSE). Please follow the [Code of Conduct](CODE_OF_CONDUCT.md).
