import { spawn } from "node:child_process";

const isWindows = process.platform === "win32";
const dockerCommand = isWindows ? "docker.exe" : "docker";
const npmCommand = isWindows ? "npm.cmd" : "npm";
let activeChild;
let shuttingDown = false;
let composeStarted = false;

function run(command, args, label) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      stdio: "inherit",
      shell: isWindows,
      env: {
        ...process.env,
        // The Next.js server runs on the host; containers use the internal
        // service URL configured in docker-compose.yml.
        FUTURE_ZONES_AI_URL:
          process.env.FUTURE_ZONES_AI_URL || "http://localhost:8000",
      },
    });
    activeChild = child;

    child.once("error", (error) => {
      reject(new Error(`${label} could not start: ${error.message}`));
    });
    child.once("exit", (code, signal) => {
      activeChild = undefined;
      if (signal && !shuttingDown) {
        resolve(1);
      } else {
        resolve(code ?? 1);
      }
    });
  });
}

async function stopCompose() {
  if (!composeStarted) return;
  console.log("\nStopping AI_HUB services...");
  await run(dockerCommand, ["compose", "down"], "Docker Compose shutdown");
  composeStarted = false;
}

function handleSignal(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  if (activeChild && !activeChild.killed) {
    activeChild.kill(signal);
  }
}

process.once("SIGINT", () => handleSignal("SIGINT"));
process.once("SIGTERM", () => handleSignal("SIGTERM"));

try {
  console.log("Starting Kafka, market stream and FastAPI AI service...");
  const composeCode = await run(
    dockerCommand,
    ["compose", "up", "-d", "--build"],
    "Docker Compose",
  );

  if (composeCode !== 0) {
    throw new Error(
      "Docker Compose failed. Check that Docker Desktop is running and inspect the Compose output above.",
    );
  }
  composeStarted = true;

  console.log("\nStarting the Next.js web application...");
  console.log("Open http://localhost:3000 when Next.js is ready.\n");
  const webCode = await run(npmCommand, ["run", "dev"], "Next.js");

  if (!shuttingDown && webCode !== 0) {
    throw new Error(`Next.js exited with code ${webCode}.`);
  }
} catch (error) {
  console.error(`\nAI_HUB startup error: ${error.message}`);
  process.exitCode = 1;
} finally {
  await stopCompose();
}
