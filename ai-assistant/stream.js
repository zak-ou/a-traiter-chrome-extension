async function readGroqCompletionStream(body, signal, onText) {
  if (!body?.getReader) throw new AIError("INVALID_RESPONSE");
  const reader = body.getReader(),
    decoder = new TextDecoder();
  let buffer = "",
    content = "",
    usage,
    finishReason,
    done = false,
    tool;
  const abort = () => reader.cancel().catch(() => {});
  signal.addEventListener("abort", abort, { once: true });
  try {
    while (!done) {
      signal.throwIfAborted();
      const chunk = await reader.read();
      signal.throwIfAborted();
      if (chunk.done) break;
      buffer += decoder.decode(chunk.value, { stream: true });
      if (buffer.length > 140000) throw new AIError("INVALID_RESPONSE");
      let newline;
      while ((newline = buffer.indexOf("\n")) >= 0) {
        const line = buffer.slice(0, newline).trim();
        buffer = buffer.slice(newline + 1);
        if (!line.startsWith("data:")) continue;
        const data = line.slice(5).trim();
        if (data === "[DONE]") {
          done = true;
          break;
        }
        let frame;
        try {
          frame = JSON.parse(data);
        } catch {
          throw new AIError("INVALID_JSON");
        }
        if (frame.error) throw new AIError("INVALID_RESPONSE");
        usage = frame.usage || frame.x_groq?.usage || usage;
        const choice = frame.choices?.[0];
        if (!choice) continue;
        finishReason = choice.finish_reason || finishReason;
        const delta = choice.delta || {};
        if (typeof delta.content === "string") {
          content += delta.content;
          if (content.length > 12000) throw new AIError("INVALID_RESPONSE");
          if (!tool) onText(content);
        }
        for (const call of delta.tool_calls || []) {
          if (call.index !== 0) throw new AIError("INVALID_RESPONSE");
          tool ||= { type: "function", function: { name: "", arguments: "" } };
          if (call.function?.name) tool.function.name += call.function.name;
          if (call.function?.arguments) tool.function.arguments += call.function.arguments;
          if (tool.function.name.length > 80 || tool.function.arguments.length > 5000)
            throw new AIError("INVALID_RESPONSE");
        }
      }
    }
    if (!done || !["stop", "tool_calls"].includes(finishReason) || (tool && finishReason !== "tool_calls"))
      throw new AIError("INVALID_RESPONSE");
    return {
      choices: [{ message: { content, tool_calls: tool ? [tool] : undefined }, finish_reason: finishReason }],
      usage,
    };
  } finally {
    signal.removeEventListener("abort", abort);
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

// Only expose complete words from the answer field. Tool arguments and reasoning remain internal.
function assistantStreamPreview(text, key) {
  const match = /^\s*\{\s*"answer"\s*:\s*"((?:[^"\\]|\\["\\/bfnrt]|\\u[0-9a-fA-F]{4})*)/.exec(text);
  let preview;
  if (match) {
    try {
      preview = JSON.parse('"' + match[1] + '"');
    } catch {
      return "";
    }
  } else if (!text.trimStart().startsWith("{")) preview = text;
  else return "";
  const boundary = preview.lastIndexOf(" ", preview.length - Math.max(24, key.length));
  return boundary >= 0 ? redactAISecrets(preview.slice(0, boundary), key).slice(0, 3000) : "";
}
