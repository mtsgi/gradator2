import { appendFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateBuildInfo, type GradatorBuildInfo } from './lib/build-info-types.ts';
import { resolveSiteConfig, type GradatorSiteConfig } from './lib/site-config.ts';

export interface LiveSmokeTestOptions {
  readonly site: GradatorSiteConfig;
  readonly expectedSha: string;
  readonly maxAttempts?: number;
  readonly retryDelayMs?: number;
  readonly requestTimeoutMs?: number;
  readonly fetchImpl?: typeof fetch;
  readonly sleepImpl?: (ms: number) => Promise<void>;
  readonly logger?: (line: string) => void;
}

export interface LiveSmokeCheckResult {
  readonly name: string;
  readonly url: string;
  readonly ok: boolean;
  readonly detail: string;
}

export interface LiveSmokeTestReport {
  readonly ok: boolean;
  readonly expectedSha: string;
  readonly observedSha: string | null;
  readonly propagationAttempts: number;
  readonly checks: readonly LiveSmokeCheckResult[];
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

async function fetchWithTimeout(
  url: string,
  timeoutMs: number,
  fetchImpl: typeof fetch,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetchImpl(url, {
      redirect: 'follow',
      headers: {
        'Cache-Control': 'no-cache',
        Pragma: 'no-cache',
      },
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

function extractEditorAssetUrls(html: string): readonly {
  readonly kind: 'script' | 'stylesheet' | 'icon';
  readonly href: string;
}[] {
  const assets: { readonly kind: 'script' | 'stylesheet' | 'icon'; readonly href: string }[] = [];

  for (const match of html.matchAll(/<script\b[^>]*\bsrc="([^"]+)"[^>]*>/gi)) {
    if (match[1]) {
      assets.push({ kind: 'script', href: match[1] });
    }
  }

  for (const match of html.matchAll(/<link\b([^>]*)>/gi)) {
    const attrs = match[1] ?? '';
    const rel = attrs.match(/\brel="([^"]+)"/i)?.[1]?.toLowerCase() ?? '';
    const href = attrs.match(/\bhref="([^"]+)"/i)?.[1];
    if (!href) {
      continue;
    }
    const tokens = rel.split(/\s+/);
    if (tokens.includes('stylesheet')) {
      assets.push({ kind: 'stylesheet', href });
    } else if (tokens.includes('icon')) {
      assets.push({ kind: 'icon', href });
    }
  }

  return assets;
}

/**
 * 公開済み GitHub Pages の実 URL に対して軽量 HTTP スモークテストを実行します（Q6）。
 * - 反映遅延には上限付きリトライで対応し、`build-info.json` の `commitSha` 一致を確認してから詳細検査します。
 * - 失敗時は公開済みであることを区別して明示報告し、自動ロールバックは行いません。
 */
export async function runLiveSmokeTest(
  options: LiveSmokeTestOptions,
): Promise<LiveSmokeTestReport> {
  const maxAttempts = options.maxAttempts ?? 12;
  const retryDelayMs = options.retryDelayMs ?? 10_000;
  const requestTimeoutMs = options.requestTimeoutMs ?? 15_000;
  const fetchImpl = options.fetchImpl ?? fetch;
  const sleepImpl = options.sleepImpl ?? defaultSleep;
  const log = options.logger ?? ((line: string) => console.log(line));
  const { site, expectedSha } = options;

  const checks: LiveSmokeCheckResult[] = [];
  const buildInfoBaseUrl = `${site.editorUrl}build-info.json`;
  let observedBuildInfo: GradatorBuildInfo | null = null;
  let observedSha: string | null = null;
  let propagationAttempts = 0;

  // Phase 1: Bounded retry for GitHub Pages CDN propagation
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    propagationAttempts = attempt;
    const pollUrl = `${buildInfoBaseUrl}?smoke=${String(attempt)}&t=${String(Date.now())}`;
    try {
      const response = await fetchWithTimeout(pollUrl, requestTimeoutMs, fetchImpl);
      if (response.status === 200) {
        const text = await response.text();
        const parsed = validateBuildInfo(JSON.parse(text), buildInfoBaseUrl);
        observedSha = parsed.commitSha;
        if (parsed.commitSha === expectedSha && parsed.dirty === false) {
          observedBuildInfo = parsed;
          log(
            `[smoke] Propagation confirmed on attempt ${String(attempt)}/${String(maxAttempts)}: commitSha=${parsed.commitSha}`,
          );
          break;
        }
        log(
          `[smoke] Attempt ${String(attempt)}/${String(maxAttempts)}: waiting for propagation (live=${parsed.commitSha}, dirty=${String(parsed.dirty)}, expected=${expectedSha})`,
        );
      } else {
        log(
          `[smoke] Attempt ${String(attempt)}/${String(maxAttempts)}: ${buildInfoBaseUrl} returned HTTP ${String(response.status)}`,
        );
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      log(
        `[smoke] Attempt ${String(attempt)}/${String(maxAttempts)}: error fetching build-info.json (${message})`,
      );
    }

    if (attempt < maxAttempts) {
      await sleepImpl(retryDelayMs);
    }
  }

  if (!observedBuildInfo) {
    checks.push({
      name: 'build-info.json propagation & SHA match',
      url: buildInfoBaseUrl,
      ok: false,
      detail: `Expected clean commitSha=${expectedSha} within ${String(maxAttempts)} attempts; last observed SHA=${observedSha ?? 'none'}.`,
    });
    return {
      ok: false,
      expectedSha,
      observedSha,
      propagationAttempts,
      checks,
    };
  }

  checks.push({
    name: 'build-info.json propagation & SHA match',
    url: buildInfoBaseUrl,
    ok: true,
    detail: `Matched ${observedBuildInfo.commitSha} (dirty=false, mode=${observedBuildInfo.publishMode}, attempts=${String(propagationAttempts)})`,
  });

  // Helper to run an HTTP check safely
  async function runCheck(
    name: string,
    url: string,
    verify: (response: Response, body: string) => string | null,
  ): Promise<void> {
    try {
      const response = await fetchWithTimeout(url, requestTimeoutMs, fetchImpl);
      const body = await response.text();
      const failure = verify(response, body);
      if (failure) {
        checks.push({ name, url, ok: false, detail: failure });
      } else {
        checks.push({ name, url, ok: true, detail: `HTTP ${String(response.status)} OK` });
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      checks.push({ name, url, ok: false, detail: `Request failed: ${message}` });
    }
  }

  // Phase 2: Verify live Editor HTML + JS/CSS/icon assets
  let editorHtml = '';
  await runCheck('Editor index HTML', site.editorUrl, (res, body) => {
    if (res.status !== 200) {
      return `Expected HTTP 200, got ${String(res.status)}`;
    }
    const contentType = res.headers.get('content-type') ?? '';
    if (!contentType.includes('text/html')) {
      return `Expected text/html, got "${contentType}"`;
    }
    if (!body.includes('<div id="app">') || !body.includes('Gradator 2')) {
      return 'Editor HTML is missing expected app root or title.';
    }
    editorHtml = body;
    return null;
  });

  if (editorHtml !== '') {
    const assets = extractEditorAssetUrls(editorHtml);
    if (assets.length === 0) {
      checks.push({
        name: 'Editor asset references',
        url: site.editorUrl,
        ok: false,
        detail: 'No JS/CSS/icon asset references found in Editor HTML.',
      });
    } else {
      for (const asset of assets) {
        const assetUrl = new URL(asset.href, site.editorUrl).toString();
        await runCheck(`Editor ${asset.kind} asset`, assetUrl, (res, body) => {
          if (res.status !== 200) {
            return `Expected HTTP 200, got ${String(res.status)}`;
          }
          if (!asset.href.startsWith(site.basePath)) {
            return `Asset href "${asset.href}" does not start with expected base "${site.basePath}".`;
          }
          const contentType = res.headers.get('content-type') ?? '';
          if (asset.kind === 'script' && !contentType.includes('javascript')) {
            return `Unexpected JS content-type "${contentType}"`;
          }
          if (asset.kind === 'stylesheet' && !contentType.includes('text/css')) {
            return `Unexpected CSS content-type "${contentType}"`;
          }
          if (asset.kind === 'icon' && !body.includes('<svg')) {
            return 'Icon asset does not contain <svg>.';
          }
          return null;
        });
      }
    }
  }

  // Root guide llms.txt
  await runCheck('Root guide llms.txt', `${site.editorUrl}llms.txt`, (res, body) => {
    if (res.status !== 200) {
      return `Expected HTTP 200, got ${String(res.status)}`;
    }
    for (const expectedLink of [
      site.editorUrl,
      `${site.docsUrl}llms.txt`,
      `${site.docsUrl}llms-full.txt`,
      `${site.docsUrl}api/docs/pages.json`,
      `${site.docsUrl}openapi.json`,
    ]) {
      if (!body.includes(expectedLink)) {
        return `Missing expected reference "${expectedLink}" in root llms.txt`;
      }
    }
    return null;
  });

  // Docs JA/EN top, deep URLs, Playground, and Editor link
  const docsHtmlChecks: readonly {
    readonly name: string;
    readonly url: string;
    readonly marker: string;
    readonly checkEditorLink?: boolean;
  }[] = [
    {
      name: 'Docs JA home',
      url: site.docsUrl,
      marker: 'Gradator 2 ドキュメント',
      checkEditorLink: true,
    },
    {
      name: 'Docs EN home',
      url: site.docsEnUrl,
      marker: 'Gradator 2 Documentation',
      checkEditorLink: true,
    },
    {
      name: 'Docs deep route (getting-started)',
      url: `${site.docsUrl}getting-started/`,
      marker: 'Getting Started',
    },
    {
      name: 'Docs deep route (api-reference/core)',
      url: `${site.docsUrl}api-reference/core/`,
      marker: '@gradator/core',
    },
    {
      name: 'Docs deep route (en/editor-guide)',
      url: `${site.docsEnUrl}editor-guide/`,
      marker: 'Editor Guide',
    },
    { name: 'Docs Playground', url: site.docsPlaygroundUrl, marker: 'Playground' },
  ];

  for (const item of docsHtmlChecks) {
    await runCheck(item.name, item.url, (res, body) => {
      if (res.status !== 200) {
        return `Expected HTTP 200, got ${String(res.status)}`;
      }
      const contentType = res.headers.get('content-type') ?? '';
      if (!contentType.includes('text/html')) {
        return `Expected text/html, got "${contentType}"`;
      }
      if (!body.includes(item.marker)) {
        return `Missing expected content marker "${item.marker}"`;
      }
      if (item.checkEditorLink && !body.includes(`href="${site.editorUrl}"`)) {
        return `Missing cross-link href="${site.editorUrl}"`;
      }
      return null;
    });
  }

  // Docs authoritative AI artifacts (including hidden .well-known)
  await runCheck('Docs llms.txt', `${site.docsUrl}llms.txt`, (res, body) => {
    if (res.status !== 200) {
      return `Expected HTTP 200, got ${String(res.status)}`;
    }
    if (!body.includes(site.docsUrlNoTrailing)) {
      return `Docs llms.txt missing expected base "${site.docsUrlNoTrailing}"`;
    }
    return null;
  });

  await runCheck('Docs llms-full.txt', `${site.docsUrl}llms-full.txt`, (res, body) => {
    if (res.status !== 200) {
      return `Expected HTTP 200, got ${String(res.status)}`;
    }
    if (!body.includes('runQuickstart') || !body.includes('UNSUPPORTED_SYNTAX')) {
      return 'Docs llms-full.txt missing expected corpus content.';
    }
    return null;
  });

  await runCheck(
    'Docs static JSON API (pages.json)',
    `${site.docsUrl}api/docs/pages.json`,
    (res, body) => {
      if (res.status !== 200) {
        return `Expected HTTP 200, got ${String(res.status)}`;
      }
      const parsed = JSON.parse(body) as {
        readonly count?: number;
        readonly pages?: readonly { readonly url?: string }[];
      };
      if ((parsed.count ?? 0) < 38 || !Array.isArray(parsed.pages)) {
        return `Expected >= 38 pages in pages.json, got ${String(parsed.count)}`;
      }
      const badPage = parsed.pages.find((p) => !p.url?.startsWith(site.docsUrlNoTrailing));
      if (badPage) {
        return `Page URL "${String(badPage.url)}" does not start with "${site.docsUrlNoTrailing}"`;
      }
      return null;
    },
  );

  await runCheck('Docs OpenAPI 3.1', `${site.docsUrl}openapi.json`, (res, body) => {
    if (res.status !== 200) {
      return `Expected HTTP 200, got ${String(res.status)}`;
    }
    const parsed = JSON.parse(body) as { readonly openapi?: string };
    if (!parsed.openapi?.startsWith('3.1')) {
      return `Expected OpenAPI 3.1, got "${String(parsed.openapi)}"`;
    }
    return null;
  });

  await runCheck(
    'Docs hidden .well-known/agent-skills/index.json',
    `${site.docsUrl}.well-known/agent-skills/index.json`,
    (res, body) => {
      if (res.status !== 200) {
        return `Expected HTTP 200, got ${String(res.status)} (verify upload-pages-artifact include-hidden-files: true)`;
      }
      JSON.parse(body);
      return null;
    },
  );

  // Custom 404 check: MUST return HTTP 404 (never 200) with bilingual Gradator 404 and return links
  await runCheck(
    'Custom 404 page',
    `${site.editorUrl}__gradator_smoke_404_check__/`,
    (res, body) => {
      if (res.status !== 404) {
        return `Expected HTTP 404 for nonexistent URL, got ${String(res.status)}`;
      }
      if (!body.includes('ページが見つかりません') || !body.includes('Page Not Found')) {
        return '404 body is missing Gradator 2 bilingual not-found content.';
      }
      if (
        !body.includes(`href="${site.basePath}"`) ||
        !body.includes(`href="${site.docsBasePath}"`)
      ) {
        return `404 body is missing return links for "${site.basePath}" and "${site.docsBasePath}".`;
      }
      if (/http-equiv=["']?refresh/i.test(body)) {
        return '404 body must not include automatic meta refresh redirect.';
      }
      return null;
    },
  );

  const allOk = checks.every((check) => check.ok);
  return {
    ok: allOk,
    expectedSha,
    observedSha,
    propagationAttempts,
    checks,
  };
}

async function main(): Promise<void> {
  const expectedSha = (process.env.EXPECTED_COMMIT_SHA ?? '').trim();
  if (!expectedSha) {
    throw new Error('[smoke] EXPECTED_COMMIT_SHA environment variable is required.');
  }

  const pageUrlRaw = process.env.DEPLOYED_PAGE_URL?.trim();
  const envOverrides: Record<string, string | undefined> = { ...process.env };
  if (pageUrlRaw) {
    const parsed = new URL(pageUrlRaw);
    envOverrides.GRADATOR_SITE_ORIGIN = parsed.origin;
    envOverrides.GRADATOR_BASE_PATH = parsed.pathname;
  }

  const site = resolveSiteConfig({ mode: 'pages', env: envOverrides });
  const maxAttempts = Number(process.env.SMOKE_MAX_ATTEMPTS ?? '12');
  const retryDelayMs = Number(process.env.SMOKE_RETRY_DELAY_MS ?? '10000');

  console.log(
    `[smoke] Starting post-deploy HTTP smoke test for ${site.editorUrl} (expected SHA: ${expectedSha}, maxAttempts: ${String(maxAttempts)}, retryDelayMs: ${String(retryDelayMs)})...`,
  );

  const report = await runLiveSmokeTest({
    site,
    expectedSha,
    maxAttempts,
    retryDelayMs,
  });

  const summaryLines = [
    report.ok
      ? '### ✅ Post-Deploy Live HTTP Smoke Test Passed'
      : '### ⚠️ DEPLOYED — Post-Deploy Live HTTP Smoke Test FAILED (No Auto-Rollback)',
    '',
    `- **Deployed URL**: ${site.editorUrl}`,
    `- **Expected Commit SHA**: \`${report.expectedSha}\``,
    `- **Observed Commit SHA**: \`${report.observedSha ?? 'none'}\` (attempts: ${String(report.propagationAttempts)})`,
    '',
    '| Check | Status | Detail |',
    '| --- | --- | --- |',
    ...report.checks.map(
      (check) => `| ${check.name} | ${check.ok ? '✅' : '❌'} | ${check.detail} |`,
    ),
    '',
  ];

  if (!report.ok) {
    summaryLines.push(
      '> **Important**: The GitHub Pages deployment has **already completed** and was **not** automatically rolled back. Inspect the failed check(s) above; if the live site is broken, pin `.github/pages-publish.json` on `master` to the last known-good `#20+` commit SHA and run `workflow_dispatch`.',
      '',
    );
  }

  const summaryPath = process.env.GITHUB_STEP_SUMMARY;
  if (summaryPath) {
    appendFileSync(summaryPath, `${summaryLines.join('\n')}\n`, 'utf8');
  }

  for (const check of report.checks) {
    const prefix = check.ok ? '[smoke] PASS' : '[smoke] FAIL';
    console.log(`${prefix}: ${check.name} (${check.url}) -> ${check.detail}`);
  }

  if (!report.ok) {
    console.error(
      `::error title=Post-deploy smoke test failed (site already deployed)::Live smoke test failed for ${site.editorUrl} (expected SHA ${expectedSha}). Automatic rollback is disabled; review logs and pin a known-good SHA if needed.`,
    );
    process.exit(1);
  }
}

const isDirectExecution =
  process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectExecution) {
  await main();
}
