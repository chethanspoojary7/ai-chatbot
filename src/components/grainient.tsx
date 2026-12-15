"use client";

import { useEffect, useMemo, useRef, type CSSProperties } from "react";

type GrainientProps = {
  colors?: string[];
  angle?: number;
  bands?: number;
  flow?: number;
  scale?: number;
  speed?: number;
  silk?: number;
  grainAmount?: number;
  grainSize?: number;
  variation?: number;
  className?: string;
  style?: CSSProperties;
};

type GrainientSettings = {
  colors: string[];
  colorValues: Float32Array;
  angle: number;
  bands: number;
  flow: number;
  scale: number;
  speed: number;
  silk: number;
  grainAmount: number;
  grainSize: number;
  variation: number;
};

const DEFAULT_COLORS = ["#050609", "#0b1230", "#1e3fd8", "#38bdf8"];
const MAX_COLORS = 8;

const VERTEX_SHADER = `#version 300 es
out vec2 vUv;
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  vUv = p;
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

const FRAGMENT_SHADER = `#version 300 es
precision highp float;
precision highp int;
uniform vec2 uResolution;
uniform float uTime;
uniform float uAngle;
uniform float uBands;
uniform float uFlow;
uniform float uScale;
uniform float uSilk;
uniform float uGrain;
uniform float uGrainSize;
uniform float uVariation;
uniform int uCount;
uniform vec3 uColors[8];
in vec2 vUv;
out vec4 outColor;

float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash(i);
  float b = hash(i + vec2(1.0, 0.0));
  float c = hash(i + vec2(0.0, 1.0));
  float d = hash(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

void main() {
  float angle = radians(uAngle);
  vec2 direction = normalize(vec2(sin(angle), cos(angle)));
  vec2 p = (vUv - 0.5) * vec2(uResolution.x / uResolution.y, 1.0);
  float wave = noise((p + vec2(uTime * 0.12, -uTime * 0.08) + uVariation) * uScale * 3.0);
  float coordinate = dot(p, direction) + 0.5 + (wave - 0.5) * uFlow;
  coordinate = clamp(coordinate, 0.0, 1.0);
  if (uBands > 1.0) {
    float band = coordinate * uBands;
    float cycle = floor(band);
    coordinate = fract(band);
    if (mod(cycle, 2.0) > 0.5) coordinate = 1.0 - coordinate;
  }

  float scaled = coordinate * float(uCount - 1);
  int index = min(int(floor(scaled)), uCount - 2);
  float blend = smoothstep(0.0, 1.0, fract(scaled));
  vec3 color = mix(uColors[index], uColors[index + 1], blend);
  color += vec3(sin(coordinate * 18.0 - uTime) * uSilk * 0.045);

  vec2 grainPosition = floor(gl_FragCoord.xy / max(uGrainSize, 0.5));
  float grain = hash(grainPosition + floor(uTime * 24.0)) - 0.5;
  color += vec3(grain * uGrain);
  outColor = vec4(clamp(color, 0.0, 1.0), 1.0);
}`;

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function parseHexColor(color: string): [number, number, number] {
  const hex = color.trim().replace(/^#/, "");
  const expanded =
    hex.length === 3 ? [...hex].map((digit) => `${digit}${digit}`).join("") : hex;

  if (!/^[\da-f]{6}$/i.test(expanded)) {
    throw new Error(`Grainient requires 3- or 6-digit hex colors. Received "${color}".`);
  }

  return [
    parseInt(expanded.slice(0, 2), 16) / 255,
    parseInt(expanded.slice(2, 4), 16) / 255,
    parseInt(expanded.slice(4, 6), 16) / 255,
  ];
}

function compileShader(
  gl: WebGL2RenderingContext,
  type: number,
  source: string
): WebGLShader | null {
  const shader = gl.createShader(type);
  if (!shader) return null;

  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (gl.getShaderParameter(shader, gl.COMPILE_STATUS)) return shader;

  console.error("Grainient shader compilation failed:", gl.getShaderInfoLog(shader));
  gl.deleteShader(shader);
  return null;
}

export function Grainient({
  colors = DEFAULT_COLORS,
  angle = 125,
  bands = 1,
  flow = 0.55,
  scale = 1.2,
  speed = 0.25,
  silk = 0.25,
  grainAmount = 0.025,
  grainSize = 1.2,
  variation = 4,
  className = "",
  style,
}: GrainientProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const settings = useMemo<GrainientSettings>(() => {
    const palette = (colors.length ? colors : DEFAULT_COLORS).slice(0, MAX_COLORS);
    const normalizedColors = palette.length > 1 ? palette : [palette[0], palette[0]];

    return {
      colors: normalizedColors,
      colorValues: new Float32Array(normalizedColors.flatMap(parseHexColor)),
      angle,
      bands: clamp(bands, 1, 8),
      flow: clamp(flow, 0, 3),
      scale: clamp(scale, 0.25, 3),
      speed: Math.max(0, speed),
      silk: clamp(silk, 0, 1),
      grainAmount: clamp(grainAmount, 0, 0.5),
      grainSize: clamp(grainSize, 0.5, 4),
      variation: Math.max(0, variation),
    };
  }, [angle, bands, colors, flow, grainAmount, grainSize, scale, silk, speed, variation]);
  const settingsRef = useRef(settings);

  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const gl = canvas?.getContext("webgl2", {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
    });

    if (!canvas || !gl) {
      console.error("Grainient requires WebGL 2 support.");
      return;
    }

    const vertexShader = compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER);
    const fragmentShader = compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER);
    if (!vertexShader || !fragmentShader) {
      if (vertexShader) gl.deleteShader(vertexShader);
      if (fragmentShader) gl.deleteShader(fragmentShader);
      return;
    }

    const program = gl.createProgram();
    if (!program) {
      gl.deleteShader(vertexShader);
      gl.deleteShader(fragmentShader);
      console.error("Grainient could not create a WebGL program.");
      return;
    }

    gl.attachShader(program, vertexShader);
    gl.attachShader(program, fragmentShader);
    gl.linkProgram(program);
    gl.deleteShader(vertexShader);
    gl.deleteShader(fragmentShader);

    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      console.error("Grainient program linking failed:", gl.getProgramInfoLog(program));
      gl.deleteProgram(program);
      return;
    }

    const vertexArray = gl.createVertexArray();
    if (!vertexArray) {
      console.error("Grainient could not create a WebGL vertex array.");
      gl.deleteProgram(program);
      return;
    }

    const locations = {
      resolution: gl.getUniformLocation(program, "uResolution"),
      time: gl.getUniformLocation(program, "uTime"),
      angle: gl.getUniformLocation(program, "uAngle"),
      bands: gl.getUniformLocation(program, "uBands"),
      flow: gl.getUniformLocation(program, "uFlow"),
      scale: gl.getUniformLocation(program, "uScale"),
      silk: gl.getUniformLocation(program, "uSilk"),
      grain: gl.getUniformLocation(program, "uGrain"),
      grainSize: gl.getUniformLocation(program, "uGrainSize"),
      variation: gl.getUniformLocation(program, "uVariation"),
      count: gl.getUniformLocation(program, "uCount"),
      colors: gl.getUniformLocation(program, "uColors[0]"),
    };

    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let frameId = 0;
    let startTime = 0;
    let lastDraw = 0;

    const draw = (now: number) => {
      if (!canvas.isConnected) return;

      const current = settingsRef.current;
      const width = Math.max(1, canvas.clientWidth);
      const height = Math.max(1, canvas.clientHeight);
      const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
      const pixelWidth = Math.round(width * pixelRatio);
      const pixelHeight = Math.round(height * pixelRatio);

      if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
        canvas.width = pixelWidth;
        canvas.height = pixelHeight;
      }

      const elapsed = reducedMotion ? 0 : (now - startTime) / 1000;
      gl.bindVertexArray(vertexArray);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.useProgram(program);
      gl.uniform2f(locations.resolution, width, height);
      gl.uniform1f(locations.time, elapsed * current.speed);
      gl.uniform1f(locations.angle, current.angle);
      gl.uniform1f(locations.bands, current.bands);
      gl.uniform1f(locations.flow, current.flow);
      gl.uniform1f(locations.scale, current.scale);
      gl.uniform1f(locations.silk, current.silk);
      gl.uniform1f(locations.grain, current.grainAmount);
      gl.uniform1f(locations.grainSize, current.grainSize * pixelRatio);
      gl.uniform1f(locations.variation, current.variation);
      gl.uniform1i(locations.count, current.colors.length);
      gl.uniform3fv(locations.colors, current.colorValues);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };

    const animate = (now: number) => {
      if (now - lastDraw >= 1000 / 30) {
        lastDraw = now;
        draw(now);
      }
      frameId = requestAnimationFrame(animate);
    };

    const resizeObserver = new ResizeObserver(() => draw(performance.now()));
    resizeObserver.observe(canvas);
    startTime = performance.now();
    draw(startTime);

    if (!reducedMotion && settingsRef.current.speed > 0) {
      frameId = requestAnimationFrame(animate);
    }

    return () => {
      cancelAnimationFrame(frameId);
      resizeObserver.disconnect();
      gl.deleteVertexArray(vertexArray);
      gl.deleteProgram(program);
    };
  }, []);

  return (
    <div
      className={`grainient-container${className ? ` ${className}` : ""}`}
      style={style}
    >
      <canvas ref={canvasRef} className="grainient-canvas" aria-hidden="true" />
    </div>
  );
}
