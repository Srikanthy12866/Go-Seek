# Go-Seek: Currently Displayed Hardware Parameters (as of 2026-12-20)

Based on reviewing all code files, here's a summary of hardware parameters currently being displayed in the UI:

## ComputePage.js - Currently Displayed
### Processor Section (lines 38-124):
- Processor name/specification (soc.name)
- Code name (soc.codeName) ✓
- Vendor/package (soc.manufacturer · soc.socket) ✓
- Manufacturing process (soc.processNode) ✓
- Max TDP (soc.maxTdpWatts) ✓
- Family/model/stepping ✓
- Extended family/extended model/base model ✓
- Revision/voltage ✓
- Multiplier ✓
- Bus speed (soc.busSpeedMhz) ✓
- Platform link ✓
- CPU architecture/operation modes ✓
- Vendor ID/byte order ✓
- Cores/threads ✓
- Socket topology ✓
- NUMA nodes/BogoMIPS ✓
- Virtualization/hypervisor ✓
- Min/current/max clock ✓
- Frequency governor ✓
- Current per-core frequency ✓
- Performance/efficiency cores ✓
- Big.LITTLE/DynamIQ core clusters ✓
- Logical core/SMT topology ✓
- CPU core online/offline state ✓
- Base vs boost frequency ✓
- Supported instructions ✓
- Hardware vulnerability mitigations ✓
- Branch prediction & mispredicts (PMU) ✓
- IPC counters ✓

### Cache Section (lines 69-76):
- L1 data/instruction ✓
- L2 cache ✓
- L3 cache ✓
- Cache topology summary ✓
- NUMA CPU map ✓
- Cache associativity/line size (cacheInstances) ✓

### Graphics Section (lines 78-100):
- GPU model/vendor/VRAM ✓
- Bus/PCI ID ✓
- Core/memory clock ✓
- Driver/temperature ✓
- GPU code name ✓
- GPU technology/die size ✓
- Transistor count/release date ✓
- Shaders/TMUs/ROPs ✓
- Memory type/bus width ✓
- Shader clock ✓
- GPU BIOS version ✓
- VRAM allocation/bandwidth ✓
- GPU TDP/power draw ✓
- GPU thermal sensors ✓
- PCIe link generation & width ✓
- GPU fan speed & PWM duty cycle ✓
- NPU/AI engine ✓
- Video encoder/decoder engines ✓
- MIG slices ✓

### Firmware & Sensors Section (lines 102-113):
- CPU microcode revision ✓
- CPU temperature ✓
- Per-core temperatures ✓
- Die/board thermal zones ✓
- Thermal trip points/actions ✓
- Thermal cooling device states ✓
- Thermal throttling events ✓
- Core/rail voltages ✓
- Fan speeds & PWM duty cycles ✓

### CPU Power & C-States Section (lines 114-123):
- Active scaling governor & driver ✓
- CPU Speed Shift/HWP limits ✓
- Energy Performance Preference (EPP) ✓
- Deep sleep C-state residency ✓
- C-state latency thresholds ✓
- Intel RAPL package energy ✓
- DRAM subsystem RAPL energy ✓
- CPU under-voltage/overclocking offsets ✓
- Clock tree/system clocksource ✓

### CPU Benchmark Section (lines 125-130):
- Single-thread score ✓
- Multi-thread score ✓
- Reference CPU comparison ✓
- Stress test ✓

## BoardPage.js - Currently Displayed
### System & Mainboard (lines 24-33):
- System manufacturer/model ✓
- Mainboard manufacturer/model ✓
- Board version ✓
- Maximum memory/slots ✓
- PCI host bridge IDs ✓
- Chipset ✓
- Southbridge ✓
- LPCIO controller ✓
- Virtual machine status ✓

### BIOS / Firmware (lines 35-43):
- Vendor ✓
- Version/revision ✓
- Release date/language ✓
- Boot mode ✓
- UEFI Secure Boot state ✓
- Kernel & device tree config ✓
- ACPI firmware table dumps ✓
- Motherboard serial/asset tag ✓
- System wake-up sources (ACPI) ✓

### Platform Security & BMC (lines 46-52):
- TPM 2.0 chip presence/version ✓
- Platform trust chain (PCR banks) ✓
- BMC IP ✓
- IPMI SDR ✓
- Chassis intrusion sensor ✓
- Redundant PSU status ✓

### Graphics Interface (lines 54-60):
- GPU bus ✓
- Current PCIe link ✓
- Maximum PCIe link ✓

## DisplayPage.js - Currently Displayed
### Browser/Viewport (lines 21-35):
- Screen resolution ✓
- Available area ✓
- Browser viewport ✓
- Pixel density ✓
- Color depth ✓
- Orientation ✓

### Input capabilities (lines 30-34):
- Touch points ✓
- Pointer capabilities ✓
- Reduced motion ✓

### Displays Section (lines 39-44):
- Display model ✓
- Resolution ✓
- Refresh rate ✓
- Connection type ✓

### Connectors, Backlight & Audio (lines 45-50):
- Display EDID & native resolution ✓
- Display connector link state ✓
- Hardware backlight brightness ✓
- Audio DAC/codec identification ✓

## StoragePage.js - Currently Displayed
### Physical storage (lines 25-32):
- Drive vendor/name/type ✓
- Media/interface ✓
- Capacity/temperature ✓
- Firmware/health ✓

### Filesystem capacity (lines 34-40):
- Volume type ✓
- Used/available ✓
- Capacity/utilization ✓

### Storage subsystem & queue telemetry (lines 41-51):
- NVMe composite/sensor temp ✓
- NVMe percentage used/flash wear ✓
- Available spare/reserve blocks ✓
- Data units read/written ✓
- Media/data integrity errors ✓
- Unsafe shutdown counter ✓
- HW power state latency table ✓
- I/O scheduler/queue depth ✓
- SSD rotational flag ✓
- Hardware sector/block geometry ✓

## DevicesPage.js - Currently Displayed
### USB devices (lines 26-34):
- USB host controller speed ✓
- USB device negotiated speeds ✓
- Thunderbolt/USB4 domain topology ✓
- USB device name/type ✓
- Manufacturer/bus ✓
- Power/removable ✓

### PCI devices & battery (lines 36-44):
- PCI device vendorId/deviceId ✓
- Class/subsystem ✓
- Battery present/charging ✓
- Battery capacity ✓
- Power source ✓
- Estimated time remaining ✓

### PCIe interconnects & fabrics (lines 46-55):
- PCIe link speed/width ✓
- PCIe correctable/uncorrectable errors ✓
- PCIe MPS/MRR ✓
- PCIe ASPM power state ✓
- CXL memory device status ✓
- IOMMU groups ✓

### Embedded interfaces & sensors (lines 57-63):
- I2C/Serial buses ✓
- Hardware interrupts ✓
- HPET ✓
- RTC battery ✓
- Embedded Controller ✓
- Fan telemetry ✓

## ConnectivityPage.js - Currently Displayed
### Network links (lines 40-48):
- Adapter type/default route ✓
- Link state/speed ✓
- Duplex/MTU ✓
- Aggregate receive/transmit ✓

### PHY telemetry, offload & SR-IOV (lines 49-58):
- Auto-negotiation status ✓
- Physical carrier/link flaps ✓
- Hardware RX/TX queue ✓
- Hardware offload features ✓
- SFP/QSFP transceiver optical power ✓
- Hardware timestamping (PTP) ✓
- Hardware MAC assignment type ✓
- DMA buffer/FIFO drop counters ✓
- SR-IOV ✓

### Link privacy (lines 60-62):
- Privacy note ✓

## ApplicationsPage.js - Currently Displayed
- Application name ✓
- PID ✓
- CPU utilization bar/percentage ✓
- Memory usage bar/percentage + bytes ✓
- Process state ✓
- Child process count ✓

---
Note: The desktop app already collects and displays a substantial number of hardware parameters across all categories. Additional parameters could be added but many are already surfaced.