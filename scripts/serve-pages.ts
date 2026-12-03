import { existsSync, readFileSync, statSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_PAGES_BASE_PATH, resolveBasePath } from '../apps/web/src/lib/base-path.ts';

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

  return {
    host,
    port,
    basePath: resolveBasePath(baseRaw, DEFAULT_PAGES_BASE_PATH),
    rootDir,
  };
}

function sendText(res: ServerResponse, statusCode: number, body: string): void {
  res.writeHead(statusCode, {
    'Content-Type': 'text/plain; charset=utf-8',
    'Cache-Control': 'no-cache',
  });
  res.end(body);
}

function handleRequest(
  req: IncomingMessage,
  res: ServerResponse,
  basePath: string,
  rootDir: string,
): void {
  const method = req.method ?? 'GET';
  if (method !== 'GET' && method !== 'HEAD') {
    sendText(res, 405, 'Method Not Allowed\n');
    return;
  }

  const parsedUrl = new URL(req.url ?? '/', 'http://localhost');
  let pathname: string;
  try {
    pathname = decodeURIComponent(parsedUrl.pathname);
  } catch {
    sendText(res, 400, 'Bad Request\n');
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
      sendText(res, 404, `Not Found (expected subpath "${basePath}")\n`);
      return;
    }
  }

  const relativePath = pathname.slice(basePath.length);
  const resolvedPath = path.resolve(rootDir, relativePath);

  if (resolvedPath !== rootDir && !resolvedPath.startsWith(`${rootDir}${path.sep}`)) {
    sendText(res, 403, 'Forbidden\n');
    return;
  }

  if (!existsSync(resolvedPath)) {
    sendText(res, 404, 'Not Found\n');
    return;
  }

  const stats = statSync(resolvedPath);
  let targetFile = resolvedPath;

  if (stats.isDirectory()) {
    if (!pathname.endsWith('/')) {
      res.writeHead(301, {
        Location: `${pathname}/${parsedUrl.search}`,
        'Cache-Control': 'no-cache',
      });
      res.end();
      return;
    }

    targetFile = path.join(resolvedPath, 'index.html');
    if (!existsSync(targetFile) || !statSync(targetFile).isFile()) {
      sendText(res, 404, 'Not Found\n');
      return;
    }
  } else if (!stats.isFile()) {
    sendText(res, 404, 'Not Found\n');
    return;
  }

  const ext = path.extname(targetFile).toLowerCase();
  const contentType = CONTENT_TYPES[ext] ?? 'application/octet-stream';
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
      `[serve:pages] Serving ${rootDir} at http://${host}:${String(port)}${basePath} (strict subpath mode)`,
    );
  });
}

main();
