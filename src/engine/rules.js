export const CONF_RANK = { low: 1, medium: 2, high: 3, manual: 4 };

export function compileRules(rulesJson, lexiconJson) {
  if (!rulesJson || rulesJson.format !== 'simple-pii-rules') {
    throw new Error('Not a Simple PII rules file');
  }
  const catalog = (rulesJson.catalog || []).map((c, i) => ({ ...c, priority: i }));
  const byType = new Map(catalog.map((c) => [c.type, c]));
  const patterns = (rulesJson.patterns || []).map((p) => ({
    ...p,
    re: new RegExp(p.regex.source, p.regex.flags),
  }));
  const lex = {
    first: new Set(lexiconJson.first),
    last: new Set(lexiconJson.last),
    ambiguous: new Set(lexiconJson.ambiguous),
    common: new Set(lexiconJson.common),
  };
  const names = {
    ...rulesJson.names,
    stop: new Set(rulesJson.names.stopTokens),
    notFirst: new Set(rulesJson.names.notFirstTokens),
    weakIntro: new Set(rulesJson.names.weakIntroCues),
  };
  return {
    version: rulesJson.version,
    catalog,
    byType,
    patterns,
    lex,
    names,
    columns: rulesJson.columns,
    language: rulesJson.language,
    ibanLengths: rulesJson.ibanLengths,
    cardBrands: rulesJson.cardBrands,
    placeholderRe: new RegExp(
      rulesJson.placeholderPattern.source,
      rulesJson.placeholderPattern.flags
    ),
    notices: rulesJson.notices,
  };
}
