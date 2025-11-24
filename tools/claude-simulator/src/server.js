import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import { writeDraft } from "./draft.js";
import { qualifyLead } from "./qualify.js";

const port = Number(process.env.PORT ?? 4010);
const thinkingTime = Number(process.env.THINKING_TIME_MS ?? 1200);
const logRequests = process.env.LOG_REQUESTS === "true";

function systemText(request) {
  if (typeof request.system === "string") {
    return request.system;
  }
  return (request.system ?? []).map((block) => block.text ?? "").join("\n");
}

function withoutFormatInstructions(text) {
  const instructions = text.indexOf("\nYou must format your output");
  return instructions === -1 ? text : text.slice(0, instructions);
}

function firstUserText(request) {
  const first = request.messages.find((message) => message.role === "user");
  if (!first) {
    return "";
  }
  if (typeof first.content === "string") {
    return withoutFormatInstructions(first.content);
  }
  return withoutFormatInstructions(first.content.filter((block) => block.type === "text").map((block) => block.text).join("\n"));
}

function jsonBlock(value) {
  return { type: "text", text: "```json\n" + JSON.stringify({ output: value }, null, 2) + "\n```" };
}

function respond(request) {
  const system = systemText(request);
  const prompt = firstUserText(request);

  if (system.includes("You qualify inbound B2B leads")) {
    return [jsonBlock(qualifyLead(prompt))];
  }
  if (system.includes("You write first-touch email drafts")) {
    return [jsonBlock(writeDraft(prompt))];
  }
  return [{ type: "text", text: "I can only help with Kestrel Stock lead qualification in this demo." }];
}

function countTokens(value) {
  return Math.ceil(JSON.stringify(value ?? "").length / 4);
}

const server = createServer((req, res) => {
  if (req.method === "GET" && req.url === "/health") {
    res.writeHead(200, { "Content-Type": "application/json" }).end('{"status":"ok"}');
    return;
  }
  if (req.method !== "POST" || !req.url.startsWith("/v1/messages")) {
    res.writeHead(404, { "Content-Type": "application/json" }).end('{"type":"error","error":{"type":"not_found_error","message":"Not found"}}');
    return;
  }

  let raw = "";
  req.on("data", (chunk) => {
    raw += chunk;
  });
  req.on("end", () => {
    let request;
    try {
      request = JSON.parse(raw);
    } catch {
      res.writeHead(400, { "Content-Type": "application/json" }).end('{"type":"error","error":{"type":"invalid_request_error","message":"Invalid JSON"}}');
      return;
    }

    if (logRequests) {
      console.log(JSON.stringify(request, null, 2));
    }

    let content;
    try {
      content = respond(request);
    } catch (error) {
      console.error(error);
      res.writeHead(500, { "Content-Type": "application/json" }).end(
        JSON.stringify({ type: "error", error: { type: "api_error", message: error.message } }),
      );
      return;
    }

    const usesTool = content.some((block) => block.type === "tool_use");
    const message = {
      id: `msg_${randomUUID().replaceAll("-", "").slice(0, 24)}`,
      type: "message",
      role: "assistant",
      model: request.model,
      content,
      stop_reason: usesTool ? "tool_use" : "end_turn",
      stop_sequence: null,
      usage: { input_tokens: countTokens(request.messages) + countTokens(request.system), output_tokens: countTokens(content) },
    };

    setTimeout(() => {
      res.writeHead(200, { "Content-Type": "application/json", "request-id": `req_${randomUUID()}` });
      res.end(JSON.stringify(message));
    }, thinkingTime * (0.6 + Math.random() * 0.8));
  });
});

server.listen(port, () => {
  console.log(`Claude simulator listening on port ${port}`);
});
