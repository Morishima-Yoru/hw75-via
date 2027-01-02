# HW-75 VIA

## Dynamic UI work

Dynamic UI is fork-owned; upstream VIA files stay untouched so `main` can fast-forward from upstream.

- Edit only: `src/components/panes/dynamic*`, `src/utils/dynamic-*`, `src/utils/{eink-*,knob-*,rgb-*,screen-*,zmkx-*,snapshot-store}.ts`, `src/utils/hw75-constants.ts`, matching `tests/`, `scripts/check-fork.mjs`, `scripts/verify-dynamic.mjs`, `tsconfig.test.json`, `tests/bun-test.d.ts`.
- Leave upstream shared paths unchanged (shared inputs, routes, locales, package manifests/lockfiles, svg assets). If work needs an upstream change, stop and flag it.

## Verify

Run `node scripts/check-fork.mjs` (or `bun scripts/check-fork.mjs`): `bun test`, `tsc --noEmit`, and `tsc -p tsconfig.test.json --noEmit`. Add `--full` to also run `bun run build`. The local pre-commit hook runs this check.

Real HW-75 Dynamic browser check: `node scripts/verify-dynamic.mjs`. It starts Vite on a free port, uses headless Chrome with a temporary profile and WebHID grant, exercises sections/split/E-Ink/RGB/Screen/Knob/disconnect, then prints JSON. Set `CHROME_PATH` to override the Chrome executable. Set `VERIFY_EINK_UPLOAD=1` to also upload the test image and verify device-only E-Ink readback (this writes the E-Ink panel).
