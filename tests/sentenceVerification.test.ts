import { describe, expect, it } from 'vitest';
import { AI_CLICHE_PATTERNS, analyzeTextSignals, computeMattr } from '../server/analyzer.ts';
import { chunkTextForSearch, verifySentencesAgainstSource } from '../server/originality.ts';
import type { SentenceAnalysis } from '../src/types/audit.ts';

describe('sentence verification & originality text signals', () => {
  it('keeps verbatim and punctuation-normalized sentences while dropping hallucinated quotes', () => {
    const sourceText =
      'Our bakery opens at 5:30 AM every Thursday in Lisbon. We mill heritage rye flour on granite stones each afternoon. Regulars line up before dawn for warm cardamom buns.';

    const candidates: SentenceAnalysis[] = [
      {
        id: 's1',
        text: 'Our bakery opens at 5:30 AM every Thursday in Lisbon.',
        flag: 'original',
        confidence: 90,
        reason: 'Concrete schedule and city.',
        rewrite: 'Our bakery opens at 5:30 AM every Thursday in Lisbon.',
      },
      {
        id: 's2',
        text: '“We mill heritage rye flour on granite stones each afternoon”',
        flag: 'original',
        confidence: 88,
        reason: 'Specific craft detail.',
        rewrite: 'We mill heritage rye flour on granite stones each afternoon.',
      },
      {
        id: 's3',
        text: 'In conclusion, this revolutionary platform transforms the entire culinary industry.',
        flag: 'ai-pattern',
        confidence: 95,
        reason: 'Fabricated quote not in source.',
        rewrite: 'We bake bread fresh daily.',
      },
    ];

    const result = verifySentencesAgainstSource(candidates, sourceText);
    expect(result.verified).toHaveLength(2);
    expect(result.droppedCount).toBe(1);
    expect(result.verified.map((s) => s.id)).toEqual(['s1', 's2']);
  });

  it('excludes common false-positive words from AI_CLICHE_PATTERNS', () => {
    const removed = [
      'vibrant',
      'leverage',
      'holistic',
      'beacon',
      'robust solution',
      'comprehensive suite',
    ];
    for (const term of removed) {
      expect(AI_CLICHE_PATTERNS).not.toContain(term);
    }

    const analysis = analyzeTextSignals(
      'Our vibrant community team can leverage a holistic approach as a beacon of clarity with a robust solution and comprehensive suite of tools.',
    );
    expect(analysis.clicheHits).toHaveLength(0);
    expect(analysis.lexicalDiversityMethod).toBe('MATTR-100');
  });

  it('computes length-normalised MATTR-100 stably across repeated text lengths', () => {
    const baseSentence = Array.from({ length: 100 }, (_, i) => `term${i}`).join(' ');
    const shortWords = baseSentence.split(' ');
    const longWords = `${baseSentence} ${baseSentence} ${baseSentence}`.split(' ');

    const shortMattr = computeMattr(shortWords, 100);
    const longMattr = computeMattr(longWords, 100);

    expect(shortMattr).toBe(100);
    expect(longMattr).toBe(100);
  });

  it('chunks distinctive multi-word passages for web similarity lookup', () => {
    const sample =
      'Granite millstones keep our sourdough flour cool during long winter runs in northern Vermont. Every loaf ferments thirty hours before hitting the hearth at dawn for neighborhood pickups. Customers bring linen bags back every Saturday morning to refill their weekly pantry staples. We publish exact wheat harvest moisture numbers right on our chalkboard inside the doorway.';

    const chunks = chunkTextForSearch(sample, 3);
    expect(chunks.length).toBeGreaterThanOrEqual(2);
    expect(chunks.length).toBeLessThanOrEqual(3);
    for (const chunk of chunks) {
      expect(chunk.split(/\s+/).length).toBeGreaterThanOrEqual(8);
    }
  });
});
