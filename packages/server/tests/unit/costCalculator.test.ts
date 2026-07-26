import { describe, it, expect } from 'vitest';
import { CostCalculator } from '../../src/pricing/costCalculator';
import { PricingRule } from '../../src/shared/types';

describe('CostCalculator', () => {
  const calculator = new CostCalculator();

  it('computes correct cost for token inputs', () => {
    const rule: PricingRule = {
      id: '123',
      provider_id: 'abc',
      model: 'gpt-4',
      unit_type: 'token',
      input_price_per_unit: '0.00003',
      output_price_per_unit: '0.00006',
      effective_from: new Date(),
      effective_to: null,
    };

    // 1000 input tokens, 500 output tokens
    const result = calculator.calculate(1000, 500, rule);

    expect(result.inputCost).toBe(0.03); // 1000 * 0.00003
    expect(result.outputCost).toBe(0.03); // 500 * 0.00006
    expect(result.totalCost).toBe(0.06);
  });
});
