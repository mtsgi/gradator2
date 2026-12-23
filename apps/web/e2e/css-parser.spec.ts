import { inflateSync } from 'node:zlib';
import { isColorStop, isSrgbColor, type GradientStop } from '@gradator/core';
import { parseGradient, serializeGradient } from '@gradator/css';
import { expect, test } from '@playwright/test';
import { getNamedColorNames } from '../../../packages/css/src/parse-named-colors.ts';

interface DecodedPng {
  readonly width: number;
  readonly height: number;
  readonly rgba: Uint8Array;
}

function paethPredictor(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) {
    return a;
  }
  if (pb <= pc) {
    return b;
  }
  return c;
}

/**
 * Minimal standard-library PNG decoder (8-bit non-interlaced RGB/RGBA)
 * for pixel-level semantic equivalence assertions in E2E tests.
 */
function decodePngToRgba(buffer: Buffer): DecodedPng {
  if (buffer.length < 8 || buffer.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a') {
    throw new Error('Invalid PNG signature.');
  }

  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  const idatChunks: Buffer[] = [];
  let offset = 8;

  while (offset + 12 <= buffer.length) {
    const length = buffer.readUInt32BE(offset);
    const type = buffer.subarray(offset + 4, offset + 8).toString('ascii');
    const dataStart = offset + 8;
    const dataEnd = dataStart + length;
    if (dataEnd + 4 > buffer.length) {
      throw new Error(`Truncated PNG chunk "${type}".`);
    }

    if (type === 'IHDR') {
      width = buffer.readUInt32BE(dataStart);
      height = buffer.readUInt32BE(dataStart + 4);
      bitDepth = buffer[dataStart + 8];
      colorType = buffer[dataStart + 9];
      const interlace = buffer[dataStart + 12];
      if (bitDepth !== 8 || (colorType !== 2 && colorType !== 6) || interlace !== 0) {
        throw new Error(
          `Unsupported PNG format (bitDepth=${bitDepth}, colorType=${colorType}, interlace=${interlace}).`,
        );
      }
    } else if (type === 'IDAT') {
      idatChunks.push(buffer.subarray(dataStart, dataEnd));
    } else if (type === 'IEND') {
      break;
    }
    offset = dataEnd + 4;
  }

  const bpp = colorType === 6 ? 4 : 3;
  const stride = width * bpp;
  const inflated = inflateSync(Buffer.concat(idatChunks));
  const raw = new Uint8Array(height * stride);

  for (let y = 0; y < height; y += 1) {
    const filterType = inflated[y * (stride + 1)];
    const rowInStart = y * (stride + 1) + 1;
    const rowOutStart = y * stride;

    for (let x = 0; x < stride; x += 1) {
      const val = inflated[rowInStart + x];
      const a = x >= bpp ? raw[rowOutStart + x - bpp] : 0;
      const b = y > 0 ? raw[rowOutStart - stride + x] : 0;
      const c = x >= bpp && y > 0 ? raw[rowOutStart - stride + x - bpp] : 0;

      let recon: number;
      if (filterType === 0) {
        recon = val;
      } else if (filterType === 1) {
        recon = (val + a) & 0xff;
      } else if (filterType === 2) {
        recon = (val + b) & 0xff;
      } else if (filterType === 3) {
        recon = (val + ((a + b) >> 1)) & 0xff;
      } else if (filterType === 4) {
        recon = (val + paethPredictor(a, b, c)) & 0xff;
      } else {
        throw new Error(`Unsupported PNG filter type ${filterType}.`);
      }
      raw[rowOutStart + x] = recon;
    }
  }

  if (bpp === 4) {
    return { width, height, rgba: raw };
  }

  const rgba = new Uint8Array(width * height * 4);
  for (let i = 0, j = 0; i < raw.length; i += 3, j += 4) {
    rgba[j] = raw[i];
    rgba[j + 1] = raw[i + 1];
    rgba[j + 2] = raw[i + 2];
    rgba[j + 3] = 255;
  }
  return { width, height, rgba };
}

interface RenderEquivalenceCase {
  readonly label: string;
  readonly sourceCss: string;
}

const RENDER_EQUIVALENCE_CASES: readonly RenderEquivalenceCase[] = [
  {
    label: 'double-position linear stripes',
    sourceCss: 'linear-gradient(90deg, red 0% 35%, gold 35% 70%, navy 70% 100%)',
  },
  {
    label: 'single-entry double-position linear gradient',
    sourceCss: 'linear-gradient(rebeccapurple 0% 100%)',
  },
  {
    label: 'double-position conic with unitless 0',
    sourceCss: 'conic-gradient(from 0, red 0 90deg, gold 90deg 50%, navy 50% 1turn)',
  },
  {
    label: 'clamped RGB channels and percentage alpha',
    sourceCss: 'linear-gradient(135deg, rgb(300 -10 128 / 150%), rgb(50% 20% 100% / 50%))',
  },
  {
    label: 'HEX 3/4/6/8, named colors, and transparent over alpha backdrop',
    sourceCss:
      'linear-gradient(to right, #f60 0%, #33669980 40%, rebeccapurple 70%, transparent 100%)',
  },
  {
    label: 'HSL hue angle units and clamped negative saturation',
    sourceCss:
      'linear-gradient(to bottom right, hsl(0.25turn 100% 50%), hsl(120 -20% 50% / 120%), hsla(200grad, 80%, 40%, 0.6))',
  },
  {
    label: 'radial 1-value position (percentage)',
    sourceCss: 'radial-gradient(circle closest-side at 25%, #ff5722 0%, #2196f3 100%)',
  },
  {
    label: 'radial 2-value reversed keyword position',
    sourceCss: 'radial-gradient(ellipse 60px 40% at bottom left, #10b981, #1e293b)',
  },
  {
    label: 'radial 4-value reversed axis position',
    sourceCss:
      'radial-gradient(closest-side at bottom 12px right 20%, rgb(255 87 34), rgb(33 150 243))',
  },
  {
    label: 'conic unitless 0 angle/stop/hint and 4-value position',
    sourceCss: 'conic-gradient(from 0 at bottom 16px left 25%, red 0, 0.25turn, blue 1turn)',
  },
  {
    label: 'linear reversed corner keyword and unitless 0',
    sourceCss: 'linear-gradient(to right top, #ff4500 0, #1e90ff 100%)',
  },
  {
    label: 'linear unitless 0 angle direction',
    sourceCss: 'linear-gradient(0, #0ea5e9 0, #6366f1 100%)',
  },
  {
    label: 'repeating-linear-gradient double-position px stripes',
    sourceCss: 'repeating-linear-gradient(45deg, #1e40af 0px 10px, #bfdbfe 10px 20px)',
  },
  {
    label: 'repeating-radial-gradient 4-value position, hint, and translucent stops',
    sourceCss:
      'repeating-radial-gradient(circle farthest-corner at left 10px top 15%, rgb(255 0 0 / 0.8) 0%, 10%, hsl(220 90% 50% / 0.8) 20%)',
  },
  {
    label: 'repeating-conic-gradient unitless 0, double-position, and hint',
    sourceCss:
      'repeating-conic-gradient(from 0 at 40% 60%, #0f172a 0 15deg, 22.5deg, #e2e8f0 30deg 45deg)',
  },
];

test.describe('CSS Gradient Parser real-browser verification', () => {
  test('CSS.supports aligns with parser on valid syntax and rejects 3-value <position>', async ({
    page,
  }) => {
    await page.goto('/');

    const roundTripPairs = RENDER_EQUIVALENCE_CASES.map((item) => {
      const parsed = parseGradient(item.sourceCss);
      if (!parsed.ok) {
        throw new Error(`Parser failed on "${item.label}": ${JSON.stringify(parsed.errors)}`);
      }
      const serialized = serializeGradient(parsed.gradient);
      if (!serialized.ok) {
        throw new Error(
          `Serializer failed on "${item.label}": ${JSON.stringify(serialized.errors)}`,
        );
      }
      return {
        label: item.label,
        sourceCss: item.sourceCss,
        roundTrippedCss: serialized.css,
      };
    });

    const threeValuePositions = [
      'radial-gradient(at right 20px center, red, blue)',
      'radial-gradient(at left 10px top, red, blue)',
      'conic-gradient(at center bottom 20px, red, blue)',
    ];

    for (const bad of threeValuePositions) {
      const parsed = parseGradient(bad);
      expect(parsed.ok, `Parser must reject 3-value <position>: ${bad}`).toBe(false);
    }

    const browserCheck = await page.evaluate(
      ({ pairs, invalidPositions }) => {
        return {
          validResults: pairs.map((p) => ({
            label: p.label,
            sourceSupported: CSS.supports('background-image', p.sourceCss),
            roundTrippedSupported: CSS.supports('background-image', p.roundTrippedCss),
          })),
          invalidResults: invalidPositions.map((css) => ({
            css,
            supported: CSS.supports('background-image', css),
          })),
        };
      },
      { pairs: roundTripPairs, invalidPositions: threeValuePositions },
    );

    for (const r of browserCheck.validResults) {
      expect(r.sourceSupported, `Browser CSS.supports failed for source: ${r.label}`).toBe(true);
      expect(r.roundTrippedSupported, `Browser CSS.supports failed for output: ${r.label}`).toBe(
        true,
      );
    }

    for (const r of browserCheck.invalidResults) {
      expect(r.supported, `Browser CSS.supports should reject 3-value <position>: ${r.css}`).toBe(
        false,
      );
    }
  });

  test('rendered pixels match between source CSS and parse -> serialize output across representative cases', async ({
    page,
  }) => {
    await page.setContent(`
      <!doctype html>
      <html>
        <head>
          <style>
            body { margin: 0; padding: 16px; background: #ffffff; display: flex; gap: 16px; }
            .box {
              width: 128px;
              height: 128px;
              background-color: #d1d5db;
              position: relative;
              overflow: hidden;
            }
            .backdrop {
              position: absolute;
              inset: 0;
              background-image:
                linear-gradient(45deg, #9ca3af 25%, transparent 25%),
                linear-gradient(-45deg, #9ca3af 25%, transparent 25%),
                linear-gradient(45deg, transparent 75%, #9ca3af 75%),
                linear-gradient(-45deg, transparent 75%, #9ca3af 75%);
              background-size: 16px 16px;
              background-position: 0 0, 0 8px, 8px -8px, -8px 0;
            }
            .layer {
              position: absolute;
              inset: 0;
            }
          </style>
        </head>
        <body>
          <div id="orig-box" class="box"><div class="backdrop"></div><div id="orig" class="layer"></div></div>
          <div id="out-box" class="box"><div class="backdrop"></div><div id="out" class="layer"></div></div>
        </body>
      </html>
    `);

    const origBox = page.locator('#orig-box');
    const outBox = page.locator('#out-box');

    for (const item of RENDER_EQUIVALENCE_CASES) {
      const parsed = parseGradient(item.sourceCss);
      if (!parsed.ok) {
        throw new Error(`Parser failed on "${item.label}": ${JSON.stringify(parsed.errors)}`);
      }
      const serialized = serializeGradient(parsed.gradient);
      if (!serialized.ok) {
        throw new Error(
          `Serializer failed on "${item.label}": ${JSON.stringify(serialized.errors)}`,
        );
      }

      await page.evaluate(
        ({ src, out }) => {
          const origEl = document.getElementById('orig');
          const outEl = document.getElementById('out');
          if (!origEl || !outEl) {
            throw new Error('Missing test elements.');
          }
          origEl.style.backgroundImage = src;
          outEl.style.backgroundImage = out;
        },
        { src: item.sourceCss, out: serialized.css },
      );

      const origPng = decodePngToRgba(await origBox.screenshot({ animations: 'disabled' }));
      const outPng = decodePngToRgba(await outBox.screenshot({ animations: 'disabled' }));

      expect(outPng.width).toBe(origPng.width);
      expect(outPng.height).toBe(origPng.height);

      let maxChannelDiff = 0;
      for (let i = 0; i < origPng.rgba.length; i += 1) {
        const diff = Math.abs(origPng.rgba[i] - outPng.rgba[i]);
        if (diff > maxChannelDiff) {
          maxChannelDiff = diff;
        }
      }

      expect(
        maxChannelDiff,
        `Rendered pixel mismatch for "${item.label}"\n  source: ${item.sourceCss}\n  output: ${serialized.css}`,
      ).toBeLessThanOrEqual(1);
    }
  });

  test('all 148 CSS Color 4 named colors match Chromium computed sRGB values', async ({ page }) => {
    const names = getNamedColorNames();
    expect(names).toHaveLength(148);

    await page.setContent('<!doctype html><html><body><div id="probe"></div></body></html>');

    const browserRgbByName = await page.evaluate((colorNames) => {
      const el = document.getElementById('probe');
      if (!el) {
        throw new Error('Missing probe element.');
      }
      return colorNames.map((name) => {
        el.style.color = '';
        el.style.color = name;
        const computed = getComputedStyle(el).color;
        return { name, computed };
      });
    }, names);

    for (const { name, computed } of browserRgbByName) {
      const parsed = parseGradient(`linear-gradient(${name}, black)`);
      if (!parsed.ok) {
        throw new Error(`Failed to parse named color "${name}": ${JSON.stringify(parsed.errors)}`);
      }
      const stop0: GradientStop | undefined = parsed.gradient.stops[0];
      if (!stop0 || !isColorStop(stop0) || !isSrgbColor(stop0.color)) {
        throw new Error(`Expected sRGB color stop for named color "${name}".`);
      }
      expect(
        `rgb(${stop0.color.r}, ${stop0.color.g}, ${stop0.color.b})`,
        `Named color "${name}" RGB mismatch against Chromium`,
      ).toBe(computed);
    }
  });
});
