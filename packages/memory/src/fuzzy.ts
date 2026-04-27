// Vietnamese-friendly fuzzy matching for character resolution.
// Used to map LLM mentions like "Lạc Nam" / "Nam" / "Lạc thiếu gia" to the same entity.

/**
 * Normalize a Vietnamese name for fuzzy comparison:
 *  - lowercase
 *  - strip diacritics
 *  - collapse whitespace
 */
export function normalizeName(name: string): string {
  return name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'd')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Tokenize a normalized name into words.
 */
export function tokenize(normalized: string): string[] {
  return normalized.split(' ').filter((w) => w.length > 0);
}

/**
 * Levenshtein distance between two strings.
 */
export function levenshtein(a: string, b: string): number {
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;

  const rows = b.length + 1;
  const cols = a.length + 1;
  const matrix: number[] = new Array(rows * cols);
  for (let i = 0; i < rows; i++) matrix[i * cols] = i;
  for (let j = 0; j < cols; j++) matrix[j] = j;

  for (let i = 1; i < rows; i++) {
    for (let j = 1; j < cols; j++) {
      if (b.charAt(i - 1) === a.charAt(j - 1)) {
        matrix[i * cols + j] = matrix[(i - 1) * cols + (j - 1)]!;
      } else {
        matrix[i * cols + j] = Math.min(
          matrix[(i - 1) * cols + (j - 1)]! + 1,
          matrix[i * cols + (j - 1)]! + 1,
          matrix[(i - 1) * cols + j]! + 1
        );
      }
    }
  }
  return matrix[(rows - 1) * cols + (cols - 1)]!;
}

/**
 * Compute a similarity score between two names (0-1).
 * - Exact normalized match → 1.0
 * - One contains the other (substring) → 0.85
 * - Token-set overlap (Vietnamese names: family + given) → up to 0.8
 * - Levenshtein-based fallback → up to 0.6
 */
export function nameSimilarity(query: string, candidate: string): number {
  const a = normalizeName(query);
  const b = normalizeName(candidate);
  if (a === b) return 1.0;
  if (a.length === 0 || b.length === 0) return 0;

  // Substring match
  if (a.includes(b) || b.includes(a)) {
    const shorter = Math.min(a.length, b.length);
    const longer = Math.max(a.length, b.length);
    return 0.7 + (0.15 * shorter) / longer;
  }

  // Token overlap (Vietnamese names: "Lạc Nam" vs "Nam" share token)
  const tokensA = tokenize(a);
  const tokensB = tokenize(b);
  const setA = new Set(tokensA);
  const setB = new Set(tokensB);
  let overlap = 0;
  for (const t of setA) if (setB.has(t)) overlap++;
  if (overlap > 0) {
    const union = new Set([...setA, ...setB]).size;
    const jaccard = overlap / union;
    return 0.5 + 0.3 * jaccard; // boost: token overlap is strong signal
  }

  // Fallback: Levenshtein
  const dist = levenshtein(a, b);
  const maxLen = Math.max(a.length, b.length);
  const lev = 1 - dist / maxLen;
  return Math.max(0, lev * 0.6); // cap at 0.6
}

/**
 * Among many candidates (with name + aliases), find the best match.
 * Returns null if best score is below threshold.
 */
export interface FuzzyCandidate {
  id: string;
  name: string;
  aliases: string[];
}

export interface FuzzyMatchResult {
  candidateId: string;
  score: number;
  matchedOn: 'name' | 'alias';
  matchedValue: string;
}

export function findBestMatch(
  query: string,
  candidates: FuzzyCandidate[],
  threshold = 0.7
): FuzzyMatchResult | null {
  let best: FuzzyMatchResult | null = null;

  for (const cand of candidates) {
    // try main name
    const nameScore = nameSimilarity(query, cand.name);
    if (nameScore >= threshold && (!best || nameScore > best.score)) {
      best = {
        candidateId: cand.id,
        score: nameScore,
        matchedOn: 'name',
        matchedValue: cand.name,
      };
    }
    // try each alias
    for (const alias of cand.aliases) {
      const aliasScore = nameSimilarity(query, alias);
      if (aliasScore >= threshold && (!best || aliasScore > best.score)) {
        best = {
          candidateId: cand.id,
          score: aliasScore,
          matchedOn: 'alias',
          matchedValue: alias,
        };
      }
    }
  }

  return best;
}
