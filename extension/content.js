window.addEventListener("message", async (event) => {
  if (event.source !== window) {
    return;
  }

  let origin;
  try {
    origin = new URL(event.origin);
  } catch {
    return;
  }

  if (origin.hostname !== "localhost" && origin.hostname !== "127.0.0.1") {
    return;
  }

  const message = event.data;
  if (message?.source !== "smwext-page" ||
      !["smwasm-request", "smw-script-request"].includes(message.type)) {
    return;
  }

  try {
    const response = await chrome.runtime.sendMessage({
      type: message.type,
      payload: message.payload
    });
    window.postMessage(
      {
        source: "smwext-extension",
        request_id: message.request_id,
        response
      },
      event.origin
    );
  } catch (error) {
    window.postMessage(
      {
        source: "smwext-extension",
        request_id: message.request_id,
        response: {
          ok: false,
          type: "error",
          message: error.message
        }
      },
      event.origin
    );
  }
});
