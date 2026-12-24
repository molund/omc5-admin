// Checking a pasted OpenRouter key (src/services/openrouter.js), against a fake OpenRouter.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  askModel,
  checkKey,
  DEFAULT_MODEL,
  currentModel,
  modelOf,
  MODELS,
  priceText,
  pricesFrom,
  SEEING_MODELS,
  seeingModelOf,
  withPhotos,
} from "../src/services/openrouter.js";

const KEY = "sk-or-v1-0000000000000000000000000000000000000000000000000000000000abcd";

function fakeOpenRouter(status, body = {}) {
  const calls = [];
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url: String(url), auth: init.headers?.Authorization });
    return { ok: status >= 200 && status < 300, status, json: async () => body };
  };
  return calls;
}

test("an empty key is refused before asking OpenRouter", async () => {
  const calls = fakeOpenRouter(200);
  await assert.rejects(checkKey("  "), { code: "empty" });
  assert.equal(calls.length, 0);
});

test("a key that isn't OpenRouter's is refused before asking OpenRouter", async () => {
  const calls = fakeOpenRouter(200);
  await assert.rejects(checkKey("github_pat_abc"), { code: "not_a_key" });
  assert.equal(calls.length, 0);
});

test("a key OpenRouter doesn't know is rejected in plain words", async () => {
  fakeOpenRouter(401, { error: { message: "No auth credentials found" } });
  await assert.rejects(checkKey(KEY), { code: "rejected" });
});

test("a good key gives its last four characters and its credit limit", async () => {
  const calls = fakeOpenRouter(200, {
    data: { label: "sk-or-v1-000...", limit: 5, limit_remaining: 4.25, usage: 0.75 },
  });
  const info = await checkKey(` ${KEY}\n`);
  assert.equal(calls[0].url, "https://openrouter.ai/api/v1/key");
  assert.equal(calls[0].auth, `Bearer ${KEY}`);
  assert.equal(info.last4, "abcd");
  assert.equal(info.limit, 5);
  assert.equal(info.limitRemaining, 4.25);
  assert.ok(info.checkedAt);
});

test("a key with no credit limit says so with nulls", async () => {
  fakeOpenRouter(200, { data: { limit: null, limit_remaining: null } });
  const info = await checkKey(KEY);
  assert.equal(info.limit, null);
  assert.equal(info.limitRemaining, null);
});

test("the default model is one of the allowed ones", () => {
  assert.ok(MODELS.some((m) => m.id === DEFAULT_MODEL));
});

test("a dropped model falls back to the default", () => {
  assert.equal(modelOf("qwen/qwen3.8-flash").id, DEFAULT_MODEL);
  assert.equal(modelOf("openai/gpt-6-luna").id, "openai/gpt-6-luna");
  // one replaced by a newer version becomes that, not the default
  assert.equal(modelOf(currentModel("openai/gpt-6.1-sol")).id, "openai/gpt-6.2-sol");
  assert.equal(modelOf(currentModel("anthropic/claude-sonnet-5.5")).id, "anthropic/claude-sonnet-5.6");
  assert.equal(currentModel("openai/gpt-6-luna"), "openai/gpt-6-luna");
});

test("asking a model sends the prompt and returns its reply", async () => {
  let sent;
  globalThis.fetch = async (url, init) => {
    sent = { url: String(url), auth: init.headers.Authorization, body: JSON.parse(init.body) };
    return {
      ok: true,
      status: 200,
      json: async () => ({ choices: [{ message: { content: "  TITLE: keep\n" } }], usage: { cost: 0.0003 } }),
    };
  };
  const { text, cost } = await askModel({ key: KEY, model: "openai/gpt-6-luna", prompt: "Write it" });
  assert.equal(text, "TITLE: keep");
  assert.equal(cost, 0.0003);
  assert.deepEqual(sent.body.usage, { include: true });
  assert.equal(sent.url, "https://openrouter.ai/api/v1/chat/completions");
  assert.equal(sent.auth, `Bearer ${KEY}`);
  assert.equal(sent.body.model, "openai/gpt-6-luna");
  assert.deepEqual(sent.body.messages, [{ role: "user", content: "Write it" }]);
});

test("a model that thinks until it runs out of room says so", async () => {
  fakeOpenRouter(200, { choices: [{ message: { content: "" }, finish_reason: "length" }] });
  await assert.rejects(askModel({ key: KEY, model: "x", prompt: "p" }), { code: "empty", message: /ran out of room/ });
});

test("a key out of credit is told apart from a rejected one", async () => {
  fakeOpenRouter(402);
  await assert.rejects(askModel({ key: KEY, model: "x", prompt: "p" }), { code: "no_credit" });
  fakeOpenRouter(401);
  await assert.rejects(askModel({ key: KEY, model: "x", prompt: "p" }), { code: "rejected" });
});

test("stopping a request says it was stopped, not that OpenRouter can't be reached", async () => {
  globalThis.fetch = (url, init) =>
    new Promise((_, reject) =>
      init.signal.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), { name: "AbortError" }))),
    );
  const controller = new AbortController();
  const asked = askModel({ key: KEY, model: "x", prompt: "p", signal: controller.signal });
  controller.abort();
  await assert.rejects(asked, { code: "stopped" });
});

test("rates come from OpenRouter's list per million tokens, and show as cents a post; a dropped model says so", () => {
  const list = {
    data: [
      { id: "anthropic/claude-haiku-5.5", pricing: { prompt: "0.0000001", completion: "0.0000005" } },
      { id: "openai/gpt-6-luna", pricing: { prompt: "0.00000012", completion: "0.000000615" } },
      { id: "someone/else", pricing: { prompt: "1", completion: "1" } },
    ],
  };
  const prices = pricesFrom(list);
  assert.deepEqual(
    Object.keys(prices),
    MODELS.map((m) => m.id),
  );
  assert.deepEqual(prices["anthropic/claude-haiku-5.5"], [0.1, 0.5]);
  assert.deepEqual(prices["openai/gpt-6-luna"], [0.12, 0.615]);
  const haiku = MODELS.find((m) => m.id === "anthropic/claude-haiku-5.5");
  // 1000 × 0.1 + 1800 × 0.5 = 0.001 dollars; 1700 × 0.1 + 2800 × 0.5 = 0.00157
  assert.equal(priceText(haiku, prices), "0.1–0.2¢ a post");
  assert.equal(priceText(haiku, { [haiku.id]: [2, 10] }), "2–3.1¢ a post");
  assert.equal(priceText(haiku, { [haiku.id]: [20, 100] }), "20–31¢ a post");
  const minimax = MODELS.find((m) => m.id === "minimax/minimax-m3.1-flash");
  assert.equal(priceText(minimax, prices), "No longer on OpenRouter");
  assert.equal(priceText(minimax, {}), "0.1–0.3¢ a post");
});

test("a conversation goes in as it is, and photos go in labelled with their numbers", async () => {
  let sent;
  globalThis.fetch = async (url, init) => {
    sent = JSON.parse(init.body);
    return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: "SUMMARY: S." } }] }) };
  };
  const messages = [
    { role: "system", content: "Rules" },
    { role: "user", content: withPhotos("Notes", [{ n: 1, url: "data:image/jpeg;base64,AA" }]) },
  ];
  await askModel({ key: KEY, model: "x", messages });
  assert.deepEqual(sent.messages, messages);
  assert.deepEqual(sent.messages[1].content, [
    { type: "text", text: "Notes" },
    { type: "text", text: "Photo 1:" },
    { type: "image_url", image_url: { url: "data:image/jpeg;base64,AA" } },
  ]);
  assert.equal(withPhotos("Just text", []), "Just text");
});

test("Write with AI uses only models that can look at photos", () => {
  assert.ok(SEEING_MODELS.length && SEEING_MODELS.every((m) => m.sees));
  assert.ok(!SEEING_MODELS.some((m) => m.id === "minimax/minimax-m3.1-flash"));
  assert.equal(seeingModelOf("minimax/minimax-m3.1-flash").id, DEFAULT_MODEL);
  assert.equal(seeingModelOf("openai/gpt-6-luna").id, "openai/gpt-6-luna");
});
