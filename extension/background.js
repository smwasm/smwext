const HOST_NAME = "com.smw.native";

let nativePort = null;
let nextRequestId = 1;
const pendingRequests = new Map();

function connectNativeHost() {
  if (nativePort) {
    return nativePort;
  }

  nativePort = chrome.runtime.connectNative(HOST_NAME);

  nativePort.onMessage.addListener((message) => {
    const requestId = message.request_id;
    if (!requestId || !pendingRequests.has(requestId)) {
      return;
    }

    const pending = pendingRequests.get(requestId);
    try {
      if (message.type === "native-response-chunk") {
        pending.chunks ??= [];
        if (message.sequence !== pending.chunks.length ||
            typeof message.data !== "string" || typeof message.final !== "boolean") {
          throw new Error("Invalid native response chunk.");
        }
        pending.chunks.push(message.data);
        if (!message.final) return;
        message = JSON.parse(pending.chunks.join(""));
        if (message?.request_id !== requestId) {
          throw new Error("Native response request ID mismatch.");
        }
      } else if (pending.chunks) {
        throw new Error("Incomplete native response chunks.");
      }
      pendingRequests.delete(requestId);
      pending.resolve(message);
    } catch (error) {
      pendingRequests.delete(requestId);
      pending.reject(error);
    }
  });

  nativePort.onDisconnect.addListener(() => {
    const errorMessage = chrome.runtime.lastError?.message || "Native host disconnected.";
    for (const { reject } of pendingRequests.values()) {
      reject(new Error(errorMessage));
    }
    pendingRequests.clear();
    nativePort = null;
  });

  return nativePort;
}

function postNativeMessage(payload) {
  return new Promise((resolve, reject) => {
    const requestId = nextRequestId++;
    pendingRequests.set(requestId, { resolve, reject });

    try {
      connectNativeHost().postMessage({ ...payload, request_id: requestId });
    } catch (error) {
      pendingRequests.delete(requestId);
      reject(error);
    }
  });
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!["ping", "smwasm-request", "smw-script-request"].includes(message?.type)) {
    sendResponse({ ok: false, type: "error", message: "unsupported extension message" });
    return false;
  }

  const nativePayload =
    message.type === "ping" ? { type: "ping", input: message.input } : { type: message.type, input: message.payload };

  postNativeMessage(nativePayload)
    .then((response) => sendResponse(response))
    .catch((error) => sendResponse({ ok: false, type: "error", message: error.message }));

  return true;
});

// Loading the extension service worker opens the Native Messaging port. Chrome
// owns this port and therefore remains the sole owner of the host lifecycle.
connectNativeHost();
