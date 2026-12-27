import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const DOCS_DIR = path.resolve(SCRIPT_DIR, '..');
const REPO_ROOT = path.resolve(DOCS_DIR, '../..');
const TYPEDOC_BIN = path.join(
  DOCS_DIR,
  'node_modules',
  '.bin',
  process.platform === 'win32' ? 'typedoc.cmd' : 'typedoc',
);

const GENERATED_MD_DIR = path.join(DOCS_DIR, 'content', '_generated');
const GENERATED_MANIFEST_PATH = path.join(DOCS_DIR, 'src', 'generated', 'api-manifest.json');

// TypeDoc ReflectionKind numeric constants
const KIND_FUNCTION = 64;
const KIND_VARIABLE = 32;
const KIND_INTERFACE = 256;
const KIND_TYPE_ALIAS = 2097152;

interface TypeDocType {
  readonly type: string;
  readonly name?: string;
  readonly value?: unknown;
  readonly types?: readonly TypeDocType[];
  readonly elementType?: TypeDocType;
  readonly target?: TypeDocType | number | string;
  readonly typeArguments?: readonly TypeDocType[];
  readonly operator?: string;
  readonly objectType?: TypeDocType;
  readonly indexType?: TypeDocType;
  readonly checkType?: TypeDocType;
  readonly extendsType?: TypeDocType;
  readonly trueType?: TypeDocType;
  readonly falseType?: TypeDocType;
  readonly queryType?: TypeDocType;
  readonly elements?: readonly TypeDocType[];
  readonly parameter?: string;
  readonly parameterType?: TypeDocType;
  readonly templateType?: TypeDocType;
  readonly head?: string;
  readonly tail?: readonly [TypeDocType, string][];
  readonly declaration?: TypeDocReflection;
  readonly asserts?: boolean;
  readonly targetType?: TypeDocType;
  readonly constraint?: TypeDocType;
}

interface TypeDocCommentPart {
  readonly kind?: string;
  readonly text?: string;
}

interface TypeDocComment {
  readonly summary?: readonly TypeDocCommentPart[];
}

interface TypeDocSource {
  readonly fileName: string;
  readonly line: number;
}

interface TypeDocReflection {
  readonly name: string;
  readonly kind: number;
  readonly flags?: {
    readonly isOptional?: boolean;
    readonly isReadonly?: boolean;
    readonly isRest?: boolean;
  };
  readonly comment?: TypeDocComment;
  readonly type?: TypeDocType;
  readonly defaultValue?: string;
  readonly typeParameters?: readonly TypeDocReflection[];
  readonly parameters?: readonly TypeDocReflection[];
  readonly signatures?: readonly TypeDocReflection[];
  readonly children?: readonly TypeDocReflection[];
  readonly extendedTypes?: readonly TypeDocType[];
  readonly sources?: readonly TypeDocSource[];
}

interface TypeDocProject {
  readonly children?: readonly TypeDocReflection[];
}

export interface ApiManifestSymbol {
  readonly name: string;
  readonly kind: 'function' | 'variable' | 'interface' | 'type' | 'other';
  readonly sourceFile: string;
  readonly anchor: string;
}

export interface ApiManifestPackage {
  readonly packageName: '@gradator/core' | '@gradator/css';
  readonly entryPoint: string;
  readonly exportCount: number;
  readonly symbols: readonly ApiManifestSymbol[];
}

export interface ApiManifest {
  readonly schemaVersion: 1;
  readonly packages: readonly ApiManifestPackage[];
}

interface CategoryRule {
  readonly id: string;
  readonly title: string;
  readonly files: readonly string[];
}

const CORE_CATEGORIES: readonly CategoryRule[] = [
  { id: 'gradient-models', title: 'Gradient Models & Constructors', files: ['gradient.ts'] },
  { id: 'stops-and-hints', title: 'Stops & Color Hints', files: ['stop.ts'] },
  { id: 'colors', title: 'Colors (sRGB / HSL)', files: ['color.ts'] },
  { id: 'positions', title: 'Positions', files: ['position.ts'] },
  { id: 'units', title: 'Units (Angle / Length / Percentage)', files: ['units.ts'] },
  {
    id: 'editing-operations',
    title: 'Immutable Editing Operations',
    files: ['stop-operations.ts', 'gradient-operations.ts', 'operation-result.ts'],
  },
  {
    id: 'normalization-and-validation',
    title: 'Normalization & Validation',
    files: ['normalize.ts', 'validate.ts', 'validation-result.ts'],
  },
  { id: 'package-metadata', title: 'Package Metadata', files: ['index.ts'] },
];

const CSS_CATEGORIES: readonly CategoryRule[] = [
  {
    id: 'css-serializer',
    title: 'CSS Serializer',
    files: ['serialize.ts', 'serialize-result.ts'],
  },
  {
    id: 'css-parser',
    title: 'CSS Parser',
    files: ['parse.ts', 'parse-result.ts'],
  },
  {
    id: 'helpers-and-metadata',
    title: 'Helpers & Package Metadata',
    files: ['function-name.ts', 'index.ts'],
  },
];

function kindLabel(kind: number): ApiManifestSymbol['kind'] {
  switch (kind) {
    case KIND_FUNCTION:
      return 'function';
    case KIND_VARIABLE:
      return 'variable';
    case KIND_INTERFACE:
      return 'interface';
    case KIND_TYPE_ALIAS:
      return 'type';
    default:
      return 'other';
  }
}

const ANCHOR_KIND_PREFIX: Readonly<Record<ApiManifestSymbol['kind'], string>> = {
  function: 'fn',
  variable: 'const',
  interface: 'interface',
  type: 'type',
  other: 'symbol',
};

export function toStableAnchor(
  packageShort: string,
  kind: ApiManifestSymbol['kind'],
  symbolName: string,
): string {
  const kebabName = symbolName
    .replaceAll(/([a-z0-9])([A-Z])/g, '$1-$2')
    .replaceAll(/([A-Z]+)([A-Z][a-z])/g, '$1-$2')
    .replaceAll(/[^a-zA-Z0-9]+/g, '-')
    .replaceAll(/^-+|-+$/g, '')
    .toLowerCase();
  return `${packageShort}-${ANCHOR_KIND_PREFIX[kind]}-${kebabName}`;
}

function formatType(type: TypeDocType | undefined, depth = 0): string {
  if (!type) {
    return 'unknown';
  }
  if (depth > 8) {
    return '…';
  }

  switch (type.type) {
    case 'intrinsic':
      return type.name ?? 'unknown';
    case 'literal':
      return JSON.stringify(type.value);
    case 'reference': {
      const base = type.name ?? 'unknown';
      if (type.typeArguments && type.typeArguments.length > 0) {
        return `${base}<${type.typeArguments.map((arg) => formatType(arg, depth + 1)).join(', ')}>`;
      }
      return base;
    }
    case 'array':
      return `${wrapForArray(type.elementType, depth + 1)}[]`;
    case 'union':
      return (type.types ?? []).map((member) => formatType(member, depth + 1)).join(' | ');
    case 'intersection':
      return (type.types ?? []).map((member) => formatType(member, depth + 1)).join(' & ');
    case 'tuple':
      return `[${(type.elements ?? []).map((el) => formatType(el, depth + 1)).join(', ')}]`;
    case 'namedTupleMember':
      return `${type.name ?? 'item'}: ${formatType(type.elementType, depth + 1)}`;
    case 'typeOperator':
      return `${type.operator ?? 'readonly'} ${formatType(type.target as TypeDocType | undefined, depth + 1)}`;
    case 'indexedAccess':
      return `${formatType(type.objectType, depth + 1)}[${formatType(type.indexType, depth + 1)}]`;
    case 'query':
      return `typeof ${formatType(type.queryType, depth + 1)}`;
    case 'conditional':
      return `${formatType(type.checkType, depth + 1)} extends ${formatType(type.extendsType, depth + 1)} ? ${formatType(type.trueType, depth + 1)} : ${formatType(type.falseType, depth + 1)}`;
    case 'predicate': {
      const prefix = type.asserts ? 'asserts ' : '';
      const target = type.targetType ? ` is ${formatType(type.targetType, depth + 1)}` : '';
      return `${prefix}${type.name ?? 'value'}${target}`;
    }
    case 'templateLiteral': {
      const parts = [type.head ?? ''];
      for (const [tailType, literal] of type.tail ?? []) {
        parts.push(`\${${formatType(tailType, depth + 1)}}${literal}`);
      }
      return `\`${parts.join('')}\``;
    }
    case 'reflection': {
      const decl = type.declaration;
      if (decl?.signatures && decl.signatures.length > 0) {
        const sig = decl.signatures[0];
        if (sig) {
          return formatFunctionArrowSignature(sig, depth + 1);
        }
      }
      if (decl?.children && decl.children.length > 0) {
        const fields = decl.children.map((child) => {
          const ro = child.flags?.isReadonly ? 'readonly ' : '';
          const opt = child.flags?.isOptional ? '?' : '';
          return `${ro}${child.name}${opt}: ${formatType(child.type, depth + 1)}`;
        });
        return `{ ${fields.join('; ')} }`;
      }
      return '{}';
    }
    case 'mapped':
      return `{ [${type.parameter ?? 'K'} in ${formatType(type.parameterType, depth + 1)}]: ${formatType(type.templateType, depth + 1)} }`;
    case 'optional':
      return `${formatType(type.elementType, depth + 1)} | undefined`;
    case 'rest':
      return `...${formatType(type.elementType, depth + 1)}`;
    default:
      return type.name ?? 'unknown';
  }
}

function wrapForArray(type: TypeDocType | undefined, depth: number): string {
  const formatted = formatType(type, depth);
  if (
    type &&
    (type.type === 'union' || type.type === 'intersection' || type.type === 'conditional')
  ) {
    return `(${formatted})`;
  }
  return formatted;
}

function formatTypeParams(params: readonly TypeDocReflection[] | undefined): string {
  if (!params || params.length === 0) {
    return '';
  }
  const items = params.map((param) => {
    const constraint = param.type ? ` extends ${formatType(param.type)}` : '';
    const defaultType = param.defaultValue ? ` = ${param.defaultValue}` : '';
    return `${param.name}${constraint}${defaultType}`;
  });
  return `<${items.join(', ')}>`;
}

function formatParameters(params: readonly TypeDocReflection[] | undefined): string {
  if (!params || params.length === 0) {
    return '';
  }
  return params
    .map((param) => {
      const rest = param.flags?.isRest ? '...' : '';
      const opt = param.flags?.isOptional ? '?' : '';
      return `${rest}${param.name}${opt}: ${formatType(param.type)}`;
    })
    .join(', ');
}

function formatFunctionArrowSignature(sig: TypeDocReflection, depth = 0): string {
  const tparams = formatTypeParams(sig.typeParameters);
  const params = formatParameters(sig.parameters);
  const ret = formatType(sig.type, depth);
  return `${tparams}(${params}) => ${ret}`;
}

function extractComment(comment: TypeDocComment | undefined): string {
  if (!comment?.summary || comment.summary.length === 0) {
    return '';
  }
  return comment.summary
    .map((part) => part.text ?? '')
    .join('')
    .trim();
}

function renderSymbolMarkdown(
  symbol: TypeDocReflection,
  kind: ApiManifestSymbol['kind'],
  anchor: string,
): string {
  const lines: string[] = [];
  lines.push(`#### \`${symbol.name}\` [#${anchor}]`);
  lines.push('');

  const summary = extractComment(symbol.comment);
  if (summary) {
    lines.push(summary);
    lines.push('');
  }

  if (kind === 'function') {
    const signatures = symbol.signatures ?? [];
    const sigLines = signatures.map((sig) => {
      const tparams = formatTypeParams(sig.typeParameters);
      const params = formatParameters(sig.parameters);
      const ret = formatType(sig.type);
      return `function ${symbol.name}${tparams}(${params}): ${ret};`;
    });
    lines.push('```ts');
    lines.push(...sigLines);
    lines.push('```');
    lines.push('');

    const firstSig = signatures[0];
    const sigSummary = extractComment(firstSig?.comment);
    if (sigSummary && sigSummary !== summary) {
      lines.push(sigSummary);
      lines.push('');
    }
    if (firstSig?.parameters && firstSig.parameters.length > 0) {
      lines.push('| Parameter | Type | Optional |');
      lines.push('| --- | --- | --- |');
      for (const param of firstSig.parameters) {
        const paramType = formatType(param.type).replaceAll('|', '\\|');
        const optional = param.flags?.isOptional ? 'Yes' : 'No';
        lines.push(`| \`${param.name}\` | \`${paramType}\` | ${optional} |`);
      }
      lines.push('');
    }
  } else if (kind === 'interface') {
    const tparams = formatTypeParams(symbol.typeParameters);
    const ext =
      symbol.extendedTypes && symbol.extendedTypes.length > 0
        ? ` extends ${symbol.extendedTypes.map((t) => formatType(t)).join(', ')}`
        : '';
    lines.push('```ts');
    if (symbol.children && symbol.children.length > 0) {
      lines.push(`interface ${symbol.name}${tparams}${ext} {`);
      for (const prop of symbol.children) {
        const ro = prop.flags?.isReadonly ? 'readonly ' : '';
        const opt = prop.flags?.isOptional ? '?' : '';
        lines.push(`  ${ro}${prop.name}${opt}: ${formatType(prop.type)};`);
      }
      lines.push('}');
    } else {
      lines.push(`interface ${symbol.name}${tparams}${ext} {}`);
    }
    lines.push('```');
    lines.push('');
  } else if (kind === 'type') {
    const tparams = formatTypeParams(symbol.typeParameters);
    lines.push('```ts');
    lines.push(`type ${symbol.name}${tparams} = ${formatType(symbol.type)};`);
    lines.push('```');
    lines.push('');
  } else if (kind === 'variable') {
    lines.push('```ts');
    lines.push(`const ${symbol.name}: ${formatType(symbol.type)};`);
    lines.push('```');
    lines.push('');
  }

  return lines.join('\n');
}

function getSourceBasename(symbol: TypeDocReflection): string {
  const raw = symbol.sources?.[0]?.fileName ?? symbol.signatures?.[0]?.sources?.[0]?.fileName ?? '';
  return path.basename(raw);
}

function renderPackageMarkdown(
  packageName: '@gradator/core' | '@gradator/css',
  packageShort: 'core' | 'css',
  moduleReflection: TypeDocReflection,
  categories: readonly CategoryRule[],
): { readonly markdown: string; readonly manifest: ApiManifestPackage } {
  const exportsList = [...(moduleReflection.children ?? [])].sort(
    (a, b) => a.name.localeCompare(b.name) || a.kind - b.kind,
  );

  const grouped = new Map<string, TypeDocReflection[]>();
  for (const cat of categories) {
    grouped.set(cat.id, []);
  }
  const uncategorized: TypeDocReflection[] = [];

  for (const symbol of exportsList) {
    const sourceBase = getSourceBasename(symbol);
    const matched = categories.find((cat) => cat.files.includes(sourceBase));
    if (matched) {
      grouped.get(matched.id)?.push(symbol);
    } else {
      uncategorized.push(symbol);
    }
  }

  const usedAnchors = new Set<string>();
  const registerAnchor = (anchor: string, owner: string): string => {
    const normalized = anchor.toLowerCase();
    if (usedAnchors.has(normalized)) {
      throw new Error(
        `[docs:api] Duplicate anchor ID "#${anchor}" detected in ${packageName} for ${owner}.`,
      );
    }
    usedAnchors.add(normalized);
    return anchor;
  };

  for (const cat of categories) {
    if ((grouped.get(cat.id) ?? []).length > 0) {
      registerAnchor(`${packageShort}-${cat.id}`, `category:${cat.id}`);
    }
  }
  if (uncategorized.length > 0) {
    registerAnchor(`${packageShort}-other`, 'category:other');
  }

  const anchorBySymbol = new Map<
    TypeDocReflection,
    { readonly kind: ApiManifestSymbol['kind']; readonly anchor: string }
  >();
  for (const symbol of exportsList) {
    const kind = kindLabel(symbol.kind);
    const anchor = registerAnchor(
      toStableAnchor(packageShort, kind, symbol.name),
      `${kind}:${symbol.name}`,
    );
    anchorBySymbol.set(symbol, { kind, anchor });
  }

  const lines: string[] = [];
  lines.push(
    `<!-- AUTO-GENERATED by apps/docs/scripts/generate-api-docs.ts. Do not edit manually. -->`,
  );
  lines.push('');

  for (const cat of categories) {
    const items = grouped.get(cat.id) ?? [];
    if (items.length === 0) {
      continue;
    }
    lines.push(`### ${cat.title} [#${packageShort}-${cat.id}]`);
    lines.push('');
    for (const symbol of items) {
      const meta = anchorBySymbol.get(symbol)!;
      lines.push(renderSymbolMarkdown(symbol, meta.kind, meta.anchor));
    }
  }

  if (uncategorized.length > 0) {
    lines.push(`### Other Exports [#${packageShort}-other]`);
    lines.push('');
    for (const symbol of uncategorized) {
      const meta = anchorBySymbol.get(symbol)!;
      lines.push(renderSymbolMarkdown(symbol, meta.kind, meta.anchor));
    }
  }

  const manifestSymbols: ApiManifestSymbol[] = exportsList.map((symbol) => {
    const meta = anchorBySymbol.get(symbol)!;
    return {
      name: symbol.name,
      kind: meta.kind,
      sourceFile: getSourceBasename(symbol),
      anchor: meta.anchor,
    };
  });

  return {
    markdown: `${lines.join('\n').trimEnd()}\n`,
    manifest: {
      packageName,
      entryPoint:
        packageName === '@gradator/core'
          ? 'packages/core/src/index.ts'
          : 'packages/css/src/index.ts',
      exportCount: manifestSymbols.length,
      symbols: manifestSymbols,
    },
  };
}

export function generateApiArtifacts(): {
  readonly coreMarkdown: string;
  readonly cssMarkdown: string;
  readonly manifestJson: string;
  readonly manifest: ApiManifest;
} {
  const tempDir = mkdtempSync(path.join(os.tmpdir(), 'gradator-typedoc-'));
  const jsonOutputPath = path.join(tempDir, 'typedoc.json');

  try {
    execFileSync(
      TYPEDOC_BIN,
      [
        '--tsconfig',
        path.join(DOCS_DIR, 'tsconfig.typedoc.json'),
        '--entryPoints',
        path.join(REPO_ROOT, 'packages/core/src/index.ts'),
        path.join(REPO_ROOT, 'packages/css/src/index.ts'),
        '--json',
        jsonOutputPath,
        '--logLevel',
        'Error',
      ],
      {
        cwd: DOCS_DIR,
        stdio: 'inherit',
      },
    );

    const project = JSON.parse(readFileSync(jsonOutputPath, 'utf8')) as TypeDocProject;
    const modules = project.children ?? [];
    const coreModule = modules.find((mod) => mod.name.includes('core'));
    const cssModule = modules.find((mod) => mod.name.includes('css'));

    if (!coreModule || !cssModule) {
      throw new Error(
        `[docs:api] Expected both core and css TypeDoc modules, found: ${modules.map((m) => m.name).join(', ')}`,
      );
    }

    const coreResult = renderPackageMarkdown('@gradator/core', 'core', coreModule, CORE_CATEGORIES);
    const cssResult = renderPackageMarkdown('@gradator/css', 'css', cssModule, CSS_CATEGORIES);

    const manifest: ApiManifest = {
      schemaVersion: 1,
      packages: [coreResult.manifest, cssResult.manifest],
    };

    return {
      coreMarkdown: coreResult.markdown,
      cssMarkdown: cssResult.markdown,
      manifestJson: `${JSON.stringify(manifest, null, 2)}\n`,
      manifest,
    };
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
}

function main(): void {
  const { coreMarkdown, cssMarkdown, manifestJson, manifest } = generateApiArtifacts();

  mkdirSync(GENERATED_MD_DIR, { recursive: true });
  mkdirSync(path.dirname(GENERATED_MANIFEST_PATH), { recursive: true });

  writeFileSync(path.join(GENERATED_MD_DIR, 'api-core.md'), coreMarkdown, 'utf8');
  writeFileSync(path.join(GENERATED_MD_DIR, 'api-css.md'), cssMarkdown, 'utf8');
  writeFileSync(GENERATED_MANIFEST_PATH, manifestJson, 'utf8');

  const summary = manifest.packages
    .map((pkg) => `${pkg.packageName} (${String(pkg.exportCount)} exports)`)
    .join(', ');
  console.log(`[docs:api:generate] Generated API docs and manifest for ${summary}`);
}

const isDirectExecution =
  process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectExecution) {
  main();
}
