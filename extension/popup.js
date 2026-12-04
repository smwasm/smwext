const pingButton = document.getElementById("ping");
const pageButton = document.getElementById("page");
const smwinput = document.getElementById("smwinput");
const smwoutput = document.getElementById("smwoutput");
let nextRequestId = 1;
const pendingRequests = new Map();

function render(value) {
  smwoutput.textContent = typeof value === "string" ? value : JSON.stringify(value, null, 2);
}

function canUseChromeRuntime() {
  return typeof chrome !== "undefined" && Boolean(chrome.runtime?.id && chrome.runtime?.sendMessage);
}

window.addEventListener("message", (event) => {
  if (event.source !== window) {
    return;
  }

  const message = event.data;
  if (message?.source !== "smwext-extension") {
    return;
  }

  const pending = pendingRequests.get(message.request_id);
  if (!pending) {
    return;
  }

  pendingRequests.delete(message.request_id);
  pending.resolve(message.response);
});

function sendNativeRequest(payload) {
  if (canUseChromeRuntime()) {
    return chrome.runtime.sendMessage(payload);
  }

  return new Promise((resolve, reject) => {
    const requestId = nextRequestId++;
    const timeoutId = window.setTimeout(() => {
      pendingRequests.delete(requestId);
      reject(new Error("Timed out waiting for smwext extension response."));
    }, 5000);

    pendingRequests.set(requestId, {
      resolve: (response) => {
        window.clearTimeout(timeoutId);
        resolve(response);
      },
    });

    window.postMessage(
      {
        source: "smwext-page",
        type: "smwasm-request",
        request_id: requestId,
        payload,
      },
      window.location.origin,
    );
  });
}

pingButton.addEventListener("click", async () => {
  pingButton.disabled = true;
  render("Waiting for native host...");

  try {
    const response = await sendNativeRequest(JSON.parse(smwinput.value));
    render(response);
  } catch (error) {
    render({ ok: false, type: "error", message: error.message });
  } finally {
    pingButton.disabled = false;
  }
});
pageButton.addEventListener("click", () => {
  if (canUseChromeRuntime()) {
    chrome.tabs.create({ url: chrome.runtime.getURL("index.html") });
    return;
  }

  window.location.href = "index.html";
});
