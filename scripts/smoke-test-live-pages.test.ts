import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { sha256Hex } from './lib/artifact-provenance.ts';
import type { GradatorBuildInfo } from './lib/build-info-types.ts';
import { renderCustom404Html, renderRootLlmsTxt } from './lib/pages-artifacts.ts';
import type { PagesPublishMode } from './lib/publish-config.ts';
import { resolveSiteConfig } from './lib/site-config.ts';
import { runLiveSmokeTest } from './smoke-test-live-pages.ts';

const OLD_SHA = '1111111111111111111111111111111111111111';
const NEW_SHA = '2222222222222222222222222222222222222222';

interface MockBuildInfoVariant {
  readonly sha: string;
  readonly publishMode: PagesPublishMode;
  readonly builtAt: string;
  readonly dirty?: boolean;
}

interface MockServerOptions {
  readonly staleVariant?: MockBuildInfoVariant;
  readonly staleBuildInfoCount?: number;
  readonly targetVariant?: MockBuildInfoVariant;
  readonly return200For404?: boolean;
  readonly dropWellKnown?: boolean;
}

const activeServers: Server[] = [];

afterEach(async () => {
  while (activeServers.length > 0) {
    const server = activeServers.pop();
    if (server) {
      await new Promise<void>((resolve) => {
        server.close(() => resolve());
      });
    }
  }
});

function serializeBuildInfoForOrigin(
  origin: string,
  variant: MockBuildInfoVariant,
): { readonly info: GradatorBuildInfo; readonly raw: string; readonly sha256: string } {
  const site = resolveSiteConfig({
    mode: 'pages',
    env: { GRADATOR_SITE_ORIGIN: origin, GRADATOR_BASE_PATH: '/gradator2/' },
  });
  const info: GradatorBuildInfo = {
    schemaVersion: 1,
    commitSha: variant.sha,
    shortSha: variant.sha.slice(0, 7),
    commitUrl: `https://github.com/mtsgi/gradator2/commit/${variant.sha}`,
    dirty: variant.dirty ?? false,
    builtAt: variant.builtAt,
    releaseStatus: 'development',
    npmPublished: false,
    publishMode: variant.publishMode,
    targetRef: variant.publishMode === 'pinned' ? variant.sha : 'master',
    packages: { core: '0.1.0', css: '0.1.0', web: '0.1.0', docs: '0.1.0' },
    site: {
      origin: site.siteOrigin,
      basePath: site.basePath,
      editorUrl: site.editorUrl,
      docsUrl: site.docsUrl,
    },
  };
  const raw = `${JSON.stringify(info, null, 2)}\n`;
  return { info, raw, sha256: sha256Hex(raw) };
}

async function startMockPagesServer(options: MockServerOptions = {}): Promise<{
  readonly origin: string;
  readonly expectedBuildInfoSha256: string;
}> {
  let buildInfoRequests = 0;
  const targetVariant: MockBuildInfoVariant = options.targetVariant ?? {
    sha: NEW_SHA,
    publishMode: 'auto',
    builtAt: '2026-12-27T01:00:00.000Z',
  };
  const staleVariant: MockBuildInfoVariant = options.staleVariant ?? {
    sha: OLD_SHA,
    publishMode: 'auto',
    builtAt: '2026-12-27T00:00:00.000Z',
  };

  const server = createServer((req, res) => {
    const address = server.address() as AddressInfo;
    const origin = `http://127.0.0.1:${String(address.port)}`;
    const site = resolveSiteConfig({
      mode: 'pages',
      env: { GRADATOR_SITE_ORIGIN: origin, GRADATOR_BASE_PATH: '/gradator2/' },
    });

    const parsedUrl = new URL(req.url ?? '/', origin);
    const pathname = parsedUrl.pathname;

    const send = (status: number, contentType: string, body: string): void => {
      res.writeHead(status, { 'Content-Type': contentType });
      res.end(body);
    };

    if (pathname === '/gradator2/build-info.json') {
      buildInfoRequests += 1;
      const variant =
        options.staleBuildInfoCount !== undefined &&
        buildInfoRequests <= options.staleBuildInfoCount
          ? staleVariant
          : targetVariant;
      const { raw } = serializeBuildInfoForOrigin(origin, variant);
      send(200, 'application/json; charset=utf-8', raw);
      return;
    }

    if (pathname === '/gradator2/') {
      send(
        200,
        'text/html; charset=utf-8',
        `<!doctype html><html><head><title>Gradator 2</title><link rel="icon" href="/gradator2/favicon.svg"><link rel="stylesheet" href="/gradator2/assets/app.css"></head><body><div id="app"></div><script type="module" src="/gradator2/assets/app.js"></script></body></html>`,
      );
      return;
    }
    if (pathname === '/gradator2/assets/app.js') {
      send(200, 'text/javascript; charset=utf-8', 'console.log("ok");');
      return;
    }
    if (pathname === '/gradator2/assets/app.css') {
      send(200, 'text/css; charset=utf-8', 'body{color:#fff}');
      return;
    }
    if (pathname === '/gradator2/favicon.svg') {
      send(200, 'image/svg+xml', '<svg xmlns="http://www.w3.org/2000/svg"></svg>');
      return;
    }
    if (pathname === '/gradator2/llms.txt') {
      const { info } = serializeBuildInfoForOrigin(origin, targetVariant);
      send(200, 'text/plain; charset=utf-8', renderRootLlmsTxt(site, info));
      return;
    }
    if (pathname === '/gradator2/docs/') {
      send(
        200,
        'text/html; charset=utf-8',
        `<!doctype html><html lang="ja"><body><h1>Gradator 2 ドキュメント</h1><a href="${site.editorUrl}">エディタを開く</a></body></html>`,
      );
      return;
    }
    if (pathname === '/gradator2/docs/en/') {
      send(
        200,
        'text/html; charset=utf-8',
        `<!doctype html><html lang="en"><body><h1>Gradator 2 Documentation</h1><a href="${site.editorUrl}">Open Editor</a></body></html>`,
      );
      return;
    }
    if (pathname === '/gradator2/docs/getting-started/') {
      send(200, 'text/html; charset=utf-8', '<h1>Getting Started</h1>');
      return;
    }
    if (pathname === '/gradator2/docs/api-reference/core/') {
      send(200, 'text/html; charset=utf-8', '<h1>@gradator/core API</h1>');
      return;
    }
    if (pathname === '/gradator2/docs/en/editor-guide/') {
      send(200, 'text/html; charset=utf-8', '<h1>Editor Guide</h1>');
      return;
    }
    if (pathname === '/gradator2/docs/playground/') {
      send(200, 'text/html; charset=utf-8', '<h1>Playground</h1>');
      return;
    }
    if (pathname === '/gradator2/docs/llms.txt') {
      send(200, 'text/plain; charset=utf-8', `# Gradator 2 Docs\n${site.docsUrlNoTrailing}\n`);
      return;
    }
    if (pathname === '/gradator2/docs/llms-full.txt') {
      send(200, 'text/plain; charset=utf-8', 'runQuickstart UNSUPPORTED_SYNTAX');
      return;
    }
    if (pathname === '/gradator2/docs/api/docs/pages.json') {
      const pages = Array.from({ length: 38 }, (_, i) => ({
        url: `${site.docsUrlNoTrailing}/p-${String(i)}`,
      }));
      send(200, 'application/json; charset=utf-8', JSON.stringify({ count: 38, pages }));
      return;
    }
    if (pathname === '/gradator2/docs/openapi.json') {
      send(200, 'application/json; charset=utf-8', JSON.stringify({ openapi: '3.1.0', paths: {} }));
      return;
    }
    if (pathname === '/gradator2/docs/.well-known/agent-skills/index.json') {
      if (options.dropWellKnown) {
        send(404, 'text/plain; charset=utf-8', 'Not Found');
        return;
      }
      send(200, 'application/json; charset=utf-8', JSON.stringify({ skills: [] }));
      return;
    }

    const status = options.return200For404 ? 200 : 404;
    send(status, 'text/html; charset=utf-8', renderCustom404Html(site));
  });

  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });
  activeServers.push(server);

  const address = server.address() as AddressInfo;
  const origin = `http://127.0.0.1:${String(address.port)}`;
  const { sha256 } = serializeBuildInfoForOrigin(origin, targetVariant);
  return { origin, expectedBuildInfoSha256: sha256 };
}

describe('runLiveSmokeTest', () => {
  it('retries during CDN propagation delay and succeeds once expected SHA, digest, and publishMode appear', async () => {
    const { origin, expectedBuildInfoSha256 } = await startMockPagesServer({
      staleBuildInfoCount: 2,
    });
    const site = resolveSiteConfig({
      mode: 'pages',
      env: { GRADATOR_SITE_ORIGIN: origin, GRADATOR_BASE_PATH: '/gradator2/' },
    });

    const report = await runLiveSmokeTest({
      site,
      expectedSha: NEW_SHA,
      expectedBuildInfoSha256,
      expectedPublishMode: 'auto',
      maxAttempts: 4,
      retryDelayMs: 1,
      sleepImpl: async () => {},
      logger: () => {},
    });

    expect(report.ok).toBe(true);
    expect(report.observedSha).toBe(NEW_SHA);
    expect(report.observedBuildInfoSha256).toBe(expectedBuildInfoSha256);
    expect(report.observedPublishMode).toBe('auto');
    expect(report.propagationAttempts).toBe(3);
  });

  it('distinguishes same-SHA rebuilds by build-info.json SHA-256 digest during propagation', async () => {
    const { origin, expectedBuildInfoSha256 } = await startMockPagesServer({
      staleVariant: {
        sha: NEW_SHA,
        publishMode: 'auto',
        builtAt: '2026-12-27T00:00:00.000Z',
      },
      targetVariant: {
        sha: NEW_SHA,
        publishMode: 'auto',
        builtAt: '2026-12-27T02:00:00.000Z',
      },
      staleBuildInfoCount: 2,
    });
    const site = resolveSiteConfig({
      mode: 'pages',
      env: { GRADATOR_SITE_ORIGIN: origin, GRADATOR_BASE_PATH: '/gradator2/' },
    });

    const report = await runLiveSmokeTest({
      site,
      expectedSha: NEW_SHA,
      expectedBuildInfoSha256,
      expectedPublishMode: 'auto',
      maxAttempts: 4,
      retryDelayMs: 1,
      sleepImpl: async () => {},
      logger: () => {},
    });

    expect(report.ok).toBe(true);
    expect(report.propagationAttempts).toBe(3);
    expect(report.observedBuildInfoSha256).toBe(expectedBuildInfoSha256);
  });

  it('distinguishes Auto -> Pinned publishMode switch for the same SHA', async () => {
    const { origin, expectedBuildInfoSha256 } = await startMockPagesServer({
      staleVariant: {
        sha: NEW_SHA,
        publishMode: 'auto',
        builtAt: '2026-12-27T01:00:00.000Z',
      },
      targetVariant: {
        sha: NEW_SHA,
        publishMode: 'pinned',
        builtAt: '2026-12-27T01:05:00.000Z',
      },
      staleBuildInfoCount: 1,
    });
    const site = resolveSiteConfig({
      mode: 'pages',
      env: { GRADATOR_SITE_ORIGIN: origin, GRADATOR_BASE_PATH: '/gradator2/' },
    });

    const report = await runLiveSmokeTest({
      site,
      expectedSha: NEW_SHA,
      expectedBuildInfoSha256,
      expectedPublishMode: 'pinned',
      maxAttempts: 3,
      retryDelayMs: 1,
      sleepImpl: async () => {},
      logger: () => {},
    });

    expect(report.ok).toBe(true);
    expect(report.propagationAttempts).toBe(2);
    expect(report.observedPublishMode).toBe('pinned');
  });

  it('fails clearly when bounded retries exhaust on stale same-SHA digest or mismatched publishMode', async () => {
    const { origin, expectedBuildInfoSha256 } = await startMockPagesServer({
      staleVariant: {
        sha: NEW_SHA,
        publishMode: 'auto',
        builtAt: '2026-12-27T00:00:00.000Z',
      },
      targetVariant: {
        sha: NEW_SHA,
        publishMode: 'pinned',
        builtAt: '2026-12-27T01:00:00.000Z',
      },
      staleBuildInfoCount: 10,
    });
    const site = resolveSiteConfig({
      mode: 'pages',
      env: { GRADATOR_SITE_ORIGIN: origin, GRADATOR_BASE_PATH: '/gradator2/' },
    });

    const report = await runLiveSmokeTest({
      site,
      expectedSha: NEW_SHA,
      expectedBuildInfoSha256,
      expectedPublishMode: 'pinned',
      maxAttempts: 2,
      retryDelayMs: 1,
      sleepImpl: async () => {},
      logger: () => {},
    });

    expect(report.ok).toBe(false);
    expect(report.observedSha).toBe(NEW_SHA);
    expect(report.observedPublishMode).toBe('auto');
    expect(report.observedBuildInfoSha256).not.toBe(expectedBuildInfoSha256);
    expect(report.propagationAttempts).toBe(2);
  });

  it('detects 404 endpoints wrongly returning HTTP 200 and missing .well-known files', async () => {
    const bad404 = await startMockPagesServer({ return200For404: true });
    const site404 = resolveSiteConfig({
      mode: 'pages',
      env: { GRADATOR_SITE_ORIGIN: bad404.origin, GRADATOR_BASE_PATH: '/gradator2/' },
    });
    const report404 = await runLiveSmokeTest({
      site: site404,
      expectedSha: NEW_SHA,
      expectedBuildInfoSha256: bad404.expectedBuildInfoSha256,
      expectedPublishMode: 'auto',
      maxAttempts: 1,
      sleepImpl: async () => {},
      logger: () => {},
    });
    expect(report404.ok).toBe(false);
    expect(report404.checks.find((c) => c.name === 'Custom 404 page')?.ok).toBe(false);

    const missingWellKnown = await startMockPagesServer({ dropWellKnown: true });
    const siteWk = resolveSiteConfig({
      mode: 'pages',
      env: { GRADATOR_SITE_ORIGIN: missingWellKnown.origin, GRADATOR_BASE_PATH: '/gradator2/' },
    });
    const reportWk = await runLiveSmokeTest({
      site: siteWk,
      expectedSha: NEW_SHA,
      expectedBuildInfoSha256: missingWellKnown.expectedBuildInfoSha256,
      expectedPublishMode: 'auto',
      maxAttempts: 1,
      sleepImpl: async () => {},
      logger: () => {},
    });
    expect(reportWk.ok).toBe(false);
    expect(
      reportWk.checks.find((c) => c.name === 'Docs hidden .well-known/agent-skills/index.json')?.ok,
    ).toBe(false);
  });
});
