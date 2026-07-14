const fs = require("fs");
const path = require("path");
const os = require("os");
const {
  tokenizeText,
  countChatMessagesTokens,
  estimateTokensFallback,
} = require("../out/api/tokenizer");

async function main() {
  const authPath = path.join(os.homedir(), ".grok", "grokcode", "auth.json");
  const auth = JSON.parse(fs.readFileSync(authPath, "utf8"));
  const token = auth.token;
  const baseUrl = "https://api.x.ai/v1";
  const model = "grok-4.5";

  const sample = "Hello world! function main() { return 42; }";
  const r = await tokenizeText({ baseUrl, token, model, text: sample });
  const fb = estimateTokensFallback(sample);
  console.log(
    JSON.stringify({
      sampleLen: sample.length,
      grokTokens: r.count,
      fallback: fb,
      firstTokens: (r.tokenIds || []).slice(0, 8),
    })
  );

  const msgs = [
    { role: "system", content: "You are GrokCode" },
    { role: "user", content: "Read src/extension.ts and fix the bug" },
    {
      role: "assistant",
      content: null,
      tool_calls: [
        {
          id: "1",
          type: "function",
          function: {
            name: "read_file",
            arguments: JSON.stringify({ path: "src/extension.ts" }),
          },
        },
      ],
    },
    {
      role: "tool",
      tool_call_id: "1",
      name: "read_file",
      content: "export function activate() {}",
    },
    { role: "assistant", content: "Fixed the activate export." },
  ];
  const c = await countChatMessagesTokens(msgs, { baseUrl, token, model });
  console.log(
    JSON.stringify({
      chatTokens: c.count,
      source: c.source,
      perMessage: c.perMessage,
    })
  );

  // Russian sample — fallback vs Grok
  const ru = "Привет, как дела? Нужно починить расширение.";
  const ruTok = await tokenizeText({ baseUrl, token, model, text: ru });
  console.log(
    JSON.stringify({
      ruLen: ru.length,
      grok: ruTok.count,
      fallback: estimateTokensFallback(ru),
    })
  );
}

main().catch((e) => {
  console.error("ERR", e.message);
  process.exit(1);
});
