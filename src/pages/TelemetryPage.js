import { useEffect, useMemo, useState } from 'react';
import { DataPanel, DataRow } from '../components/HardwareUI';
import TelemetryChart from '../components/TelemetryChart';
import { useHardware } from '../context/HardwareContext';
import { formatRate, unavailableReading } from '../lib/formatters';

const TIME_WINDOWS = [
  { id: '1m', label: '1 min', ms: 60 * 1000 },
  { id: '5m', label: '5 min', ms: 5 * 60 * 1000 },
  { id: '15m', label: '15 min', ms: 15 * 60 * 1000 },
  { id: '1h', label: '1 hour', ms: 60 * 60 * 1000 },
];

/**
 * Desktop telemetry page plotting historical CPU, GPU, memory, disk, network, and thermal charts alongside fan and battery health.
 */
export default function TelemetryPage() {
  const { hardware, telemetryHistory } = useHardware();
  const [windowId, setWindowId] = useState('5m');
  const [thermals, setThermals] = useState(null);
  const [batteryHealth, setBatteryHealth] = useState(null);

  useEffect(() => {
    let mounted = true;
    const api = window.deviceHardware;
    if (!api) return undefined;

    const load = () => {
      if (typeof api.getThermals === 'function') {
        api.getThermals().then((d) => { if (mounted && d) setThermals(d); }).catch(() => {});
      }
      if (typeof api.getBatteryHealth === 'function') {
        api.getBatteryHealth().then((d) => { if (mounted && d) setBatteryHealth(d); }).catch(() => {});
      }
    };
    load();
    const timer = window.setInterval(load, 3000);
    return () => {
      mounted = false;
      window.clearInterval(timer);
    };
  }, []);

  const filteredSamples = useMemo(() => {
    const win = TIME_WINDOWS.find((w) => w.id === windowId) || TIME_WINDOWS[1];
    const cutoff = Date.now() - win.ms;
    const recent = telemetryHistory.filter((s) => s.t >= cutoff);
    return recent.length ? recent : telemetryHistory.slice(-30);
  }, [telemetryHistory, windowId]);

  if (!hardware) return null;

  if (hardware.runtime !== 'desktop') {
    return (
      <DataPanel title="Real-time telemetry & diagnostics" icon="chip">
        <DataRow label="Access" value="Historical CPU, GPU, RAM, disk, network, thermal, fan, and battery cycle telemetry require the desktop app." />
      </DataPanel>
    );
  }

  const fans = thermals?.fans?.length ? thermals.fans : (hardware.sensors?.fans || hardware.dynamicTelemetry?.fans || []);
  const sensors = thermals?.sensors || [];
  const battery = batteryHealth || hardware.battery || {};

  return (
    <div className="phase-stack">
      <DataPanel title="Historical resource telemetry" icon="chip" className="full-width">
        <div className="toolbar-row">
          <span className="muted-text">
            {filteredSamples.length} sample(s) in window · 2s background ring buffer
          </span>
          <div className="pill-group" role="group" aria-label="Telemetry time window">
            {TIME_WINDOWS.map((w) => (
              <button
                key={w.id}
                type="button"
                className={`pill-btn ${windowId === w.id ? 'active' : ''}`}
                onClick={() => setWindowId(w.id)}
              >
                {w.label}
              </button>
            ))}
          </div>
        </div>

        <div className="telemetry-charts-grid">
          <TelemetryChart
            title="CPU Utilization"
            subtitle="Aggregate load across logical cores"
            samples={filteredSamples}
            maxY={100}
            formatValue={(v) => `${v.toFixed(1)}%`}
            series={[{ id: 'cpu', label: 'CPU', color: '#10b981', accessor: (s) => s.cpu?.load }]}
          />
          <TelemetryChart
            title="GPU Utilization"
            subtitle="Driver / DRM reported activity"
            samples={filteredSamples}
            maxY={100}
            formatValue={(v) => `${v.toFixed(1)}%`}
            emptyMessage="GPU utilization is not exposed by this driver"
            series={[{ id: 'gpu', label: 'GPU', color: '#a855f7', accessor: (s) => s.gpu?.load }]}
          />
          <TelemetryChart
            title="Memory Usage"
            subtitle="RAM & swap pressure"
            samples={filteredSamples}
            maxY={100}
            formatValue={(v) => `${v.toFixed(1)}%`}
            series={[
              { id: 'ram', label: 'RAM', color: '#38bdf8', accessor: (s) => s.memory?.usedPct },
              { id: 'swap', label: 'Swap', color: '#f59e0b', accessor: (s) => s.memory?.swapPct },
            ]}
          />
          <TelemetryChart
            title="Disk I/O Throughput"
            subtitle="Block read & write rates"
            samples={filteredSamples}
            formatValue={(v) => formatRate(v)}
            series={[
              { id: 'read', label: 'Read', color: '#22c55e', accessor: (s) => s.disk?.readBps },
              { id: 'write', label: 'Write', color: '#f97316', accessor: (s) => s.disk?.writeBps },
            ]}
          />
          <TelemetryChart
            title="Network Throughput"
            subtitle="External interfaces RX / TX"
            samples={filteredSamples}
            formatValue={(v) => formatRate(v)}
            series={[
              { id: 'rx', label: 'Download', color: '#06b6d4', accessor: (s) => s.net?.rxBps },
              { id: 'tx', label: 'Upload', color: '#ec4899', accessor: (s) => s.net?.txBps },
            ]}
          />
          <TelemetryChart
            title="Thermal Trend"
            subtitle="CPU & GPU package temperatures"
            samples={filteredSamples}
            maxY={110}
            formatValue={(v) => `${v.toFixed(1)} °C`}
            emptyMessage="No live temperature sensors reported"
            series={[
              { id: 'cpu-temp', label: 'CPU °C', color: '#ef4444', accessor: (s) => s.cpu?.temp },
              { id: 'gpu-temp', label: 'GPU °C', color: '#eab308', accessor: (s) => s.gpu?.temp },
            ]}
          />
        </div>
      </DataPanel>

      <div className="panel-grid">
        <DataPanel title="Temperatures & fan speeds" icon="chip">
          <DataRow
            label="Thermal throttling"
            value={
              thermals?.throttlingActive
                ? `Active (${thermals.throttlingDevices.join(', ')})`
                : 'Not detected'
            }
          />
          <DataRow
            label="Hottest sensor"
            value={thermals?.hottest ? `${thermals.hottest.label} (${thermals.hottest.chip}): ${thermals.hottest.valueC} °C` : unavailableReading}
          />
          {sensors.length ? (
            <div className="sensor-pill-list">
              {sensors.slice(0, 16).map((s) => (
                <div key={s.id} className={`sensor-chip status-${s.status || 'normal'}`}>
                  <span className="sensor-chip-name">{s.chip} · {s.label}</span>
                  <strong>{s.valueC} °C</strong>
                  {s.critC ? <small>crit {s.critC}°C</small> : null}
                </div>
              ))}
            </div>
          ) : (
            <DataRow label="Temperature sensors" value={hardware.cpu?.temperatureC != null ? `CPU ${hardware.cpu.temperatureC} °C` : unavailableReading} />
          )}
          <div className="sub-section-heading">Cooling fans</div>
          {fans.length ? fans.map((fan, idx) => (
            <DataRow
              key={`fan-${idx}`}
              label={fan.label || fan.controller || `Fan ${idx + 1}`}
              value={`${fan.rpm != null ? `${fan.rpm} RPM` : 'N/A'}${fan.pwmDutyPercent != null ? ` · ${fan.pwmDutyPercent}% PWM` : ''}`}
              mono
            />
          )) : <DataRow label="Fan sensors" value="No readable fan sensors reported by OS/EC" />}
        </DataPanel>

        <DataPanel title="Battery health & charge cycles" icon="display">
          {battery.hasBattery ? (
            <>
              <DataRow
                label="Charge state"
                value={`${battery.percent ?? 'N/A'}% · ${battery.isCharging ? 'Charging' : battery.acConnected ? 'AC Connected' : 'Discharging'}`}
              />
              <DataRow
                label="Health & wear"
                value={
                  battery.healthPercent != null
                    ? `${battery.healthPercent}% health (${battery.wearPercent}% wear · ${String(battery.condition || 'unknown').toUpperCase()})`
                    : unavailableReading
                }
              />
              <DataRow
                label="Charge cycle count"
                value={battery.cycleCount != null ? `${battery.cycleCount} cycles` : unavailableReading}
                mono
              />
              <DataRow
                label="Full vs design capacity"
                value={
                  battery.fullCapacity != null && battery.designCapacity != null
                    ? `${Math.round(battery.fullCapacity)} / ${Math.round(battery.designCapacity)} ${battery.capacityUnit || 'mWh'}`
                    : unavailableReading
                }
                mono
              />
              <DataRow
                label="Voltage & power draw"
                value={`${battery.voltage != null ? `${battery.voltage} V` : 'N/A'}${battery.powerWatts != null ? ` · ${battery.powerWatts} W` : ''}`}
                mono
              />
              <DataRow
                label="Cycle pace"
                value={battery.projection?.cyclesPerMonth != null ? `${battery.projection.cyclesPerMonth} cycles / month` : 'Collecting multi-day baseline'}
              />
              <DataRow
                label="Projected 80% threshold"
                value={battery.projection?.projectedDate ? `${battery.projection.projectedDate} (~${battery.projection.daysUntil80} days)` : 'Needs more daily samples'}
              />
              <DataRow
                label="Recorded daily history"
                value={`${battery.history?.length || 0} daily sample(s)`}
              />
            </>
          ) : (
            <DataRow label="Battery status" value="No battery detected (AC desktop or not exposed by ACPI)" />
          )}
        </DataPanel>
      </div>
    </div>
  );
}
