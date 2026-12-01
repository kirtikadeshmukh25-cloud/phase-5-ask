// Load environment variables from .env file
require('dotenv').config();

const express = require('express');
const path = require('path');

// Node 18+ has built-in fetch; fallback to node-fetch if running an older Node version
const fetchFn =
  typeof globalThis.fetch === 'function'
    ? globalThis.fetch.bind(globalThis)
    : require('node-fetch');

const app = express();
const PORT = process.env.PORT || 3000;
const MODEL = process.env.GEMINI_MODEL || 'gemini-3.8-flash';
const INTERACTIONS_ENDPOINT =
  'https://generativelanguage.googleapis.com/v1beta/interactions';

// ----- Middleware -----
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// ----- Helper: Fetch with exponential backoff retry -----
async function fetchWithRetry(url, options, maxRetries = 3) {
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      const response = await fetchFn(url, options);

      // Success or 4xx client error -> return immediately
      if (response.ok || (response.status >= 400 && response.status < 500)) {
        return response;
      }

      // 5xx server error -> retry with exponential backoff
      if (attempt < maxRetries) {
        const delay = Math.pow(2, attempt) * 1000; // 2s, 4s, 8s
        console.warn(
          `Gemini API returned ${response.status}. Retrying in ${delay / 1000}s (attempt ${attempt}/${maxRetries})...`
        );
        await new Promise((resolve) => setTimeout(resolve, delay));
      } else {
        return response;
      }
    } catch (err) {
      // Network error -> retry with exponential backoff
      if (attempt < maxRetries) {
        const delay = Math.pow(2, attempt) * 1000;
        console.warn(
          `Network error: ${err.message}. Retrying in ${delay / 1000}s (attempt ${attempt}/${maxRetries})...`
        );
        await new Promise((resolve) => setTimeout(resolve, delay));
      } else {
        throw err;
      }
    }
  }
}

// ----- Helper: Extract text from Interactions API response -----
function extractFromInteractions(data) {
  const parts = [];

  if (Array.isArray(data?.steps)) {
    for (const step of data.steps) {
      if (step && step.type === 'model_output') {
        const items = Array.isArray(step.content)
          ? step.content
          : Array.isArray(step.parts)
            ? step.parts
            : [];
        for (const item of items) {
          if (item && item.type === 'text' && typeof item.text === 'string') {
            parts.push(item.text);
          }
        }
      }
    }
  }

  if (parts.length === 0 && Array.isArray(data?.outputs)) {
    for (const out of data.outputs) {
      if (typeof out?.text === 'string') {
        parts.push(out.text);
      } else if (Array.isArray(out?.content)) {
        for (const c of out.content) {
          if (c && c.type === 'text' && typeof c.text === 'string') {
            parts.push(c.text);
          }
        }
      }
    }
  }

  if (parts.length === 0 && typeof data?.output_text === 'string') {
    parts.push(data.output_text);
  }

  return parts.join('\n').trim();
}

// ----- Helper: Call Gemini Interactions API -----
async function askGemini(question, apiKey) {
  const response = await fetchWithRetry(INTERACTIONS_ENDPOINT, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': apiKey
    },
    body: JSON.stringify({
      model: MODEL,
      input: question
    })
  });

  if (!response.ok) {
    const errData = await response.json().catch(() => ({}));
    return {
      ok: false,
      status: response.status,
      error: errData?.error?.message || `Gemini API error (${response.status})`
    };
  }

  const data = await response.json();
  const answer = extractFromInteractions(data);

  if (!answer) {
    return {
      ok: false,
      status: 502,
      error: 'Gemini returned an empty response.'
    };
  }

  return { ok: true, answer };
}

// ----- Routes -----

// Serve frontend
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'), (err) => {
    if (err && !res.headersSent) {
      res.status(err.statusCode || 404).json({
        success: false,
        error: 'Frontend file (public/index.html) was not found.'
      });
    }
  });
});

// POST /api/ask
app.post('/api/ask', async (req, res) => {
  const { question } = req.body || {};

  if (!question || typeof question !== 'string' || question.trim().length === 0) {
    return res.status(400).json({
      success: false,
      error: 'Please provide a valid question.'
    });
  }

  const trimmedQuestion = question.trim();
  if (trimmedQuestion.length > 2000) {
    return res.status(400).json({
      success: false,
      error: 'Question is too long (max 2000 characters).'
    });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'your_gemini_api_key_here') {
    return res.status(500).json({
      success: false,
      error: 'Server is missing a valid GEMINI_API_KEY in .env.'
    });
  }

  try {
    const result = await askGemini(trimmedQuestion, apiKey);

    if (!result.ok) {
      if (result.status === 429) {
        return res.status(429).json({
          success: false,
          error: 'Rate limit or quota reached for this model. Please wait a moment and try again.'
        });
      }

      if (result.status === 503 || String(result.error).toLowerCase().includes('high demand')) {
        return res.status(503).json({
          success: false,
          error: 'Gemini is currently experiencing high demand. Please wait a moment and try again.'
        });
      }

      return res.status(502).json({
        success: false,
        error: result.error
      });
    }

    return res.json({
      success: true,
      answer: result.answer
    });
  } catch (err) {
    console.error('Gemini request failed:', err);
    return res.status(500).json({
      success: false,
      error: 'Something went wrong while contacting Gemini. Please try again.'
    });
  }
});


app.listen(PORT, () => {
  console.log(`Server running at http://localhost:${PORT} (Model: ${MODEL})`);
});