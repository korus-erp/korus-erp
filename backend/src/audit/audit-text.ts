/** Additional protection for audit/history text, never for operational records.
 * Producers must still select fields explicitly: patterns cannot identify every
 * personal datum or a secret supplied under an arbitrary label.
 */
export function minimizeAuditText(value: string): string {
  return value
    .replace(
      /\bauthorization\s*[:=]\s*(?:"[^"\r\n]*"|'[^'\r\n]*'|(?:bearer|basic|negotiate|ntlm)[ \t]+[^\s,;]+)/gi,
      '[SEGREDO OMITIDO]',
    )
    .replace(
      /\b(?:senha|password|token|cookie|authorization|segredo|secret|api[_ -]?key|cvv|cvc)\s*[:=]\s*[^\s,;]+/gi,
      '[SEGREDO OMITIDO]',
    )
    .replace(
      /[A-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi,
      '[EMAIL OMITIDO]',
    )
    .replace(/\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/g, '[CPF OMITIDO]')
    .replace(
      /(?<![\w-])(?:\+?55[ .-]?)?\(?\d{2}\)?[ .-]?\d{4,5}[ .-]\d{4}(?![\w-])/g,
      '[TELEFONE OMITIDO]',
    )
    .replace(/(?<![\w-])\d{10,11}(?![\w-])/g, '[DADO PESSOAL OMITIDO]')
    .replace(/(?<![\w-])\d{15,19}(?![\w-])/g, '[IDENTIFICADOR OMITIDO]');
}
