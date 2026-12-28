import { execFileSync } from 'node:child_process';
import { appendFileSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { inspectPagesArtifactTar, resolveDeployedRunArtifact } from '../lib/artifact-provenance.ts';
import { evaluatePreDeployGate, type DeployEventName } from '../lib/deploy-policy.ts';
import { parsePagesPublishConfig, PUBLISH_CONFIG_RELATIVE_PATH } from '../lib/publish-config.ts';

function writeGithubOutput(entries: Readonly<Record<string, string>>): void {
  const outputPath = process.env.GITHUB_OUTPUT;
  const lines = Object.entries(entries).map(([key, value]) => `${key}=${value}`);
  if (outputPath) {
    appendFileSync(outputPath, `${lines.join('\n')}\n`, 'utf8');
  } else {
    console.log(lines.join('\n'));
  }
}

function writeSummary(markdown: string): void {
  const summaryPath = process.env.GITHUB_STEP_SUMMARY;
  if (summaryPath) {
    appendFileSync(summaryPath, `${markdown}\n`, 'utf8');
  }
}

function resolveEventName(raw: string | undefined): DeployEventName {
  if (raw === 'push' || raw === 'workflow_dispatch' || raw === 'pull_request') {
    return raw;
  }
  throw new Error(`[pre-deploy-gate] Unsupported eventName: "${String(raw)}"`);
}

async function main(): Promise<void> {
  const liveMasterDir = process.env.LIVE_MASTER_DIR;
  if (!liveMasterDir) {
    throw new Error('[pre-deploy-gate] LIVE_MASTER_DIR environment variable is required.');
  }

  const artifactDir = process.env.ARTIFACT_DIR;
  if (!artifactDir) {
    throw new Error('[pre-deploy-gate] ARTIFACT_DIR environment variable is required.');
  }

  const resolvedMasterDir = path.resolve(liveMasterDir);
  const liveMasterHeadSha = execFileSync('git', ['rev-parse', 'HEAD'], {
    cwd: resolvedMasterDir,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();

  const liveConfigPath = path.join(resolvedMasterDir, PUBLISH_CONFIG_RELATIVE_PATH);
  const liveMasterConfig = parsePagesPublishConfig(
    readFileSync(liveConfigPath, 'utf8'),
    `origin/master:${PUBLISH_CONFIG_RELATIVE_PATH}`,
  );

  const plannedPublishMode = process.env.PLANNED_PUBLISH_MODE;
  if (plannedPublishMode !== 'auto' && plannedPublishMode !== 'pinned') {
    throw new Error(
      `[pre-deploy-gate] Expected PLANNED_PUBLISH_MODE to be "auto" or "pinned", got "${String(plannedPublishMode)}".`,
    );
  }

  const eventName = resolveEventName(process.env.GITHUB_EVENT_NAME);
  const plannedTargetSha = (process.env.PLANNED_TARGET_SHA ?? '').trim();
  const verifiedSha = (process.env.VERIFIED_SHA ?? '').trim();
  const verifiedDirtyRaw = process.env.VERIFIED_DIRTY;
  const verifiedPublishMode = process.env.VERIFIED_PUBLISH_MODE?.trim();
  const expectedArtifactId = (process.env.ARTIFACT_ID ?? '').trim();
  const expectedBuildInfoSha256 = (process.env.BUILD_INFO_SHA256 ?? '').trim();
  const artifactName = (process.env.PAGES_ARTIFACT_NAME ?? 'github-pages').trim();

  // 1. Verify actual workflow run artifact ID via GitHub Actions Runs Artifacts API
  const actualRunArtifact = await resolveDeployedRunArtifact({
    repository: (process.env.GITHUB_REPOSITORY ?? '').trim(),
    runId: (process.env.GITHUB_RUN_ID ?? '').trim(),
    artifactName,
    token: (process.env.GITHUB_TOKEN ?? '').trim(),
    apiBaseUrl: process.env.GITHUB_API_URL || undefined,
  });

  // 2. Inspect the actual downloaded artifact.tar (build-info.json raw SHA-256 + content + required files)
  const artifactTarPath = path.join(path.resolve(artifactDir), 'artifact.tar');
  const inspectedTar = inspectPagesArtifactTar(artifactTarPath);

  const decision = evaluatePreDeployGate({
    eventName,
    plannedPublishMode,
    plannedTargetSha,
    verifiedSha,
    verifiedDirtyRaw,
    verifiedPublishMode,
    expectedArtifactId,
    actualArtifactId: actualRunArtifact.id,
    expectedBuildInfoSha256,
    actualBuildInfoSha256: inspectedTar.buildInfoSha256,
    actualArtifactBuildInfo: inspectedTar.buildInfo,
    liveMasterConfig,
    liveMasterHeadSha,
  });

  const allowDeploy = decision.action === 'deploy';
  writeGithubOutput({
    allow_deploy: String(allowDeploy),
    gate_action: decision.action,
    live_master_sha: liveMasterHeadSha,
    live_publish_mode: liveMasterConfig.mode,
    live_pinned_sha: liveMasterConfig.pinnedSha ?? '',
    verified_artifact_id: actualRunArtifact.id,
    verified_build_info_sha256: inspectedTar.buildInfoSha256,
  });

  const badge =
    decision.action === 'deploy'
      ? '✅ Approved for Deployment'
      : decision.action === 'skip'
        ? '⏭️ Skipped (Superseded / Policy Changed)'
        : '❌ Aborted (Gate Failed)';

  writeSummary(
    [
      '### Pre-Deploy Freshness & Artifact Provenance Gate',
      '',
      `- **Status**: ${badge}`,
      `- **Event**: \`${eventName}\``,
      `- **Planned**: mode=\`${plannedPublishMode}\`, targetSha=\`${plannedTargetSha}\``,
      `- **CI-Recorded Metadata**: sha=\`${verifiedSha}\`, dirty=\`${String(verifiedDirtyRaw ?? '<missing>')}\`, mode=\`${String(verifiedPublishMode ?? '<missing>')}\`, artifactId=\`${expectedArtifactId}\`, buildInfoSha256=\`${expectedBuildInfoSha256}\``,
      `- **Actual Deployable Artifact (\`${artifactName}\`)**: artifactId=\`${actualRunArtifact.id}\`, buildInfoSha256=\`${inspectedTar.buildInfoSha256}\`, commitSha=\`${inspectedTar.buildInfo.commitSha}\`, dirty=\`${String(inspectedTar.buildInfo.dirty)}\`, mode=\`${inspectedTar.buildInfo.publishMode}\`, tarEntries=\`${String(inspectedTar.entryCount)}\``,
      `- **Live \`origin/master\`**: head=\`${liveMasterHeadSha}\`, mode=\`${liveMasterConfig.mode}\`, pinnedSha=\`${liveMasterConfig.pinnedSha ?? 'null'}\``,
      `- **Reason**: ${decision.reason}`,
      '',
    ].join('\n'),
  );

  if (decision.action === 'skip') {
    console.log(`::warning title=Pages deploy skipped::${decision.reason}`);
    return;
  }

  if (decision.action === 'fail') {
    console.error(`::error title=Pre-deploy gate failed::${decision.reason}`);
    process.exit(1);
  }

  console.log(`[pre-deploy-gate] ${decision.reason}`);
}

await main();
