// Creates (or recreates) the hotel receptionist agent in Retell, publishes it,
// and saves its ID to ../.env as RETELL_AGENT_ID. Run: node voice/build-agent.mjs
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const dir = path.dirname(fileURLToPath(import.meta.url));
const envPath = path.join(dir, "..", ".env");
const env = Object.fromEntries(fs.readFileSync(envPath, "utf8").split(/\r?\n/).filter(l => l.includes("="))
  .map(l => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]));
const KEY = env.RETELL_API_KEY;
if (!KEY) throw new Error("RETELL_API_KEY missing in .env");

const api = async (method, url, body) => {
  const r = await fetch("https://api.retellai.com" + url, {
    method, headers: { Authorization: "Bearer " + KEY, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await r.text(); let d; try { d = JSON.parse(text); } catch { d = text; }
  if (!r.ok) throw new Error(`${method} ${url} → ${r.status}: ${typeof d === "string" ? d : JSON.stringify(d)}`);
  return d;
};

const prompt = fs.readFileSync(path.join(dir, "agent-prompt.md"), "utf8");

const llm = await api("POST", "/create-retell-llm", {
  model_config: { type: "cascading", primary: { model: "claude-5.5-sonnet" }, temperature: 0.3 },
  general_prompt: prompt,
  start_speaker: "agent",
  begin_message: "Thanks for calling Courtyard Houston Downtown. This is Jordan. How can I help you today?",
  general_tools: [{ type: "end_call", name: "end_call", description: "End the call after the closing line, or when the caller says goodbye." }],
});
console.log("LLM created:", llm.llm_id);

const s = (name, description) => ({ type: "string", name, description });
const agent = await api("POST", "/create-agent", {
  agent_name: "Courtyard Houston Downtown – Front Desk (Jordan)",
  response_engine: { type: "retell-llm", llm_id: llm.llm_id },
  voice_id: "11labs-Marissa",
  language: "en-US",
  responsiveness: 0.9,            // answers promptly, no dead air
  interruption_sensitivity: 0.7,  // lets callers finish, still yields when they talk over
  enable_backchannel: true,
  backchannel_frequency: 0.5,
  reminder_trigger_ms: 10000,
  reminder_max_count: 1,
  end_call_after_silence_ms: 30000,
  max_call_duration_ms: 900000,
  post_call_analysis_model: "claude-5.5-haiku",
  post_call_analysis_data: [
    s("caller_name", "The caller's full name, or empty if not given."),
    s("callback_number", "The callback phone number the caller gave."),
    { type: "boolean", name: "current_guest", description: "True if the caller is currently staying at the hotel." },
    s("room_number", "The caller's room number if they are a current guest, otherwise empty."),
    { type: "enum", name: "call_reason", description: "The main reason for the call.",
      choices: ["question", "current guest problem", "guest request", "booking request", "reservation change", "group or event inquiry", "food or dining", "other"] },
    { type: "enum", name: "urgency", description: "Urgent if a current guest has a problem needing immediate staff attention (lockout, no hot water, leak, noise, safety, medical). Otherwise routine.", choices: ["routine", "urgent"] },
    s("summary", "One-line summary of the call and what the staff needs to do next."),
    s("email", "The caller's email address, if given."),
    s("check_in_date", "Requested check-in date (YYYY-MM-DD), if a booking request."),
    s("check_out_date", "Requested check-out date (YYYY-MM-DD), if a booking request."),
    s("room_type", "Requested room type, if a booking request."),
    { type: "number", name: "rooms", description: "Number of rooms requested, if a booking request." },
    { type: "number", name: "guests", description: "Number of guests, if a booking request." },
  ],
});
console.log("Agent created:", agent.agent_id, "version", agent.version);

await api("POST", `/publish-agent-version/${agent.agent_id}`, { version: agent.version ?? 0, version_description: "Initial front desk receptionist" });
const check = await api("GET", `/get-agent/${agent.agent_id}`).catch(e => ({ error: e.message }));
console.log("Published:", check.is_published, "version", check.version);

let lines = fs.readFileSync(envPath, "utf8").split(/\r?\n/);
const i = lines.findIndex(l => l.startsWith("RETELL_AGENT_ID="));
if (i >= 0) lines[i] = "RETELL_AGENT_ID=" + agent.agent_id; else lines.push("RETELL_AGENT_ID=" + agent.agent_id);
fs.writeFileSync(envPath, lines.filter(Boolean).join("\n") + "\n", { mode: 0o600 });
console.log("Saved RETELL_AGENT_ID to .env");
