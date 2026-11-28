import DOMPurify from 'dompurify';

/**
 * Sanitizes any AI-generated or external text into clean plain text before rendering.
 */
export function sanitizeAiText(value) {
  if (value === null || value === undefined) return '';
  const str = String(value);
  return DOMPurify.sanitize(str, { ALLOWED_TAGS: [], ALLOWED_ATTR: [] }).trim();
}
