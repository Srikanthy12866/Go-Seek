# Go-Seek: Maximum Desktop Parameters Plan

## Overview
This plan identifies all available hardware parameters from the Electron collectors that can be added to the Go-Seek desktop application. The goal is to surface as many desktop-hardware-details as possible.

## Current Data Flow

### Electron Collectors (already implemented)
1. **`electron/main.cjs`** - `getHardwareSnapshot()` aggregates data from all menu modules
2. **`electron/menus/compute.cjs`** - `getComputeData()`: CPU, GPU, memory benchmarks
3. **`electron/menus/board.cjs`** - `getBoardData()`: System, mainboard, BIOS, power supplies
4. **`electron/menus/display.cjs`** - `getDisplayData()`: Graphics, displays, DRM connectors
5. **`electron/menus/storage.cjs`** - `getStorageData()`: Disks, filesystems, storage I/O
6. **`electron/menus/devices.cjs`** - `getDevicesData()`: USB, PCI, battery, sensors (fans)
7. **`electron/menus/connectivity.cjs`** - `getConnectivityData()`: Network interfaces, traffic
8. **`electron/menus/overview.cjs`** - `getOverviewData()`: Basic OS/platform info

### React UI (currently displays select parameters)
- `src/context/HardwareContext.js` - polls snapshot every second
- `src/App.js` - sidebar navigation, parameter search
- `src/pages/ComputePage.js` - main display with many panels
- `src/lib/searchParameters.js` - search/filter through snapshot

## Available Parameters by Category

### 1. CPU Parameters (from `compute.cjs`)
**Currently displayed:** logicalCores, physicalCores, averageSpeedGhz, utilizationPercent, temperatureC, governor, instructions, cacheInstances

**Additional available from systeminformation + sysfs:**
- `cpu.currentMhz` - current frequency (Windows: calculated, Linux: from `/sys`)
- `cpu.minimumMhz` / `cpu.maximumMhz` - min/max frequency
- `cpu.microcodeRevision` - microcode version
- `cpu.id` - CPUID decoding (family/model/stepping/extended)
- `cpu.architecture` / `cpu.operationModes` / `cpu.byteOrder`
- `cpu.vendorId` / `cpu.family` / `cpu.model` / `cpu.stepping`
- `cpu.bogoMips` - MIPS rating
- `cpu.virtualization` / `cpu.hypervisorVendor`
- `cpu.threadsPerCore` / `cpu.coresPerSocket` / `cpu.sockets`
- `cpu.numaNodes` / `cpu.numaCpuMap` - NUMA topology
- `cpu.caches` - L1d, L1i, L2, L3 cache sizes
- `cpu.cacheInstances` - detailed cache topology (level, type, ways, line size, shared CPUs)
- `cpu.perCoreUtilizationPercent` - per-core utilization
- `cpu.perCoreTemperatureC` - per-core temperatures
- `cpu.governor` - CPU governor (Linux: "performance", "powersave", etc.)
- `cpu.energyPreference` - EPP value
- `cpu.pmuEvents` - performance monitoring unit events
- `cpu.current` - per-core current speeds (dynamic)
- `cpu.averageSpeedGhz` - already displayed
- `cpu.minSpeedGhz` / `cpu.maxSpeedGhz` - min/max supported speeds

### 2. GPU Parameters (from `compute.cjs`)
**Currently displayed:** graphics array with model, vendor, VRAM, clocks, driver, temperature, BIOS, shaders/TMUs/ROPs, memory type/bus width

**Additional available:**
- `gpu.vendor` / `gpu.subVendor` - already partially displayed
- `gpu.pciID` - PCI identifier
- `gpu.bus` - PCI bus address
- `gpu.codeName` - GPU architecture codename
- `gpu.technology` - manufacturing process (e.g., "10 nm")
- `gpu.dieSize` - die size in mm²
- `gpu.transistorCount` - number of transistors
- `gpu.releaseDate` - GPU release date
- `gpu.shaders` - shader core count
- `gpu.tmus` - texture mapping unit count
- `gpu.rops` - render output unit count
- `gpu.memoryType` - VRAM type (DDR3, GDDR5, GDDR6, etc.)
- `gpu.memoryBusWidthBits` - memory bus width in bits
- `gpu.shaderClockMhz` - shader clock frequency
- `gpu.biosVersion` - GPU BIOS version
- `gpu.vram` - total video memory in MB
- `gpu.vramDynamic` - dynamic VRAM allocation
- `gpu.vramUsedBytes` - used VRAM (from dynamicTelemetry)
- `gpu.vramTotalBytes` - total VRAM (from dynamicTelemetry)
- `gpu.temperatureGpu` - GPU die temperature
- `gpu.fanRpm` - GPU fan speed (from dynamicTelemetry)
- `gpu.pwmDutyPercent` - GPU fan PWM duty cycle (from dynamicTelemetry)
- `gpu.controllerType` - integrated/discrete
- `gpu.displayPrimary` - primary display flag
- `gpu.hdmiVersion` - HDMI support
- `gpu.supports3D` - 3D graphics support
- `gpu.napiAccelerators` - NPU/AI engine count (from staticTelemetry)
- `gpu.migSlices` - MIG slices (from staticTelemetry)

### 3. System/Mainboard Parameters (from `board.cjs`)
**Currently displayed:** system manufacturer/model, mainboard manufacturer/model/chipset, BIOS vendor/version

**Additional available:**
- `system.manufacturer` / `system.model` / `system.version` / `system.sku` - already partially
- `system.virtual` - whether running in VM
- `system.virtualHost` - virtual host info
- `baseboard.manufacturer` / `baseboard.model` / `baseboard.version` - already partially
- `baseboard.chipset` - chipset model
- `baseboard.southbridge` - southbridge controller
- `baseboard.lpcio` - LPC controller
- `baseboard.hostBridges` - PCI host bridges
- `bios.vendor` / `bios.version` / `bios.releaseDate` / `bios.revision` / `bios.language` - already partially
- `bios.bootMode` - UEFI vs Legacy
- `powerSupplies` - AC adapter status, battery info
  - `powerSupplies[0].name` / `.type` / `.status` / `.online`
  - `powerSupplies[1].name` / `.status`
- `staticTelemetry`:
  - `kernelRelease` - OS kernel version
  - `deviceTreeModel` - device tree model (Linux)
  - `secureBoot` - Secure Boot status
  - `tpmVersion` - TPM version
  - `tpmPcrBanks` - TPM PCR banks
  - `ipmiPresent` - IPMI availability
  - `acpiTables` - ACPI tables present
  - `chassisType` - chassis form factor
  - `boardAssetTag` - board asset tag/SERIAL
  - `wakeupSources` - wake capabilities

### 4. Display/Monitor Parameters (from `display.cjs`)
**Currently displayed:** display model, resolution, refresh rate, DRM connectors, backlights, audio cards/codecs

**Additional available:**
- `graphics.displays` - display details (model, main, builtin, connection, resolutionX/Y, currentRefreshRate, pixelDepth) - already partially
- `staticTelemetry.drmConnectors` - DRM connector details:
  - `connector` name (e.g., "eDP-1 (Internal Display)")
  - `status` (connected/disconnected)
  - `enabled` status
  - `nativeMode` (resolution@refresh)
  - `edidBytes` - EDID data size
- `staticTelemetry.backlights` - backlight details:
  - `name` (e.g., "intel_backlight")
  - `actual` brightness (0-255)
  - `max` max brightness
- `staticTelemetry.audioCards` - audio card names
- `staticTelemetry.audioCodecs` - audio codec details:
  - `card` identifier
  - `codec` name (e.g., "Realtek ALC3204")
  - `vendorId` (hex)
  - `subsystemId` (hex)

### 5. Storage Parameters (from `storage.cjs`)
**Currently displayed:** disks (name, vendor, type, size, firmware, interface, smartStatus, temperature), filesystems, storage I/O throughput

**Additional available:**
- `storage.disks`:
  - `disk.name` - device name (e.g., "/dev/sda")
  - `disk.vendor` - manufacturer
  - `disk.type` - HDD/SSD/NVMe/RAM
  - `disk.size` - total size
  - `disk.firmwareRevision` - firmware version
  - `disk.interfaceType` - SATA/SAS/NVMe/USB
  - `disk.smartStatus` - SMART health status
  - `disk.temperature` - disk temperature in °C
- `storage.devices`:
  - `device.model` - device model
  - `device.type` - device type
  - `device.size` - size in bytes
  - `device.physical` - whether physical disk
  - `device.protocol` - interface protocol
  - `device.removable` - whether removable
- `storage.filesystems`:
  - `fsItem.type` - filesystem type (ext4, ntfs, etc.)
  - `fsItem.size` - total size
  - `fsItem.used` - used space
  - `fsItem.available` - available space
  - `fsItem.use` - usage percentage
  - `fsItem.rw` - read/write metrics
- `storage.storageIO`:
  - `readBytesPerSecond` - read throughput
  - `writeBytesPerSecond` - write throughput
- `storage.dynamicTelemetry.blockQueues`:
  - per-device: scheduler, queueDepth, rotational, physicalBlockSize, logicalBlockSize
  - `bytesRead` / `bytesWritten` per device
- `storage.dynamicTelemetry.nvmeControllers`:
  - `controller.model` - NVMe model
  - `controller.state` - drive state
  - `controller.powerState` - power state

### 6. Network/Connectivity Parameters (from `connectivity.cjs`)
**Currently displayed:** network interfaces (iface, type, speed, mtu), network traffic (rx/tx bytes/sec)

**Additional available:**
- `network` interface details:
  - `iface` - interface name (e.g., "eth0", "Wi-Fi")
  - `type` - connection type (ethernet/wifi/bluetooth)
  - `default` - whether default route
  - `operstate` - operational state (up/down)
  - `duplex` - network duplex (full/half)
  - `speed` - link speed in Mbps
  - `mtu` - maximum transmission unit
  - `internal` - internal virtual interface
  - `virtual` - whether virtual
- `networkTraffic`:
  - per-interface: `operstate`, `rx_sec` (bytes/sec received), `tx_sec` (bytes/sec transmitted)
- `dynamicTelemetry.netExtended` (Linux only) - extended stats:
  - `iface` - interface name
  - `carrier` - link carrier (0/1)
  - `carrierChanges` - carrier changes count
  - `txQueueLen` - transmit queue length
  - `addrAssignType` - address assignment type
  - `rxFifoErrors` - RX FIFO error count
  - `txFifoErrors` - TX FIFO error count
  - `rxDropped` - dropped packets RX
  - `txDropped` - dropped packets TX
  - `sriovTotalVfs` - SR-IOV total VFs
  - `sriovNumVfs` - SR-IOV active VFs
  - `ptpClocks` - PTP clock directories

### 7. Devices/Peripheral Parameters (from `devices.cjs`)
**Currently displayed:** USB devices, PCI devices, battery, fans/sensors

**Additional available:**
- `usb` devices:
  - `bus` - USB bus number
  - `name` - device description
  - `type` - device type
  - `manufacturer` - device manufacturer
  - `vendor` - vendor ID
  - `removable` - whether removable
  - `maxPower` - max power in mA
- `pci` devices (Linux: from sysfs, Windows: hardcoded, macOS: hardcoded):
  - `address` - PCI bus:device:function
  - `classCode` - PCI class code
  - `vendorId` / `deviceId` - IDs
  - `subsystemVendorId` / `subsystemDeviceId` - subsystem IDs
  - `aerCorrectable` / `aerNonFatal` / `aerFatal` - error reporting
  - `linkSpeed` - current link speed (e.g., "PCIe 3.0 (8.0 GT/s)")
  - `linkWidth` - current link width (e.g., "x16")
- `battery`:
  - `hasBattery` - whether device has battery
  - `isCharging` - charging status
  - `designedCapacity` - designed capacity
  - `maxCapacity` - maximum capacity
  - `currentCapacity` - current charge
  - `capacityUnit` - unit (Wh, mAh, etc.)
  - `voltage` - voltage
  - `percent` - charge percentage
  - `timeRemaining` - estimated time remaining
  - `acConnected` - whether AC power connected
- `sensors.fans`:
  - `controller` - hwmon chip name
  - `label` - fan label
  - `rpm` - fan speed in RPM
  - `pwmDutyPercent` - PWM duty cycle (0-100%)
  - `controller` - hwmon controller name
- Linux extended staticTelemetry:
  - `cxlDevs` - CXL (Compute Express Link) devices
  - `iommuGroupCount` - IOMMU group count
  - `i2cBuses` - I2C bus names
  - `spiDevices` - SPI device names
  - `spiMasters` - SPI master names
  - `uartPorts` - UART port names
  - `gpioChips` - GPIO chip names
  - `watchdogDevs` - watchdog timer names
  - `clocksourceCurrent` - current clock source
  - `clocksourceAvailable` - available clock sources

### 8. Applications/Processes (from `applications.cjs`)
**Currently displayed:** none in main UI (separate tab could be added)

**Available data per process:**
- `pid` - process ID
- `name` - process name
- `cpuPercent` - CPU percentage
- `memoryPercent` - memory percentage
- `residentBytes` - resident memory in bytes
- `state` - process state (running, sleeping, etc.)
- `started` - start time/timestamp
- `childProcessCount` - number of child processes

### 9. Telemetry/History (from `HardwareContext.js`)
**Currently displayed:** frequency history (last 61 samples)

**Available:**
- `frequencyHistory` array with: `capturedAt` timestamps, `frequency` (CPU speed), `utilization` (CPU %)

## Implementation Roadmap

### Phase 1: Immediate Additions (already available in collectors)
1. Add per-core CPU temperatures to `ComputePage.js`
2. Add GPU fan speed and PWM duty cycle from `dynamicTelemetry`
3. Add disk temperature from `storage.disks.temperature`
4. Add SMART status from `storage.disks.smartStatus`
5. Add network interface duplex and MTU
6. Add CPU min/max speed GHz to metric strip

### Phase 2: Extended Parameters
1. Add per-CPU frequency governor display
2. Add CPU extended family/model/stepping details
3. Add GPU code name, technology, die size, transistor count
4. Add display EDID bytes and connector detailed info
5. Add storage interface type and SMART status
6. Add fan PWM duty cycle and labels

### Phase 3: Full Telemetry
1. Add process list with CPU/memory usage (Applications tab)
2. Add kernel/module information
3. Add ACPI/DMIDetailed system information
4. Add IOMMU, CXL, PCIe link generation details
5. Add comprehensive sensor data (temperature zones, thermal throttling)

### Phase 4: Search & Filter Enhancements
1. Update `searchParameters.js` to handle new parameter types
2. Add boolean/number range search support
3. Add route mapping for new parameter categories
4. Enhance formatters for new data types

## Key Files to Modify

1. **`electron/menus/compute.cjs`** - Add more CPU/GPU fields to return objects
2. **`electron/menus/board.cjs`** - Add more system/mainboard/BIOS fields
3. **`electron/menus/display.cjs`** - Add more display/audio codec fields
4. **`electron/menus/storage.cjs`** - Add more disk/storage fields
5. **`electron/menus/devices.cjs`** - Add more USB/PCI/fan fields
6. **`electron/menus/connectivity.cjs`** - Add more network extended fields
7. **`electron/menus/applications.cjs`** - Add process data collection
8. **`src/pages/ComputePage.js`** - Add new DataRows/panels for each parameter
9. **`src/lib/formatters.js`** - Add formatters for new data types (voltages, temperatures, frequencies)
10. **`src/lib/searchParameters.js`** - Enhance search if needed for new parameter names
11. **`src/App.js`** - May need sidebar section if adding new major category

## Constraints & Considerations

### Browser vs. Desktop
- **Browser-only**: Most parameters from `readHardware.js` (browser APIs limited)
- **Desktop-only**: All Electron collectors (`systeminformation` + sysfs/registry) provide full data
- Must gate display behind `hardware.runtime === 'desktop'` check

### Performance
- Polling all available data every second may impact performance
- Consider making some data optional or refresh-less
- Dynamic telemetry (fans, clocks) may change frequently

### Data Availability
- Windows, Linux, macOS each support different subsets
- Some data requires root/admin privileges (SMART, thermal zones, etc.)
- VM environments may report limited/emulated data

### UI/UX
- Too many parameters = cluttered interface
- Consider collapsible sections or tabs
- Search functionality helps users find specific parameters
- Tool tips can explain what each parameter means

## Sample Implementation Pattern

For each new parameter, follow this pattern:

1. **Collector** (`electron/menus/*.cjs`): Add field to return object
2. **Context/Snapshot** (`electron/main.cjs`): Ensure field passed through `getHardwareSnapshot()`
3. **UI** (`src/pages/ComputePage.js`): Add `DataRow` with label/value in appropriate panel
4. **Formatter** (`src/lib/formatters.js`): Add formatter if needed (e.g., `formatFrequency`, `formatOptional`)
5. **Search** (`src/lib/searchParameters.js`): Ensure parameter name is searchable if needed