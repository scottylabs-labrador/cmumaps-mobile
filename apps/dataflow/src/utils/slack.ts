import process from "node:process";

function errorMessage(error: unknown): string {
  let message = error instanceof Error ? error.message : typeof error === "string" ? error : "";
  // Job errors can contain request URLs or connection strings. Redact before truncating.
  message = message.replace(/\b(?:https?|postgres(?:ql)?):\/\/[^\s<>"']+/gi, "[redacted URL]");
  for (const name of [
    "ANDREW_ID",
    "ANDREW_PASSWORD",
    "AUTH_CLIENT_SECRET",
    "DATABASE_URL",
    "GH_DATA_TOKEN",
    "S3_ACCESS_KEY",
    "S3_SECRET_KEY",
    "SLACK_DATAFLOW_WEBHOOK_URL",
  ]) {
    const secret = process.env[name];
    if (secret) message = message.replaceAll(secret, "[redacted]");
  }
  return message.trim().slice(0, 1_500);
}

function escapeSlackMrkdwn(text: string): string {
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

// Builds a link to the current deployment in the Railway dashboard.
function railwayDeploymentUrl(): string | undefined {
  const projectId = process.env["RAILWAY_PROJECT_ID"];
  const serviceId = process.env["RAILWAY_SERVICE_ID"];
  const deploymentId = process.env["RAILWAY_DEPLOYMENT_ID"];
  if (!projectId || !serviceId || !deploymentId) return undefined;

  const params = new URLSearchParams({ id: deploymentId });
  const environmentId = process.env["RAILWAY_ENVIRONMENT_ID"];
  if (environmentId) params.set("environmentId", environmentId);
  return `https://railway.com/project/${projectId}/service/${serviceId}?${params.toString()}`;
}

async function postSlackAlert(job: string, message: string): Promise<void> {
  if (!process.env["RAILWAY_ENVIRONMENT_ID"]) return;

  const url = process.env["SLACK_DATAFLOW_WEBHOOK_URL"]?.trim();
  if (!url) {
    console.error("Dataflow Slack alert skipped: SLACK_DATAFLOW_WEBHOOK_URL is not set.");
    return;
  }
  if (!url.startsWith("https://hooks.slack.com/services/")) {
    console.error("Dataflow Slack alert skipped: expected a Slack incoming webhook URL.");
    return;
  }

  const deploymentUrl = railwayDeploymentUrl();
  const jobLabel = deploymentUrl
    ? `<${escapeSlackMrkdwn(deploymentUrl)}|${escapeSlackMrkdwn(job)}>`
    : escapeSlackMrkdwn(job);
  const text = `${jobLabel} ${message}`;
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text, mrkdwn: true }),
      redirect: "error",
      signal: AbortSignal.timeout(5_000),
    });
    if (!response.ok) console.error(`Dataflow Slack alert failed: HTTP ${response.status}.`);
    await response.body?.cancel();
  } catch {
    // Fetch errors can include the webhook URL.
    console.error("Dataflow Slack alert delivery failed.");
  }
}

export function postSlackFailure(job: string, status: number, error: unknown): Promise<void> {
  const detail = errorMessage(error);
  return postSlackAlert(
    job,
    `exited with status ${status}.${detail ? `\nError: ${escapeSlackMrkdwn(detail)}` : ""}`,
  );
}

export function postSlackWarning(job: string, warning: string): Promise<void> {
  return postSlackAlert(job, `warning: ${escapeSlackMrkdwn(errorMessage(warning))}`);
}
