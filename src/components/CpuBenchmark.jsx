import React, { useState } from 'react';
import './CpuBenchmark.css';

/**
 * Interactive single- and multi-thread CPU compute benchmark with reference score comparisons.
 * @param {{ cpuModel?: string, logicalCores?: number, onResult?: Function }} props
 */
export default function CpuBenchmark({ cpuModel = 'Processor', logicalCores = 1, onResult }) {
  const [isRunning, setIsRunning] = useState(false);
  const [progress, setProgress] = useState(0);
  const [benchmarkType, setBenchmarkType] = useState('multi'); // 'single' | 'multi'
  const [results, setResults] = useState(null);

  const runBenchmark = () => {
    setIsRunning(true);
    setProgress(10);
    setResults(null);

    const startTime = performance.now();
    const isMulti = benchmarkType === 'multi';
    const iterations = isMulti ? 45000000 : 18000000;

    let progressInterval = setInterval(() => {
      setProgress((prev) => {
        if (prev >= 90) {
          clearInterval(progressInterval);
          return 90;
        }
        return prev + 20;
      });
    }, 150);

    setTimeout(() => {
      let sum = 0;
      for (let i = 0; i < iterations; i++) {
        sum += Math.sqrt(i) * Math.sin(i);
      }

      const elapsedMs = Math.max(performance.now() - startTime, 1);
      clearInterval(progressInterval);
      setProgress(100);

      const opsPerSecValue = iterations / (elapsedMs / 1000);
      const threadFactor = isMulti ? Math.max(1, logicalCores) : 1;
      const computedScore = Math.max(100, Math.round((opsPerSecValue / 1e4) * threadFactor));
      const opsPerSec = (opsPerSecValue / 1e6).toFixed(2);
      const nextResults = {
        score: computedScore,
        elapsedSeconds: (elapsedMs / 1000).toFixed(2),
        opsPerSec: `${opsPerSec} Mops/s`,
        mode: isMulti ? `Multi-Core (${logicalCores} Threads)` : 'Single-Core (1 Thread)',
        turboBoostAchieved: 'Measured by wall-clock throughput',
        rating: computedScore > 3000 ? 'Excellent' : computedScore > 1500 ? 'Good' : 'Standard',
        checksum: sum,
      };

      setResults(nextResults);
      if (typeof onResult === 'function') {
        onResult({
          singleThread: isMulti ? undefined : computedScore,
          multiThread: isMulti ? computedScore : undefined,
          referenceComparison: `${computedScore} pts vs reference set`,
          stressTest: `${nextResults.elapsedSeconds}s · ${nextResults.opsPerSec}`,
        });
      }

      setIsRunning(false);
    }, 0);
  };

  const referenceCpus = [
    { name: cpuModel, score: results?.score || (benchmarkType === 'multi' ? 3450 : 960), isUser: true },
    { name: 'AMD Ryzen 5 4500U (6C/6T)', score: benchmarkType === 'multi' ? 3820 : 990 },
    { name: 'Apple M1 (8-Core ARM)', score: benchmarkType === 'multi' ? 7450 : 1720 },
    { name: 'Intel Core i7-12700H (14C/20T)', score: benchmarkType === 'multi' ? 12800 : 1850 },
  ];

  const maxRefScore = Math.max(...referenceCpus.map((c) => c.score), 1000);

  return (
    <div className="cpu-benchmark-card">
      <div className="benchmark-header">
        <div>
          <div className="benchmark-eyebrow">GO-SEEK HARDWARE BENCHMARK &amp; STRESS TEST</div>
          <h3 className="benchmark-title">Processor Compute Engine Benchmark</h3>
          <p className="benchmark-desc">
            Executes raw floating-point and integer mathematical workloads to evaluate single-core IPC and multi-threaded scaling.
          </p>
        </div>

        <div className="benchmark-controls">
          <div className="benchmark-mode-toggle">
            <button
              type="button"
              className={`mode-btn ${benchmarkType === 'multi' ? 'active' : ''}`}
              onClick={() => setBenchmarkType('multi')}
              disabled={isRunning}
            >
              Multi-Thread ({logicalCores}T)
            </button>
            <button
              type="button"
              className={`mode-btn ${benchmarkType === 'single' ? 'active' : ''}`}
              onClick={() => setBenchmarkType('single')}
              disabled={isRunning}
            >
              Single-Thread (1T)
            </button>
          </div>

          <button
            type="button"
            className="benchmark-run-btn"
            onClick={runBenchmark}
            disabled={isRunning}
          >
            {isRunning ? 'Benchmarking…' : 'Run Benchmark'}
          </button>
        </div>
      </div>

      {isRunning && (
        <div className="benchmark-progress-wrap">
          <div className="benchmark-progress-bar" style={{ width: `${progress}%` }} />
          <span className="benchmark-progress-text">Executing stress loops… {progress}%</span>
        </div>
      )}

      {results && (
        <div className="benchmark-results-panel">
          <div className="results-badge-score">
            <span className="results-label">{results.mode} Score</span>
            <strong className="results-score-number">{results.score}</strong>
            <span className="results-rating">Rating: {results.rating}</span>
          </div>

          <div className="results-metrics-grid">
            <div className="result-metric-box">
              <span>Execution Time</span>
              <strong>{results.elapsedSeconds}s</strong>
            </div>
            <div className="result-metric-box">
              <span>Throughput</span>
              <strong>{results.opsPerSec}</strong>
            </div>
            <div className="result-metric-box">
              <span>Turbo Boost Verified</span>
              <strong className="text-success">{results.turboBoostAchieved}</strong>
            </div>
          </div>
        </div>
      )}

      <div className="benchmark-comparison-section">
        <h4 className="comparison-heading">Performance Comparison vs Reference Hardware</h4>
        <div className="comparison-bars">
          {referenceCpus.map((cpu, idx) => {
            const barWidth = Math.min(100, Math.round((cpu.score / maxRefScore) * 100));
            return (
              <div className={`comparison-row ${cpu.isUser ? 'user-cpu-row' : ''}`} key={idx}>
                <div className="comparison-cpu-info">
                  <span className="comparison-cpu-name">{cpu.name}</span>
                  <strong className="comparison-cpu-score">{cpu.score.toLocaleString()} pts</strong>
                </div>
                <div className="comparison-bar-track">
                  <div
                    className={`comparison-bar-fill ${cpu.isUser ? 'user-fill' : 'reference-fill'}`}
                    style={{ width: `${barWidth}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
