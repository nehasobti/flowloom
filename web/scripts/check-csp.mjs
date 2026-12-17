import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import net from "node:net";
import path from "node:path";

const ROUTES = ["/", "/login", "/signup", "/design-system", "/invite", "/workspaces/new"];
const STARTUP_TIMEOUT_MS = 20_000;
const SHUTDOWN_TIMEOUT_MS = 5_000;

function getFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (!address || typeof address === "string") {
        server.close(() => reject(new Error("Could not determine free port")));
        return;
      }
      const { port } = address;
      server.close((err) => {
        if (err) {
          reject(err);
        } else {
          resolve(port);
        }
      });
    });
  });
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForServer(baseUrl, child, getLogs) {
  const deadline = Date.now() + STARTUP_TIMEOUT_MS;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`next start exited early with code ${child.exitCode}\n${getLogs()}`);
    }
    try {
      const response = await fetch(baseUrl);
      if (response.status > 0) {
        return;
      }
    } catch {
      // Server not listening yet.
    }
    await delay(150);
  }
  throw new Error(`Timed out waiting for next start at ${baseUrl}\n${getLogs()}`);
}

async function stopServer(child) {
  if (child.exitCode !== null || child.signalCode !== null) {
    return;
  }
  const exited = new Promise((resolve) => {
    child.once("exit", resolve);
  });
  child.kill();
  const timer = delay(SHUTDOWN_TIMEOUT_MS).then(() => "timeout");
  const result = await Promise.race([exited, timer]);
  if (result === "timeout" && child.exitCode === null) {
    child.kill("SIGKILL");
    await exited;
  }
}

function extractScriptSrc(csp) {
  const directives = csp
    .split(";")
    .map((part) => part.trim())
    .filter(Boolean);
  return directives.find((directive) => directive.toLowerCase().startsWith("script-src "));
}

async function fetchAndVerify(baseUrl, route) {
  const response = await fetch(`${baseUrl}${route}`);
  assert.equal(response.status, 200, `${route}: expected HTTP 200, got ${response.status}`);

  const csp = response.headers.get("content-security-policy");
  assert.ok(csp, `${route}: missing Content-Security-Policy header`);

  const scriptSrc = extractScriptSrc(csp);
  assert.ok(scriptSrc, `${route}: missing script-src directive in CSP: ${csp}`);
  assert.ok(
    scriptSrc.includes("'strict-dynamic'"),
    `${route}: script-src must include 'strict-dynamic': ${scriptSrc}`,
  );
  assert.ok(
    !scriptSrc.includes("'unsafe-inline'"),
    `${route}: script-src must not include 'unsafe-inline': ${scriptSrc}`,
  );
  assert.ok(
    !scriptSrc.includes("'unsafe-eval'"),
    `${route}: script-src must not include 'unsafe-eval': ${scriptSrc}`,
  );

  const nonceMatch = scriptSrc.match(/'nonce-([^']+)'/);
  assert.ok(nonceMatch && nonceMatch[1], `${route}: script-src missing nonce: ${scriptSrc}`);
  const expectedNonce = nonceMatch[1];

  const html = await response.text();
  const scriptTags = html.match(/<script\b[^>]*>/gi) ?? [];
  assert.ok(scriptTags.length > 0, `${route}: expected at least one <script> tag in HTML`);

  for (const tag of scriptTags) {
    const attrMatch = tag.match(/\bnonce="([^"]*)"/i);
    assert.ok(attrMatch, `${route}: <script> tag missing nonce attribute: ${tag}`);
    assert.equal(
      attrMatch[1],
      expectedNonce,
      `${route}: <script> nonce "${attrMatch[1]}" does not match CSP nonce "${expectedNonce}"`,
    );
  }

  return { nonce: expectedNonce, scriptCount: scriptTags.length };
}

async function main() {
  const port = await getFreePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const nextBin = path.resolve("node_modules/next/dist/bin/next");

  let logs = "";
  const child = spawn(process.execPath, [nextBin, "start", "-H", "127.0.0.1", "-p", String(port)], {
    env: { ...process.env, NODE_ENV: "production" },
    stdio: ["ignore", "pipe", "pipe"],
  });

  child.stdout.on("data", (chunk) => {
    logs += chunk.toString();
  });
  child.stderr.on("data", (chunk) => {
    logs += chunk.toString();
  });

  try {
    await waitForServer(baseUrl, child, () => logs);

    for (const route of ROUTES) {
      const first = await fetchAndVerify(baseUrl, route);
      const second = await fetchAndVerify(baseUrl, route);
      assert.notEqual(
        first.nonce,
        second.nonce,
        `${route}: nonce must differ between requests (${first.nonce})`,
      );
      console.log(
        `CSP OK ${route}: ${first.scriptCount} scripts verified with fresh per-request nonces`,
      );
    }
  } finally {
    await stopServer(child);
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
