/**
 * Parses JSON text from a Gemini Interactions API response, stripping markdown code fences if present.
 */
export function parseModelJson(rawText, label) {
  if (!rawText || typeof rawText !== 'string') {
    const err = new Error(`Model returned an empty ${label} response.`);
    err.statusCode = 502;
    throw err;
  }
  try {
    return JSON.parse(rawText);
  } catch {
    const cleaned = rawText
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();
    return JSON.parse(cleaned);
  }
}

/**
 * Extracts deduplicated Google Search URL citations from an Interactions API response.
 */
export function extractGroundingSources(interaction) {
  const seenUrls = new Set();
  const sources = [];
  const steps = Array.isArray(interaction?.steps) ? interaction.steps : [];

  for (const step of steps) {
    if (step?.type !== 'model_output' || !Array.isArray(step.content)) continue;
    for (const part of step.content) {
      if (part?.type !== 'text' || !Array.isArray(part.annotations)) continue;
      for (const ann of part.annotations) {
        if (ann?.type === 'url_citation' && ann.url && !seenUrls.has(ann.url)) {
          seenUrls.add(ann.url);
          sources.push({
            title: ann.title || ann.url,
            url: ann.url,
          });
        }
      }
    }
  }

  return sources;
}
