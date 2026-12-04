import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const source = fs.readFileSync(new URL("./background.js", import.meta.url), "utf8");
let connectCount = 0;
let extensionMessageListener;
let nativeMessageListener;
let nativeDisconnectListener;
const postedMessages = [];

const port = {
  onMessage: {
    addListener(listener) {
      nativeMessageListener = listener;
    },
  },
  onDisconnect: {
    addListener(listener) { nativeDisconnectListener = listener; },
  },
  postMessage(message) {
    postedMessages.push(message);
  },
};

const chrome = {
  runtime: {
    connectNative(name) {
      connectCount += 1;
      assert.equal(name, "com.smw.native");
      return port;
    },
    onMessage: {
      addListener(listener) {
        extensionMessageListener = listener;
      },
    },
  },
};

vm.runInNewContext(source, { chrome, console, Error, Map, Promise });
assert.equal(connectCount, 1, "loading the service worker should connect the native host");

let response;
assert.equal(
  extensionMessageListener(
    { type: "ping", input: "extension" },
    {},
    (value) => {
      response = value;
    },
  ),
  true,
);
assert.equal(
  JSON.stringify(postedMessages),
  JSON.stringify([{ type: "ping", input: "extension", request_id: 1 }]),
);

nativeMessageListener({ type: "pong", input: "extension", request_id: 1 });
await Promise.resolve();
assert.deepEqual(response, { type: "pong", input: "extension", request_id: 1 });
assert.equal(connectCount, 1, "forwarding should reuse the existing native port");

for (const [type, payload] of [
  ["smwasm-request", { "$usage": "native.get.ms" }],
  ["smw-script-request", 'print("hello")'],
]) {
  assert.equal(extensionMessageListener({ type, payload }, {}, (value) => { response = value; }), true);
  const message = postedMessages.at(-1);
  assert.equal(message.type, type);
  assert.equal(JSON.stringify(message.input), JSON.stringify(payload));
  nativeMessageListener({ type: "response", request_id: message.request_id, output: "hello\n" });
  await Promise.resolve();
  assert.equal(response.output, "hello\n");
}
assert.equal(connectCount, 1);

const flush = () => new Promise(setImmediate);
function request() {
  const state = { response: undefined };
  extensionMessageListener({ type: "smwasm-request", payload: { "$usage": "native.img.to.svg" } }, {}, (value) => {
    state.response = value;
  });
  state.id = postedMessages.at(-1).request_id;
  return state;
}
function chunk(id, sequence, final, data) {
  nativeMessageListener({ type: "native-response-chunk", request_id: id, sequence, final, data });
}

const large = request();
const expected = { type: "smwasm-response", request_id: large.id, output: { svg: '<path d="中文😀\\"/>'.repeat(100_000) } };
const serialized = JSON.stringify(expected);
for (let start = 0, sequence = 0; start < serialized.length; start += 128 * 1024, sequence++) {
  const end = Math.min(start + 128 * 1024, serialized.length);
  chunk(large.id, sequence, end === serialized.length, serialized.slice(start, end));
  await flush();
  if (end < serialized.length) assert.ok(large.response === undefined, "partial responses must not escape to callers");
}
assert.equal(JSON.stringify(large.response), serialized, "large response must be reassembled exactly");

const first = request();
const second = request();
chunk(first.id, 0, false, `{"request_id":${first.id},"output":"`);
chunk(second.id, 0, false, `{"request_id":${second.id},"output":"`);
chunk(second.id, 1, true, 'second"}');
chunk(first.id, 1, true, 'first"}');
await flush();
assert.equal(first.response.output, "first");
assert.equal(second.response.output, "second");

for (const send of [
  id => chunk(id, 1, true, '{}'),
  id => chunk(id, 0, true, '{invalid JSON'),
  id => chunk(id, 0, true, '{"request_id":999999}'),
  id => chunk(id, 0, true, null),
]) {
  const state = request();
  send(state.id);
  await flush();
  assert.equal(state.response.ok, false, "malformed chunks must reject the request");
  assert.equal(state.response.type, "error");
}

const interrupted = request();
chunk(interrupted.id, 0, false, '{');
nativeDisconnectListener();
await flush();
assert.equal(interrupted.response.ok, false);
assert.match(interrupted.response.message, /disconnected/i);
const reconnected = request();
assert.equal(connectCount, 2);
nativeMessageListener({ type: "pong", request_id: reconnected.id });
await flush();
assert.equal(reconnected.response.type, "pong");
console.log("native response framing and reassembly tests passed");
