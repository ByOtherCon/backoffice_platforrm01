// What each AI call costs, worked out the moment it is made, from Anthropic's list prices (US dollars per million tokens).
// Saving to memory (a cache write) costs 1.25 times the input price when it is kept 5 minutes and 2 times when it is kept one hour (what
// Estimate With AI asks for, so the plans are not read again after a short break); reading from memory (a cache read) has its own price.
// Anthropic's bill can differ a little (discounts, credits); the AI Usage page shows the billed amount next to this when connected.
export const PRICES = [   // longest id first, so 'claude-opus-5-6' is not taken for 'claude-opus-5'
  ['claude-fable-5-2', 8, 40, 0.20], ['claude-fable-5-1', 10, 50, 0.25], ['claude-fable-5', 10, 50, 1],
  ['claude-opus-5-6', 4, 20, 0.20], ['claude-opus-5-5', 4, 20, 0.20], ['claude-opus-4-8', 5, 25, 0.50], ['claude-opus-4-7', 5, 25, 0.50], ['claude-opus-4-6', 5, 25, 0.50], ['claude-opus-5', 5, 25, 0.50],
  ['claude-sonnet-5-6', 2, 10, 0.10], ['claude-sonnet-5-5', 2, 10, 0.10], ['claude-sonnet-4-6', 3, 15, 0.30], ['claude-sonnet-5', 2, 10, 0.20],
  ['claude-haiku-5-5', 0.10, 0.50, 0.01], ['claude-haiku-4-5', 1, 5, 0.10],
].map(([id, input, output, cacheRead]) => ({ id, input, output, cacheRead, cacheWrite: input * 1.25, cacheWrite1h: input * 2 }));
// A model id may carry a date or a cloud suffix after a price id ('-20260901', '@20260901', '-20260901-v1:0') and is still that model. A
// further version number after it ('-3' after a family name) is a different model: it has no price on file until its own row is added,
// so it shows as No Price On File instead of being priced quietly at an older model's price.
export const priceFor = (model) => { const m = String(model || '').replace(/^(global|us|eu)\.anthropic\./, '').replace(/^anthropic\./, ''); return PRICES.find((p) => m === p.id || ((m.startsWith(p.id + '-') || m.startsWith(p.id + '@')) && !/^-\d{1,2}(-|@|$)/.test(m.slice(p.id.length)))) ?? null; };
// `input` counts every input token the call was charged for, cache writes included (as stored in ai_usage); cache reads are separate.
// `cacheWrite` is every token saved to memory; `cacheWrite1h` is the part of it kept one hour (the rest is kept 5 minutes).
export function costUsd({ model, input = 0, output = 0, cacheRead = 0, cacheWrite = 0, cacheWrite1h = 0 }) {
  const p = priceFor(model); if (!p) return null;
  let inP = p.input, outP = p.output, readP = p.cacheRead, writeP = p.cacheWrite, write1hP = p.cacheWrite1h;
  if (p.id === 'claude-haiku-5-5' && input + cacheRead > 100000) { inP = 0.5; outP = 2.5; readP = 0.05; writeP = 0.625; write1hP = 1; }   // Haiku 5.5 costs more above a 100K-token prompt
  const plain = Math.max(0, (input || 0) - (cacheWrite || 0)), hour = Math.min(cacheWrite || 0, Math.max(0, cacheWrite1h || 0));
  return Math.round(((plain * inP) + ((cacheWrite || 0) - hour) * writeP + hour * write1hP + (cacheRead || 0) * readP + (output || 0) * outP)) / 1e6;
}
