import {
  angle,
  createColorHint,
  createColorStop,
  createConicGradient,
  createLinearGradient,
  createRadialGradient,
  gradientPosition,
  hsl,
  linearAngleDirection,
  percentage,
  positionValue,
  radialExtentSize,
  srgb,
} from '@gradator/core';
import type { BuiltinPreset } from './preset-schema.ts';

/**
 * Static, read-only catalog of built-in presets covering all 6 CSS gradient
 * types (linear, radial, conic × repeating) plus alpha transparency & ColorHint.
 * Strictly separated from user presets and localStorage persistence.
 */
export const BUILTIN_PRESETS: readonly BuiltinPreset[] = Object.freeze([
  {
    id: 'builtin:linear-sky-violet',
    name: 'Sky to Violet',
    readonly: true,
    summary: 'Linear · 135deg',
    gradient: createLinearGradient({
      id: 'builtin-linear-sky-violet',
      repeating: false,
      direction: linearAngleDirection(angle(135, 'deg')),
      stops: [
        createColorStop({
          id: 'stop-1',
          color: srgb(56, 189, 248, 1),
          position: percentage(0),
        }),
        createColorStop({
          id: 'stop-2',
          color: srgb(139, 92, 246, 1),
          position: percentage(100),
        }),
      ],
    }),
  },
  {
    id: 'builtin:linear-amber-glass',
    name: 'Amber Mist',
    readonly: true,
    summary: 'Linear · Alpha + Hint',
    gradient: createLinearGradient({
      id: 'builtin-linear-amber-glass',
      repeating: false,
      direction: linearAngleDirection(angle(120, 'deg')),
      stops: [
        createColorStop({
          id: 'stop-1',
          color: srgb(251, 146, 60, 0.95),
          position: percentage(0),
        }),
        createColorHint({
          id: 'hint-1',
          position: percentage(35),
        }),
        createColorStop({
          id: 'stop-2',
          color: srgb(244, 63, 94, 0.72),
          position: percentage(65),
        }),
        createColorStop({
          id: 'stop-3',
          color: srgb(15, 23, 42, 0.15),
          position: percentage(100),
        }),
      ],
    }),
  },
  {
    id: 'builtin:repeating-linear-stripes',
    name: 'Diagonal Stripes',
    readonly: true,
    summary: 'Repeating Linear · 45deg',
    gradient: createLinearGradient({
      id: 'builtin-repeating-linear-stripes',
      repeating: true,
      direction: linearAngleDirection(angle(45, 'deg')),
      stops: [
        createColorStop({
          id: 'stop-1',
          color: srgb(129, 140, 248, 1),
          position: percentage(0),
        }),
        createColorStop({
          id: 'stop-2',
          color: srgb(129, 140, 248, 1),
          position: percentage(10),
        }),
        createColorStop({
          id: 'stop-3',
          color: srgb(35, 38, 44, 1),
          position: percentage(10),
        }),
        createColorStop({
          id: 'stop-4',
          color: srgb(35, 38, 44, 1),
          position: percentage(20),
        }),
      ],
    }),
  },
  {
    id: 'builtin:radial-studio-glow',
    name: 'Studio Spotlight',
    readonly: true,
    summary: 'Radial · Ellipse',
    gradient: createRadialGradient({
      id: 'builtin-radial-studio-glow',
      repeating: false,
      shape: 'ellipse',
      size: radialExtentSize('farthest-corner'),
      position: gradientPosition(positionValue(percentage(30)), positionValue(percentage(25))),
      stops: [
        createColorStop({
          id: 'stop-1',
          color: hsl(192, 95, 68, 1),
          position: percentage(0),
        }),
        createColorStop({
          id: 'stop-2',
          color: hsl(234, 82, 58, 0.85),
          position: percentage(48),
        }),
        createColorStop({
          id: 'stop-3',
          color: srgb(17, 19, 24, 0.96),
          position: percentage(100),
        }),
      ],
    }),
  },
  {
    id: 'builtin:repeating-radial-ripples',
    name: 'Concentric Ripples',
    readonly: true,
    summary: 'Repeating Radial · Circle',
    gradient: createRadialGradient({
      id: 'builtin-repeating-radial-ripples',
      repeating: true,
      shape: 'circle',
      size: radialExtentSize('closest-side'),
      position: gradientPosition(positionValue(percentage(50)), positionValue(percentage(50))),
      stops: [
        createColorStop({
          id: 'stop-1',
          color: srgb(56, 189, 248, 0.9),
          position: percentage(0),
        }),
        createColorStop({
          id: 'stop-2',
          color: srgb(30, 41, 59, 0.95),
          position: percentage(12),
        }),
        createColorStop({
          id: 'stop-3',
          color: srgb(56, 189, 248, 0.9),
          position: percentage(24),
        }),
      ],
    }),
  },
  {
    id: 'builtin:conic-prism-wheel',
    name: 'Prism Wheel',
    readonly: true,
    summary: 'Conic · 360deg HSL',
    gradient: createConicGradient({
      id: 'builtin-conic-prism-wheel',
      repeating: false,
      angle: angle(0, 'deg'),
      position: gradientPosition(positionValue(percentage(50)), positionValue(percentage(50))),
      stops: [
        createColorStop({
          id: 'stop-1',
          color: hsl(210, 92, 62, 1),
          position: angle(0, 'deg'),
        }),
        createColorStop({
          id: 'stop-2',
          color: hsl(290, 84, 64, 1),
          position: angle(120, 'deg'),
        }),
        createColorStop({
          id: 'stop-3',
          color: hsl(32, 95, 60, 1),
          position: angle(240, 'deg'),
        }),
        createColorStop({
          id: 'stop-4',
          color: hsl(210, 92, 62, 1),
          position: angle(360, 'deg'),
        }),
      ],
    }),
  },
  {
    id: 'builtin:repeating-conic-sunburst',
    name: 'Sunburst Rays',
    readonly: true,
    summary: 'Repeating Conic · 30deg',
    gradient: createConicGradient({
      id: 'builtin-repeating-conic-sunburst',
      repeating: true,
      angle: angle(15, 'deg'),
      position: gradientPosition(positionValue(percentage(50)), positionValue(percentage(50))),
      stops: [
        createColorStop({
          id: 'stop-1',
          color: srgb(251, 191, 36, 0.95),
          position: angle(0, 'deg'),
        }),
        createColorStop({
          id: 'stop-2',
          color: srgb(251, 191, 36, 0.95),
          position: angle(15, 'deg'),
        }),
        createColorStop({
          id: 'stop-3',
          color: srgb(30, 41, 59, 0.95),
          position: angle(15, 'deg'),
        }),
        createColorStop({
          id: 'stop-4',
          color: srgb(30, 41, 59, 0.95),
          position: angle(30, 'deg'),
        }),
      ],
    }),
  },
]);
