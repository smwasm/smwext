import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

let listener;
const forwarded = [];
const replies = [];
const window = {
  addEventListener(type, callback) { listener = callback; },
  postMessage(message, origin) { replies.push({ message, origin }); },
};
vm.runInNewContext(fs.readFileSync(new URL("./content.js", import.meta.url), "utf8"), {
  window, URL,
  chrome: { runtime: { async sendMessage(message) {
    forwarded.push(message);
    return { output: "3\n" };
  } } },
});

for (const [type, payload] of [
  ["smwasm-request", { "$usage": "native.get.ms" }],
  ["smw-script-request", "print(1 + 2)"],
]) {
  await listener({ source: window, origin: "http://localhost:3010", data: {
    source: "smwext-page", type, payload, request_id: 8,
  } });
  assert.equal(forwarded.at(-1).type, type);
  assert.equal(JSON.stringify(forwarded.at(-1).payload), JSON.stringify(payload));
  assert.equal(replies.at(-1).message.request_id, 8);
  assert.equal(replies.at(-1).message.response.output, "3\n");
  assert.equal(replies.at(-1).origin, "http://localhost:3010");
}

for (const overrides of [
  { origin: "https://example.com" },
  { source: {} },
  { data: { source: "smwext-page", type: "unsupported" } },
]) {
  await listener({ source: window, origin: "http://localhost:3010", data: {
    source: "smwext-page", type: "smw-script-request", payload: "print(3)", request_id: 9,
  }, ...overrides });
}
assert.equal(forwarded.length, 2);
