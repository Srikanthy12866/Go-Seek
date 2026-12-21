import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import App from './App';
import { redactSnapshot } from './lib/privacy';
import { compareSnapshots } from './lib/compareSnapshots';
import { searchParameters } from './lib/searchParameters';

const baseDesktopSnapshot = {
  runtime: 'desktop',
  capturedAt: Date.now(),
  operatingSystem: 'Ubuntu 24.04 Linux',
  architecture: 'x64',
  soc: { name: 'AMD Ryzen 7 7840U', manufacturer: 'AMD' },
  cpu: {
    logicalCores: 16,
    physicalCores: 8,
    minSpeedGhz: 0.4,
    maxSpeedGhz: 5.1,
    current: [3.2, 3.4],
    averageSpeedGhz: 3.3,
    utilizationPercent: 42,
    perCoreUtilizationPercent: [40, 44],
    temperatureC: 58,
    perCoreTemperatureC: [56, 58],
    caches: {},
  },
  graphics: [{ model: 'Radeon 780M', vendor: 'AMD', utilizationGpu: 25, temperatureGpu: 52 }],
  memory: { totalBytes: 32 * 1024 ** 3, availableBytes: 20 * 1024 ** 3, modules: [] },
  system: { manufacturer: 'Framework', model: 'Laptop 13', serial: 'SENSITIVE-SERIAL-99' },
  mainboard: { manufacturer: 'Framework', model: 'FRANMDCP07' },
  bios: { bootMode: 'UEFI' },
  display: [{ model: 'Built-in 13.5"', resolutionX: 2256, resolutionY: 1504, currentRefreshRate: 60, connection: 'eDP' }],
  storage: {
    disks: [{ name: 'WD_BLACK SN850X', type: 'NVMe', size: 1024 ** 4, smartStatus: 'Ok', serialNum: 'DISK-SER-01' }],
    devices: [],
    filesystems: [{ type: 'ext4', size: 1024 ** 4, used: 200 * 1024 ** 3, available: 800 * 1024 ** 3, use: 20 }],
  },
  storageIO: { readBytesPerSecond: 1024 * 512, writeBytesPerSecond: 1024 * 256 },
  network: [{ iface: 'wlan0', type: 'wireless', operstate: 'up', ip4: '10.0.0.42', mac: 'AA:BB:CC:DD:EE:FF' }],
  networkTraffic: [{ rx_sec: 4096, tx_sec: 2048 }],
  applicationsSupported: true,
  applications: [{ pid: 101, name: 'Code', cpuPercent: 12, memoryPercent: 4 }],
  usb: [],
  pci: [],
  battery: { hasBattery: true, percent: 84, isCharging: false, acConnected: false },
  sensors: { fans: [{ label: 'CPU Fan', rpm: 2400, pwmDutyPercent: 45 }] },
};

afterEach(() => {
  delete window.deviceHardware;
  window.location.hash = '';
  document.documentElement.className = '';
});

test('privacy redaction strips identifiers, network addresses, and processes per preset', () => {
  const std = redactSnapshot(baseDesktopSnapshot, 'standard');
  expect(std.data.system.serial).toBe('[REDACTED]');
  expect(std.data.network[0].ip4).toBe('[REDACTED]');
  expect(std.data.network[0].mac).toBe('[REDACTED]');
  expect(std.data.storage.disks[0].serialNum).toBe('[REDACTED]');
  expect(std.data.applications).toHaveLength(1);
  expect(std.redactedFields).toBeGreaterThanOrEqual(4);

  const strict = redactSnapshot(baseDesktopSnapshot, 'strict');
  expect(strict.data.applications).toEqual([]);
});

test('snapshot comparison computes hardware differences and numeric deltas', () => {
  const other = {
    ...baseDesktopSnapshot,
    soc: { name: 'Intel Core Ultra 7 155H' },
    cpu: { ...baseDesktopSnapshot.cpu, physicalCores: 16, logicalCores: 22 },
    memory: { totalBytes: 64 * 1024 ** 3, availableBytes: 48 * 1024 ** 3, modules: [] },
  };
  const diff = compareSnapshots(baseDesktopSnapshot, other);
  expect(diff.changedCount).toBeGreaterThanOrEqual(4);
  const ramRow = diff.rows.find((r) => r.label === 'Total RAM');
  expect(ramRow.changed).toBe(true);
  expect(ramRow.delta).toBe('+32.0 GB');
});

test('parameter search routes Phase 1-4 diagnostics parameters to their pages', () => {
  expect(searchParameters(baseDesktopSnapshot, 'SMART').some((r) => r.route === '/health')).toBe(true);
  expect(searchParameters(baseDesktopSnapshot, 'charge cycle')[0].route).toBe('/telemetry');
  expect(searchParameters(baseDesktopSnapshot, 'anomaly')[0].route).toBe('/intelligence');
  expect(searchParameters(baseDesktopSnapshot, 'snapshot comparison')[0].route).toBe('/reports');
  expect(searchParameters(baseDesktopSnapshot, 'multi monitor')[0].route).toBe('/display');
});

test('renders Phase 1-4 diagnostics suite pages and accessibility shortcuts modal', async () => {
  const now = Date.now();
  window.deviceHardware = {
    getSnapshot: jest.fn().mockResolvedValue(baseDesktopSnapshot),
    getTelemetryHistory: jest.fn().mockResolvedValue([
      {
        t: now - 4000,
        cpu: { load: 35, temp: 55, speedGhz: 3.1 },
        gpu: { load: 20, temp: 50, memUsedPct: 18 },
        memory: { usedPct: 38, swapPct: 0 },
        disk: { readBps: 500000, writeBps: 250000 },
        net: { rxBps: 100000, txBps: 50000 },
      },
      {
        t: now,
        cpu: { load: 42, temp: 58, speedGhz: 3.3 },
        gpu: { load: 25, temp: 52, memUsedPct: 20 },
        memory: { usedPct: 40, swapPct: 0 },
        disk: { readBps: 600000, writeBps: 300000 },
        net: { rxBps: 120000, txBps: 60000 },
      },
    ]),
    onTelemetrySample: jest.fn(() => () => {}),
    getThermals: jest.fn().mockResolvedValue({
      throttlingActive: false,
      throttlingDevices: [],
      hottest: { chip: 'coretemp', label: 'Package id 0', valueC: 58 },
      sensors: [{ id: 'coretemp:temp1', chip: 'coretemp', label: 'Package id 0', valueC: 58, critC: 100, status: 'normal' }],
      fans: [{ label: 'CPU Fan', rpm: 2400, pwmDutyPercent: 45 }],
    }),
    getBatteryHealth: jest.fn().mockResolvedValue({
      hasBattery: true,
      percent: 84,
      isCharging: false,
      acConnected: false,
      cycleCount: 112,
      healthPercent: 93.5,
      wearPercent: 6.5,
      fullCapacity: 51400,
      designCapacity: 55000,
      capacityUnit: 'mWh',
      condition: 'good',
      history: [{ t: now, cycleCount: 112, healthPercent: 93.5 }],
      projection: { cyclesPerMonth: 12.5, daysUntil80: 410, projectedDate: '2028-02-01' },
    }),
    getProcesses: jest.fn().mockResolvedValue({
      totals: { all: 2, running: 1, sleeping: 1, cpuPercent: 18.5, residentBytes: 700 * 1024 ** 2 },
      processes: [
        { pid: 101, name: 'code', user: 'dev', state: 'running', cpuPercent: 15.2, memoryPercent: 4.1, residentBytes: 500 * 1024 ** 2, childCount: 3 },
        { pid: 202, name: 'firefox', user: 'dev', state: 'sleeping', cpuPercent: 3.3, memoryPercent: 2.0, residentBytes: 200 * 1024 ** 2, childCount: 1 },
      ],
    }),
    getMetricCatalog: jest.fn().mockResolvedValue([{ metric: 'cpu.load', label: 'CPU utilization', unit: '%' }]),
    getAlertConfig: jest.fn().mockResolvedValue({
      enabled: true,
      notifications: true,
      cooldownMinutes: 5,
      rules: [{ id: 'cpu-load', metric: 'cpu.load', operator: '>', threshold: 90, durationSec: 30, severity: 'warning', enabled: true }],
    }),
    setAlertConfig: jest.fn(async (cfg) => cfg),
    getAlertHistory: jest.fn().mockResolvedValue({ active: [], history: [] }),
    onAlertEvent: jest.fn(() => () => {}),
    getSmartHealth: jest.fn().mockResolvedValue({
      disks: [{ name: 'WD_BLACK SN850X', device: '/dev/nvme0n1', type: 'NVMe', assessment: 'healthy', temperatureC: 41, powerOnHours: 820, percentageUsed: 3, reallocatedSectors: 0, source: 'smartctl', reasons: ['No SMART warnings reported'], attributes: [] }],
    }),
    getMonitors: jest.fn().mockResolvedValue({
      count: 2,
      desktopBounds: { minX: 0, minY: 0, maxX: 4176, maxY: 1504, totalWidth: 4176, totalHeight: 1504 },
      monitors: [
        { id: '1', label: 'Built-in 13.5"', primary: true, bounds: { x: 0, y: 0, width: 2256, height: 1504 }, physicalWidth: 2256, physicalHeight: 1504, scaleFactor: 1.5, refreshRateHz: 60, rotation: 0, connection: 'eDP' },
        { id: '2', label: 'Dell U2723QE', primary: false, bounds: { x: 2256, y: 0, width: 1920, height: 1080 }, physicalWidth: 3840, physicalHeight: 2160, scaleFactor: 2, refreshRateHz: 60, rotation: 0, connection: 'DP' },
      ],
    }),
    getReportSchedule: jest.fn().mockResolvedValue({
      config: { enabled: false, intervalMinutes: 60, format: 'json', privacyPreset: 'standard', maxReports: 30 },
      lastRunAt: null,
      reportsDir: '/tmp/go-seek/reports',
    }),
    listScheduledReports: jest.fn().mockResolvedValue([]),
    getAnomalies: jest.fn().mockResolvedValue({
      status: 'healthy',
      baselineSamples: 25,
      baselineReady: true,
      recentCount: 0,
      criticalCount: 0,
      warningCount: 0,
      anomalies: [],
    }),
    onAnomalyEvent: jest.fn(() => () => {}),
    listPlugins: jest.fn().mockResolvedValue({
      pluginsDir: '/tmp/go-seek/plugins',
      plugins: [{ id: 'os-vitals-sample', name: 'OS Load & Uptime Sensors', version: '1.0.0', valid: true, enabled: true, sensors: [{ key: 'os-vitals-sample/load1m', label: '1-min load average', kind: 'builtin', unit: '', reading: { value: 1.42 } }] }],
    }),
  };

  render(<App />);

  // Phase 1: Telemetry & thermals
  fireEvent.click(await screen.findByRole('link', { name: 'Telemetry & thermals' }));
  expect(await screen.findByRole('heading', { name: 'Historical resource telemetry' })).toBeInTheDocument();
  expect(await screen.findByText(/112 cycles/)).toBeInTheDocument();
  expect(screen.getByText(/2400 RPM/)).toBeInTheDocument();

  // Phase 1: Processes
  fireEvent.click(screen.getByRole('link', { name: 'Processes' }));
  expect(await screen.findByRole('heading', { name: 'Process-level resource monitor' })).toBeInTheDocument();
  expect(await screen.findByText('code')).toBeInTheDocument();

  // Phase 2: Health & alerts
  fireEvent.click(screen.getByRole('link', { name: 'Health & alerts' }));
  expect(await screen.findByRole('heading', { name: 'Custom hardware threshold alerts' })).toBeInTheDocument();
  expect(await screen.findByText('WD_BLACK SN850X')).toBeInTheDocument();

  // Phase 2: Multi-monitor diagram on Display page
  fireEvent.click(screen.getByRole('link', { name: 'Display' }));
  expect(await screen.findByRole('heading', { name: 'Multi-monitor system overview' })).toBeInTheDocument();
  expect(screen.getByRole('img', { name: /Multi-monitor arrangement of 2 display/i })).toBeInTheDocument();

  // Phase 3: Reports & compare
  fireEvent.click(screen.getByRole('link', { name: 'Reports & compare' }));
  expect(await screen.findByRole('heading', { name: 'Scheduled diagnostic reports' })).toBeInTheDocument();
  expect(screen.getByRole('heading', { name: 'Snapshot comparison across devices' })).toBeInTheDocument();

  // Phase 3: Accessibility & keyboard shortcuts modal
  fireEvent.click(screen.getByRole('button', { name: /Accessibility and keyboard shortcuts/i }));
  expect(await screen.findByRole('heading', { name: /Accessibility & Keyboard Shortcuts/i })).toBeInTheDocument();
  fireEvent.click(screen.getByLabelText(/High-contrast theme/i));
  expect(document.documentElement.classList.contains('a11y-high-contrast')).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: /Close accessibility modal/i }));

  // Phase 4: Intelligence & plugins
  fireEvent.click(screen.getByRole('link', { name: 'Intelligence & plugins' }));
  expect(await screen.findByRole('heading', { name: 'Hardware anomaly detection' })).toBeInTheDocument();
  expect(await screen.findByText('OS Load & Uptime Sensors')).toBeInTheDocument();
  await waitFor(() => expect(screen.getByText('1.42')).toBeInTheDocument());
}, 20000);
