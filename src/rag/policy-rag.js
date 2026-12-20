const fs = require("fs");
const path = require("path");

const DEFAULT_POLICY_PATH = path.join(__dirname, "policies", "return-refund-policy.md");

const STOP_WORDS = new Set([
  "the", "and", "for", "that", "this", "with", "from", "your", "are", "was",
  "were", "will", "have", "has", "had", "not", "but", "can", "all", "any",
  "when", "what", "how", "who", "why", "where", "which", "order", "item",
  "into", "than", "then", "also", "only", "more", "less", "must", "may",
]);

const tokenize = (text) => {
  return String(text || "")
    .toLowerCase()
    .replace(/[^a-z0-9₹_-]+/g, " ")
    .split(/\s+/)
    .filter((tok) => tok.length >= 2 && !STOP_WORDS.has(tok));
};

const charNgrams = (text, n = 3) => {
  const clean = String(text || "").toLowerCase().replace(/\s+/g, " ").trim();
  const grams = new Map();
  if (clean.length < n) {
    if (clean) grams.set(clean, 1);
    return grams;
  }
  for (let i = 0; i <= clean.length - n; i++) {
    const g = clean.slice(i, i + n);
    grams.set(g, (grams.get(g) || 0) + 1);
  }
  return grams;
};

const cosineSimilarity = (vecA, vecB) => {
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (const [k, v] of vecA.entries()) {
    normA += v * v;
    if (vecB.has(k)) {
      dot += v * vecB.get(k);
    }
  }
  for (const v of vecB.values()) {
    normB += v * v;
  }
  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
};

const dotProductArray = (a, b) => {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return 0;
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  if (na === 0 || nb === 0) return 0;
  return dot / (Math.sqrt(na) * Math.sqrt(nb));
};

/**
 * Policy RAG retriever using hybrid lexical (BM25) + vector similarity + Reciprocal Rank Fusion (RRF).
 * Works 100% locally with zero external API requirement, and supports an optional async `embedFn`
 * (e.g. OpenAI / Gemini / pgvector) for dense semantic embeddings in production.
 */
class PolicyRAG {
  constructor({ policyPath = DEFAULT_POLICY_PATH, embedFn = null } = {}) {
    this.policyPath = policyPath;
    this.embedFn = embedFn;
    this.version = "2026.1";
    this.effectiveDate = "2026-01-01";
    this.chunks = [];
    this.idf = new Map();
    this.avgDocLen = 1;
    this._denseEmbeddings = null;
    this._loadAndIndex();
  }

  _loadAndIndex() {
    const raw = fs.readFileSync(this.policyPath, "utf8");
    const versionMatch = raw.match(/^Version:\s*(.+)$/m);
    const dateMatch = raw.match(/^Effective Date:\s*(.+)$/m);
    if (versionMatch) this.version = versionMatch[1].trim();
    if (dateMatch) this.effectiveDate = dateMatch[1].trim();

    const sections = raw.split(/^##\s+/m).slice(1);
    this.chunks = sections.map((block) => {
      const lines = block.trim().split("\n");
      const header = lines[0] || "";
      const idMatch = header.match(/\[(POL-[A-Z0-9-]+)\]\s*(.+)/);
      const policyId = idMatch ? idMatch[1].trim() : "POL-UNKNOWN";
      const title = idMatch ? idMatch[2].trim() : header.trim();

      let section = "";
      let keywords = "";
      const bodyLines = [];
      for (const line of lines.slice(1)) {
        if (line.startsWith("Section:")) {
          section = line.replace("Section:", "").trim();
        } else if (line.startsWith("Keywords:")) {
          keywords = line.replace("Keywords:", "").trim();
        } else {
          bodyLines.push(line);
        }
      }

      const content = bodyLines.join("\n").trim();
      const indexText = `${policyId} ${title} ${keywords} ${keywords} ${content}`;
      const tokens = tokenize(indexText);
      const tf = new Map();
      for (const t of tokens) {
        tf.set(t, (tf.get(t) || 0) + 1);
      }

      return {
        policyId,
        section: section || policyId,
        title,
        version: this.version,
        effectiveDate: this.effectiveDate,
        keywords,
        content,
        tokens,
        tf,
        ngramVec: charNgrams(indexText, 3),
      };
    });

    // Compute BM25 IDF and avg document length
    const N = this.chunks.length || 1;
    const df = new Map();
    let totalLen = 0;
    for (const chunk of this.chunks) {
      totalLen += chunk.tokens.length;
      const seen = new Set(chunk.tokens);
      for (const t of seen) {
        df.set(t, (df.get(t) || 0) + 1);
      }
    }
    this.avgDocLen = totalLen / N || 1;
    this.idf = new Map();
    for (const [term, count] of df.entries()) {
      this.idf.set(term, Math.log(1 + (N - count + 0.5) / (count + 0.5)));
    }
  }

  _bm25Score(queryTokens, chunk, k1 = 1.5, b = 0.75) {
    let score = 0;
    const docLen = chunk.tokens.length || 1;
    for (const term of queryTokens) {
      const freq = chunk.tf.get(term) || 0;
      if (freq === 0) continue;
      const idf = this.idf.get(term) || 0;
      const denom = freq + k1 * (1 - b + b * (docLen / this.avgDocLen));
      score += idf * ((freq * (k1 + 1)) / denom);
    }
    return score;
  }

  getAllPolicies() {
    return this.chunks.map(({ policyId, section, title, version, effectiveDate, content }) => ({
      policyId,
      section,
      title,
      version,
      effectiveDate,
      content,
    }));
  }

  async searchAsync(query, { topK = 3 } = {}) {
    const baseResults = this.search(query, { topK: this.chunks.length });
    if (!this.embedFn) {
      return baseResults.slice(0, topK);
    }

    if (!this._denseEmbeddings) {
      this._denseEmbeddings = await Promise.all(
        this.chunks.map((c) => this.embedFn(`${c.title}\n${c.keywords}\n${c.content}`))
      );
    }
    const queryEmb = await this.embedFn(query);

    const scored = baseResults.map((res) => {
      const idx = this.chunks.findIndex((c) => c.policyId === res.policyId);
      const denseScore = idx >= 0 ? dotProductArray(queryEmb, this._denseEmbeddings[idx]) : 0;
      return { ...res, score: Math.round((res.score * 0.5 + denseScore * 0.5) * 10000) / 10000 };
    });

    return scored.sort((a, b) => b.score - a.score).slice(0, topK);
  }

  search(query, { topK = 3 } = {}) {
    const q = String(query || "").trim();
    if (!q) return [];

    const queryTokens = tokenize(q);
    const queryVec = charNgrams(q, 3);
    const qLower = q.toLowerCase();

    const bm25Ranked = this.chunks
      .map((chunk) => ({
        chunk,
        bm25: this._bm25Score(queryTokens, chunk),
        // Direct policy ID boost if caller explicitly queries POL-RET-XXX
        exactIdBoost: qLower.includes(chunk.policyId.toLowerCase()) ? 10 : 0,
      }))
      .map((item) => ({ ...item, combinedLexical: item.bm25 + item.exactIdBoost }))
      .sort((a, b) => b.combinedLexical - a.combinedLexical);

    const vecRanked = this.chunks
      .map((chunk) => ({
        chunk,
        vec: cosineSimilarity(queryVec, chunk.ngramVec),
      }))
      .sort((a, b) => b.vec - a.vec);

    // Reciprocal Rank Fusion (RRF, k = 60)
    const rrfScores = new Map();
    const bm25Map = new Map();
    const vecMap = new Map();
    const K = 60;

    bm25Ranked.forEach((item, rank) => {
      bm25Map.set(item.chunk.policyId, item.combinedLexical);
      if (item.combinedLexical > 0) {
        rrfScores.set(item.chunk.policyId, (rrfScores.get(item.chunk.policyId) || 0) + 1 / (K + rank + 1));
      }
    });

    vecRanked.forEach((item, rank) => {
      vecMap.set(item.chunk.policyId, item.vec);
      if (item.vec > 0) {
        rrfScores.set(item.chunk.policyId, (rrfScores.get(item.chunk.policyId) || 0) + 1 / (K + rank + 1));
      }
    });

    const ranked = this.chunks
      .map((chunk) => ({
        policyId: chunk.policyId,
        section: chunk.section,
        title: chunk.title,
        version: chunk.version,
        effectiveDate: chunk.effectiveDate,
        score: Math.round((rrfScores.get(chunk.policyId) || 0) * 10000) / 10000,
        lexicalScore: Math.round((bm25Map.get(chunk.policyId) || 0) * 1000) / 1000,
        vectorScore: Math.round((vecMap.get(chunk.policyId) || 0) * 1000) / 1000,
        excerpt: chunk.content.slice(0, 320).trim() + (chunk.content.length > 320 ? "..." : ""),
        content: chunk.content,
      }))
      .sort((a, b) => b.score - a.score);

    return ranked.slice(0, Math.max(1, Math.min(topK, ranked.length)));
  }

  /**
   * Verifies that every cited policy ID was actually retrieved during this turn.
   * Any hallucinated or unretrieved policy IDs are stripped deterministically.
   */
  verifyCitations(citedIds = [], retrievedChunks = []) {
    const retrievedMap = new Map();
    for (const chunk of retrievedChunks || []) {
      if (chunk?.policyId) {
        retrievedMap.set(String(chunk.policyId).toUpperCase(), chunk);
      }
    }

    const validCitations = [];
    const strippedInvalidIds = [];
    const seen = new Set();

    for (const rawId of citedIds || []) {
      const id = String(rawId || "").toUpperCase().trim();
      if (!id || seen.has(id)) continue;
      seen.add(id);

      const match = retrievedMap.get(id);
      if (match) {
        validCitations.push({
          policyId: match.policyId,
          section: match.section,
          title: match.title,
          version: match.version,
          excerpt: match.excerpt,
        });
      } else {
        strippedInvalidIds.push(id);
      }
    }

    return {
      validCitations,
      strippedInvalidIds,
      allValid: strippedInvalidIds.length === 0,
    };
  }
}

module.exports = PolicyRAG;
