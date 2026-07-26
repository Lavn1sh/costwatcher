import { PricingRule } from '../shared/types';

export interface CostResult {
  inputCost: number;
  outputCost: number;
  totalCost: number;
}

export class CostCalculator {
  /**
   * Compute cost given token counts and a pricing rule.
   */
  calculate(inputUnits: number, outputUnits: number, rule: PricingRule): CostResult {
    const inputPrice = Number(rule.input_price_per_unit);
    const outputPrice = Number(rule.output_price_per_unit);

    const inputCost = inputUnits * inputPrice;
    const outputCost = outputUnits * outputPrice;
    
    return {
      inputCost: Number(inputCost.toFixed(6)),
      outputCost: Number(outputCost.toFixed(6)),
      totalCost: Number((inputCost + outputCost).toFixed(6)),
    };
  }
}
