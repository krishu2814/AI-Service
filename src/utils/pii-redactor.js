/**
 * Redacts common PII patterns before storing user messages in audit logs
 * or forwarding summaries to external LLM providers.
 */
const redactPII = (text) => {
  if (!text || typeof text !== "string") return "";
  return text
    // Bearer tokens / JWT-like strings
    .replace(/Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, "Bearer [REDACTED_TOKEN]")
    .replace(/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g, "[REDACTED_JWT]")
    // Emails
    .replace(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, "[REDACTED_EMAIL]")
    // Card-like sequences (13-19 digits with optional spaces/dashes)
    .replace(/\b(?:\d[ -]*?){13,19}\b/g, "[REDACTED_CARD]")
    // Phone numbers (10-12 digits, optional country code)
    .replace(/(?:\+?\d{1,3}[-.\s]?)?(?:\(?\d{3,5}\)?[-.\s]?)?\d{3,4}[-.\s]?\d{4}\b/g, (m) => {
      const digits = m.replace(/\D/g, "");
      return digits.length >= 10 && digits.length <= 13 ? "[REDACTED_PHONE]" : m;
    });
};

const sanitizeTextField = (value, maxLength = 1000) => {
  if (!value) return "";
  return String(value)
    .replace(/<[^>]*>/g, "")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .trim()
    .slice(0, maxLength);
};

module.exports = {
  redactPII,
  sanitizeTextField,
};
