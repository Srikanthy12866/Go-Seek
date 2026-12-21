import React from 'react';
import { DataPanel, DataRow } from '../HardwareUI';
import { formatOptional } from '../../lib/formatters';

/**
 * Displays recorded single-thread, multi-thread, reference comparison, and stress-test CPU benchmark results.
 * @param {{ hardware: Object }} props
 */
export default function BenchmarkSummarySection({ hardware }) {
  return (
    <DataPanel title="CPU benchmark" icon="chip">
      <DataRow label="Single-thread score" value={formatOptional(hardware.bench?.singleThread, 'Not measured')} />
      <DataRow label="Multi-thread score" value={formatOptional(hardware.bench?.multiThread, 'Not measured')} />
      <DataRow label="Reference CPU comparison" value={formatOptional(hardware.bench?.referenceComparison, 'Not measured')} />
      <DataRow label="Stress test" value={formatOptional(hardware.bench?.stressTest, 'Not run')} />
    </DataPanel>
  );
}
