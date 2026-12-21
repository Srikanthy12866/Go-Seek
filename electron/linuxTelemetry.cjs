const fs = require('node:fs/promises');
const path = require('node:path');
const { isLinux, readSafely } = require('./platform.cjs');

/**
 * Reads static Linux compute capabilities (NPU accelerators, NVIDIA MIG slices, MSR access).
 * @returns {Promise<object>} Static compute telemetry or `{}` on non-Linux.
 */
async function readComputeStaticTelemetry() {
  if (!isLinux) return {};

  const [npuAccelerators, migSlices, msrAccess] = await Promise.all([
    readSafely(() => fs.readdir('/sys/class/accel'), []),
    readSafely(() => fs.readdir('/dev/nvidia-caps'), []),
    readSafely(() => fs.access('/dev/cpu/0/msr').then(() => 'Present (/dev/cpu/0/msr)'), null),
  ]);

  return {
    npuAccelerators,
    migSlices,
    msrAccess,
  };
}

/**
 * Reads dynamic Linux compute telemetry (cpuidle states, Intel RAPL energy, thermal zones, hwmon, GPU DRM).
 * @returns {Promise<object>} Dynamic compute telemetry or `{}` on non-Linux.
 */
async function readComputeDynamicTelemetry() {
  if (!isLinux) return {};

  const [
    cpuidleStates, raplPkgUj, raplDramUj, coreThrottle, pkgThrottle,
    thermalZones, coolingDevices, hwmonVoltages, gpuHwmon,
  ] = await Promise.all([
    readSafely(async () => {
      const states = (await fs.readdir('/sys/devices/system/cpu/cpu0/cpuidle')).filter((s) => /^state\d+$/.test(s));
      return Promise.all(states.map(async (s) => {
        const dir = path.join('/sys/devices/system/cpu/cpu0/cpuidle', s);
        const [name, latency, time] = await Promise.all([
          readSafely(() => fs.readFile(path.join(dir, 'name'), 'utf8').then((v) => v.trim()), s),
          readSafely(() => fs.readFile(path.join(dir, 'latency'), 'utf8').then((v) => Number(v.trim())), null),
          readSafely(() => fs.readFile(path.join(dir, 'time'), 'utf8').then((v) => Number(v.trim())), null),
        ]);
        return { name, latencyUs: latency, residencyUs: time };
      }));
    }, []),
    readSafely(() => fs.readFile('/sys/class/powercap/intel-rapl/intel-rapl:0/energy_uj', 'utf8').then((v) => Number(v.trim())), null),
    readSafely(() => fs.readFile('/sys/class/powercap/intel-rapl/intel-rapl:0:0/energy_uj', 'utf8').then((v) => Number(v.trim())), null),
    readSafely(() => fs.readFile('/sys/devices/system/cpu/cpu0/thermal_throttle/core_throttle_count', 'utf8').then((v) => Number(v.trim())), null),
    readSafely(() => fs.readFile('/sys/devices/system/cpu/cpu0/thermal_throttle/package_throttle_count', 'utf8').then((v) => Number(v.trim())), null),
    readSafely(async () => {
      const zones = (await fs.readdir('/sys/class/thermal')).filter((z) => /^thermal_zone\d+$/.test(z));
      return Promise.all(zones.map(async (z) => {
        const dir = path.join('/sys/class/thermal', z);
        const [type, tempRaw, files] = await Promise.all([
          readSafely(() => fs.readFile(path.join(dir, 'type'), 'utf8').then((v) => v.trim()), z),
          readSafely(() => fs.readFile(path.join(dir, 'temp'), 'utf8').then((v) => Number(v.trim())), null),
          readSafely(() => fs.readdir(dir), []),
        ]);
        const tripFiles = files.filter((f) => /^trip_point_\d+_temp$/.test(f)).slice(0, 4);
        const trips = await Promise.all(tripFiles.map(async (tf) => {
          const idx = tf.match(/\d+/)?.[0];
          const [tVal, tType] = await Promise.all([
            readSafely(() => fs.readFile(path.join(dir, tf), 'utf8').then((v) => Number(v.trim())), null),
            readSafely(() => fs.readFile(path.join(dir, `trip_point_${idx}_type`), 'utf8').then((v) => v.trim()), null),
          ]);
          return Number.isFinite(tVal) && tVal > 0 ? `${tType || 'trip'}: ${(tVal / 1000).toFixed(0)} °C` : null;
        }));
        return {
          zone: z,
          type,
          tempC: Number.isFinite(tempRaw) ? Number((tempRaw / 1000).toFixed(1)) : null,
          trips: trips.filter(Boolean),
        };
      }));
    }, []),
    readSafely(async () => {
      const devs = (await fs.readdir('/sys/class/thermal')).filter((c) => /^cooling_device\d+$/.test(c)).slice(0, 12);
      return Promise.all(devs.map(async (c) => {
        const dir = path.join('/sys/class/thermal', c);
        const [type, cur, max] = await Promise.all([
          readSafely(() => fs.readFile(path.join(dir, 'type'), 'utf8').then((v) => v.trim()), c),
          readSafely(() => fs.readFile(path.join(dir, 'cur_state'), 'utf8').then((v) => Number(v.trim())), null),
          readSafely(() => fs.readFile(path.join(dir, 'max_state'), 'utf8').then((v) => Number(v.trim())), null),
        ]);
        return { device: c, type, curState: cur, maxState: max };
      }));
    }, []),
    readSafely(async () => {
      const hwmons = await fs.readdir('/sys/class/hwmon');
      const rails = [];
      for (const h of hwmons) {
        const dir = path.join('/sys/class/hwmon', h);
        const [name, files] = await Promise.all([
          readSafely(() => fs.readFile(path.join(dir, 'name'), 'utf8').then((v) => v.trim()), h),
          readSafely(() => fs.readdir(dir), []),
        ]);
        for (const f of files.filter((x) => /^in\d+_input$/.test(x)).slice(0, 6)) {
          const mv = await readSafely(() => fs.readFile(path.join(dir, f), 'utf8').then((v) => Number(v.trim())), null);
          if (Number.isFinite(mv)) rails.push(`${name} ${f.replace('_input', '')}: ${(mv / 1000).toFixed(3)} V`);
        }
      }
      return rails;
    }, []),
    readSafely(async () => {
      const cards = (await fs.readdir('/sys/class/drm')).filter((n) => /^card\d+$/.test(n));
      return Promise.all(cards.map(async (card) => {
        const devDir = path.join('/sys/class/drm', card, 'device');
        const [vramUsed, vramTotal, hwmons] = await Promise.all([
          readSafely(() => fs.readFile(path.join(devDir, 'mem_info_vram_used'), 'utf8').then((v) => Number(v.trim())), null),
          readSafely(() => fs.readFile(path.join(devDir, 'mem_info_vram_total'), 'utf8').then((v) => Number(v.trim())), null),
          readSafely(() => fs.readdir(path.join(devDir, 'hwmon')), []),
        ]);
        let powerWatts = null;
        let pwm = null;
        let fanRpm = null;
        if (hwmons.length) {
          const hDir = path.join(devDir, 'hwmon', hwmons[0]);
          const [pUw, pwmVal, fanVal] = await Promise.all([
            readSafely(() => fs.readFile(path.join(hDir, 'power1_input'), 'utf8').then((v) => Number(v.trim())), null),
            readSafely(() => fs.readFile(path.join(hDir, 'pwm1'), 'utf8').then((v) => Number(v.trim())), null),
            readSafely(() => fs.readFile(path.join(hDir, 'fan1_input'), 'utf8').then((v) => Number(v.trim())), null),
          ]);
          if (Number.isFinite(pUw)) powerWatts = Number((pUw / 1e6).toFixed(2));
          if (Number.isFinite(pwmVal)) pwm = Math.round((pwmVal / 255) * 100);
          if (Number.isFinite(fanVal)) fanRpm = fanVal;
        }
        return { card, vramUsedBytes: vramUsed, vramTotalBytes: vramTotal, powerWatts, pwmDutyPercent: pwm, fanRpm };
      }));
    }, []),
  ]);

  return {
    cpuidleStates,
    raplPackageJoules: Number.isFinite(raplPkgUj) ? Number((raplPkgUj / 1e6).toFixed(2)) : null,
    raplDramJoules: Number.isFinite(raplDramUj) ? Number((raplDramUj / 1e6).toFixed(2)) : null,
    coreThrottleCount: coreThrottle,
    packageThrottleCount: pkgThrottle,
    thermalZones,
    coolingDevices,
    hwmonVoltages,
    gpuHwmon,
  };
}

/**
 * Reads static Linux device telemetry (USB root hubs/speeds, Thunderbolt, RTC, chassis intrusion sensors).
 * @returns {Promise<object>} Static device telemetry or `{}` on non-Linux.
 */
async function readDevicesStaticTelemetry() {
  if (!isLinux) return {};

  const [
    usbRootHubs, usbDevSpeeds, thunderboltDevs, rtcInfo, intrusionAlarms,
  ] = await Promise.all([
    readSafely(async () => {
      const entries = (await fs.readdir('/sys/bus/usb/devices')).filter((n) => /^usb\d+$/.test(n));
      return Promise.all(entries.map(async (bus) => {
        const dir = path.join('/sys/bus/usb/devices', bus);
        const [speed, version, product] = await Promise.all([
          readSafely(() => fs.readFile(path.join(dir, 'speed'), 'utf8').then((v) => v.trim()), null),
          readSafely(() => fs.readFile(path.join(dir, 'version'), 'utf8').then((v) => v.trim()), null),
          readSafely(() => fs.readFile(path.join(dir, 'product'), 'utf8').then((v) => v.trim()), null),
        ]);
        return { bus, speedMbps: speed, version, product };
      }));
    }, []),
    readSafely(async () => {
      const entries = (await fs.readdir('/sys/bus/usb/devices')).filter((n) => /^\d+-[\d.]+$/.test(n));
      return Promise.all(entries.slice(0, 24).map(async (id) => {
        const dir = path.join('/sys/bus/usb/devices', id);
        const [speed, maxPower, product] = await Promise.all([
          readSafely(() => fs.readFile(path.join(dir, 'speed'), 'utf8').then((v) => v.trim()), null),
          readSafely(() => fs.readFile(path.join(dir, 'bMaxPower'), 'utf8').then((v) => v.trim()), null),
          readSafely(() => fs.readFile(path.join(dir, 'product'), 'utf8').then((v) => v.trim()), null),
        ]);
        return { id, speedMbps: speed, maxPower, product };
      }));
    }, []),
    readSafely(() => fs.readdir('/sys/bus/thunderbolt/devices'), []),
    readSafely(async () => {
      const [name, date, time, wakealarm] = await Promise.all([
        readSafely(() => fs.readFile('/sys/class/rtc/rtc0/name', 'utf8').then((v) => v.trim()), null),
        readSafely(() => fs.readFile('/sys/class/rtc/rtc0/date', 'utf8').then((v) => v.trim()), null),
        readSafely(() => fs.readFile('/sys/class/rtc/rtc0/time', 'utf8').then((v) => v.trim()), null),
        readSafely(() => fs.readFile('/sys/class/rtc/rtc0/wakealarm', 'utf8').then((v) => v.trim()), null),
      ]);
      return name ? { name, date, time, wakealarm: wakealarm || 'None' } : null;
    }, null),
    readSafely(async () => {
      const hwmons = await fs.readdir('/sys/class/hwmon');
      const alarms = [];
      for (const h of hwmons) {
        const dir = path.join('/sys/class/hwmon', h);
        const files = await readSafely(() => fs.readdir(dir), []);
        for (const f of files.filter((x) => /^intrusion\d+_alarm$/.test(x))) {
          const val = await readSafely(() => fs.readFile(path.join(dir, f), 'utf8').then((v) => Number(v.trim())), null);
          if (Number.isFinite(val)) alarms.push({ sensor: `${h}/${f}`, alarm: val });
        }
      }
      return alarms;
    }, []),
  ]);

  return {
    usbRootHubs,
    usbDevSpeeds,
    thunderboltDevs,
    rtcInfo,
    chassisIntrusion: intrusionAlarms,
  };
}

/**
 * Reads dynamic Linux PCIe telemetry (AER error summary, PCIe capabilities, active hardware IRQs).
 * @param {Array<object>} [pciDevices=[]] - PCI device inventory entries containing AER counters.
 * @returns {Promise<object>} Dynamic device telemetry or `{}` on non-Linux.
 */
async function readDevicesDynamicTelemetry(pciDevices = []) {
  if (!isLinux) return {};

  const aerSummary = (pciDevices || []).reduce((acc, device) => {
    const correctable = Number.parseInt(String(device.aerCorrectable || '').trim(), 10);
    const nonFatal = Number.parseInt(String(device.aerNonFatal || '').trim(), 10);
    const fatal = Number.parseInt(String(device.aerFatal || '').trim(), 10);
    if (Number.isFinite(correctable)) acc.correctable += correctable;
    if (Number.isFinite(nonFatal)) acc.nonFatal += nonFatal;
    if (Number.isFinite(fatal)) acc.fatal += fatal;
    if (device.linkSpeed || device.aerCorrectable != null || device.aerNonFatal != null || device.aerFatal != null) {
      acc.reported += 1;
    }
    return acc;
  }, { correctable: 0, nonFatal: 0, fatal: 0, reported: 0 });

  const [pcieCaps, activeHardwareIrqs] = await Promise.all([
    readSafely(async () => {
      const devices = (await fs.readdir('/sys/bus/pci/devices')).slice(0, 32);
      const caps = await Promise.all(devices.map(async (address) => {
        const dir = path.join('/sys/bus/pci/devices', address);
        const [maxPayload, maxReadReq, aspm] = await Promise.all([
          readSafely(() => fs.readFile(path.join(dir, 'max_payload'), 'utf8').then((v) => v.trim()), null),
          readSafely(() => fs.readFile(path.join(dir, 'max_read_request'), 'utf8').then((v) => v.trim()), null),
          readSafely(() => fs.readFile(path.join(dir, 'link/l1_aspm'), 'utf8').then((v) => v.trim()), null),
        ]);
        if (!maxPayload && !maxReadReq && !aspm) return null;
        return { address, maxPayload, maxReadRequest: maxReadReq, aspm };
      }));
      return caps.filter(Boolean);
    }, []),
    readSafely(async () => {
      const text = await fs.readFile('/proc/interrupts', 'utf8');
      return text
        .split('\n')
        .slice(1)
        .map((l) => l.trim())
        .filter((l) => /^\d+:/.test(l))
        .slice(0, 12)
        .map((l) => {
          const parts = l.split(/\s+/);
          const irq = parts[0].replace(':', '');
          const name = parts.slice(-1)[0];
          return `IRQ ${irq} (${name})`;
        });
    }, []),
  ]);

  return {
    aerSummary: aerSummary.reported ? aerSummary : null,
    pcieCaps,
    activeHardwareIrqs,
  };
}

/**
 * Reads dynamic Linux memory telemetry (EDAC ECC counters and per-CPU TLB shootdowns).
 * @returns {Promise<object>} Dynamic memory telemetry or `{}` on non-Linux.
 */
async function readMemoryDynamicTelemetry() {
  if (!isLinux) return {};

  const [edacControllers, interruptsText] = await Promise.all([
    readSafely(async () => {
      const mcs = (await fs.readdir('/sys/devices/system/edac/mc')).filter((m) => /^mc\d+$/.test(m));
      return Promise.all(mcs.map(async (mc) => {
        const dir = path.join('/sys/devices/system/edac/mc', mc);
        const [ce, ue, scrub] = await Promise.all([
          readSafely(() => fs.readFile(path.join(dir, 'ce_count'), 'utf8').then((v) => Number(v.trim())), null),
          readSafely(() => fs.readFile(path.join(dir, 'ue_count'), 'utf8').then((v) => Number(v.trim())), null),
          readSafely(() => fs.readFile(path.join(dir, 'sdram_scrub_rate'), 'utf8').then((v) => v.trim()), null),
        ]);
        return { mc, ceCount: ce, ueCount: ue, scrubRate: scrub };
      }));
    }, []),
    readSafely(() => fs.readFile('/proc/interrupts', 'utf8'), ''),
  ]);

  const tlbLine = interruptsText.split('\n').find((l) => l.trim().startsWith('TLB:'));
  const tlbCounts = tlbLine
    ? tlbLine.trim().replace(/^TLB:\s*/, '').split(/\s+/).filter((t) => /^\d+$/.test(t)).map(Number)
    : [];
  const tlbTotal = tlbCounts.length ? tlbCounts.reduce((a, b) => a + b, 0) : null;

  return {
    edacControllers,
    tlbShootdownsTotal: tlbTotal,
    tlbShootdownsPerCpu: tlbCounts,
  };
}

/**
 * Reads extra Linux NVMe controller health attributes from `/sys/class/nvme`.
 * @returns {Promise<object>} NVMe health telemetry or `{}` on non-Linux.
 */
async function readStorageExtraTelemetry() {
  if (!isLinux) return {};

  const nvmeHealth = await readSafely(async () => {
    const list = await fs.readdir('/sys/class/nvme');
    return Promise.all(list.map(async (n) => {
      const dir = path.join('/sys/class/nvme', n);
      const [availableSpare, availableSpareThreshold, criticalWarning, unsafeShutdowns] = await Promise.all([
        readSafely(() => fs.readFile(path.join(dir, 'device/available_spare'), 'utf8').then((v) => v.trim()), null),
        readSafely(() => fs.readFile(path.join(dir, 'device/available_spare_threshold'), 'utf8').then((v) => v.trim()), null),
        readSafely(() => fs.readFile(path.join(dir, 'device/critical_warning'), 'utf8').then((v) => v.trim()), null),
        readSafely(() => fs.readFile(path.join(dir, 'device/unsafe_shutdowns'), 'utf8').then((v) => v.trim()), null),
      ]);
      return {
        controller: n,
        availableSpare,
        availableSpareThreshold,
        criticalWarning,
        unsafeShutdowns,
      };
    }));
  }, []);

  return { nvmeHealth };
}

/**
 * Reads extra Linux network interface offload features and SFP/EEPROM presence from `/sys/class/net`.
 * @returns {Promise<object>} Connectivity feature telemetry or `{}` on non-Linux.
 */
async function readConnectivityExtraTelemetry() {
  if (!isLinux) return {};

  const ifaces = (await readSafely(() => fs.readdir('/sys/class/net'), [])).filter((i) => i !== 'lo');
  const netFeatures = await Promise.all(ifaces.map(async (iface) => {
    const dir = path.join('/sys/class/net', iface);
    const [featuresText, sfpPresent, moduleEeprom] = await Promise.all([
      readSafely(() => fs.readFile(path.join(dir, 'device/features'), 'utf8'), null),
      readSafely(() => fs.access(path.join(dir, 'device/sfp')).then(() => true), false),
      readSafely(() => fs.access(path.join(dir, 'device/eeprom')).then(() => true), false),
    ]);
    const featureFlags = featuresText
      ? featuresText.split(/\s+/).map((f) => f.trim()).filter(Boolean).slice(0, 24)
      : [];
    const offloads = featureFlags.filter((f) => /tso|gso|lro|gro|sg|rx|tx|checksum|csum/i.test(f));
    return {
      iface,
      offloadFeatures: offloads.length ? offloads : featureFlags.slice(0, 8),
      sfpPresent: Boolean(sfpPresent || moduleEeprom),
    };
  }));

  return { netFeatures };
}

module.exports = {
  readComputeStaticTelemetry,
  readComputeDynamicTelemetry,
  readDevicesStaticTelemetry,
  readDevicesDynamicTelemetry,
  readMemoryDynamicTelemetry,
  readStorageExtraTelemetry,
  readConnectivityExtraTelemetry,
};
