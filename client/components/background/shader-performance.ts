const cases = ['Full shader', 'Fullscreen draw only', 'Simulation only', 'Idle'] as const;
const warmupMs = 1_500;
const sampleMs = 6_000;

type Pass = 'simulation' | 'draw';

function percentile(sorted: number[], fraction: number) {
  return sorted[Math.ceil(sorted.length * fraction) - 1];
}

function passStats(samples: number[], tail: number) {
  if (!samples.length) return '—';
  const sorted = [...samples].sort((a, b) => a - b);
  return `${percentile(sorted, 0.5).toFixed(2)} / ${percentile(sorted, tail).toFixed(2)}`;
}

function createGpuTimer(context: WebGLRenderingContext | WebGL2RenderingContext) {
  if (!('createQuery' in context)) return;
  const gl = context;
  const extension = gl.getExtension('EXT_disjoint_timer_query_webgl2');
  if (!extension) return;

  const pending: { query: WebGLQuery; samples: number[] }[] = [];
  return {
    poll() {
      if (gl.getParameter(extension.GPU_DISJOINT_EXT)) {
        this.dispose();
        return;
      }
      while (pending.length && gl.getQueryParameter(pending[0].query, gl.QUERY_RESULT_AVAILABLE)) {
        const { query, samples } = pending.shift()!;
        samples.push(gl.getQueryParameter(query, gl.QUERY_RESULT) / 1_000_000);
        gl.deleteQuery(query);
      }
    },
    begin(samples: number[]) {
      if (pending.length >= 16) return false;
      const query = gl.createQuery();
      if (!query) return false;
      pending.push({ query, samples });
      gl.beginQuery(extension.TIME_ELAPSED_EXT, query);
      return true;
    },
    end() {
      gl.endQuery(extension.TIME_ELAPSED_EXT);
    },
    dispose() {
      for (const { query } of pending) gl.deleteQuery(query);
      pending.length = 0;
    },
  };
}

export function createShaderPerformance(
  gl: WebGLRenderingContext | WebGL2RenderingContext,
  overlay: HTMLPreElement,
  sampling: string,
) {
  const timer = createGpuTimer(gl);
  const rendererInfo = gl.getExtension('WEBGL_debug_renderer_info');
  const renderer = rendererInfo ? gl.getParameter(rendererInfo.UNMASKED_RENDERER_WEBGL) : 'Unavailable';
  const results = cases.map(() => ({
    intervals: [] as number[],
    start: Infinity,
    end: -Infinity,
    cpu: { simulation: [] as number[], draw: [] as number[] },
    gpu: { simulation: [] as number[], draw: [] as number[] },
  }));
  let current = 0;
  let phaseStart: number | undefined;
  let previous: number | undefined;
  let nextUpdate = 0;
  let sampleGpu = false;
  let sample: (typeof results)[number] | undefined;
  let live: number[] = [];
  let width = 0;
  let height = 0;
  const longTasks: PerformanceEntry[] = [];
  const observer = PerformanceObserver.supportedEntryTypes.includes('longtask')
    ? new PerformanceObserver(list => {
        for (const task of list.getEntries()) {
          if (current < cases.length || task.startTime < results[3].end) longTasks.push(task);
        }
      })
    : undefined;
  observer?.observe({ type: 'longtask' });

  function updateOverlay() {
    const lines = [
      `Shader FPS · ${width} × ${height} framebuffer · ${sampling}`,
      renderer,
      `GPU timings ${timer ? 'enabled' : 'unavailable'}`,
      `Live ${live.length ? (1_000 * live.length / live.reduce((sum, ms) => sum + ms, 0)).toFixed(1) : '—'} FPS · ${cases[current] ?? 'Full shader'}`,
    ];
    const idle = results[3].intervals;
    const idleMedian = percentile([...idle].sort((a, b) => a - b), 0.5);
    const missedRefreshThreshold = idleMedian * 1.5;
    if (current === cases.length) {
      lines.push(`Benchmark complete · missed refresh threshold ${missedRefreshThreshold.toFixed(1)} ms`);
    }
    for (let i = 0; i < current; i += 1) {
      const { intervals, start, end, cpu, gpu } = results[i];
      if (!intervals.length) continue;
      const sorted = [...intervals].sort((a, b) => a - b);
      const fps = 1_000 * sorted.length / sorted.reduce((sum, interval) => sum + interval, 0);
      const dips = intervals.filter(interval => interval > 25).length;
      const missed = current === cases.length
        ? ` · missed refresh intervals ${intervals.filter(interval => interval > missedRefreshThreshold).length}`
        : '';
      const tasks = longTasks.filter(task => task.startTime < end && task.startTime + task.duration > start);
      lines.push(
        `${cases[i]} · ${fps.toFixed(1)} FPS · ${sorted.length} frames`,
        `  Frame ms p50/p95/p99/max  ${[0.5, 0.95, 0.99, 1].map(p => percentile(sorted, p).toFixed(1)).join(' / ')} · >25 ms ${dips}${missed}`,
        `  CPU ms median/max        sim ${passStats(cpu.simulation, 1)} · draw ${passStats(cpu.draw, 1)}`,
        `  GPU ms median/p95        sim ${passStats(gpu.simulation, 0.95)} · draw ${passStats(gpu.draw, 0.95)}`,
        `  Main-thread tasks ≥50 ms ${observer ? tasks.length : 'unavailable'}${tasks.length ? ` (max ${Math.max(...tasks.map(task => task.duration))} ms)` : ''}`,
      );
    }
    overlay.textContent = lines.join('\n');
  }

  return {
    frame(now: number) {
      if (width !== gl.drawingBufferWidth || height !== gl.drawingBufferHeight) {
        width = gl.drawingBufferWidth;
        height = gl.drawingBufferHeight;
        this.reset();
      }
      timer?.poll();
      phaseStart ??= now;
      const phaseTime = now - phaseStart;
      const interval = previous === undefined ? undefined : now - previous;
      previous = now;
      if (interval !== undefined) {
        live.push(interval);
        if (live.length > 60) live.shift();
        if (sample) {
          sample.intervals.push(interval);
          sample.end = now;
        }
      }
      if (current < cases.length && phaseTime >= warmupMs + sampleMs) {
        current += 1;
        phaseStart = now;
        live = [];
      }
      sample = now - phaseStart >= warmupMs ? results[current] : undefined;
      if (sample && sample.start === Infinity) sample.start = now;
      sampleGpu = sample !== undefined && sample.intervals.length % 8 === 0;
      if (now >= nextUpdate) {
        updateOverlay();
        nextUpdate = now + 250;
      }
      return {
        simulate: current !== 1 && current !== 3,
        draw: current !== 2 && current !== 3,
      };
    },
    run(pass: Pass, render: () => void) {
      if (!sample) {
        render();
        return;
      }
      const measureGpu = sampleGpu && timer?.begin(sample.gpu[pass]);
      const start = performance.now();
      render();
      sample.cpu[pass].push(performance.now() - start);
      if (measureGpu) timer?.end();
    },
    reset() {
      timer?.dispose();
      for (const result of results) {
        const { intervals, cpu, gpu } = result;
        intervals.length = cpu.simulation.length = cpu.draw.length = gpu.simulation.length = gpu.draw.length = 0;
        result.start = Infinity;
        result.end = -Infinity;
      }
      current = 0;
      phaseStart = previous = sample = undefined;
      nextUpdate = 0;
      live = [];
      longTasks.length = 0;
    },
    dispose() {
      timer?.dispose();
      observer?.disconnect();
    },
  };
}
