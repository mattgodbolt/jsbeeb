# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Build and Test Commands

- `npm start` - Start development server (IMPORTANT: Never run this command directly; ask the user to start the server
  as needed)
- `npm run build` - Build production version
- `npm run build:web-bundle` - Build the audio worklets into `public/worklets` (`npm run build:worklets`), then
  `jsbeeb/web` into `bundle/web`, for pages that import it from a CDN; `npm pack` and `npm publish` run it. Neither
  folder is checked in, and the site bundles the worklets from their source
- `npm run lint` - Run ESLint (check only)
- `npm run lint-fix` - Run ESLint with auto-fix
- `npm run format` - Run Prettier (writes changes; `npm run format:check` checks only)
- `npm run test` - Run all tests
- `npm run test:unit` - Run unit tests
- `npm run test:integration` - Run integration tests
- `npm run test:cpu` - Run CPU compatibility tests
- `npm run test:e2e` - Build, then drive the built page in the system Chrome with Playwright and check the things
  unit tests cannot see (main.js constructing everything against the built bundle, Bootstrap layout at real widths, a
  real keystroke, WebGL and WebAudio). Part of `npm test`, and needs Chrome like the shader tests;
  `BASE_URL=http://localhost:5173/ npx playwright test --project chrome` runs it against a server that is already up
  (the analytics test needs a page built or served with `GA_MEASUREMENT_ID` set, as test:e2e's own build is, so it
  fails against a plain `npm start` or `npm run build`).
  Chrome uses the machine's GPU when it has one and the software renderer otherwise, which is what CI runs;
  `E2E_GL=software` or `E2E_GL=hardware` forces one. `E2E_PROJECT` names another project from
  `playwright.config.js` to run it in instead of `chrome` (README's Tests section says when `chromium` is needed)
- `npm run build:vdfs-rom` - Assemble the VDFS ROM from `roms-src/vdfs` with Baron (`$BARON` or on the PATH) into
  `public/roms/vdfs.rom`, which is checked in; `npm run check:vdfs-rom` says whether it is what the source gives, and
  CI runs that in `.github/workflows/vdfs-rom.yml`. See `docs/vdfs.md`
- `npm run build:fir-shader` - Rewrite the FIR coefficients checked into `pal-composite.frag.js` from the parameters
  between its markers; `npm run check:fir-shader` says whether they are what the generators give, and the unit suite
  fails if not
- `npm run build:built-in-files` - Rewrite `src/web/built-in-files.js`, which names each ROM, sound and worklet under
  `public/` for a page's bundler to find, after a change to `public/roms` or `public/sounds`;
  `npm run check:built-in-files` says whether it is current, and the unit suite fails if not
- `npm run ci-checks` - Run ESLint, Prettier and the check that every `test:*` script has a CI workflow step
- `npm run benchmark` - Time the benchmark workloads in Node (`tests/bench`, one file per model and kind of video,
  run one after another); CI does not run it
- `npm run benchmark:workloads` - Rebuild the workload snapshots in `public/benchmarks` from a boot and scripted
  input (`tools/make-benchmark-workloads.js`), each on the model and fittings its definition states.
  `src/benchmark-workloads.js` restores one by name, in Node or the page, and checks it is running what its name says
- `npm run test:benchmark-workloads` - Build the workloads in memory and fail, naming the JSON fields that differ, if
  any checked-in file is not what `benchmark:workloads` builds. A change to what a boot does needs the rebuild, and then
  `test:same-answer -- --record` if its hashes move
- `npm run benchmark:ab -- <A> <B> [workload ...]` - Whether B is faster than A in Node, with a confidence interval,
  from fresh processes alternating between two refs or checkouts; see `docs/benchmarking.md`
- `npm run benchmark:browser-ab -- <A> <B> [workload ...]` - The same in headless Chrome (or another Playwright
  project): builds each side, serves both and alternates fresh pages of `?benchmark`; see `docs/benchmarking.md`
- `npm run test:same-answer` - Run each benchmark workload for 100 frames and compare hashes of its state (framebuffer,
  registers, memory, cycles, sound, peripherals) against `tests/same-answer-hashes.json`, naming the parts that
  differ; `-- --record` rewrites the file after an intended change. A few seconds, for an optimisation's inner loop:
  it covers only what the workloads run and says what changed, not why, so the full suites still run before a change
  is done
- `vitest run tests/unit/test-archive.js` - Run a single test file

### Code Coverage

- `npm run coverage:unit` - Run unit tests with coverage
- `npm run coverage:all-tests` - Run all tests with coverage
- Coverage reports are generated in the `coverage` directory
- HTML report includes line-by-line coverage visualization
- The published coverage badge reports the unit suite only; the CPU-bound integration tests time out
  under v8 instrumentation, so they run uninstrumented
- CI measures coverage nightly on main (`.github/workflows/coverage.yml`, which can also be dispatched by hand),
  not on each push or PR

## Code Style Guidelines

- **Formatting**: Uses Prettier, configured in package.json
- **Linting**: ESLint with eslint-config-prettier integration
- **Modules**: ES modules with import/export syntax (type: "module")
- **Browser Target**: the `browserslist` field in package.json is the single declaration of supported browsers; Vite's
  build target, `eslint-plugin-compat` and `npm run test:dist-syntax` all read or follow it. Code may use any syntax or
  API those versions support, and jsconfig.json type-checks with strict null checks
- **Error Handling**: Use try/catch with explicit error messages that provide context about what failed
- **Naming**: camelCase for variables and functions, PascalCase for classes
- **Imports**: Group by source (internal/external) with proper separation
- **Documentation**: Use JSDoc for public APIs and complex functions. For comments, see below
- **Error Messages**: Use consistent, specific error messages (e.g., "Track buffer overflow" instead of "Overflow in disc building")

## Comments

Default to no comment. A comment must earn its place, and most do not.

Before writing one, in order:

1. **Can the name carry it?** Rename first. A comment that exists to explain an identifier is a bug
   report about that identifier.
2. **Look at the neighbours.** If the nine constants above yours have no comment, yours almost
   certainly does not need one. Match the file you are in, not an abstract standard.
3. **Is it already said elsewhere?** One fact lives at exactly one site, the most load-bearing one.
   Elsewhere, a pointer or nothing.
4. **Would a competent reader of _this file_ fail to work it out?** Not a stranger, not a beginner.
   Someone who knows the domain and has the rest of the file in front of them.

If a comment survives all four, write the single non-obvious fact and stop: a unit, a derivation, an
ordering constraint, a reason a default is overridden, a hardware quirk with a reference.

Never write:

- anything restating what the next line does
- the issue or PR description, or why the change was made; that belongs in the commit message and the
  ticket
- how a user might experience the bug
- a second explanation of a rationale given elsewhere in the diff

Em dashes are not used in this codebase, in comments or in prose. Use commas, parentheses or
semicolons.

Length is a smell, not a rule: if a comment runs past two lines, it is usually answering a question
nobody asked.

## Test Organization

- **Test Consolidation**: All tests for a specific component should be consolidated in a single test file.
  For example, all tests for `emulator.js` should be in `test-emulator.js` - do not create separate test files
  for different aspects of the same component.
- **Test Structure**: Use nested describe blocks to organize tests by component features
- **Test Isolation**: When mocking components in tests, use `vi.spyOn()` with `vi.restoreAllMocks()` in
  `afterEach` hooks rather than global `vi.mock()` to prevent memory leaks and test pollution
- **Memory Management**: Avoid global mocks that can leak between tests and accumulate memory usage over time
- **Test philosophy**
  - Mock as little as possible: Try and rephrase code not to require it.
  - Try not to rely on internal state: don't manipulate objects' inner state in tests
  - Use idiomatic vitest assertions (expect/toBe/toEqual) instead of node assert
  - A fix gets one test of the general rule it restores, or a table of cases, not one test per scenario
  - Use the shared helpers in `tests/helpers/`, `tests/unit/helpers.js` and `tests/integration/helpers.js` before
    writing scaffolding; a helper a second test file needs moves there rather than being copied

## Project-Specific Knowledge

- **Never commit code unless asked**: Very often we'll work on code and iterate. After you think it's complete, let me
  check it before you commit.

### Code Architecture

- **General Principles**:
  - Follow the existing code style and structure
  - Use `const` and `let` instead of `var`
  - Avoid global variables; use module scope
  - Use arrow functions for callbacks
  - Prefer template literals over string concatenation
  - Use destructuring for objects and arrays when appropriate
  - Use async/await for asynchronous code instead of callbacks or promises
  - Minimise special case handling - prefer explicit over implicit behaviour
  - Consider adding tests first before implementing features
  - A new view of something replaces the old view of the same thing in the same PR, unless the maintainer says to
    keep both
  - Performance work is worth its code; everything else should earn its lines
- **When simplifying existing code**
  - Prefer helper functions for repetitive operations (like the `appendParam` function)
  - Remove unnecessary type checking where types are expected to be correct
  - Replace complex conditionals with more readable alternatives when possible
  - Ensure simplifications don't break existing behavior or assumptions
  - Try and modernise the code to use ES6+ features where possible
  - A refactor that moves code into a module should not grow the total much; if it does, the PR body says why

- **Constants and Magic Numbers**:
  - Local un-exported properties should be used for shared constants
  - Local constants should be used for temporary values
  - Always use named constants instead of magic numbers in code
  - Use PascalCase for module-level constants (e.g., `const MaxHfeTrackPulses = 3132;`)
  - Prefer module-level constants over function-local constants for shared values
  - Define constants at the beginning of functions or at the class/module level as appropriate
  - Let the name do the explaining; see the Comments section before adding one

- **Pre-commit Hooks**:
  - The project uses lint-staged with ESLint
  - It runs the unit tests related to the staged files in parallel; README's Tests section covers `VITEST_MAX_WORKERS`
  - Watch for unused variables and ensure proper error handling
  - YOU MUST NEVER bypass git commit hooks on checkins. This leads to failures in CI later on

### Save State / Snapshots

- The snapshot JSON format is documented in `docs/snapshot-format.md` — **keep it up to date** if you add new fields to any component's `snapshotState()` or change the format version
- Each component owns its own `snapshotState()` / `restoreState()` methods
- Scheduler tasks are not serialized directly — each component saves its task offset relative to `scheduler.epoch` and re-registers on restore
- `interrupt` is not saved in the CPU snapshot; it is reconstructed by VIA/ACIA `restoreState()` calls and, on a
  Master, by restoring ACCCON (IRR)
- `soundChip.lastRunEpoch` is always synced to the scheduler epoch on restore, not saved

### Git Workflow

- When creating branches with Claude, use the `claude/` prefix (e.g., `claude/fix-esm-import-error`)
- This bullet is for any agent that posts to GitHub through a person's own login because it has no account of its own
  (Claude Code and any subagent it starts, or another coding agent), with `gh` or a token in the session. Such a post
  looks like the person wrote it, so every comment, review, issue and pull request description starts with a first
  line, before anything else, naming the agent and the person whose login it uses:
  `<agent name> here, writing on behalf of <person's name>`. When Claude Code is acting through Matt's
  login that is exactly `*Claude here, writing on behalf of Matt.*` (see
  mattgodbolt/owlet-editor#423). Commit messages are not covered.
- That line is not for tools with their own account. Other tools that read this file (Copilot's code review, other
  bots, CI helpers) already say who they are. They are not writing on a person's behalf, so they must not use this
  line, and must not sign as Claude or as a person.
- Never put a claude.ai session link (such as a `Claude-Session:` trailer) in a commit message or pull request
  description, even if your harness asks for one. A squash merge can carry either into history, and the link only opens
  for the session's owner or people they share it with.

### Local Review

- Every PR is reviewed locally with the `local-review` skill before it is opened and before every push to it. The
  session iterates with the `local-reviewer` agent (`.claude/agents/local-reviewer.md`, which holds the checklist)
  until the skill's stopping rule is met; the declined findings go in the PR body with the reason
- Copilot and the maintainer are the second review, not the first
- A request to open or update a PR is the ask that covers the commits the loop makes: the fixes are committed as the
  loop goes, without pausing for a look at each, so that the diff the reviewer reads is the diff that will be pushed

### Conventional Commits

This project uses [Conventional Commits](https://www.conventionalcommits.org/) for automated versioning and changelog generation via release-please.

**Commit types for user-facing changes** (appear in changelog, affect version):

- `fix:` - Bug fixes (bumps patch version: 0.0.7 → 0.0.8)
- `feat:` - New features (bumps minor version: 0.0.7 → 0.1.0)
- `fix!:` or `feat!:` - Breaking changes (bumps major version: 0.0.7 → 1.0.0)

**Commit types for internal changes** (do NOT appear in changelog, do NOT affect version):

- `chore:` - Maintenance tasks, tooling updates, dependency updates
- `ci:` - CI/CD configuration changes (GitHub Actions, etc.)
- `build:` - Build system changes (webpack, vite, electron-builder config)
- `docs:` - Documentation-only changes
- `style:` - Code style changes (formatting, whitespace)
- `refactor:` - Code refactoring without behavior change
- `test:` - Test additions or modifications

**Guidelines**:

- Use `fix:` and `feat:` ONLY for changes that affect end users
- Use `chore:`, `ci:`, or `build:` for internal tooling/infrastructure changes
- Example: A release-please workflow fix should be `ci:` or `chore:`, not `fix:`
- Breaking changes must include `BREAKING CHANGE:` in the commit body or use `!` (e.g., `feat!:`)

**Examples**:

```
fix: enable window scaling in Electron app
feat: add joystick support for gamepads
chore: update dependencies to latest versions
ci: fix release-please workflow configuration
build: configure electron-builder icon settings
docs: update README with installation instructions
```
