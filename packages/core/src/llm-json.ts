import { jsonrepair } from 'jsonrepair';
import { z } from 'zod';

export class JsonParseError extends Error {
  constructor(
    public raw: string,
    public attemptErrors: string[],
  ) {
    super(`Failed to parse LLM JSON after ${attemptErrors.length} attempts`);
    this.name = 'JsonParseError';
  }
}

/**
 * Parse JSON trả về từ LLM theo 5 bước fallback:
 * 1. Trần
 * 2. Trong ```json ... ``` fence
 * 3. Object từ `{...}`
 * 4. Array từ `[...]`
 * 5. Với mỗi candidate: parse trực tiếp → jsonrepair
 */
export function parseLlmJson<S extends z.ZodTypeAny>(raw: string, schema: S): z.infer<S> {
  const errors: string[] = [];
  const candidates: string[] = [];

  candidates.push(raw.trim());

  const fenceMatch = raw.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fenceMatch) candidates.push(fenceMatch[1]!.trim());

  const objMatch = raw.match(/\{[\s\S]*\}/);
  if (objMatch) candidates.push(objMatch[0]);

  const arrMatch = raw.match(/\[[\s\S]*\]/);
  if (arrMatch) candidates.push(arrMatch[0]);

  for (const c of candidates) {
    try {
      const parsed = JSON.parse(c);
      return schema.parse(parsed);
    } catch (e) {
      errors.push(`direct: ${(e as Error).message.slice(0, 200)}`);
    }
    try {
      const repaired = jsonrepair(c);
      const parsed = JSON.parse(repaired);
      return schema.parse(parsed);
    } catch (e) {
      errors.push(`repair: ${(e as Error).message.slice(0, 200)}`);
    }
  }

  throw new JsonParseError(raw, errors);
}
