import { describe, it, expect } from 'vitest';
import { CostCalculator } from '../../src/pricing/costCalculator';
import { PricingRule } from '../../src/shared/types';

describe('CostCalculator', () => {
  const calculator = new CostCalculator();

  const gpt4Rule: PricingRule = {
    id: '123',
    provider_id: 'abc',
    model: 'gpt-4',
    unit_type: 'token',
    input_price_per_unit: '0.00003',
    output_price_per_unit: '0.00006',
    effective_from: new Date('2024-01-01'),
    effective_to: null,
  };

  it('computes correct cost for token inputs', () => {
    const result = calculator.calculate(1000, 500, gpt4Rule);
    expect(result.inputCost).toBe(0.03);
    expect(result.outputCost).toBe(0.03);
    expect(result.totalCost).toBe(0.06);
  });

  it('returns zero cost when token counts are zero', () => {
    const result = calculator.calculate(0, 0, gpt4Rule);
    expect(result.inputCost).toBe(0);
    expect(result.outputCost).toBe(0);
    expect(result.totalCost).toBe(0);
  });

  it('preserves 6-decimal precision for inexpensive mini/flash models', () => {
    const miniRule: PricingRule = {
      ...gpt4Rule,
      model: 'gpt-4o-mini',
      input_price_per_unit: '0.00000015',
      output_price_per_unit: '0.0000006',
    };

    const result = calculator.calculate(1000, 500, miniRule);
    expect(result.inputCost).toBe(0.00015);
    expect(result.outputCost).toBe(0.0003);
    expect(result.totalCost).toBe(0.00045);
  });
});
