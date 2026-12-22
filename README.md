# Go Seek Device Report

Go Seek reads hardware from the same device that runs the app. It has a React interface with separate host collectors for desktop and Android. A browser-only session can show only browser-approved estimates; it is not the full hardware application.

## Quick Start

From the repository root (`Go-Seek/`):

```powershell
npm install
npm run desktop
```

`npm run desktop` starts the Vite development server on port 3000 and opens the Electron desktop window. Stop it with `Ctrl+C` in that terminal. If port 3000 is already occupied, stop the other process or launch Electron directly against the compiled bundle with `npm run desktop:start`.

The browser-only UI can be opened at `http://localhost:3000` after running `npm start`. It intentionally reports that CPU, installed memory, module layout, motherboard and BIOS information are unavailable from browser APIs.

## Architecture

```text
Desktop (Windows / macOS / Linux / Raspberry Pi)
React UI (src/App.js)
	-> window.deviceHardware.* (electron/preload.cjs)
	-> IPC: device:get-hardware-snapshot, telemetry, processes, thermals,
	        battery, alerts, smart, network-test, monitors, reports, anomalies, plugins
	-> systeminformation + native sysfs/hwmon/smartctl/ping collectors (electron/*.cjs)
	-> local OS APIs, drivers and firmware interfaces

Android
React Native UI (mobile/App.js)
	-> local Expo module wrapper (mobile/modules/sop-hardware/index.js)
	-> Kotlin module (mobile/modules/sop-hardware/android/.../SopHardwareModule.kt)
	-> Android build properties, ActivityManager and readable kernel sysfs
```

The desktop renderer has `nodeIntegration: false`, `contextIsolation: true` and a sandboxed preload. Do not import Node modules or `systeminformation` from React. Add narrowly scoped IPC methods in the Electron preload/main process if the UI needs another host capability.

Desktop and browser menu pages use React Router `HashRouter` paths (for example `#/compute`, `#/telemetry`, `#/health`, `#/reports`, `#/intelligence`). Hash routing works with both the Vite development URL and Electron's packaged `loadFile` URL.

## Project Map

- `src/App.js`: shared application shell, sidebar routes, parameter search, keyboard shortcuts, accessibility mode, and global status.
- `src/pages/`: routed pages for core hardware tabs (`OverviewPage`, `ComputePage`, `ApplicationsPage`, `MemoryPage`, `BoardPage`, `DisplayPage`, `StoragePage`, `ConnectivityPage`, `DevicesPage`, `EnvironmentPage`) and Phase 1–4 diagnostics suite (`TelemetryPage`, `ProcessesPage`, `HealthAlertsPage`, `ReportsComparePage`, `IntelligencePluginsPage`).
- `src/context/HardwareContext.js`: shared snapshot polling, CPU frequency history, live telemetry ring buffer, alert badge counts, and anomaly event subscriptions.
- `src/lib/`: browser fallback collection, shared value formatting, parameter search (`searchParameters.js`), privacy redaction (`privacy.js`), snapshot comparison (`compareSnapshots.js`), and accessibility/shortcuts (`accessibility.js`).
- `src/components/`: reusable hardware panels, `ComputeDashboard`, `TelemetryChart`, `ReportExportModal`, and `ShortcutsModal`.
- `src/App.css` and `src/index.css`: web and Electron renderer styling, including high-contrast, large-text, reduced-motion, and focus-ring accessibility modes.
- `src/App.test.js`, `src/RoadmapPhases.test.js`, `src/electronModules.test.js`: Vitest + React Testing Library coverage for browser fallback, desktop telemetry, all Phase 1–4 UI pages, and Electron backend modules.
- `electron/main.cjs`: Electron lifecycle, hardware snapshot collection, background telemetry/alert/anomaly/report-scheduler orchestration, IPC handlers, tray, and window security.
- `electron/preload.cjs`: exposes the sandboxed `window.deviceHardware` IPC bridge.
- `electron/*.cjs`: modular host collectors and engines (`telemetrySampler.cjs`, `processes.cjs`, `thermals.cjs`, `batteryHealth.cjs`, `alerts.cjs`, `smart.cjs`, `networkTest.cjs`, `monitors.cjs`, `privacy.cjs`, `scheduler.cjs`, `anomalies.cjs`, `plugins.cjs`, `store.cjs`, `metrics.cjs`).
- `mobile/App.js`: separate React Native SOP interface and polling loop.
- `mobile/modules/sop-hardware/`: local Expo module with Android Kotlin collector.
- `mobile/README.md`: Android SDK/development build requirements and native field limitations.

## Desktop Development

Prerequisites: Node.js/npm and the native build tools required by Electron for the host OS. Run from `Go-Seek/`:

```powershell
npm install
npm run desktop
```

The Electron main process answers `device:get-hardware-snapshot` and Phase 1–4 diagnostic IPC requests, while a 2-second background ring buffer feeds historical charts, threshold alerts, and anomaly detection. Run tests and production builds with:

```powershell
npm test
npm run build
```

`npm start` starts only the browser UI via Vite. `npm run desktop` starts both Vite and Electron. `npm run desktop:start` launches Electron against an existing `build/` bundle. `npm run build` creates the static bundle consumed by packaged Electron builds.

## Desktop Packaging

Build on the target operating system so Electron Builder can use that platform's native packaging tools:

```powershell
npm run desktop:build
```

Configured outputs are Windows NSIS installer, macOS DMG, and Linux AppImage/DEB. Linux ARM64 packaging has a separate script:

On Ubuntu, install the generated `.deb` package to register Go Seek in the applications menu. Running the AppImage directly does not necessarily add a menu entry; use an AppImage integration tool if you want it listed there. Linux packages use the app icon at `mobile/assets/icon.png`.

```powershell
npm run desktop:linux-arm64
```

Run that command from an appropriate Linux build environment with ARM64 packaging support. Raspberry Pi OS should use a build that matches the Pi OS architecture (commonly ARM64). A Windows installer does not run on macOS/Linux; publish a separate artifact for each OS and architecture.

## Android Development

The mobile app is a separate Expo/React Native project. From `shr/mobile/`:

```powershell
npm install
npm run android
```

Native Android builds need a Java development kit and Android SDK/platform tools. `npm run android` installs the app onto an Android emulator or Android device selected by Android tooling; the app reads the device it is installed on. It does not use that phone to inspect the desktop host. Expo Go cannot load the custom Kotlin collector; use the development build created by `expo run:android`.

For Android-only JavaScript bundling, use `npx expo export --platform android`. This does not compile or exercise Kotlin. Use Android Studio/Gradle and an actual device to validate native sysfs reads.

## Hardware Data and Accuracy

The desktop collector calls `systeminformation` for CPU identity, current per-core speeds, cache sizes, memory and memory-module layout, graphics controllers/displays, system, baseboard, BIOS and OS data. The values are queried on the local host. Drivers, firmware and OS permissions determine which fields are populated. Missing or unsupported values should remain unavailable; do not infer values from a CPU marketing name or another device property.

On Linux, the desktop report also collects disk and filesystem capacity, storage firmware/health fields when reported, network link state and aggregate traffic rates, USB device descriptions, battery status, and best-effort PCI, CPU microcode, and fan-speed details from readable `/sys` and `/proc` interfaces. It reads a cached `lscpu --json` inventory when that fixed system utility is available, adding CPU modes, topology, BogoMIPS, NUMA mapping, and cache summaries. Stable disk, network-interface, USB, PCI, and CPU inventory is cached while the app runs; filesystem capacity and live CPU, temperature, battery, and traffic readings refresh every second. Overview is limited to CPU frequency/utilization, memory usage, network receive/transmit, and aggregate storage read/write dashboards. The Compute tab shows per-core CPU frequency/load meters, available GPU clocks/utilization/temperature, and a one-minute average CPU frequency trend held in memory for the current app session; other inventory details remain in their corresponding tabs. The collector does not run privileged commands such as `sudo dmidecode` or invoke `sensors`; BIOS, sensor, GPU, and firmware fields that require elevated permissions or unsupported drivers may be unavailable. IP/MAC addresses, machine hostname, disk identifiers, and system-device serial numbers are excluded from the desktop snapshot; SPD module serials are included in the Memory tab and exported report.

The Applications tab samples processes owned by the logged-in user that have graphical-session markers, excluding Go Seek and common desktop/session services. It reports process CPU percentage and resident memory on the normal one-second refresh. It does not expose process command lines or executable paths; classification is best-effort and is currently supported on Linux desktop.

Compared with [CPU-Z](https://www.cpuid.com/softwares/cpu-z.html), Go Seek shows the corresponding CPU, cache, board/BIOS, SPD, graphics, and live-clock fields Linux exposes, including CPU revision/voltage/instructions/governor, extended family/model decoded from the reported CPUID family and model, cache associativity and line size from sysfs, DIMM bank/ECC/serial/voltage, UEFI mode, PCI host-bridge IDs, GPU PCI identity, and PCIe link speed/width. Intel and AMD GPU core clocks are read from driver sysfs when that interface is present. Standard Linux interfaces used here do not reliably expose CPU codename/process technology/TDP, multiplier, bus clock, chipset marketing name, DRAM timings/channel mode, module ranks/manufacture week, JEDEC/XMP/EXPO profiles, or GPU technology/memory bus width. Those CPU-Z fields are listed on their cards and left unavailable rather than inferred. CPU-Z benchmark and stress-test scores are not measured. SPD serials identify memory modules and are included in JSON exports.

The Android collector uses public Android build properties, `ActivityManager` memory data, EGL/OpenGL renderer data, and best-effort kernel paths under `/sys`. OEM kernels and app permissions vary. CPU/GPU frequency, hybrid-core topology, caches and GPU names can be unavailable. Stock Android does not expose semiconductor process node or RAM type/timings through a standard app API. Android devices do not have a PC-style BIOS.

Neither platform can guarantee CPU process node, every per-core clock, every GPU clock, RAM module type, or temperatures on every model. These are capabilities of a specific OS/driver/device combination, not promises of the UI. Do not add fabricated fallbacks.

## Extending the App

1. Identify the target platform and use its collector; do not route hardware reads through browser APIs.
2. Add the native read to that platform's collector and keep the returned data serializable (plain objects, arrays, strings, numbers, booleans, or null).
3. Preserve a consistent UI shape where the platforms report the same concept; leave platform-only values optional.
4. Update the relevant platform panel and document permission/driver limitations.
5. Verify in the browser test, run the React production build, then build and test the native target on hardware. A web bundle alone does not validate native code.

For desktop changes, the collector-to-UI contract is the object returned by `getHardwareSnapshot()` in `electron/main.cjs`. For Android, it is the map returned by `readSnapshot()` in `SopHardwareModule.kt`.

## Support Matrix

- Windows, macOS and Linux desktop: Electron host collector is implemented; create and test a native package for each OS.
- 64-bit Raspberry Pi OS: use the Linux ARM64 desktop build; test performance and which kernel/driver data is available on the target board.
- Android phones: separate Kotlin collector is implemented; native build and device validation are required.
- Android TV: the Android project may be a starting point, but remote navigation, TV layout, installation policy and hardware reads need device testing.
- Android Automotive, proprietary car systems, iOS/iPadOS and other embedded TV platforms: not currently certified or implemented as target-specific applications. They need platform-approved packaging, APIs and validation.


```
Reminder for me: Not to describe the app as running on "any OS" until that OS has a build target, collector implementation, and hardware validation.
```

---

## Roadmap & Phased Implementation Plan

### Phase 1 — Real-Time Telemetry & Core Diagnostics
- [x] Historical CPU, GPU, RAM, disk, and network charts (`electron/telemetrySampler.cjs`, `src/pages/TelemetryPage.js`, `src/components/TelemetryChart.js`)
- [x] Process-level resource monitor (`electron/processes.cjs`, `src/pages/ProcessesPage.js`)
- [x] Temperature and fan-speed monitoring (`electron/thermals.cjs`, `src/pages/TelemetryPage.js`)
- [x] Battery health and charge-cycle tracking (`electron/batteryHealth.cjs`, `src/pages/TelemetryPage.js`)

### Phase 2 — Hardware Health, Alerts & Network Testing
- [x] Custom hardware threshold alerts (`electron/alerts.cjs`, `src/pages/HealthAlertsPage.js`)
- [x] Disk SMART health monitoring (`electron/smart.cjs`, `src/pages/HealthAlertsPage.js`)
- [x] Network speed, latency, and packet-loss testing (`electron/networkTest.cjs`, `src/pages/HealthAlertsPage.js`)
- [x] Multi-monitor system overview (`electron/monitors.cjs`, `src/pages/DisplayPage.js`)

### Phase 3 — Reporting, Comparison & Accessibility
- [x] Scheduled diagnostic reports (`electron/scheduler.cjs`, `src/pages/ReportsComparePage.js`)
- [x] Privacy-controlled report sharing (`electron/privacy.cjs`, `src/lib/privacy.js`, `src/components/ReportExportModal.jsx`, `src/pages/ReportsComparePage.js`)
- [x] Snapshot comparison across devices (`src/lib/compareSnapshots.js`, `src/pages/ReportsComparePage.js`)
- [x] Keyboard shortcuts and accessibility mode (`src/lib/accessibility.js`, `src/components/ShortcutsModal.js`)

### Phase 4 — Intelligence & Extensibility
- [x] Hardware anomaly detection (`electron/anomalies.cjs`, `src/pages/IntelligencePluginsPage.js`)
- [x] Plugin support for additional sensors (`electron/plugins.cjs`, `src/pages/IntelligencePluginsPage.js`)
