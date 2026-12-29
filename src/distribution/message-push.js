import fs from "node:fs";
import path from "node:path";

function androidClient(push, appId, projectDir) {
  const source = fs.realpathSync(push.googleServicesFile);
  if (!path.isAbsolute(push.googleServicesFile) || !path.relative(fs.realpathSync(projectDir), source).startsWith(".." + path.sep)) {
    throw new Error();
  }
  const file = JSON.parse(fs.readFileSync(source, "utf8"));
  const { project_id, project_number } = file.project_info;
  const clients = file.client.filter((item) => item.client_info?.android_client_info?.package_name === appId);
  const mobilesdk_app_id = clients[0]?.client_info.mobilesdk_app_id;
  const current_key = clients[0]?.api_key?.[0]?.current_key;
  if (file.private_key || file.type === "service_account" || clients.length !== 1 ||
    typeof project_id !== "string" || !/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(project_id) ||
    project_id !== push.projectId || typeof project_number !== "string" || !/^\d+$/.test(project_number) ||
    typeof mobilesdk_app_id !== "string" || !mobilesdk_app_id.startsWith("1:" + project_number + ":android:") ||
    !/^1:\d+:android:[a-f0-9]+$/.test(mobilesdk_app_id) || typeof current_key !== "string" ||
    !/^AIza[\w-]{35}$/.test(current_key)) throw new Error();
  return {
    project_info: { project_id, project_number },
    client: [{
      client_info: { mobilesdk_app_id, android_client_info: { package_name: appId } },
      api_key: [{ current_key }],
    }],
    configuration_version: "1",
  };
}

export function messagePushProfile(profile, platform, projectDir, build) {
  const { messagePush: push, appId, teamId } = profile;
  if (push === undefined || push?.enabled === false) return {};
  try {
    const android = platform === "android";
    const allowed = ["enabled", "environment", ...(android ? ["projectId", "googleServicesFile"] : ["teamId"])];
    if (push.enabled !== true || push.environment !== "production" ||
      Object.keys(push).some((key) => !allowed.includes(key)) ||
      (android ? typeof push.projectId !== "string" || !/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(push.projectId)
        : !teamId || teamId !== push.teamId)) throw new Error();
    return {
      messagePush: { enabled: true, appId, platform, environment: push.environment },
      pushDestination: android ? push.projectId : teamId,
      ...(android && build ? { googleClient: androidClient(push, appId, projectDir) } : {}),
    };
  } catch {
    throw new Error("Perfil messagePush incompatível. Confira ambiente, time Apple ou projeto Firebase e pacote do cliente Android.");
  }
}

export function stageMessagePush({ messagePush, googleClient, projectDir }, expo, config) {
  if (expo.extra) delete expo.extra.messagePush;
  if (!messagePush) return;
  if (!config.includes("messagePush")) throw new Error("Atualize app.config.ts para habilitar messagePush.");
  expo.extra = { ...expo.extra, messagePush };
  if (!googleClient) return;
  const name = "millbody-google-services.json";
  fs.writeFileSync(path.join(projectDir, name), JSON.stringify(googleClient), { flag: "wx", mode: 0o600 });
  expo.android.googleServicesFile = "./" + name;
}
