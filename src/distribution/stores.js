import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { reference, required, tool } from "./tools.js";

const keyField = platform => platform === "android" ? "playKeyEnv" : "ascKeyEnv";

export function validateStoreProfile(ctx) {
  required(["ios", "android"].includes(ctx.platform), "Plataforma de envio inválida");
  reference(ctx, keyField(ctx.platform));
}

async function checksum(file) {
  const hash = createHash("sha256");
  for await (const chunk of fs.createReadStream(file)) hash.update(chunk);
  return hash.digest("hex");
}

export async function submitStore(ctx) {
  const { account, platform, profile, track, artifact, tempDir } = ctx;
  const { appId, version, buildNumber } = profile;
  validateStoreProfile(ctx);
  required(track === "production" || track === "beta", "Faixa inválida");
  const sha256 = await checksum(artifact);
  required(ctx.sha256 === sha256, "Arquivo diverge do manifesto");
  const identity = JSON.stringify({ account, platform, appId, version, buildNumber, sha256 });
  const beta = artifact + ".beta.json";
  const receipt = artifact + "." + track + ".json";
  if (track === "production") {
    required(fs.existsSync(beta) && fs.readFileSync(beta, "utf8") === identity,
      "Produção requer recibo beta do mesmo pacote");
  }
  const pending = receipt + ".pending";
  required(!fs.existsSync(receipt) && !fs.existsSync(pending),
    "Envio existente ou ambíguo. Consulte a loja antes de repetir.");
  if (ctx.dryRun) return;
  const root = fs.mkdtempSync(path.join(tempDir, "store-"));
  const lane = path.join(root, "fastlane");
  fs.mkdirSync(lane);
  fs.copyFileSync(new URL("./distribution.rb", import.meta.url), path.join(lane, "Fastfile"));
  const upload = path.join(root, path.basename(artifact));
  fs.copyFileSync(artifact, upload, fs.constants.COPYFILE_EXCL);
  required(await checksum(upload) === sha256, "Arquivo modificado durante o envio");
  const env = {
    FASTLANE_SKIP_UPDATE_CHECK: "1", FASTLANE_OPT_OUT_USAGE: "1", FASTLANE_DISABLE_COLORS: "1",
    MB_PLATFORM: platform, MB_PACKAGE: upload, MB_TRACK: track, MB_APP: appId, MB_VERSION: version,
    MB_NUMBER: String(buildNumber), MB_KEY: reference(ctx, keyField(platform)), MB_DIGEST: sha256
  };
  await tool(ctx, "fastlane", ["--version"], {}, root);
  fs.writeFileSync(pending, identity, { flag: "wx", mode: 0o600 });
  try {
    required(!fs.existsSync(receipt), "Pacote já enviado");
    await tool(ctx, "fastlane", ["distribute"], env, root);
    fs.renameSync(pending, receipt);
  } catch {
    throw new Error("Envio não confirmado. Consulte a loja e confira o registro " + pending + " antes de repetir.");
  }
}
