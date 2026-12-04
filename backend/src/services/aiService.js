import { GoogleGenAI } from "@google/genai";
import { z } from "zod";
import { env } from "../config/env.js";
import { ServiceUnavailableError, ValidationError } from "../utils/errors.js";

const MODEL_ID = "gemini-4-hydrogen";
const MODEL_CANDIDATES = [
  "gemini-4-hydrogen",
  "gemini-4-neon",
  "gemini-4-carbon",
  "gemini-3.5-flash-lite",
];
const SINGLE_PASS_CHAR_LIMIT = 24000;
const CHUNK_CHAR_LIMIT = 18000;

export const MeetingIntelligenceSchema = z.object({
  summary: z.string().min(1, "Summary must be non-empty"),
  key_points: z.array(z.string().min(1)).default([]),
  decisions: z.array(z.string().min(1)).default([]),
  action_items: z
    .array(
      z.object({
        task: z.string().min(1),
        assignee: z.string().nullable().optional(),
        deadline: z.string().nullable().optional(),
        status: z.enum(["pending", "in_progress", "completed"]).default("pending"),
      })
    )
    .default([]),
});

const RESPONSE_JSON_SCHEMA = {
  type: "object",
  properties: {
    summary: {
      type: "string",
      description: "Concise, accurate executive summary of the meeting.",
    },
    key_points: {
      type: "array",
      items: { type: "string" },
      description: "Major subjects and discussion points covered.",
    },
    decisions: {
      type: "array",
      items: { type: "string" },
      description: "Concrete decisions explicitly agreed upon by participants.",
    },
    action_items: {
      type: "array",
      items: {
        type: "object",
        properties: {
          task: { type: "string" },
          assignee: { type: ["string", "null"] },
          deadline: { type: ["string", "null"] },
          status: { type: "string", enum: ["pending", "in_progress", "completed"] },
        },
        required: ["task", "status"],
      },
      description: "Actionable tasks explicitly assigned or committed to during the meeting.",
    },
  },
  required: ["summary", "key_points", "decisions", "action_items"],
};

function formatSeconds(sec) {
  const s = Math.max(0, Math.floor(Number(sec) || 0));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  const pad = (n) => String(n).padStart(2, "0");
  return hrs > 0 ? `${pad(hrs)}:${pad(mins)}:${pad(rem)}` : `${pad(mins)}:${pad(rem)}`;
}

export function formatTranscriptForPrompt(segments) {
  return segments
    .filter((s) => (s.text || s.transcript_text || "").trim().length > 0)
    .map((s) => {
      const ts = formatSeconds(s.startTime ?? s.start_time);
      const speaker = s.speakerName || s.speaker_name || s.speakerLabel || "Unknown Speaker";
      const text = (s.text || s.transcript_text || "").trim();
      const tag = s.isHighlighted ? " [HIGHLIGHTED]" : "";
      return `[${ts}] ${speaker}${tag}: ${text}`;
    })
    .join("\n");
}

function splitLinesIntoChunks(lines, maxChars = CHUNK_CHAR_LIMIT) {
  const chunks = [];
  let current = [];
  let currentLen = 0;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (currentLen + line.length + 1 > maxChars && current.length > 0) {
      chunks.push(current.join("\n"));
      // Keep 2 lines of context overlap for continuity
      const overlap = current.slice(-2);
      current = [...overlap, line];
      currentLen = current.reduce((acc, l) => acc + l.length + 1, 0);
    } else {
      current.push(line);
      currentLen += line.length + 1;
    }
  }
  if (current.length > 0) {
    chunks.push(current.join("\n"));
  }
  return chunks;
}

function parseAndValidateJson(rawText, schema) {
  let cleaned = String(rawText || "").trim();
  cleaned = cleaned.replace(/^```json\s*/i, "").replace(/```$/i, "").trim();

  let parsed;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    const match = cleaned.match(/\{[\s\S]*\}/);
    if (!match) {
      throw new Error("AI response did not contain valid JSON.");
    }
    parsed = JSON.parse(match[0]);
  }
  return schema.parse(parsed);
}

function isTransientError(err) {
  const msg = String(err?.message || err || "");
  return /\b(503|429|500|404)\b|high demand|temporarily|rate limit|unavailable|no longer available/i.test(
    msg
  );
}

async function runStructuredInteraction(ai, prompt, jsonSchema, zodSchema) {
  let lastError = null;

  for (const candidateModel of MODEL_CANDIDATES) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const interaction = await ai.interactions.create({
          model: candidateModel,
          input: prompt,
          response_format: {
            type: "text",
            mime_type: "application/json",
            schema: jsonSchema,
          },
        });

        const text = interaction.output_text;
        if (!text) {
          throw new Error("Gemini returned an empty response.");
        }

        return {
          data: parseAndValidateJson(text, zodSchema),
          model: candidateModel,
        };
      } catch (err) {
        lastError = err;
        if (!isTransientError(err)) {
          throw err;
        }
        if (/\b404\b|no longer available/i.test(String(err?.message || ""))) {
          break;
        }
        await new Promise((r) => setTimeout(r, 500 * (attempt + 1)));
      }
    }
  }

  throw lastError || new Error("All Gemini models failed.");
}

export async function generateMeetingIntelligence({ title, language = "en-US", segments }) {
  const cleanSegments = (segments || []).filter((s) => s.text && s.text.trim().length > 0);
  if (cleanSegments.length === 0) {
    throw new ValidationError(
      "Cannot generate AI meeting notes because the transcript is empty.",
      { code: "EMPTY_TRANSCRIPT" }
    );
  }

  if (!env.geminiApiKey) {
    throw new ServiceUnavailableError(
      "GEMINI_API_KEY is not configured on the server. Add GEMINI_API_KEY to .env to enable AI meeting summarization.",
      "AI_NOT_CONFIGURED"
    );
  }

  const ai = new GoogleGenAI({ apiKey: env.geminiApiKey });
  const formattedText = formatTranscriptForPrompt(cleanSegments);

  const baseRules = [
    "You are Vinxa, an expert executive meeting intelligence assistant.",
    "Analyze the provided meeting transcript strictly and accurately.",
    "Rules:",
    "1. Summarize only facts stated in the transcript and preserve the exact speaker names shown in the transcript (e.g. Speaker Alpha, Speaker Beta).",
    "2. Only extract decisions that participants explicitly agreed upon, attributing who decided when clear.",
    "3. Extract concrete action items with task description, assignee (using the exact speaker name or named participant), and deadline.",
    "4. NEVER invent an assignee, participant name, or deadline. If an utterance is by 'Unknown Speaker' or 'Speaker 1' and no name is stated, keep that exact label or set assignee to null.",
    "5. Output valid JSON matching the required schema.",
  ].join("\n");

  try {
    let result;
    let modelUsed = MODEL_ID;

    if (formattedText.length <= SINGLE_PASS_CHAR_LIMIT) {
      const prompt = `${baseRules}

Meeting Title: ${title}
Language: ${language}

Transcript:
${formattedText}`;

      const out = await runStructuredInteraction(
        ai,
        prompt,
        RESPONSE_JSON_SCHEMA,
        MeetingIntelligenceSchema
      );
      result = out.data;
      modelUsed = out.model;
    } else {
      // Chunked map-reduce summarization for long meetings
      const lines = formattedText.split("\n");
      const chunks = splitLinesIntoChunks(lines, CHUNK_CHAR_LIMIT);
      const partials = [];

      for (let idx = 0; idx < chunks.length; idx++) {
        const chunkPrompt = `${baseRules}

Meeting Title: ${title}
Segment Part: ${idx + 1} of ${chunks.length}

Transcript Segment:
${chunks[idx]}`;

        const partial = await runStructuredInteraction(
          ai,
          chunkPrompt,
          RESPONSE_JSON_SCHEMA,
          MeetingIntelligenceSchema
        );
        partials.push(partial.data);
      }

      const synthesisPrompt = `${baseRules}

Combine the following partial analyses from a long meeting ("${title}") into a single, deduplicated, cohesive meeting intelligence JSON object. Preserve all verified decisions and action items without inventing assignees or deadlines.

Partial Analyses:
${JSON.stringify(partials, null, 2)}`;

      const out = await runStructuredInteraction(
        ai,
        synthesisPrompt,
        RESPONSE_JSON_SCHEMA,
        MeetingIntelligenceSchema
      );
      result = out.data;
      modelUsed = out.model;
    }

    return {
      summary: result.summary.trim(),
      keyPoints: result.key_points.map((p) => p.trim()).filter(Boolean),
      decisions: result.decisions.map((d) => d.trim()).filter(Boolean),
      actionItems: result.action_items.map((a) => ({
        task: a.task.trim(),
        assignee: a.assignee ? a.assignee.trim() : null,
        deadline: a.deadline ? a.deadline.trim() : null,
        status: a.status || "pending",
      })),
      provider: "gemini",
      model: modelUsed,
    };
  } catch (err) {
    if (err instanceof ValidationError || err instanceof ServiceUnavailableError) {
      throw err;
    }
    throw new ServiceUnavailableError(
      `Gemini AI summarization failed: ${err?.message || "Unknown API error"}`,
      "AI_API_ERROR"
    );
  }
}

const QaSchema = z.object({
  answer: z.string().min(1),
  citations: z
    .array(
      z.object({
        meetingTitle: z.string(),
        timestamp: z.string().nullable().optional(),
        quote: z.string(),
      })
    )
    .default([]),
});

const QA_JSON_SCHEMA = {
  type: "object",
  properties: {
    answer: { type: "string" },
    citations: {
      type: "array",
      items: {
        type: "object",
        properties: {
          meetingTitle: { type: "string" },
          timestamp: { type: ["string", "null"] },
          quote: { type: "string" },
        },
        required: ["meetingTitle", "quote"],
      },
    },
  },
  required: ["answer", "citations"],
};

export async function answerQuestionAcrossMeetings(question, meetingsContext) {
  if (!question || !question.trim()) {
    throw new ValidationError("Question cannot be empty.");
  }
  if (!env.geminiApiKey) {
    throw new ServiceUnavailableError(
      "GEMINI_API_KEY is not configured on the server. Add GEMINI_API_KEY to .env to enable Ask Past Meetings.",
      "AI_NOT_CONFIGURED"
    );
  }
  if (!meetingsContext || meetingsContext.length === 0) {
    return {
      answer: "No recorded meetings with transcripts or summaries are available yet to answer this question.",
      citations: [],
    };
  }

  const ai = new GoogleGenAI({ apiKey: env.geminiApiKey });
  const contextText = meetingsContext
    .map((m) => {
      const lines = m.transcripts
        .slice(0, 80)
        .map((t) => `[${formatSeconds(t.startTime)}] ${t.speakerName}: ${t.text}`)
        .join("\n");
      return `=== Meeting: "${m.title}" (${new Date(m.createdAt).toISOString()}) ===
Summary: ${m.summary || "N/A"}
Decisions: ${(m.decisions || []).join("; ") || "None"}
Transcript:
${lines}`;
    })
    .join("\n\n");

  const prompt = `You are Vinxa, an AI meeting memory assistant. Answer the user's question using ONLY the provided meeting records. If the answer is not present in the records, say so clearly without guessing. Include supporting citations with meetingTitle, timestamp, and short quote.

User Question: ${question.trim()}

Meeting Records:
${contextText}`;

  try {
    const out = await runStructuredInteraction(ai, prompt, QA_JSON_SCHEMA, QaSchema);
    return out.data;
  } catch (err) {
    throw new ServiceUnavailableError(
      `Gemini Q&A failed: ${err?.message || "Unknown API error"}`,
      "AI_API_ERROR"
    );
  }
}
