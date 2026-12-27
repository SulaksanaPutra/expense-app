export interface LocalIntentDefinition<TIntent extends string> {
  readonly id: TIntent;
  readonly examples: readonly string[];
  readonly requiredConcepts?: readonly (readonly string[])[];
  readonly antiConcepts?: readonly string[];
  readonly moneyAmountBonus?: number;
  readonly boost?: number;
  readonly chipLabel?: string;
}

export interface LocalIntentScore<TIntent extends string> {
  readonly intent: TIntent;
  readonly confidence: number;
  readonly matchedConcepts: readonly string[];
  readonly chipLabel?: string;
}

export interface LocalIntentClassification<TIntent extends string> {
  readonly topIntent: TIntent | null;
  readonly confidence: number;
  readonly candidates: readonly LocalIntentScore<TIntent>[];
  readonly normalizedTokens: readonly string[];
  readonly hasMoneyAmount: boolean;
}

export interface LocalIntentClassifier<TIntent extends string> {
  classify(text: string): LocalIntentClassification<TIntent>;
}

const STOPWORD_MAP: Readonly<Record<string, true>> = {
  a: true,
  an: true,
  the: true,
  and: true,
  or: true,
  but: true,
  for: true,
  of: true,
  to: true,
  in: true,
  on: true,
  at: true,
  with: true,
  from: true,
  is: true,
  are: true,
  was: true,
  were: true,
  be: true,
  been: true,
  do: true,
  does: true,
  did: true,
  can: true,
  could: true,
  would: true,
  should: true,
  will: true,
  please: true,
  pls: true,
  plz: true,
  just: true,
  really: true,
  very: true,
  some: true,
  any: true,
  that: true,
  this: true,
  these: true,
  those: true,
  there: true,
  here: true,
  it: true,
  its: true,
  i: true,
  we: true,
  you: true,
  me: true,
  us: true,
  about: true,
  into: true,
  as: true,
};

const IRREGULAR_STEMS: Readonly<Record<string, string>> = {
  paid: "pay",
  paying: "pay",
  pays: "pay",
  spent: "spend",
  spending: "spend",
  spends: "spend",
  bought: "buy",
  buying: "buy",
  buys: "buy",
  got: "have",
  has: "have",
  had: "have",
  having: "have",
  owes: "owe",
  owed: "owe",
  owing: "owe",
  logged: "log",
  logging: "log",
  logs: "log",
  added: "add",
  adding: "add",
  adds: "add",
  recorded: "record",
  recording: "record",
  records: "record",
  entered: "enter",
  entering: "enter",
  submitted: "submit",
  submitting: "submit",
  deleted: "delete",
  deleting: "delete",
  deletes: "delete",
  removed: "remove",
  removing: "remove",
  removes: "remove",
  edited: "edit",
  editing: "edit",
  edits: "edit",
  updated: "update",
  updating: "update",
  updates: "update",
  exported: "export",
  exporting: "export",
  exports: "export",
  downloaded: "download",
  downloading: "download",
  downloads: "download",
  emailed: "email",
  emailing: "email",
  emails: "email",
  sent: "send",
  sending: "send",
  sends: "send",
  settled: "settle",
  settling: "settle",
  settlements: "settlement",
  reimbursements: "reimbursement",
  payouts: "payout",
  expenses: "expense",
  categories: "category",
  groceries: "grocery",
  utilities: "utility",
  receipts: "receipt",
  charts: "chart",
  graphs: "graph",
  plots: "plot",
  filters: "filter",
  columns: "column",
  groups: "group",
  members: "member",
  balances: "balance",
  accounts: "account",
  transactions: "transaction",
  payments: "payment",
  purchases: "purchase",
  bills: "bill",
  dinners: "dinner",
  lunches: "lunch",
  meals: "meal",
  drinks: "drink",
  rides: "ride",
  flights: "flight",
  hotels: "hotel",
  cycles: "cycle",
  months: "month",
  metrics: "metric",
  reports: "report",
  greetings: "hello",
  howdy: "hello",
  hey: "hello",
  hi: "hello",
  thx: "thanks",
  ty: "thanks",
};

const MONEY_AMOUNT_RE =
  /(?:[$€£¥]\s*\d+(?:[.,]\d{1,2})?|\b\d+(?:[.,]\d{1,2})?\s*(?:usd|eur|gbp|cad|aud|sgd|idr|jpy|dollars?|bucks?|euros?|pounds?)\b)/i;

export function stemNluToken(rawToken: string): string {
  const token = rawToken.toLowerCase().trim();
  if (!token) return "";
  const irregular = IRREGULAR_STEMS[token];
  if (irregular) return irregular;
  if (token.length > 5 && token.endsWith("ies")) {
    return `${token.slice(0, -3)}y`;
  }
  if (token.length > 5 && token.endsWith("ing")) {
    return token.slice(0, -3);
  }
  if (token.length > 4 && token.endsWith("ed")) {
    return token.slice(0, -2);
  }
  if (token.length > 4 && /(?:ch|sh|x|z|ss)es$/.test(token)) {
    return token.slice(0, -2);
  }
  if (token.length > 3 && token.endsWith("s") && !token.endsWith("ss")) {
    return token.slice(0, -1);
  }
  return token;
}

export function damerauLevenshtein(a: string, b: string): number {
  const lenA = a.length;
  const lenB = b.length;
  if (a === b) return 0;
  if (lenA === 0) return lenB;
  if (lenB === 0) return lenA;

  const prevPrev = new Array<number>(lenB + 1).fill(0);
  const prev = new Array<number>(lenB + 1).fill(0);
  const curr = new Array<number>(lenB + 1).fill(0);

  for (let j = 0; j <= lenB; j += 1) {
    prev[j] = j;
  }

  for (let i = 1; i <= lenA; i += 1) {
    curr[0] = i;
    const chA = a[i - 1];
    for (let j = 1; j <= lenB; j += 1) {
      const chB = b[j - 1];
      const cost = chA === chB ? 0 : 1;
      let best = Math.min(
        (prev[j] ?? lenA) + 1,
        (curr[j - 1] ?? lenB) + 1,
        (prev[j - 1] ?? lenA) + cost,
      );
      if (
        i > 1 &&
        j > 1 &&
        chA === b[j - 2] &&
        a[i - 2] === chB
      ) {
        best = Math.min(best, (prevPrev[j - 2] ?? lenA) + 1);
      }
      curr[j] = best;
    }
    for (let j = 0; j <= lenB; j += 1) {
      prevPrev[j] = prev[j] ?? 0;
      prev[j] = curr[j] ?? 0;
    }
  }

  return prev[lenB] ?? Math.max(lenA, lenB);
}

export function fuzzyMatchVocabularyToken(
  token: string,
  vocabulary: ReadonlySet<string>,
): string {
  if (!token || vocabulary.has(token) || /^\d+$/.test(token)) {
    return token;
  }
  if (token.length < 4) {
    return token;
  }
  const maxDist = token.length >= 7 ? 2 : 1;
  let bestWord = token;
  let bestDist = maxDist + 1;

  for (const candidate of vocabulary) {
    if (token.length === 4 && candidate.length <= 4) continue;
    if (Math.abs(candidate.length - token.length) > maxDist) continue;
    if (candidate[0] !== token[0] && maxDist === 1) continue;
    const dist = damerauLevenshtein(token, candidate);
    if (dist < bestDist) {
      bestDist = dist;
      bestWord = candidate;
      if (dist === 1) break;
    }
  }
  return bestWord;
}

export function normalizeNluTokens(
  text: string,
  vocabulary?: ReadonlySet<string>,
): string[] {
  const cleaned = text
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9$€£¥]+/g, " ")
    .trim();
  if (!cleaned) return [];

  const tokens: string[] = [];
  for (const raw of cleaned.split(/\s+/)) {
    const stripped = raw.replace(/^[$€£¥]+/, "");
    if (!stripped || STOPWORD_MAP[stripped]) continue;
    const stemmed = stemNluToken(stripped);
    if (!stemmed || STOPWORD_MAP[stemmed]) continue;
    const resolved = vocabulary
      ? fuzzyMatchVocabularyToken(stemmed, vocabulary)
      : stemmed;
    tokens.push(resolved);
  }
  return tokens;
}

export function createLocalIntentClassifier<TIntent extends string>(
  definitions: readonly LocalIntentDefinition<TIntent>[],
): LocalIntentClassifier<TIntent> {
  const vocabulary = new Set<string>();
  const compiled = definitions.map((def) => {
    const exampleTokenSets = def.examples.map((ex) => {
      const toks = normalizeNluTokens(ex);
      for (const tok of toks) vocabulary.add(tok);
      return new Set(toks);
    });
    const requiredConcepts = (def.requiredConcepts ?? []).map((group) => {
      const stemmedGroup = group
        .map((w) => stemNluToken(w))
        .filter((w) => w.length > 0);
      for (const tok of stemmedGroup) vocabulary.add(tok);
      return new Set(stemmedGroup);
    });
    const antiConcepts = new Set(
      (def.antiConcepts ?? [])
        .map((w) => stemNluToken(w))
        .filter((w) => w.length > 0),
    );
    for (const tok of antiConcepts) vocabulary.add(tok);

    return {
      def,
      exampleTokenSets,
      requiredConcepts,
      antiConcepts,
    };
  });

  const docFreq = new Map<string, number>();
  let totalDocs = 0;
  for (const entry of compiled) {
    for (const tokenSet of entry.exampleTokenSets) {
      totalDocs += 1;
      for (const tok of tokenSet) {
        docFreq.set(tok, (docFreq.get(tok) ?? 0) + 1);
      }
    }
  }
  const idf = new Map<string, number>();
  for (const [tok, freq] of docFreq.entries()) {
    idf.set(tok, Math.log((totalDocs + 1) / (freq + 1)) + 1);
  }

  return {
    classify(text: string): LocalIntentClassification<TIntent> {
      const hasMoneyAmount = MONEY_AMOUNT_RE.test(text);
      const normalizedTokens = normalizeNluTokens(text, vocabulary);
      const inputSet = new Set(normalizedTokens);

      if (normalizedTokens.length === 0) {
        return {
          topIntent: null,
          confidence: 0,
          candidates: [],
          normalizedTokens,
          hasMoneyAmount,
        };
      }

      const scored: LocalIntentScore<TIntent>[] = [];

      for (const entry of compiled) {
        let suppressed = false;
        for (const anti of entry.antiConcepts) {
          if (inputSet.has(anti)) {
            suppressed = true;
            break;
          }
        }
        if (suppressed) continue;

        let bestProtoScore = 0;
        for (const exSet of entry.exampleTokenSets) {
          if (exSet.size === 0) continue;
          let intersectionWeight = 0;
          let exWeight = 0;
          let inputWeight = 0;
          for (const tok of exSet) {
            const w = idf.get(tok) ?? 1;
            exWeight += w;
            if (inputSet.has(tok)) {
              intersectionWeight += w;
            }
          }
          for (const tok of inputSet) {
            inputWeight += idf.get(tok) ?? 1;
          }
          if (intersectionWeight === 0) continue;
          const recall = exWeight > 0 ? intersectionWeight / exWeight : 0;
          const precision =
            inputWeight > 0 ? intersectionWeight / inputWeight : 0;
          const f1 =
            recall + precision > 0
              ? (2 * recall * precision) / (recall + precision)
              : 0;
          const protoScore = 0.65 * recall + 0.35 * f1;
          if (protoScore > bestProtoScore) {
            bestProtoScore = protoScore;
          }
        }

        const matchedConcepts: string[] = [];
        let conceptScore = 0;
        if (entry.requiredConcepts.length > 0) {
          let groupsHit = 0;
          for (const group of entry.requiredConcepts) {
            let hitToken: string | null = null;
            for (const tok of group) {
              if (inputSet.has(tok)) {
                hitToken = tok;
                break;
              }
            }
            if (hitToken) {
              groupsHit += 1;
              matchedConcepts.push(hitToken);
            }
          }
          conceptScore = groupsHit / entry.requiredConcepts.length;
        }

        const allRequiredHit =
          entry.requiredConcepts.length > 0 &&
          matchedConcepts.length === entry.requiredConcepts.length;

        let confidence = allRequiredHit
          ? Math.max(bestProtoScore, 0.78 + 0.17 * bestProtoScore)
          : entry.requiredConcepts.length > 0
            ? bestProtoScore * (0.45 + 0.55 * conceptScore)
            : bestProtoScore;

        if (hasMoneyAmount && entry.def.moneyAmountBonus) {
          confidence += entry.def.moneyAmountBonus;
        }
        if (entry.def.boost) {
          confidence += entry.def.boost;
        }

        const clamped = Math.min(1, Math.max(0, Number(confidence.toFixed(3))));
        if (clamped >= 0.25) {
          scored[scored.length] = {
            intent: entry.def.id,
            confidence: clamped,
            matchedConcepts,
            ...(entry.def.chipLabel ? { chipLabel: entry.def.chipLabel } : {}),
          };
        }
      }

      scored.sort((a, b) => b.confidence - a.confidence);
      const top = scored[0] ?? null;

      return {
        topIntent: top ? top.intent : null,
        confidence: top ? top.confidence : 0,
        candidates: scored.slice(0, 4),
        normalizedTokens,
        hasMoneyAmount,
      };
    },
  };
}
