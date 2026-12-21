const roundMinor = (value) => Math.max(0, Math.round(value));

export function applyRule(rule, costMinor) {
  switch (rule?.type) {
    case 'percent':
      if (!Number.isFinite(rule.value) || rule.value < 0 || rule.value > 500) throw new Error('invalid percent markup');
      return roundMinor(costMinor * (1 + rule.value / 100));
    case 'fixed':
      if (!Number.isInteger(rule.value) || rule.value < 0) throw new Error('invalid fixed markup');
      return roundMinor(costMinor + rule.value);
    default:
      throw new Error(`unsupported pricing rule: ${rule?.type}`);
  }
}

export function applyFormula(formula, costMinor, item) {
  const cost = costMinor;
  const category = item.category;
  const weight = item.weight_grams ?? 0;
  return roundMinor(Number(eval(formula)) || cost);
}

export function retailPrice(supplier, manifest, item) {
  if (supplier.pricing?.type === 'formula') {
    return applyFormula(manifest.pricing?.formula ?? 'cost', item.cost_minor, item);
  }
  return applyRule(supplier.pricing, item.cost_minor);
}
