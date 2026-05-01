export const HTML_ALLOWED_TAGS = [
  'p',
  'b',
  'i',
  'em',
  'strong',
  'u',
  'a',
  'ul',
  'ol',
  'li',
  'br',
  'h1',
  'h2',
  'h3',
] as const;

export const HTML_ALLOWED_ATTR: Record<string, readonly string[]> = {
  a: ['href', 'rel', 'target'],
};
