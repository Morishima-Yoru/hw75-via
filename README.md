> **Unofficial private HW75 fork · modified 2026-12-16 · GPLv3 retained**
>
> This fork uses a manual GitHub Pages workflow; publishing a site from this private repository may make the built site publicly accessible. Confirm the repository's Pages visibility before running it. Do not run upstream deployment scripts. Use `upstream` for fetch only; review and test updates before integrating them.
>
> - Recommended: Node.js 22+ and Bun. From `hw75-via`, run `bun install --frozen-lockfile`, then `bun run dev`.
> - The bundled `definitions/hw75.json` is the single source of truth for HW75 `firmwareVersion` 8. Authorize the VIA keyboard and Dynamic module separately in WebHID.
> - Under **Lighting → Backlight**, the global Effect dropdown includes the compiled QMK RGB Matrix effects (Band Sat, Cycle All, Cycle Left/Right, Cycle Up/Down, Flower Blooming, Pixel Rain, Typing Heatmap, and Splash, alongside Solid Color and Breathing). Keep the option order aligned with the QMK firmware enum when changing enabled animations. Band Pinwheel Sat, Rainbow Moving Chevron, Cycle Out/In, Rainbow Beacon, Raindrops, Jellybean Raindrops, Hue Breathing, Hue Pendulum, Hue Wave, Pixel Flow, Digital Rain, Solid Reactive Simple, Solid Reactive, Solid Splash, Starlight, and Riverflow are disabled in firmware to fit the 40 KiB flash alongside the expanded zone effects.
> - Under **Diagnose → LED Mapping**, diagram circles are fixed positions and their labels show the assigned physical RGB LED indices. Select a LED, assign its zone, then **Save zones** to persist zone assignments; zone colors and writes follow the assigned physical index. The firmware default assigns LED indices 0–81 to Top, 82–84 to Right Strip, and 85–100 to Bottom; unassigned positions 101–103 keep following global lighting. TouchBar keys are omitted and positions 101–103 remain visible as unclassified.
> - Under **Diagnose → White Balance**, per-channel gains are normalized to the brightest channel, so tint ratios are preserved while maximum output still reaches full brightness.
> - Under **Lighting → Top / Bottom / Right Strip**, each zone can follow global lighting, use a fixed color, turn off, or run its own effect (Breathing, Rainbow cycle, Rainbow wave, Scanner, Blink, Color wave, Chase, Twinkle, Rainbow breathing, Duotone split, Plasma interference, Radial ripple, 2D plasma drift, Heartbeat, Meteor shower, Comet, Fireflies, Firework burst, Ember flame, Tide, Aurora, Radar sweep, Key ripple, and Typing heat). Animated zone effects keep running when the global backlight is set to All Off. Blink exposes independent **Blink on time (ms)** and **Blink off time (ms)** controls (50–5000 ms, 500 ms default); other animated effects use the zone **Speed (%)** slider. The global **Effect Speed** controls only the global QMK effect. **Brightness (%)** applies to zone-specific modes; **Follow global** uses the global brightness directly. Only **Follow global** inherits the global Backlight effect, color, and brightness; other zone modes use their own profile and stay independent when global brightness is reduced to zero. Global brightness uses the full 0–255 range (old 64-step EEPROM values are rescaled on first boot).
> - Recalibration is a debug feature hidden by default. Open `?hw75_calibration_debug=1` to add **LED Calibration** under **Diagnose** (persisted in `localStorage`; `?hw75_calibration_debug=0` hides it again). There you can identify an LED, choose its actual RGB LED index to remap that circle (existing assignments swap), and **Save calibration** to persist the permutation in keyboard EEPROM. The calibrated mapping is also compiled into the firmware as its default.
> - Tests: `bun run test`. The Pages build is manual; see **GitHub Pages** below.

# [VIA Web Application](https://usevia.app) - Your keyboards best friend

![android-chrome-192x192](https://user-images.githubusercontent.com/1714072/222621960-ddfb8ee6-a486-4c66-8852-b204ba7c807b.png)

[![Azure Static Web Apps CI/CD](https://github.com/the-via/app/actions/workflows/azure.yml/badge.svg)](https://github.com/the-via/app/actions/workflows/azure.yml)

VIA is a powerful, open-source web-based interface for configuring your [QMK](https://qmk.fm)-powered mechanical keyboard. It allows you to customize your keymaps, create macros, and adjust RGB settings (if it has RGB) on the fly, without needing to recompile your keyboard's firmware. This makes keyboard customization easier and more accessible for everyone.

## HW-75 Dynamic E-Ink (local only)

On localhost in Chrome or Edge, open **Dynamic** (image icon, `/dynamic`). No VIA keyboard is needed. Choose **Connect Dynamic** and select `HW-75 Dynamic` in normal USB mode. Tabs are enabled from the module's reported capabilities: **E-Ink** (local PNG/JPEG preview, threshold, invert, dither, full-frame upload), **RGB** (underglow on/off, HSB sliders, effects, speed controls, and the status LED indicator settings), **Knob** (reorder or disable knob functions when the firmware reports `knobLayout`, per-layer preferences, and demo modes with live motor telemetry and charts), and **Device** (versions and enabled features). Images are processed in memory, not sent to a server.

The panel requires the [ZMKX HID protocol](https://github.com/xingrz/zmkx.app/tree/6c96c76fad539664240cbd532ea988e72d32e683) and a [compatible VERSION reply](https://github.com/xingrz/zmk-config_helloword_hw-75/tree/bbd8a484aa7d1bfba8b700dd62f35f09c082d549/config/app/usb_comm) with `features.eink`. It cannot identify A/B panels, flash firmware, or verify a physical refresh. Check the display after an ID acknowledgement. Leaving the page disconnects; after an interrupted transfer, unplug and reconnect the module before retrying. No automatic retries.

`src/utils/zmkx.ts` exposes `connectDynamic(hid, session)` returning a `DynamicDriver` for the pinned ZMKX proto2 actions. It provides `device`, `version`, `features`, `rawFeatures`, `supports(feature)`, full-frame `upload(bits, progress?)` (`eink`), `motor.getState()` (`knob`), `knob.getConfig()`, `setDemoConfig()`, `updatePref()`, `setLayout()` (`knob`/`knobPrefs`/`knobLayout`), and `rgb.getState()`, `setState()`, `control()`, `getIndicator()`, `setIndicator()` (`rgb`/`rgbIndicator`). Commands are serialized; the HID collection and 8×63 report descriptor are validated exactly, the device opens before VERSION, and any disconnect, timeout, malformed reply, or failed exchange aborts and closes the session. Pinned firmware ignores `RGB_SET_STATE.speed` (the UI uses `control` for speed increments), and an E-Ink reply only echoes the image ID, not a confirmed physical refresh.

## GitHub Pages

The `Deploy GitHub Pages` workflow is manual (`workflow_dispatch`). First set **Settings → Pages → Build and deployment → Source** to **GitHub Actions**, then run the workflow from the Actions tab. It builds the project at the repository path and includes a `404.html` fallback for routes such as `/dynamic`.

This repository is private. GitHub Pages may publish the built application publicly even when its source repository is private; do not run the workflow unless that visibility is acceptable. The site is not published until the repository enables Pages and the workflow completes.

## Getting VIA to support your keyboard

Are you a keyboard maker or a developer interested in adding support for your keyboard? We welcome contributions to the VIA project!

1. The source code of the keyboard **has to be merged** in [QMK Firmware Repositories](https://github.com/qmk/qmk_firmware) Master branch.
2. Your `keymaps/via` keymap **has to be merged** in [VIA's QMK Userspace Repository](https://github.com/the-via/qmk_userspace_via) Main branch.
3. Create a definition in JSON format for your keyboard and submit it as a pull request to [VIA's Keyboards Repository](https://github.com/the-via/keyboards) Master branch.

Please follow our [Specification documentation](https://www.caniusevia.com/docs/specification) carefully to ensure your pull request is smoothly reviewed and merged.

## Local development setup

Start by cloning [`the-via/keyboards`](https://github.com/the-via/keyboards.git) then install dependencies with `npm install` and finally `npm run build`. You should see
the output folder `dist`. This should be copied or symlinked to our repo's `public/definitions` folder.

```bash
# Inside the-via/app
public/definitions -> ../../keyboards/dist
```

### Useful commands

#### `npm run dev`

Runs the app in the development mode.
Open [http://localhost:5173](http://localhost:5173) to view it in the browser.

The page will reload if you make edits.
You will also see any lint errors in the console.

#### `npm run build`

Builds a static copy of your site to the `build/` folder.
Your app is ready to be deployed!

#### `npm run test`

Launches the application test runner.
Run with the `--watch` flag (`npm test -- --watch`) to run in interactive watch mode.

---

This project is tested with [BrowserStack](https://www.browserstack.com/).

## Looking for an offline app?

@cebby2420 has kindly made a desktop app that does so.

You can find it at [https://github.com/cebby2420/via-desktop](https://github.com/cebby2420/via-desktop).

**NOTE: This project has no official affiliation with VIA, and we cannot provide support for it.**

## Facing Issues?

If you encounter any issues or bugs while using the [VIA web application](https://usevia.app), please report them by opening an issue in the [Issues section](https://github.com/the-via/app/issues). This will help us to track down and resolve problems, and improve the VIA experience for everyone.

Before reporting, please make sure to check if an issue has already been reported. Thank you!
