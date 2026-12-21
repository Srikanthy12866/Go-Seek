import { createContext, useContext, useEffect, useState } from 'react';
import { readHardware } from '../lib/readHardware';
import { applyTelemetryDelta } from '../hooks/useDeviceTelemetry';

const HardwareContext = createContext(null);

/**
 * Converts a desktop hardware snapshot into a normalized telemetry history sample.
 * @param {object|null} hardware - Current hardware snapshot.
 * @returns {object|null} Telemetry sample point, or null if the snapshot is not desktop telemetry.
 */
function snapshotToTelemetrySample(hardware) {
  if (!hardware || hardware.runtime !== 'desktop' || !Number.isFinite(hardware.capturedAt)) return null;
  const totalBytes = hardware.memory?.totalBytes;
  const availBytes = hardware.memory?.availableBytes;
  const usedBytes = Number.isFinite(totalBytes) && Number.isFinite(availBytes) ? totalBytes - availBytes : null;
  const usedPct = usedBytes != null && totalBytes > 0 ? Number(((usedBytes / totalBytes) * 100).toFixed(1)) : null;
  const primaryGpu = (hardware.graphics || [])[0] || {};
  const netRates = (hardware.networkTraffic || []);
  const rxBps = netRates.reduce((sum, n) => sum + (Number.isFinite(n.rx_sec) ? n.rx_sec : 0), 0);
  const txBps = netRates.reduce((sum, n) => sum + (Number.isFinite(n.tx_sec) ? n.tx_sec : 0), 0);
  const fans = hardware.sensors?.fans || hardware.dynamicTelemetry?.fans || [];
  const fanRpms = fans.map((f) => f.rpm).filter(Number.isFinite);

  return {
    t: hardware.capturedAt,
    cpu: {
      load: hardware.cpu?.utilizationPercent ?? null,
      temp: hardware.cpu?.temperatureC ?? null,
      speedGhz: hardware.cpu?.averageSpeedGhz ?? null,
    },
    gpu: {
      load: primaryGpu.utilizationGpu ?? null,
      temp: primaryGpu.temperatureGpu ?? null,
      memUsedPct: null,
    },
    memory: {
      usedPct,
      usedBytes,
      totalBytes: totalBytes ?? null,
      swapPct: null,
    },
    disk: {
      readBps: hardware.storageIO?.readBytesPerSecond ?? null,
      writeBps: hardware.storageIO?.writeBytesPerSecond ?? null,
      maxUsedPct: null,
    },
    net: {
      rxBps: netRates.length ? Math.round(rxBps) : null,
      txBps: netRates.length ? Math.round(txBps) : null,
    },
    battery: hardware.battery?.hasBattery ? {
      percent: hardware.battery.percent ?? null,
      charging: Boolean(hardware.battery.isCharging),
      acConnected: hardware.battery.acConnected ?? null,
    } : null,
    fans: {
      list: fans,
      minRpm: fanRpms.length ? Math.min(...fanRpms) : null,
      maxRpm: fanRpms.length ? Math.max(...fanRpms) : null,
    },
    plugins: {},
  };
}

/**
 * React context provider that manages live hardware snapshots, telemetry history, alerts, and anomalies.
 * @param {object} props - Component props.
 * @param {import('react').ReactNode} props.children - Descendant elements that consume hardware context.
 * @returns {JSX.Element} Context provider wrapping children.
 */
export function HardwareProvider({ children }) {
  const [hardware, setHardware] = useState(null);
  const [frequencyHistory, setFrequencyHistory] = useState([]);
  const [telemetryHistory, setTelemetryHistory] = useState([]);
  const [activeAlertCount, setActiveAlertCount] = useState(0);
  const [anomalyCount, setAnomalyCount] = useState(0);
  const [loading, setLoading] = useState(true);

  const refresh = async () => {
    setLoading(true);
    try {
      if (typeof window.deviceHardware?.refreshSnapshot === 'function') {
        const snap = await window.deviceHardware.refreshSnapshot();
        setHardware(snap ? { ...snap, updatedAt: new Date(snap.capturedAt || Date.now()) } : snap);
      } else {
        setHardware(await readHardware());
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    let mounted = true;
    let reading = false;
    const poll = async () => {
      if (reading) return;
      reading = true;
      try {
        const nextHardware = await readHardware();
        if (mounted) {
          setHardware((current) => {
            if (!current?.bench) return nextHardware;
            return {
              ...nextHardware,
              bench: {
                ...(nextHardware?.bench || {}),
                ...Object.fromEntries(
                  Object.entries(current.bench).filter(([, value]) => value != null)
                ),
              },
            };
          });
        }
      } finally {
        reading = false;
        if (mounted) setLoading(false);
      }
    };
    poll();
    const updateNetwork = () => setHardware(current => current ? { ...current, networkStatus: navigator.onLine ? 'Online' : 'Offline' } : current);
    window.addEventListener('online', updateNetwork);
    window.addEventListener('offline', updateNetwork);
    const hasDeltaStream = typeof window.deviceHardware?.onTelemetryDelta === 'function';
    const unsubDelta = hasDeltaStream
      ? window.deviceHardware.onTelemetryDelta((delta) => {
          if (!mounted || (typeof document !== 'undefined' && document.hidden)) return;
          setHardware((current) => applyTelemetryDelta(current, delta));
        })
      : () => {};

    // When delta-based IPC from the UtilityProcess is active, no full-snapshot
    // polling loop is needed in the renderer. Keep fallback polling only when
    // running against older mocks/environments without `onTelemetryDelta`.
    const timer = window.deviceHardware && !hasDeltaStream
      ? window.setInterval(() => {
          if (typeof document !== 'undefined' && document.hidden) return;
          poll();
        }, 2500)
      : null;
    return () => {
      mounted = false;
      window.removeEventListener('online', updateNetwork);
      window.removeEventListener('offline', updateNetwork);
      unsubDelta();
      if (timer) window.clearInterval(timer);
    };
  }, []);

  // Subscribe to Electron's Phase 1-4 background telemetry, alert, and anomaly streams
  useEffect(() => {
    let mounted = true;
    const api = window.deviceHardware;
    if (!api) return undefined;

    if (typeof api.getTelemetryHistory === 'function') {
      api.getTelemetryHistory().then((items) => {
        if (mounted && Array.isArray(items) && items.length) {
          setTelemetryHistory(items.slice(-1800));
        }
      }).catch(() => {});
    }
    if (typeof api.getAlertHistory === 'function') {
      api.getAlertHistory().then((res) => {
        if (mounted && res?.active) setActiveAlertCount(res.active.length);
      }).catch(() => {});
    }
    if (typeof api.getAnomalies === 'function') {
      api.getAnomalies().then((res) => {
        if (mounted && Number.isFinite(res?.recentCount)) setAnomalyCount(res.recentCount);
      }).catch(() => {});
    }

    const unsubTelemetry = typeof api.onTelemetrySample === 'function'
      ? api.onTelemetrySample((sample) => {
          if (!mounted || !sample) return;
          setTelemetryHistory((current) => {
            if (current[current.length - 1]?.t === sample.t) return current;
            return [...current, sample].slice(-1800);
          });
        })
      : () => {};

    const unsubAlert = typeof api.onAlertEvent === 'function'
      ? api.onAlertEvent(() => {
          api.getAlertHistory?.().then((res) => {
            if (mounted && res?.active) setActiveAlertCount(res.active.length);
          }).catch(() => {});
        })
      : () => {};

    const unsubAnomaly = typeof api.onAnomalyEvent === 'function'
      ? api.onAnomalyEvent(() => {
          if (mounted) setAnomalyCount((c) => c + 1);
        })
      : () => {};

    return () => {
      mounted = false;
      unsubTelemetry();
      unsubAlert();
      unsubAnomaly();
    };
  }, []);

  useEffect(() => {
    if (hardware?.runtime !== 'desktop') return;
    const sample = {
      capturedAt: hardware.capturedAt,
      frequency: hardware.cpu?.averageSpeedGhz ?? 0,
      utilization: hardware.cpu?.utilizationPercent ?? 0,
    };
    if (!Number.isFinite(sample.capturedAt)) return;

    setFrequencyHistory(current => {
      if (current[current.length - 1]?.capturedAt === sample.capturedAt) return current;
      return [...current, sample].slice(-61);
    });

    // Fallback telemetry history when background IPC stream isn't active (e.g. unit tests)
    if (typeof window.deviceHardware?.onTelemetrySample !== 'function') {
      const derived = snapshotToTelemetrySample(hardware);
      if (derived) {
        setTelemetryHistory((current) => {
          if (current[current.length - 1]?.t === derived.t) return current;
          return [...current, derived].slice(-1800);
        });
      }
    }
  }, [hardware]);

  const updateBench = (benchUpdate = {}) => {
    setHardware((current) => {
      if (!current) return current;
      const nextBench = { ...(current.bench || {}) };
      Object.entries(benchUpdate).forEach(([key, value]) => {
        if (value !== undefined) nextBench[key] = value;
      });
      return { ...current, bench: nextBench };
    });
  };

  return (
    <HardwareContext.Provider
      value={{
        hardware,
        frequencyHistory,
        telemetryHistory,
        activeAlertCount,
        anomalyCount,
        setAnomalyCount,
        loading,
        refresh,
        updateBench,
      }}
    >
      {children}
    </HardwareContext.Provider>
  );
}

/**
 * Hook to access the shared hardware snapshot, telemetry streams, and refresh actions.
 * @returns {object} Hardware context value.
 */
export function useHardware() {
  const context = useContext(HardwareContext);
  if (!context) throw new Error('useHardware must be used inside HardwareProvider');
  return context;
}
