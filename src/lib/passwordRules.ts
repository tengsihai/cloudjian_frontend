export interface PasswordRuleState {
  length: boolean;
  upper: boolean;
  lower: boolean;
  digit: boolean;
}

/** 与后端注册/改密规则保持一致：8–20 位，含大写、小写和数字。 */
export function evaluatePasswordRules(value: string): PasswordRuleState {
  return {
    length: value.length >= 8 && value.length <= 20,
    upper: /[A-Z]/.test(value),
    lower: /[a-z]/.test(value),
    digit: /\d/.test(value),
  };
}

export function passwordPolicyOk(rules: PasswordRuleState): boolean {
  return rules.length && rules.upper && rules.lower && rules.digit;
}
