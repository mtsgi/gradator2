import { existsSync, readFileSync, statSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveSiteConfig } from './lib/site-config.ts';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(SCRIPT_DIR, '..');
const DEFAULT_DIST_DIR = path.join(REPO_ROOT, 'dist-pages');

const CONTENT_TYPES: Readonly<Record<string, string>> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.json': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.mdx': 'text/markdown; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.map': 'application/json; charset=utf-8',
};

interface CliOptions {
  readonly host: string;
  readonly port: number;
  readonly basePath: string;
  readonly rootDir: string;
}

function parseCliArgs(argv: readonly string[]): CliOptions {
  let host = process.env.HOST ?? '127.0.0.1';
  let port = Number(process.env.PORT ?? '4174');
  let baseRaw: string | undefined = process.env.GRADATOR_BASE_PATH;
  let rootDir = DEFAULT_DIST_DIR;

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    const next = argv[index + 1];

    if (arg === '--host' && next !== undefined) {
      host = next;
      index += 1;
    } else if (arg === '--port' && next !== undefined) {
      port = Number(next);
      index += 1;
    } else if (arg === '--base' && next !== undefined) {
      baseRaw = next;
      index += 1;
    } else if (arg === '--dir' && next !== undefined) {
      rootDir = path.resolve(REPO_ROOT, next);
      index += 1;
    }
  }

  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`Invalid port: ${String(port)}`);
  }

  const site = resolveSiteConfig({
    mode: 'pages',
    env: {
      ...process.env,
      ...(baseRaw !== undefined ? { GRADATOR_BASE_PATH: baseRaw } : {}),
    },
  });

  return {
    host,
    port,
    basePath: site.basePath,
    rootDir,
  };
}

function sendText(res: ServerResponse, statusCode: number, body: string, method: string): void {
  const payload = Buffer.from(body, 'utf8');
  res.writeHead(statusCode, {
    'Content-Type': 'text/plain; charset=utf-8',
    'Content-Length': String(payload.byteLength),
    'Cache-Control': 'no-cache',
  });
  if (method === 'HEAD') {
    res.end();
    return;
  }
  res.end(payload);
}

/**
 * GitHub Pages と同様に、ベースパス配下の存在しないパスではルート `404.html` を
 * 厳密に HTTP 404 ステータスで返却します（200 フォールバックや無条件リダイレクトは行いません）。
 */
function sendNotFound(res: ServerResponse, rootDir: string, method: string): void {
  const custom404Path = path.join(rootDir, '404.html');
  if (existsSync(custom404Path) && statSync(custom404Path).isFile()) {
    const payload = readFileSync(custom404Path);
    res.writeHead(404, {
      'Content-Type': 'text/html; charset=utf-8',
      'Content-Length': String(payload.byteLength),
      'Cache-Control': 'no-cache',
    });
    if (method === 'HEAD') {
      res.end();
      return;
    }
    res.end(payload);
    return;
  }

  sendText(res, 404, 'Not Found\n', method);
}

function resolveTarget(
  rootDir: string,
  pathname: string,
  relativePath: string,
):
  | { readonly kind: 'file'; readonly filePath: string }
  | { readonly kind: 'redirect'; readonly location: string }
  | { readonly kind: 'forbidden' }
  | { readonly kind: 'not-found' } {
  const resolvedPath = path.resolve(rootDir, relativePath);
  if (resolvedPath !== rootDir && !resolvedPath.startsWith(`${rootDir}${path.sep}`)) {
    return { kind: 'forbidden' };
  }

  if (existsSync(resolvedPath)) {
    const stats = statSync(resolvedPath);
    if (stats.isFile()) {
      return { kind: 'file', filePath: resolvedPath };
    }
    if (stats.isDirectory()) {
      if (!pathname.endsWith('/')) {
        return { kind: 'redirect', location: `${pathname}/` };
      }
      const indexHtml = path.join(resolvedPath, 'index.html');
      if (existsSync(indexHtml) && statSync(indexHtml).isFile()) {
        return { kind: 'file', filePath: indexHtml };
      }
      return { kind: 'not-found' };
    }
    return { kind: 'not-found' };
  }

  // GitHub Pages clean-URL fallback: `/foo` -> `/foo.html` when no extension is present.
  if (relativePath !== '' && !pathname.endsWith('/') && !path.extname(resolvedPath)) {
    const htmlCandidate = `${resolvedPath}.html`;
    if (existsSync(htmlCandidate) && statSync(htmlCandidate).isFile()) {
      return { kind: 'file', filePath: htmlCandidate };
    }
  }

  return { kind: 'not-found' };
}

function handleRequest(
  req: IncomingMessage,
  res: ServerResponse,
  basePath: string,
  rootDir: string,
): void {
  const method = req.method ?? 'GET';
  if (method !== 'GET' && method !== 'HEAD') {
    sendText(res, 405, 'Method Not Allowed\n', method);
    return;
  }

  const parsedUrl = new URL(req.url ?? '/', 'http://localhost');
  let pathname: string;
  try {
    pathname = decodeURIComponent(parsedUrl.pathname);
  } catch {
    sendText(res, 400, 'Bad Request\n', method);
    return;
  }

  // Strictly enforce GitHub Pages subpath behavior:
  // - `/gradator2` redirects 301 -> `/gradator2/` (preserving query string)
  // - Anything outside `/gradator2/` returns 404 so accidental root asset paths fail immediately.
  if (basePath !== '/') {
    const baseWithoutTrailingSlash = basePath.slice(0, -1);
    if (pathname === baseWithoutTrailingSlash) {
      res.writeHead(301, {
        Location: `${basePath}${parsedUrl.search}`,
        'Cache-Control': 'no-cache',
      });
      res.end();
      return;
    }

    if (!pathname.startsWith(basePath)) {
      sendText(res, 404, `Not Found (expected subpath "${basePath}")\n`, method);
      return;
    }
  }

  const relativePath = pathname.slice(basePath.length);
  const resolved = resolveTarget(rootDir, pathname, relativePath);

  if (resolved.kind === 'forbidden') {
    sendText(res, 403, 'Forbidden\n', method);
    return;
  }
  if (resolved.kind === 'redirect') {
    res.writeHead(301, {
      Location: `${resolved.location}${parsedUrl.search}`,
      'Cache-Control': 'no-cache',
    });
    res.end();
    return;
  }
  if (resolved.kind === 'not-found') {
    sendNotFound(res, rootDir, method);
    return;
  }

  const targetFile = resolved.filePath;
  const ext = path.extname(targetFile).toLowerCase();
  const contentType = targetFile.endsWith('api-catalog')
    ? 'application/linkset+json; charset=utf-8'
    : (CONTENT_TYPES[ext] ?? 'application/octet-stream');
  const payload = readFileSync(targetFile);

  res.writeHead(200, {
    'Content-Type': contentType,
    'Content-Length': String(payload.byteLength),
    'Cache-Control': 'no-cache',
  });

  if (method === 'HEAD') {
    res.end();
    return;
  }

  res.end(payload);
}

function main(): void {
  const { host, port, basePath, rootDir } = parseCliArgs(process.argv.slice(2));

  if (!existsSync(rootDir)) {
    throw new Error(
      `[serve:pages] Artifact directory not found at ${rootDir}. Run "npm run build:pages" first.`,
    );
  }

  const server = createServer((req, res) => {
    handleRequest(req, res, basePath, rootDir);
  });

  const shutdown = (): void => {
    server.close(() => {
      process.exit(0);
    });
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  server.listen(port, host, () => {
    console.log(
      `[serve:pages] Serving ${rootDir} at http://${host}:${String(port)}${basePath} (strict subpath + custom 404 mode)`,
    );
  });
}

main();
