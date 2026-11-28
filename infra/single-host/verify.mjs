// Run inside the app container after initialization and schema setup.
// Exercises only synthetic Judge0 programs. No candidate content or secret output.
import assert from "node:assert/strict";
const base = "http://judge0-server:2358";
const token = process.env.JUDGE0_TOKEN;
assert.ok(token, "Judge0 token is missing.");
const health = await fetch("http://127.0.0.1:3000/api/health", {signal: AbortSignal.timeout(5000)});
assert.equal(health.status, 200, "App health failed.");
const unauthorized = await fetch(base + "/languages", {signal: AbortSignal.timeout(10000)});
assert.equal(unauthorized.status, 401, "Judge0 must require authentication.");
const headers = {"Content-Type": "application/json", "X-Auth-Token": token};
async function run(language, source, expected, status = 3) {
    const response = await fetch(base + "/submissions?base64_encoded=false&wait=true", {
        method: "POST", headers, signal: AbortSignal.timeout(30000),
        body: JSON.stringify({language_id: language, source_code: source, cpu_time_limit: 2,
            wall_time_limit: 5, memory_limit: 128000, max_file_size: 1024,
            max_processes_and_or_threads: 8, enable_network: false}),
    });
    assert.equal(response.status, 201, "Judge0 submission failed.");
    const result = await response.json();
    assert.equal(result.status?.id, status, "Unexpected execution status.");
    if (expected !== undefined) assert.equal((result.stdout || "").trim(), expected, "Unexpected execution output.");
}
await run(71, "print(1+1)", "2");
await run(82, "SELECT 1+1;", "2");
await run(71, "raise RuntimeError('synthetic')", undefined, 11);
await run(71, "while True: pass", undefined, 5);
const forbidden = await fetch(base + "/submissions?wait=true", {
    method: "POST", headers, signal: AbortSignal.timeout(10000),
    body: JSON.stringify({language_id: 71, source_code: "print(1)", enable_network: true}),
});
assert.equal(forbidden.status, 422, "Sandbox network overrides must be rejected.");
console.log("PASS: app health, Judge0 authentication, Python, SQL, runtime failure, timeout and network override rejection.");
