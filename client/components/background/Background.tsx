import React, { useLayoutEffect, useRef } from 'react';
import { Camera, Geometry, GPGPU, Mesh, Program, Renderer } from 'ogl';
import styles from './Background.module.css';

// Shader code from https://www.shadertoy.com/view/lsdBDS with some modifications for dynamic belt
const vertexShader = `
  attribute vec2 position;
  varying vec2 vUv;

  void main() {
    vUv = position * 0.5 + 0.5;
    gl_Position = vec4(position, 0.0, 1.0);
  }
`;

const waveSimulationFragmentShader = `
  precision highp float;
  uniform sampler2D tMap;
  uniform vec2 uTexel;
  uniform vec2 uBursts[3];
  varying vec2 vUv;

  void main() {
    vec4 state = texture2D(tMap, vUv);
    float north = texture2D(tMap, vUv + vec2(0.0, uTexel.y)).r;
    float south = texture2D(tMap, vUv - vec2(0.0, uTexel.y)).r;
    float east = texture2D(tMap, vUv + vec2(uTexel.x, 0.0)).r;
    float west = texture2D(tMap, vUv - vec2(uTexel.x, 0.0)).r;

    // Two-frame scalar wave update from the reference: neighbor diffusion
    // propagates each moving burst while viscosity damps it over time.
    float height = ((north + south + east + west) * 0.5 - state.g) * 0.30
                 + state.r * 0.65;
    float nearestBurst = 10.0;
    for (int i = 0; i < 3; ++i) {
      // Stretch each impulse along the river's horizontal flow direction.
      vec2 delta = (vUv - uBursts[i]) * vec2(0.7, 1.0);
      float distanceToBurst = length(delta);
      nearestBurst = min(nearestBurst, distanceToBurst);
      float phase = clamp(distanceToBurst / 0.13, 0.0, 3.14159265);
      // The cosine pulse reaches zero at its radius and contributes nothing outside it.
      height += (cos(phase) + 1.0) * 0.035;
    }

    float slope = abs(north + south + east + west - 4.0 * state.r);
    float newTrail = max(state.b * 0.99,
                         max(smoothstep(0.035, 0.14, slope) * 0.72,
                             (1.0 - smoothstep(0.018, 0.11, nearestBurst)) * 0.65));
    gl_FragColor = vec4(height, state.r, newTrail, 1.0);
  }
`;

const fragmentShader = `
  # define LOOP_COUNT 32 // max loop count for belts, they're dynamic so this is the full max
  precision highp float;
  uniform vec3 iResolution;
  uniform int iBeltCount;
  uniform float iTime;
  uniform sampler2D uWaveState;
  varying vec2 vUv;

  const vec3 red    = vec3(0.10, 0.30, 0.34);
  const vec3 green  = vec3(0.13, 0.38, 0.39);
  const vec3 blue   = vec3(0.08, 0.25, 0.31);
  const vec3 yellow = vec3(0.23, 0.48, 0.46);
  const vec3 white  = vec3(0.025, 0.10, 0.14);
  const vec3 black  = vec3(0.015, 0.055, 0.075);
  const vec3 orange = vec3(0.18, 0.40, 0.41);
  const vec3 purple = vec3(0.12, 0.32, 0.38);
  const vec3 pink   = vec3(0.20, 0.43, 0.43);
  const vec3 teal   = vec3(0.28, 0.57, 0.53);

  float rand(float x) {
    return fract(sin(x) * 43758.5453);
  }

  // Helper function that returns 1 if f is between
  // lo and hi, and 0 otherwise. The transition between
  // 0 and 1 is smoothed to about 2 pixels.
  float high_between(float f, float lo, float hi) {
    float d = 2.0 / iResolution.x;
    float rad = (hi - lo) / 2.0;
    float mid = (lo + hi) / 2.0;
    return smoothstep(-d, d, rad - abs(f - mid));
  }

  float pattern(int i, vec2 p) {
    i = int(mod(float(i), 4.0));
    float flow = p.x * 0.72 - p.y * 0.42;
    float ripple = sin(p.y * 7.0 + p.x * 3.5 + iTime * 0.45) * 0.004;
    float s = (flow + ripple) / sqrt(2.0);
    if (0 == i) {
      return high_between(mod(s, 0.045), 0.18 * 0.045, 0.29 * 0.045);
    }
    if (1 == i) {
      float m = mod(s + sin(p.y * 11.0 + iTime * 0.3) * 0.003, 0.045);
      return high_between(m, 0.12 * 0.045, 0.19 * 0.045)
           + high_between(m, 0.57 * 0.045, 0.62 * 0.045);
    }
    if (2 == i) {
      return high_between(mod(s, 0.018), 0.22 * 0.018, 0.31 * 0.018);
    }
    if (3 == i) {
      mat2 rot = sqrt(2.0) / 2.0 * mat2( 1.0, -1.0,
                                         1.0,  1.0);
      mat2 rotT = mat2(rot[0][0], rot[1][0], rot[0][1], rot[1][1]);
      vec2 rot_p = rot * p * 100.0;
      vec2 rounded = vec2(floor(rot_p.x + 0.5), floor(rot_p.y + 0.5));
      vec2 dot_center = rotT * rounded / 100.0;
      float dot_radius = mix(rand(dot_center.x + dot_center.y), 1.0, 0.8) * 0.003;
      return high_between(length(dot_center - p), dot_radius, 100.0);
    }
    return 0.0;
  }

  vec3 getFgColor(int index) {
    if (index == 0) return blue;
    if (index == 1) return red;
    if (index == 2) return green;
    if (index == 3) return orange;
    if (index == 4) return yellow;
    if (index == 5) return purple;
    if (index == 6) return pink;
    if (index == 7) return teal;
    return blue;
  }

  vec3 getBgColor(int index) {
    if (index == 0) return red;
    if (index == 1) return yellow;
    if (index == 2) return orange;
    if (index == 3) return blue;
    if (index == 4) return white;
    if (index == 5) return white;
    if (index == 6) return white;
    if (index == 7) return white;
    return white;
  }

  float cbrt(float f) {
    return sign(f) * pow(abs(f), 1.0 / 3.0);
  }

  float bezier(vec2 a, vec2 b, vec2 c, vec2 p) { // from https://www.shadertoy.com/view/lsdBDS
    vec2 ny = normalize(a - 2.0 * b + c);
    vec2 nx = vec2(ny.y, -ny.x);
    float xa = dot(a - b, ny) / dot(a - b, nx) / 2.0;
    float xc = dot(c - b, ny) / dot(c - b, nx) / 2.0;
    float scale = (xa - xc) / dot(a - c, nx);
    vec2 vertex = a - (nx * xa + ny * xa * xa) / scale;
    vec2 p2 = (p - vertex) * mat2(nx, ny) * scale;
    float min_x = min(xa, xc);
    float max_x = max(xa, xc);
    float l = 0.5 - p2.y;
    float e = -(l * l * l / 27.0);
    float dis = p2.x * p2.x * 0.25 - 4.0 * e;
    if (0.0 <= dis) {
      float f = p2.x * 0.25 + sign(p2.x) * sqrt(dis) * 0.5;
      float qx = clamp(cbrt(f) + cbrt(e / f), min_x, max_x);
      return length(vec2(qx, qx * qx) - p2) / scale;
    }
    float r3p = sqrt(p2.y - 0.5) * (2.0 / sqrt(3.0));
    float ac = acos(-1.5 * p2.x / (l * r3p)) / 3.0;
    float qx0 = clamp(r3p * cos(ac              ), min_x, max_x);
    float qx1 = clamp(r3p * cos(ac - 4.188790205), min_x, max_x);
    vec2 d0 = vec2(qx0, qx0 * qx0) - p2;
    vec2 d1 = vec2(qx1, qx1 * qx1) - p2;
    return sqrt(min(dot(d0, d0), dot(d1, d1))) / scale;
  }

  float segment(vec2 a, vec2 b, vec2 p) {
    vec2 ba = b - a;
    vec2 pa = p - a;
    float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
    return length(pa - h * ba);
  }

  void main() {
    vec2 fragCoord = vUv * iResolution.xy;
    // (0,0) at the center, -1 left, 1 right, -1 bottom, 1 top.
    vec2 p = (2.0 * fragCoord - iResolution.xy) / iResolution.x;
    p.y *= min(1.0, iResolution.x / iResolution.y);
    // add two levels of noise to the pixel position:
    // 1. some coarse noise to make the likes look more hand-drawn.
    p += vec2(sin(p.x * 64.0 + p.y * 128.0) * 0.000625,
              sin(p.y * 64.0 + p.x * 32.0) * 0.000625);
    // 2. some fine noise to make the edges look more like ink on paper.
    p += vec2(rand(p.x * 31.0 + p.y * 87.0) * 0.001,
              rand(p.x * 11.0 + p.y * 67.0) * 0.001);

    float outline = 0.0;
    float id = -1.0;

    for (int i = 0; i < LOOP_COUNT; ++i) {
      // beltCount is dynamic so we need to break manually
      // LOOP_COUNT is just a max cap for compilation
      if (i >= iBeltCount) break; 
      float t = iTime + float(i * 16) + 1024.0;
      vec2 p0 = vec2(-1.5, sin(t * 0.02));
      vec2 p1 = vec2(sin(t * 0.1) * 0.1, sin(t * 0.07) * 0.7);
      vec2 p2 = vec2(1.5, sin(t * 0.03));
      vec2 c0 = p1 + vec2(-0.5, sin(t * 0.13) * 0.5);
      vec2 c1 = 2.0 * p1 - c0;
      float dist = min(
        bezier(
          p.x < p1.x ? p0 : p1,
          p.x < p1.x ? c0 : c1,
          p.x < p1.x ? p1 : p2,
          p),
        segment(
          p1,
          p.x < p1.x ? c1 : c0,
          p));

      vec2 p3 = p0 - vec2(1.0 - sin(t * 0.025), 1.0 - sin(t * 0.027)) * 0.05;
      vec2 p4 = p1 + vec2(sin(t * 0.014), sin(t * 0.032)) * 0.05;
      vec2 p5 = p2 + vec2(1.0 - sin(t * 0.014), 1.0 - sin(t * 0.032)) * 0.05;
      vec2 c2 = p4 + vec2(-1.0, sin(t * 0.13)) * 0.5;
      vec2 c3 = 2.0 * p4 - c0;
      float dist2 = min(
        bezier(
          p.x < p4.x ? p3 : p4,
          p.x < p4.x ? c2 : c3,
          p.x < p4.x ? p4 : p5,
          p),
        segment(
          p4,
          p.x < p4.x ? c3 : c2,
          p));
      dist = min(dist, dist2 + 0.01);

      dist *= sin(p.x * 10.0 + sin(p.y)) * 0.2 + 1.0;

      float fill = high_between(dist, -1.0, 0.025);
      float border = high_between(dist, 0.022, 0.028);
      id = mix(id, float(i), fill);
      outline = mix(outline, border, fill);
    }

    vec3 fg = id >= 0.0 ? getFgColor(int(id) / 4) : white;
    vec3 bg = id >= 0.0 ? getBgColor(int(id) / 4) : white;
    // Keep small, broken glints inside the river and moving with its flow.
    // Mix them into the water base first so the stripe pattern is drawn over them.
    float flow = p.x * 0.72 - p.y * 0.42;
    float glintWave = sin(flow * 150.0 - iTime * 1.6
                       + sin(p.y * 8.0 - iTime * 0.35) * 2.0);
    float glintMask = step(0.0, id)
                    * smoothstep(0.91, 0.99, glintWave)
                    * smoothstep(0.12, 0.55, sin(p.x * 13.0 + p.y * 5.0 - iTime * 0.22));
    bg = mix(bg, vec3(0.48, 0.76, 0.72), glintMask * 0.18);
    float stripe = pattern(int(id), p);
    vec3 color = mix(mix(fg, bg, stripe), black, outline);

    // Shade the simulated 2D height field in hard toon bands, and derive
    // foam from its curvature plus the decaying wake history channel.
    float darkWaterMask = 1.0 - smoothstep(-0.95, -0.2, id);
    vec2 waveUv = vUv;
    vec4 waveState = texture2D(uWaveState, waveUv);
    float northHeight = texture2D(uWaveState, waveUv + vec2(0.0, 0.00390625)).r;
    float southHeight = texture2D(uWaveState, waveUv - vec2(0.0, 0.00390625)).r;
    float eastHeight = texture2D(uWaveState, waveUv + vec2(0.00390625, 0.0)).r;
    float westHeight = texture2D(uWaveState, waveUv - vec2(0.00390625, 0.0)).r;
    float height = waveState.r;
    float curvature = abs(northHeight + southHeight + eastHeight + westHeight - 4.0 * height);
    float lowBand = smoothstep(0.045, 0.065, height);
    float middleBand = smoothstep(0.14, 0.17, height);
    float highBand = smoothstep(0.29, 0.33, height);
    float ridgeFoam = smoothstep(0.05, 0.12, curvature) * smoothstep(0.10, 0.17, height);
    float wakeFoam = smoothstep(0.34, 0.64, waveState.b);
    color = mix(color, vec3(0.04, 0.13, 0.18), lowBand * darkWaterMask * 0.82);
    color = mix(color, vec3(0.09, 0.25, 0.32), middleBand * darkWaterMask * 0.78);
    color = mix(color, vec3(0.21, 0.40, 0.46), highBand * darkWaterMask * 0.78);
    color = mix(color, vec3(0.55, 0.73, 0.71), max(ridgeFoam, wakeFoam) * darkWaterMask * 0.62);
    gl_FragColor = vec4(color, 1.0);
  }
`;

const burstCurves = [
  [[-0.12, 0.24], [0.18, 0.42], [0.68, 0.08], [1.12, 0.34]],
  [[-0.12, 0.52], [0.20, 0.68], [0.72, 0.34], [1.12, 0.58]],
  [[-0.12, 0.80], [0.24, 0.58], [0.74, 0.92], [1.12, 0.72]],
];

function cubicBezierPoint(points: number[][], t: number) {
  const inverseT = 1 - t;
  const a = inverseT * inverseT * inverseT;
  const b = 3 * inverseT * inverseT * t;
  const c = 3 * inverseT * t * t;
  const d = t * t * t;
  return [
    points[0][0] * a + points[1][0] * b + points[2][0] * c + points[3][0] * d,
    points[0][1] * a + points[1][1] * b + points[2][1] * c + points[3][1] * d,
  ];
}

const Background: React.FC = () => {
  const containerRef = useRef<HTMLDivElement | null>(null);

  useLayoutEffect(() => {
    if (!containerRef.current) return;

    const renderer = new Renderer({ dpr: Math.min(window.devicePixelRatio, 2) });
    const gl = renderer.gl;
    gl.clearColor(0.0, 0.0, 0.0, 0.0);
    gl.clear(gl.COLOR_BUFFER_BIT);

    containerRef.current.appendChild(gl.canvas);

    const camera = new Camera(gl);
    camera.position.z = 1;

    const geometry = new Geometry(gl, {
      position: { size: 2, data: new Float32Array([-1, -1, 3, -1, -1, 3]) },
    });

    const program = new Program(gl, {
      vertex: vertexShader,
      fragment: fragmentShader,
      uniforms: {
        iTime: { value: 0 },
        iResolution: { value: [window.innerWidth, window.innerHeight, 1] },
        iBeltCount: { value: 5 },
      },
    });

    const mesh = new Mesh(gl, { geometry, program });

    const waveMapSize = 256;
    const waveSimulation = new GPGPU(gl, {
      data: new Float32Array(waveMapSize * waveMapSize * 4),
    });
    const initialWaveTexture = waveSimulation.uniform.value;
    const burstPositions = burstCurves.map(() => [0, 0]);
    const simulationPass = waveSimulation.addPass({
      fragment: waveSimulationFragmentShader,
      uniforms: {
        uTexel: { value: [1 / waveMapSize, 1 / waveMapSize] },
        uBursts: { value: burstPositions },
      },
    });
    program.uniforms.uWaveState = waveSimulation.uniform;

    const resize = () => {
      const width = containerRef.current?.clientWidth ?? window.innerWidth;
      const height = containerRef.current?.clientHeight ?? window.innerHeight;
      renderer.setSize(width, height);
      program.uniforms.iResolution.value = [width, height, 1];
    };

    resize();

    let frameId = 0;
    const animate = (t: number) => {
      const elapsed = t * 0.001;
      for (let i = 0; i < burstCurves.length; i += 1) {
        const progress = (elapsed / 18 + i / burstCurves.length) % 1;
        const position = cubicBezierPoint(burstCurves[i], progress);
        burstPositions[i][0] = position[0];
        burstPositions[i][1] = position[1];
      }
      waveSimulation.render();
      program.uniforms.iTime.value = t * 0.001;
      renderer.render({ scene: mesh, camera });
      frameId = requestAnimationFrame(animate);
    };
    frameId = requestAnimationFrame(animate);
    window.addEventListener('resize', resize);

    const incrementBeltCount = (_e: Event) => {
      // TODO: make this change off of the round count, emit a custom event with the number
      program.uniforms.iBeltCount.value = program.uniforms.iBeltCount.value + 1;
    };
    window.addEventListener('loopcount', incrementBeltCount);

    return () => {
      cancelAnimationFrame(frameId);
      window.removeEventListener('resize', resize);
      window.removeEventListener('loopcount', incrementBeltCount);
      simulationPass.program.remove();
      waveSimulation.geometry.remove();
      for (const target of [waveSimulation.fbo.read, waveSimulation.fbo.write]) {
        gl.deleteFramebuffer(target.buffer);
        gl.deleteTexture(target.texture.texture);
      }
      gl.deleteTexture(initialWaveTexture.texture);
      program.remove();
      geometry.remove();
      if (gl.canvas.parentNode) gl.canvas.parentNode.removeChild(gl.canvas);
    };
  }, []);

  return (
    <>
      <div className={styles.background} ref={containerRef} />
      {/* <button
        className={styles.debugButton}
        onClick={() => {
          const event = new Event('loopcount');
          window.dispatchEvent(event);
        }}
      >
        Increment loop count
      </button> */}
    </>
  );
};

export default Background;
