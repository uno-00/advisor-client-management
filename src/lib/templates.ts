// Email template placeholders. Rendering is plain-text substitution, never HTML, so a client's name cannot inject markup.
export const TEMPLATE_VARS = ['first_name', 'policy_number', 'due_date', 'amount', 'advisor_name'] as const;
export type TemplateVar = (typeof TEMPLATE_VARS)[number];

/** Replaces {{var}} with its value. Unknown placeholders are left as they are so the advisor can spot them. */
export function renderTemplate(text: string, vars: Partial<Record<TemplateVar, string>>): string {
  return text.replace(/{{\s*([a-z_]+)\s*}}/g, (m, key: string) => (vars[key as TemplateVar] !== undefined ? String(vars[key as TemplateVar]) : m));
}

/** Placeholders in the text that are not recognised (typos like {{firstname}}). */
export function unknownPlaceholders(text: string): string[] {
  const found = [...text.matchAll(/{{\s*([a-zA-Z_]+)\s*}}/g)].map((m) => m[1]);
  return [...new Set(found.filter((k) => !(TEMPLATE_VARS as readonly string[]).includes(k)))];
}
