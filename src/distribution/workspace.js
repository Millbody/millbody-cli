import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { proc } from "../arch/proc.js";
import { evaluateRequirements, requirements } from "../requirements/requirements.js";

export async function checkTools({ platform, env, track }) {
  const keys = track ? ["fastlane"] : ["git", "yarn"];
  if (platform === "ios") keys.push("xcode", ...(track ? [] : ["cocoapods"]));
  else keys.push("jdk17", ...(track ? [] : ["android-sdk"]));
  const tools = platform === "ios" ? ["codesign", "unzip", "plutil"] : ["java", "bundletool"];
  if (!track) tools.push("tar", platform === "ios" ? "xcodebuild" : "jarsigner");
  for (const tool of tools) {
    const available = (env.PATH ?? "").split(path.delimiter).some((dir) => {
      try {
        fs.accessSync(path.join(dir, tool), fs.constants.X_OK);
        return true;
      } catch {
        return false;
      }
    });
    if (!available) throw new Error("Instale " + tool + " e inclua no PATH.");
  }
  const checks = await evaluateRequirements({
    reqs: requirements.filter((item) => keys.includes(item.key)),
    deps: { env, existsSync: fs.existsSync },
  });
  const missing = checks.filter((item) => !item.ok);
  if (missing.length) throw new Error(missing.map(({ req }) => req.manualInstruction).join("\n"));
}

export async function isolated(ctx, action) {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "millbody-distribution-"));
  try {
    const projectDir = path.join(tempDir, "app");
    fs.mkdirSync(projectDir);
    return await action({ ...ctx, projectDir, tempDir });
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true, maxRetries: 3 });
  }
}

export async function execute(file, args, { cwd, env, signal }) {
  try {
    const { stdout } = await promisify(proc.execFile)(file, args, {
      cwd, env, signal, shell: false, maxBuffer: 16 * 1024 * 1024,
    });
    return stdout;
  } catch (error) {
    if (signal?.aborted) throw signal.reason;
    throw new Error(`Falha ao executar ${file} ${args[0]}. Confira instalação e configuração.`, {
      cause: { code: error.code },
    });
  }
}

export async function resolveCommit(cwd, signal) {
  const config = { cwd, signal, env: { PATH: process.env.PATH, GIT_NO_LAZY_FETCH: "1" } };
  const root = await execute("git", ["rev-parse", "--show-toplevel"], config);
  if (fs.realpathSync(root.trim()) !== fs.realpathSync(cwd)) {
    throw new Error("O projeto Expo deve ser a raiz do repositório.");
  }
  return (await execute("git", ["rev-parse", "--verify", "HEAD^{commit}"], config)).trim();
}

export async function snapshot({ projectDir, tempDir, commit, source, signal }) {
  const archive = path.join(tempDir, "snapshot.tar");
  const config = { cwd: source, signal, env: { PATH: process.env.PATH, TMPDIR: tempDir } };
  const tree = await execute("git", ["ls-tree", "-rz", commit], config);
  if (tree.split("\0").some((entry) => /^(120000|160000) /.test(entry))) {
    throw new Error("Remova links simbólicos e submódulos do snapshot de distribuição.");
  }
  await execute("git", ["archive", "--format=tar", "--output", archive, commit, ".",
    ":(exclude).env*", ":(exclude).npmrc", ":(exclude).yarnrc.yml",
    ":(exclude)src/custom/android", ":(exclude)src/assets/images",
    ":(exclude)*.keystore", ":(exclude)*.jks", ":(exclude)*.p8", ":(exclude)*.p12",
  ], config);
  await execute("tar", ["-xf", archive, "-C", projectDir], { ...config, cwd: tempDir });
  fs.unlinkSync(archive);
}
