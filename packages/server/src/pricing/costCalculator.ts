import { PricingRule } from '../shared/types';

export interface CostResult {
  inputCost: number;
  cachedInputCost: number;
  outputCost: number;
  totalCost: number;
}

export class CostCalculator {
  /**
   * Compute cost given total input units, output units, optional cached input units
   * (subset of inputUnits), and a pricing rule.
   */
  calculate(
    inputUnits: number,
    outputUnits: number,
    rule: PricingRule,
    cachedInputUnits: number = 0
  ): CostResult {
    const inputPrice = Number(rule.input_price_per_unit);
    const outputPrice = Number(rule.output_price_per_unit);
    const rawCachedPrice = Number(rule.cached_input_price_per_unit || 0);
    const cachedPrice = rawCachedPrice > 0 ? rawCachedPrice : inputPrice;

    const clampedCached = Math.max(0, Math.min(cachedInputUnits, inputUnits));
    const nonCachedInput = Math.max(0, inputUnits - clampedCached);

    const inputCost = nonCachedInput * inputPrice;
    const cachedInputCost = clampedCached * cachedPrice;
    const outputCost = outputUnits * outputPrice;

    return {
      inputCost: Number(inputCost.toFixed(6)),
      cachedInputCost: Number(cachedInputCost.toFixed(6)),
      outputCost: Number(outputCost.toFixed(6)),
      totalCost: Number((inputCost + cachedInputCost + outputCost).toFixed(6)),
    };
  }
}
