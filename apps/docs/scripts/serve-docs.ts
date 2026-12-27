import { existsSync, readFileSync, statSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const DOCS_DIR = path.resolve(SCRIPT_DIR, '..');
const DEFAULT_DIST_DIR = path.join(DOCS_DIR, 'dist');
const DEFAULT_DOCS_BASE = '/gradator2/docs/';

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

function normalizeBase(raw: string | undefined, fallback: string): string {
  const value = (raw ?? fallback).trim();
  if (!value || value === '/') {
    return '/';
  }
  const withLeading = value.startsWith('/') ? value : `/${value}`;
  return withLeading.endsWith('/') ? withLeading : `${withLeading}/`;
}

interface CliOptions {
  readonly host: string;
  readonly port: number;
  readonly basePath: string;
  readonly rootDir: string;
}

function parseCliArgs(argv: readonly string[]): CliOptions {
  let host = process.env.HOST ?? '127.0.0.1';
  let port = Number(process.env.PORT ?? '4175');
  let baseRaw = process.env.GRADATOR_DOCS_BASE;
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
      rootDir = path.resolve(DOCS_DIR, next);
      index += 1;
    }
  }

  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`Invalid port: ${String(port)}`);
  }

  return {
    host,
    port,
    basePath: normalizeBase(baseRaw, DEFAULT_DOCS_BASE),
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

function resolveTargetFile(rootDir: string, relativePath: string): string | null {
  const normalized = relativePath.replace(/^\/+/, '');
  const candidate = path.resolve(rootDir, normalized);
  if (candidate !== rootDir && !candidate.startsWith(`${rootDir}${path.sep}`)) {
    return null;
  }

  if (existsSync(candidate)) {
    const stats = statSync(candidate);
    if (stats.isFile()) {
      return candidate;
    }
    if (stats.isDirectory()) {
      const indexHtml = path.join(candidate, 'index.html');
      if (existsSync(indexHtml) && statSync(indexHtml).isFile()) {
        return indexHtml;
      }
    }
  }

  // GitHub Pages serves `/foo` from `/foo.html` or `/foo/index.html`
  if (!path.extname(candidate)) {
    const htmlFile = `${candidate}.html`;
    if (existsSync(htmlFile) && statSync(htmlFile).isFile()) {
      return htmlFile;
    }
  }

  return null;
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

  if (basePath !== '/') {
    const baseWithoutTrailing = basePath.slice(0, -1);
    if (pathname === baseWithoutTrailing) {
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
  const targetFile = resolveTargetFile(rootDir, relativePath);
  if (!targetFile) {
    sendText(res, 404, 'Not Found\n');
    return;
  }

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
      `[serve:docs] Docs build directory not found at ${rootDir}. Run "npm run build:docs" first.`,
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
      `[serve:docs] Serving ${rootDir} at http://${host}:${String(port)}${basePath} (strict subpath mode)`,
    );
  });
}

main();
