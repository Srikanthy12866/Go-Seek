const overviewMenu = require('../../../menus/overview.cjs');
const computeMenu = require('../../../menus/compute.cjs');
const applicationsMenu = require('../../../menus/applications.cjs');
const memoryMenu = require('../../../menus/memory.cjs');
const boardMenu = require('../../../menus/board.cjs');
const displayMenu = require('../../../menus/display.cjs');
const storageMenu = require('../../../menus/storage.cjs');
const connectivityMenu = require('../../../menus/connectivity.cjs');
const devicesMenu = require('../../../menus/devices.cjs');

/**
 * Collects static & semi-static hardware inventory.
 * Called once on UtilityProcess startup and on explicit manual refresh
 * (or targeted event-driven refreshes like power/network/USB changes).
 */
async function collectFullInventory() {
  const [
    overviewData,
    computeData,
    applicationsData,
    memoryData,
    boardData,
    displayData,
    storageData,
    connectivityData,
    devicesData,
  ] = await Promise.all([
    overviewMenu.getOverviewData(),
    computeMenu.getComputeData(),
    applicationsMenu.getApplicationsData(),
    memoryMenu.getMemoryData(),
    boardMenu.getBoardData(),
    displayMenu.getDisplayData(),
    storageMenu.getStorageData(),
    connectivityMenu.getConnectivityData(),
    devicesMenu.getDevicesData(),
  ]);

  return {
    runtime: 'desktop',
    capturedAt: Date.now(),
    platform: overviewData.platform,
    operatingSystem: overviewData.operatingSystem,
    architecture: overviewData.architecture,
    soc: computeData.soc,
    cpu: computeData.cpu,
    cpuInventory: computeData.cpuInventory,
    bench: {
      singleThread: null,
      multiThread: null,
      referenceComparison: null,
      stressTest: null,
    },
    applicationsSupported: applicationsData.applicationsSupported,
    applications: applicationsData.applications,
    graphics: computeData.graphics,
    memory: memoryData.memory,
    system: boardData.system,
    mainboard: boardData.mainboard,
    bios: boardData.bios,
    display: displayData.display,
    storage: storageData.storage,
    storageIO: storageData.storageIO,
    network: connectivityData.network,
    networkTraffic: connectivityData.networkTraffic,
    usb: devicesData.usb,
    pci: devicesData.pci,
    battery: devicesData.battery,
    sensors: devicesData.sensors,
    staticTelemetry: {
      ...(boardData.staticTelemetry || {}),
      ...(displayData.staticTelemetry || {}),
      ...(computeData.staticTelemetry || {}),
      ...(devicesData.staticTelemetry || {}),
    },
    dynamicTelemetry: {
      ...(boardData.dynamicTelemetry || {}),
      ...(computeData.dynamicTelemetry || {}),
      ...(memoryData.dynamicTelemetry || {}),
      ...(storageData.dynamicTelemetry || {}),
      ...(connectivityData.dynamicTelemetry || {}),
      ...(devicesData.dynamicTelemetry || {}),
      fans: devicesData.sensors?.fans || devicesData.dynamicTelemetry?.fans || [],
    },
  };
}

/**
 * Refreshes a single inventory section (`devices`, `connectivity`, `display`, or `applications`) on demand.
 * @param {string} section - Target section identifier.
 * @returns {Promise<object|null>} Partial snapshot patch for the section, or `null` if unrecognized.
 */
async function refreshTargetedSection(section) {
  switch (section) {
    case 'devices': {
      const d = await devicesMenu.getDevicesData();
      return { usb: d.usb, pci: d.pci, battery: d.battery, sensors: d.sensors };
    }
    case 'connectivity': {
      const c = await connectivityMenu.getConnectivityData();
      return { network: c.network, networkTraffic: c.networkTraffic };
    }
    case 'display': {
      const d = await displayMenu.getDisplayData();
      return { display: d.display };
    }
    case 'applications': {
      const a = await applicationsMenu.getApplicationsData();
      return { applicationsSupported: a.applicationsSupported, applications: a.applications };
    }
    default:
      return null;
  }
}

module.exports = { collectFullInventory, refreshTargetedSection };
