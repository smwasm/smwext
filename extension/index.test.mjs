import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

function createElement(value = "") {
  let textContent = value;
  const writes = [];
  return {
    disabled: false,
    value,
    writes,
    listeners: {},
    get textContent() {
      return textContent;
    },
    set textContent(nextValue) {
      textContent = nextValue;
      writes.push(nextValue);
    },
    addEventListener(type, listener) {
      this.listeners[type] = listener;
    },
    click() {
      return this.listeners.click();
    },
  };
}

function loadPage(callCount, initialOutput2 = "Idle", directRuntime = false) {
  const elements = {
    ping: createElement(),
    "call-count": createElement(String(callCount)),
    request: createElement(JSON.stringify({ "$usage": "native.get.ms" })),
    output: createElement("Idle"),
    output2: createElement(initialOutput2),
  };
  const postedMessages = [];
  let pageMessageListener;
  const windowObject = {
    location: {
      origin: "http://localhost:3010",
    },
    addEventListener(type, listener) {
      if (type === "message") {
        pageMessageListener = listener;
      }
    },
    clearTimeout,
    setTimeout,
    postMessage(message) {
      postedMessages.push(message);
    },
  };

  vm.runInNewContext(fs.readFileSync(new URL("./index.js", import.meta.url), "utf8"), {
    chrome: {
      runtime: {
        id: directRuntime ? "test-extension" : undefined,
        sendMessage(message) {
          assert.ok(directRuntime, "web pages must use the content-script bridge");
          postedMessages.push(message);
          return Promise.resolve({ output: "3\n" });
        },
      },
    },
    Date: class extends Date {
      constructor() { super(2026, 8, 11, 10, 0, 0, 0); }
    },
    document: {
      getElementById(id) {
        return elements[id];
      },
    },
    Math,
    Number,
    window: windowObject,
    clearTimeout,
    JSON,
    setTimeout,
    String,
  });

  function respondTo(message, responseNumber) {
    pageMessageListener({
      source: windowObject,
      data: {
        source: "smwext-extension",
        request_id: message.request_id,
        response: {
          input: message.payload,
          request_id: responseNumber,
        },
      },
    });
  }

  return { elements, postedMessages, respondTo };
}

const scriptCall = loadPage(2);
const script = 'let value = 1 + 2\nprint(value)';
scriptCall.elements.request.value = script;
const scriptClick = scriptCall.elements.ping.click();
await Promise.resolve();
assert.equal(scriptCall.postedMessages.length, 2);
for (const message of scriptCall.postedMessages) {
  assert.equal(message.type, "smw-script-request");
  assert.equal(message.payload, script);
  scriptCall.respondTo(message, message.request_id);
}
await scriptClick;
assert.equal(scriptCall.elements.ping.disabled, false);

const extensionPage = loadPage(1, "Idle", true);
extensionPage.elements.request.value = script;
await extensionPage.elements.ping.click();
assert.equal(extensionPage.postedMessages[0].type, "smw-script-request");
assert.equal(extensionPage.postedMessages[0].payload, script);
assert.equal(JSON.parse(extensionPage.elements.output.textContent).output, "3\n");

for (const source of ['"hello"', "null", "[1, 2]"]) {
  const jsonCall = loadPage(1, "Idle", true);
  jsonCall.elements.request.value = source;
  await jsonCall.elements.ping.click();
  assert.equal(jsonCall.postedMessages[0].type, "smwasm-request");
  assert.deepEqual(jsonCall.postedMessages[0].payload, JSON.parse(source));
}

const emptyCall = loadPage(1);
emptyCall.elements.request.value = "  \n ";
await emptyCall.elements.ping.click();
assert.equal(emptyCall.postedMessages.length, 0);
assert.equal(JSON.parse(emptyCall.elements.output.textContent).ok, false);

const multiCall = loadPage(3, "previous last response");
const multiClick = multiCall.elements.ping.click();
await Promise.resolve();

assert.equal(multiCall.postedMessages.length, 3);
assert.deepEqual(
  multiCall.postedMessages.map((message) => message.type),
  ["smwasm-request", "smwasm-request", "smwasm-request"],
);
multiCall.respondTo(multiCall.postedMessages[2], 3);
multiCall.respondTo(multiCall.postedMessages[1], 2);
multiCall.respondTo(multiCall.postedMessages[0], 1);
await multiClick;

assert.equal(
  multiCall.elements.output.textContent,
  JSON.stringify({ input: multiCall.postedMessages[0].payload, request_id: 1 }, null, 2),
);
assert.equal(
  multiCall.elements.output2.textContent,
  JSON.stringify({ input: multiCall.postedMessages[2].payload, request_id: 3,
    start: "2026.09.11-10:00:00.000", stop: "2026.09.11-10:00:00.000" }, null, 2),
);
assert.deepEqual(multiCall.elements.output2.writes, [
  "Idle",
  JSON.stringify({ input: multiCall.postedMessages[2].payload, request_id: 3,
    start: "2026.09.11-10:00:00.000", stop: "2026.09.11-10:00:00.000" }, null, 2),
]);

const singleCall = loadPage(1, "previous last response");
const singleClick = singleCall.elements.ping.click();
await Promise.resolve();

assert.equal(singleCall.postedMessages.length, 1);
assert.equal(singleCall.postedMessages[0].type, "smwasm-request");
singleCall.respondTo(singleCall.postedMessages[0], 1);
await singleClick;

assert.equal(
  singleCall.elements.output.textContent,
  JSON.stringify({ input: singleCall.postedMessages[0].payload, request_id: 1,
    start: "2026.09.11-10:00:00.000", stop: "2026.09.11-10:00:00.000" }, null, 2),
);
assert.equal(singleCall.elements.output2.textContent, "Idle");
assert.deepEqual(singleCall.elements.output2.writes, ["Idle"]);
