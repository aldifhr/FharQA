import { loadConfig } from "./config";
import { formatBytes, pruneArtifacts } from "./retention";

async function main() {
  const config = loadConfig();
  const result = await pruneArtifacts({
    dir: config.artifactsDir,
    keepDays: config.artifactsKeepDays,
    keepDirs: config.artifactsKeepDirs,
  });

  console.log(
    `[runner] artifacts: scanned ${result.scanned}, kept ${result.remaining}, removed ${result.removed.length}${
      result.failed.length > 0 ? `, failed ${result.failed.length}` : ""
    }`,
  );
  console.log(
    `[runner] retention: keep ${config.artifactsKeepDirs} newest folders and ${config.artifactsKeepDays} days · freed ${formatBytes(result.freedBytes)}`,
  );
  if (result.removed.length > 0) {
    console.log(result.removed.map((name) => `  removed ${name}`).join("\n"));
  }
  if (result.failed.length > 0) {
    console.error(
      result.failed.map((name) => `  failed  ${name}`).join("\n"),
    );
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error(
    `[runner] prune failed: ${error instanceof Error ? error.message : String(error)}`,
  );
  process.exit(1);
});
