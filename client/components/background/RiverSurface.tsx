import { useEffect, useRef } from 'react';
import { Geometry, Mesh, Program, Renderer, Texture, type OGLRenderingContext } from 'ogl';
import { useAtomValue, useStore } from 'jotai';
import { reducedMotionAtom } from '../../state/motion';
import { gameStateAtom } from '../../state/gameStateAtom';
import { trickResultAtom } from '../../state/gameAtoms';
import { GameState } from '../../types/gameState';
import styles from './Background.module.css';

const calmSpeed = 0.13;
const playingSpeed = 0.28;
const transitionSeconds = 3;

function smoothStep(t: number) {
  return t * t * (3 - 2 * t);
}

const vertex = /* glsl */ `
  attribute vec2 position;
  uniform float aspect;
  uniform float time;
  varying vec2 surface;
  varying vec3 swell;

  // Accumulate elevation and its two spatial derivatives for smooth lighting.
  vec3 wave(vec2 point, vec2 direction, float amplitude, float phase) {
    float angle = dot(direction, point) + phase + time * sqrt(length(direction));
    return amplitude * vec3(sin(angle), direction * cos(angle));
  }

  vec3 river(vec2 point) {
    // Bend the wave fronts with two broader currents moving across the river.
    vec3 bend = wave(point, vec2(1.8, -1.15), 0.122, 0.4)
              + wave(point, vec2(3.65, 1.95), 0.048, 2.7);
    point.y += bend.x;

    // Nearby wavelengths interfere, forming groups of tall and low swells.
    vec3 waves = wave(point, vec2(3.1, 5.2), 0.059, 1.7)
               + wave(point, vec2(1.35, 6.35), 0.021, 2.35)
               + wave(point, vec2(-2.3, 6.8), 0.029, 2.1)
               + wave(point, vec2(-3.85, 8.2), 0.013, 4.6)
               + wave(point, vec2(-4.7, 3.1), 0.024, 0.9)
               + wave(point, vec2(5.4, 10.5), 0.024, 0.2)
               + wave(point, vec2(-7.5, 11.2), 0.015, 1.3)
               + wave(point, vec2(12.0, 16.0), 0.009, 2.8)
               + wave(point, vec2(-18.0, 20.0), 0.005, 0.5);
    // Transform the slopes back so lighting and foam follow the curved crests.
    waves.yz += waves.z * bend.yz;
    return waves;
  }

  void main() {
    float span = min(aspect, 1.0);
    surface = position.xy * vec2(aspect, 2.65) / span;
    swell = river(surface);
    float height = swell.x * (1.0 + 1.65 * swell.x);
    gl_Position = vec4(position.x, position.y + height * span, position.y * 0.5, 1.0);
  }
`;

const fragment = /* glsl */ `
  precision highp float;
  uniform vec3 riverDepth;
  uniform vec3 riverChannel;
  uniform vec3 riverCurrent;
  uniform vec3 riverCrest;
  uniform vec3 riverRipple;
  uniform vec3 riverSpray;
  uniform sampler2D foamTexture;
  uniform float time;
  varying vec2 surface;
  varying vec3 swell;

  float hash(vec3 p) {
    p += dot(p, p.yzx + 33.33);
    return fract((p.x + p.y) * p.z);
  }

  float noise(vec2 point) {
    vec2 cell = floor(point);
    vec2 f = fract(point);
    f = f*f*(3.0 - 2.0*f);
    // The four corners share just two lattice coordinates on each axis.
    vec3 scale = vec3(0.1031, 0.1030, 0.0973);
    vec3 low = fract(cell.xyx * scale);
    vec3 high = fract((cell + 1.0).xyx * scale);
    return mix(mix(hash(low), hash(vec3(high.x, low.y, high.z)), f.x),
               mix(hash(vec3(low.x, high.y, low.z)), hash(high), f.x), f.y);
  }

  void main() {
    vec2 p = surface + vec2(0.09, 0.32) * time;
    float drift = noise(p * 9.0);
    vec2 flow = p + vec2(0.028 * drift, 0.12 * swell.x + 0.022 * drift);
    float ripple = noise(flow * vec2(30.0, 60.0));
    float fleck = noise(flow * vec2(119.0, 185.0) + 2.5 * ripple);
    float textureHeight = (drift - 0.5) * 0.14 + (ripple - 0.5) * 0.10
                        + (fleck - 0.5) * 0.055;
    float light = 0.36 + 2.3 * swell.x - 0.39 * swell.z - 0.16 * swell.y + textureHeight;
    vec3 water = mix(riverDepth, riverChannel,
                     smoothstep(0.02, 0.14, light));
    water = mix(water, riverCurrent, smoothstep(0.32, 0.41, light));
    water = mix(water, riverCrest, smoothstep(0.62, 0.75, light));

    float crest = smoothstep(0.043, 0.13, swell.x + textureHeight * 0.26);
    // Away from the crests, foam is zero and the spray noise can't affect the color.
    if (crest > 0.0) {
      // Start the scrolling highlights on the crown and taper them down the slopes.
      vec2 foamUV = flow * vec2(0.9, 1.25) + vec2(-0.3, 0.56) * time;
      float clump = texture2D(foamTexture, foamUV).r;
      float crown = smoothstep(0.068, 0.115, swell.x)
                  * (1.0 - smoothstep(0.14, 0.48, abs(swell.z)));
      float scrollingFoam = (clump - 0.5) * crown;
      float spray = noise(flow * vec2(245.0, 420.0) - time);
      float ridge = swell.z + textureHeight * 1.4;
      float line = 1.0 - smoothstep(0.018, 0.095, abs(ridge));
      float bubbles = 0.48 * fleck + 0.32 * spray + 0.20 * ripple;
      float froth = smoothstep(0.57, 0.71, bubbles + crest * 0.13 - abs(ridge) * 0.38);
      float foam = crest * max(froth, line * (0.35 + bubbles));
      foam *= 1.0 + 0.44 * scrollingFoam;
      water = mix(water, riverRipple, foam);
      float sprayHighlight = smoothstep(0.45, 0.7, bubbles + 0.20 * scrollingFoam);
      water = mix(water, riverSpray, foam * sprayHighlight);
    }
    gl_FragColor = vec4(water, 1.0);
  }
`;

function createFoamTexture(gl: OGLRenderingContext) {
  const size = 64;
  const cells = 8;
  const cellSize = size / cells;
  let seed = 31;
  const lattice = Float32Array.from({ length: cells * cells }, () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  });
  const image = new Uint8Array(size * size * 4);
  // Wrap the lattice at both edges so the texture repeats without a seam.
  for (let y = 0; y < size; y++) {
    const top = Math.floor(y / cellSize);
    const bottom = (top + 1) % cells;
    const fy = smoothStep((y % cellSize) / cellSize);
    for (let x = 0; x < size; x++) {
      const left = Math.floor(x / cellSize);
      const right = (left + 1) % cells;
      const fx = smoothStep((x % cellSize) / cellSize);
      const a = lattice[top * cells + left] * (1 - fx) + lattice[top * cells + right] * fx;
      const b = lattice[bottom * cells + left] * (1 - fx) + lattice[bottom * cells + right] * fx;
      image[(y * size + x) * 4] = Math.round(255 * (a * (1 - fy) + b * fy));
    }
  }
  return new Texture(gl, {
    image, width: size, height: size,
    wrapS: gl.REPEAT, wrapT: gl.REPEAT, generateMipmaps: false, flipY: false,
  });
}

function createRiverGeometry(gl: OGLRenderingContext) {
  const columns = 215;
  const rows = 281;
  // The shader reads only x and y, and the grid fits in 16-bit indices.
  const position = new Float32Array(columns * rows * 2);
  const index = new Uint16Array((rows - 1) * (columns - 1) * 6);
  const dx = 2 / (columns - 1);
  const dy = 2.6 / (rows - 1);
  let vertex = 0;
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      position[vertex++] = column * dx - 1;
      position[vertex++] = -(row * dy - 1.3);
    }
  }

  // Preserve the plane's triangle order where displaced rows overlap.
  let offset = 0;
  for (let row = 0; row < rows - 1; row++) {
    const top = row * columns;
    const bottom = top + columns;
    for (let column = 0; column < columns - 1; column++) {
      const topLeft = top + column;
      const bottomLeft = bottom + column;
      index[offset++] = topLeft;
      index[offset++] = bottomLeft;
      index[offset++] = topLeft + 1;
      index[offset++] = bottomLeft;
      index[offset++] = bottomLeft + 1;
      index[offset++] = topLeft + 1;
    }
  }
  return new Geometry(gl, { position: { size: 2, data: position }, index: { data: index } });
}

// Let the browser convert OKLab to sRGB once, outside the animation loop.
function waterColors(container: HTMLElement) {
  const styles = getComputedStyle(container);
  const names = ['depth', 'channel', 'current', 'crest', 'ripple', 'spray'];
  const canvas = document.createElement('canvas');
  canvas.width = names.length;
  canvas.height = 1;
  const ctx = canvas.getContext('2d')!;
  names.forEach((name, i) => {
    ctx.fillStyle = styles.getPropertyValue(`--river-${name}`).trim();
    ctx.fillRect(i, 0, 1, 1);
  });
  const pixels = ctx.getImageData(0, 0, names.length, 1).data;
  return Object.fromEntries(names.map((name, i) => {
    const rgb = Array.from(pixels.subarray(i * 4, i * 4 + 3), byte => byte / 255);
    return [`river${name[0].toUpperCase()}${name.slice(1)}`, { value: rgb }];
  }));
}

export default function RiverSurface() {
  const ref = useRef<HTMLDivElement>(null);
  const phase = useAtomValue(gameStateAtom);
  const result = useAtomValue(trickResultAtom);
  const store = useStore();
  const playing = useRef(false);
  useEffect(() => {
    // Finish collecting the last trick before the river settles for betting.
    playing.current = !!result || phase === GameState.PlayingTricks;
  }, [phase, result]);

  useEffect(() => {
    const container = ref.current;
    if (!container) return;
    const canvas = document.createElement('canvas');
    if (!canvas.getContext('webgl2', { alpha: false }) && !canvas.getContext('webgl', { alpha: false })) return;

    const renderer = new Renderer({ canvas, dpr: Math.min(window.devicePixelRatio, 1.5) });
    const gl = renderer.gl;
    const geometry = createRiverGeometry(gl);
    const foamTexture = createFoamTexture(gl);
    const uniforms = {
      ...waterColors(container), foamTexture: { value: foamTexture }, time: { value: 0 }, aspect: { value: 1 },
    };
    const program = new Program(gl, { vertex, fragment, uniforms, cullFace: false });
    const mesh = new Mesh(gl, { geometry, program });
    container.appendChild(canvas);

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    let paused = false;
    let frame = 0;
    let previous = 0;
    let flowProgress = 0;
    const draw = () => {
      const now = performance.now();
      const elapsed = previous ? (now - previous) * 0.001 : 0;
      const dt = Math.min(elapsed, 0.1);
      const step = elapsed / transitionSeconds;
      flowProgress = playing.current ? Math.min(1, flowProgress + step) : Math.max(0, flowProgress - step);
      const speed = calmSpeed + (playingSpeed - calmSpeed) * smoothStep(flowProgress);
      uniforms.time.value += dt * speed;
      previous = now;
      renderer.render({ scene: mesh });
      if (!paused) frame = requestAnimationFrame(draw);
    };
    const restart = () => {
      cancelAnimationFrame(frame);
      previous = 0;
      paused = reducedMotion.matches || store.get(reducedMotionAtom);
      if (document.hidden) return;
      const { clientWidth, clientHeight } = container;
      renderer.setSize(clientWidth, clientHeight);
      uniforms.aspect.value = clientWidth / clientHeight;
      draw();
    };
    restart();
    window.addEventListener('resize', restart);
    document.addEventListener('visibilitychange', restart);
    reducedMotion.addEventListener('change', restart);
    const unsubscribe = store.sub(reducedMotionAtom, restart);
    return () => {
      cancelAnimationFrame(frame);
      unsubscribe();
      window.removeEventListener('resize', restart);
      document.removeEventListener('visibilitychange', restart);
      reducedMotion.removeEventListener('change', restart);
      geometry.remove();
      program.remove();
      gl.deleteTexture(foamTexture.texture);
      canvas.remove();
    };
  }, [store]);

  return <div className={styles.background} ref={ref} aria-hidden="true" />;
}
