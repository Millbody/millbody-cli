import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { reference, required, tool } from "./tools.js";

const verifier = fileURLToPath(new URL("./VerifyBundle.java", import.meta.url));

export function validateNativeProfile(ctx) {
  const p = ctx.profile;
  if (ctx.platform === "android") {
    required(typeof p.keyAlias === "string" && /^[\w.][\w .-]*$/.test(p.keyAlias), "keyAlias inválido");
    required(typeof p.certificateSha256 === "string" && /^[a-f0-9]{64}$/i.test(p.certificateSha256),
      "Informe certificateSha256 do certificado de upload, sem separadores");
    reference(ctx, "keystoreEnv");
    reference(ctx, "storePasswordEnv", false);
    reference(ctx, "keyPasswordEnv", false);
  } else {
    required(ctx.platform === "ios" && typeof p.teamId === "string" && /^[A-Z0-9]{10}$/.test(p.teamId),
      "teamId da Apple inválido");
    required(typeof p.scheme === "string" && /^[\w.][\w .-]*$/.test(p.scheme), "scheme do Xcode inválido");
  }
}

function singleFile(folder, extension) {
  const files = fs.readdirSync(folder).filter(name => name.endsWith(extension));
  required(files.length === 1, "Esperado exatamente um " + extension + " no projeto gerado");
  return path.join(folder, files[0]);
}

async function androidBundle(ctx) {
  const { tempDir, projectDir, profile } = ctx;
  const android = path.join(projectDir, "android");
  const app = path.join(android, "app");
  const init = path.join(tempDir, "unsigned.gradle");
  fs.writeFileSync(init, `gradle.beforeProject { project ->
    project.pluginManager.withPlugin("com.android.application") {
        project.androidComponents.finalizeDsl { dsl ->
            dsl.buildTypes.getByName("release").signingConfig = null
        }
    }
}`, { flag: "wx" });
  await tool(ctx, path.join(android, "gradlew"), [
    "--no-daemon", "--init-script", init, ":app:bundleRelease"
  ], { GRADLE_USER_HOME: path.join(tempDir, "gradle-home"), EXPO_PUBLIC_ACCOUNT: ctx.account, EXPO_PUBLIC_API_URL: ctx.env.EXPO_PUBLIC_API_URL }, android);
  const unsigned = singleFile(path.join(app, "build/outputs/bundle/release"), ".aab");
  const signed = path.join(tempDir, "signed.aab");
  await tool(ctx, "jarsigner", [
    "-keystore", reference(ctx, "keystoreEnv"), "-storepass:env", "MB_STORE_PASS",
    "-keypass:env", "MB_KEY_PASS", "-signedjar", signed, unsigned, profile.keyAlias
  ], {
    MB_STORE_PASS: reference(ctx, "storePasswordEnv", false),
    MB_KEY_PASS: reference(ctx, "keyPasswordEnv", false)
  });
  return signed;
}

async function iosArchive(ctx) {
  const { profile, projectDir, tempDir } = ctx;
  const ios = path.join(projectDir, "ios");
  const archive = path.join(tempDir, "release.xcarchive");
  const output = path.join(tempDir, "export");
  const plist = path.join(tempDir, "ExportOptions.plist");
  fs.writeFileSync(plist, `<plist version="1.0"><dict>
<key>method</key><string>app-store-connect</string>
<key>destination</key><string>export</string>
<key>teamID</key><string>${profile.teamId}</string>
<key>signingStyle</key><string>automatic</string>
<key>manageAppVersionAndBuildNumber</key><false/>
</dict></plist>`, { flag: "wx" });
  const env = { EXPO_PUBLIC_ACCOUNT: ctx.account, EXPO_PUBLIC_API_URL: ctx.env.EXPO_PUBLIC_API_URL };
  await tool(ctx, "xcodebuild", [
    "-workspace", singleFile(ios, ".xcworkspace"), "-scheme", profile.scheme, "-configuration", "Release",
    "-destination", "generic/platform=iOS", "-derivedDataPath", path.join(tempDir, "derived"),
    "-archivePath", archive, "-allowProvisioningUpdates", "DEVELOPMENT_TEAM=" + profile.teamId,
    "CODE_SIGN_STYLE=Automatic", "archive"
  ], env, ios);
  await tool(ctx, "xcodebuild", [
    "-exportArchive", "-archivePath", archive, "-exportOptionsPlist", plist,
    "-exportPath", output, "-allowProvisioningUpdates"
  ], env, ios);
  return singleFile(output, ".ipa");
}

export async function buildNative(ctx) {
  validateNativeProfile(ctx);
  return ctx.platform === "android" ? androidBundle(ctx) : iosArchive(ctx);
}

async function androidIdentity(ctx) {
  await tool(ctx, "java", [verifier, ctx.artifact, ctx.profile.certificateSha256]);
  const read = async key => (await tool(ctx, "bundletool", [
    "dump", "manifest", "--bundle=" + ctx.artifact, "--xpath=/manifest/@" + key
  ])).trim();
  return [await read("package"), await read("android:versionName"), await read("android:versionCode")];
}

async function iosIdentity(ctx) {
  const directory = fs.mkdtempSync(path.join(ctx.tempDir, "ipa-"));
  await tool(ctx, "unzip", ["-qq", ctx.artifact, "-d", directory]);
  const app = singleFile(path.join(directory, "Payload"), ".app");
  required(fs.realpathSync(app).startsWith(fs.realpathSync(directory) + path.sep), "Destino do IPA inválido");
  await tool(ctx, "codesign", ["--verify", "--deep", "--strict", "-R",
    'anchor apple generic and certificate leaf[subject.OU] = "' + ctx.profile.teamId +
    '" and certificate leaf[field.1.2.840.113635.100.6.1.4] exists', app]);
  const read = async key => (await tool(ctx, "plutil", [
    "-extract", key, "raw", "-o", "-", path.join(app, "Info.plist")
  ])).trim();
  return [await read("CFBundleIdentifier"), await read("CFBundleShortVersionString"), await read("CFBundleVersion")];
}

export async function verifyNative(ctx) {
  validateNativeProfile({ ...ctx, dryRun: true });
  const [appId, version, number] = await (ctx.platform === "android" ? androidIdentity(ctx) : iosIdentity(ctx));
  const p = ctx.profile;
  required(appId === p.appId && version === p.version && number === String(p.buildNumber),
    "Identificador, versão ou número do pacote diverge do perfil da conta");
}
