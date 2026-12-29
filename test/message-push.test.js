import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { messagePushProfile, stageMessagePush } from "../src/distribution/message-push.js";

const appId = "br.test.app";
const teamId = "TESTABC123";
const base = { enabled: true, environment: "production" };

test("sem adesão não ativa push herdado", () => {
  for (const messagePush of [undefined, { enabled: false }]) {
    const ctx = messagePushProfile({ appId, messagePush }, "android");
    assert.deepEqual(ctx, {});
    const expo = { extra: { messagePush: base, other: true } };
    stageMessagePush(ctx, expo, "");
    assert.deepEqual(expo.extra, { other: true });
  }
});

test("APNs exige o time de assinatura e aceita apenas o ambiente de loja", () => {
  const validate = (params) => messagePushProfile({ appId, teamId, messagePush: { ...base, teamId, ...params } }, "ios");
  for (const params of [{ teamId: "OTHER" }, { environment: "development" }, { secret: true }]) {
    assert.throws(() => validate(params), /messagePush/);
  }
  const ctx = validate({});
  const expo = {};
  assert.throws(() => stageMessagePush(ctx, expo, ""), /app.config.ts/);
  stageMessagePush(ctx, expo, "messagePush");
  assert.deepEqual(expo.extra.messagePush, { ...base, platform: "ios", appId });
  assert.equal(ctx.pushDestination, teamId);
});

test("Android projeta só o cliente autorizado no snapshot e recusa configuração incorreta", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "millbody-push-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const projectDir = path.join(root, "app");
  fs.mkdirSync(projectDir);
  const googleServicesFile = path.join(root, "google-services.json");
  const projectId = "project-test";
  const validate = (params) => messagePushProfile({
    appId, messagePush: { ...base, projectId, googleServicesFile, ...params },
  }, "android", projectDir, true);
  assert.throws(() => validate({}), /messagePush/);
  const client = (package_name) => ({
    client_info: { android_client_info: { package_name }, mobilesdk_app_id: "1:123:android:abc" },
    api_key: [{ current_key: "AIza" + "x".repeat(35) }],
  });
  const save = (extra) => fs.writeFileSync(googleServicesFile, JSON.stringify({
    client: [client(appId), client("other.app")], project_info: { project_id: projectId, project_number: "123" }, ...extra,
  }));
  save({});
  assert.throws(() => validate({ projectId: "other-project" }), /messagePush/);
  const expo = { android: {} };
  const ctx = { ...validate({}), projectDir };
  stageMessagePush(ctx, expo, "messagePush");
  const output = path.join(projectDir, expo.android.googleServicesFile);
  assert.deepEqual(JSON.parse(fs.readFileSync(output)).client, [client(appId)]);
  assert.throws(() => validate({ googleServicesFile: output }), /messagePush/);
  for (const bad of [{ client: [] }, { client: [client(appId), client(appId)] }, { type: "service_account" }]) {
    save(bad);
    assert.throws(() => validate({}), /messagePush/);
  }
});
