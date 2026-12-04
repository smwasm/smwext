const pingButton = document.getElementById("ping");
const callCountInput = document.getElementById("call-count");
const requestInput = document.getElementById("request");
const output = document.getElementById("output");
const output2 = document.getElementById("output2");
let nextRequestId = 1;
const pendingRequests = new Map();

function renderTo(element, value) {
    element.textContent = typeof value === "string" ? value : JSON.stringify(value, null, 2);
}

function render(value) {
    renderTo(output, value);
}

function renderLastResponse(value) {
    renderTo(output2, value);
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

function sendNativeRequest(type, payload) {
    if (canUseChromeRuntime()) {
        return chrome.runtime.sendMessage({
            type,
            payload
        });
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
            }
        });

        window.postMessage(
            {
                source: "smwext-page",
                type,
                request_id: requestId,
                payload
            },
            window.location.origin
        );
    });
}

function formatTime(date = new Date()) {
    const pad2 = n => String(n).padStart(2, "0");
    const pad3 = n => String(n).padStart(3, "0");

    return `${date.getFullYear()}.` +
        `${pad2(date.getMonth() + 1)}.` +
        `${pad2(date.getDate())}-` +
        `${pad2(date.getHours())}:` +
        `${pad2(date.getMinutes())}:` +
        `${pad2(date.getSeconds())}.` +
        `${pad3(date.getMilliseconds())}`;
}

function buildRequest(text) {
    if (!text.trim()) {
        throw new Error("请输入 JSON 请求或 smw 脚本。");
    }
    let payload;
    try {
        payload = JSON.parse(text);
    } catch {
        return { type: "smw-script-request", payload: text };
    }
    if (payload !== null && typeof payload === "object" && !Array.isArray(payload)) {
        payload["$time"] = formatTime();
    }
    return { type: "smwasm-request", payload };
}

pingButton.addEventListener("click", async () => {
    pingButton.disabled = true;
    callCountInput.disabled = true;

    try {
        const callCount = Math.max(1, Math.floor(Number(callCountInput.value) || 1));
        render(`Waiting for native host... 0/${callCount}`);
        renderLastResponse("Idle");

        let start = formatTime();
        const requests = [];
        for (let i = 0; i < callCount; i++) {
            const { type, payload } = buildRequest(requestInput.value);
            requests.push(sendNativeRequest(type, payload));
        }

        const responses = await Promise.all(requests);
        responses[responses.length - 1]["start"] = start;
        responses[responses.length - 1]["stop"] = formatTime();
        render(responses[0]);
        if (callCount > 1) {
            renderLastResponse(responses[responses.length - 1]);
        }
    } catch (error) {
        render({ ok: false, type: "error", message: error.message });
    } finally {
        pingButton.disabled = false;
        callCountInput.disabled = false;
    }
});
