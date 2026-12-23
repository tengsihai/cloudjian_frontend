import { describe, expect, it } from 'vitest';
import { evaluatePasswordRules, passwordPolicyOk } from '../passwordRules';

describe('passwordRules', () => {
  it('accepts passwords matching the 8-20 upper/lower/digit policy', () => {
    const rules = evaluatePasswordRules('Abcdef12');
    expect(rules).toEqual({ length: true, upper: true, lower: true, digit: true });
    expect(passwordPolicyOk(rules)).toBe(true);
  });

  it('rejects passwords missing a class or outside the length range', () => {
    expect(passwordPolicyOk(evaluatePasswordRules('abcdef12'))).toBe(false);
    expect(passwordPolicyOk(evaluatePasswordRules('ABCDEF12'))).toBe(false);
    expect(passwordPolicyOk(evaluatePasswordRules('Abcdefgh'))).toBe(false);
    expect(passwordPolicyOk(evaluatePasswordRules('Abcdef1'))).toBe(false);
    expect(passwordPolicyOk(evaluatePasswordRules('Abcdefghijklmnopqrst1'))).toBe(false);
  });
});
