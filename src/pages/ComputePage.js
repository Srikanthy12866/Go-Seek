import { useEffect, useState } from 'react';
import ComputeDashboard from '../components/ComputeDashboard';
import CpuBenchmark from '../components/CpuBenchmark';
import { DataPanel, DataRow } from '../components/HardwareUI';
import SocLiveKpiSection from '../components/sections/SocLiveKpiSection';
import SocIdentitySection from '../components/sections/SocIdentitySection';
import CacheHierarchySection from '../components/sections/CacheHierarchySection';
import GraphicsAdapterSection from '../components/sections/GraphicsAdapterSection';
import FirmwareSensorsSection from '../components/sections/FirmwareSensorsSection';
import PowerCStatesSection from '../components/sections/PowerCStatesSection';
import BenchmarkSummarySection from '../components/sections/BenchmarkSummarySection';
import { useHardware } from '../context/HardwareContext';
import { fetchComputeData } from '../services/computeService';

/**
 * Compute and graphics page showing live SoC KPIs, frequency dashboard, CPU benchmarks, and processor/GPU details.
 */
export default function ComputePage() {
  const { hardware, frequencyHistory, updateBench } = useHardware();
  const [menuData, setMenuData] = useState(null);

  useEffect(() => {
    let mounted = true;
    fetchComputeData().then((data) => {
      if (mounted && data) setMenuData(data);
    });
    return () => { mounted = false; };
  }, []);

  // Live delta updates from HardwareContext always take precedence over the
  // initial menuData fetch so clocks, utilization, temps, and RAPL watts stay live.
  const activeHardware = hardware
    ? {
        ...(menuData || {}),
        ...hardware,
        cpu: { ...(menuData?.cpu || {}), ...(hardware.cpu || {}) },
        soc: { ...(menuData?.soc || {}), ...(hardware.soc || {}) },
        sensors: { ...(menuData?.sensors || {}), ...(hardware.sensors || {}) },
        staticTelemetry: { ...(menuData?.staticTelemetry || {}), ...(hardware.staticTelemetry || {}) },
        dynamicTelemetry: { ...(menuData?.dynamicTelemetry || {}), ...(hardware.dynamicTelemetry || {}) },
        bench: hardware.bench || menuData?.bench,
      }
    : menuData;

  if (!activeHardware) return null;

  if (activeHardware.runtime !== 'desktop') {
    return (
      <DataPanel title="Compute & graphics" icon="chip">
        <DataRow label="CPU" value={activeHardware.cpuThreads} />
        <DataRow
          label="Graphics"
          value={
            typeof activeHardware.graphics === 'string'
              ? activeHardware.graphics
              : (Array.isArray(activeHardware.graphics) ? activeHardware.graphics[0]?.model || 'Graphics adapter' : 'Integrated graphics')
          }
        />
        <DataRow label="Access" value="Detailed processor data requires the desktop app." />
      </DataPanel>
    );
  }

  return (
    <>
      <SocLiveKpiSection hardware={activeHardware} />
      <ComputeDashboard hardware={activeHardware} history={frequencyHistory} />
      <CpuBenchmark
        cpuModel={activeHardware.soc?.name || 'Processor'}
        logicalCores={activeHardware.cpu?.logicalCores || 1}
        onResult={updateBench}
      />
      <div className="panel-grid">
        <SocIdentitySection hardware={activeHardware} />
        <CacheHierarchySection hardware={activeHardware} />
        <GraphicsAdapterSection hardware={activeHardware} />
        <FirmwareSensorsSection hardware={activeHardware} />
        <PowerCStatesSection hardware={activeHardware} />
        <BenchmarkSummarySection hardware={activeHardware} />
      </div>
    </>
  );
}
