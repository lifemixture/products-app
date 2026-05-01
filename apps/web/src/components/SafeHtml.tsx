import { HTML_ALLOWED_ATTR, HTML_ALLOWED_TAGS } from '@app/contracts/sanitize';
import DOMPurify from 'dompurify';
import { useMemo } from 'react';

interface SafeHtmlProps {
  html: string;
  className?: string;
}

const allowedAttrs = Array.from(new Set(Object.values(HTML_ALLOWED_ATTR).flat()));

export function SafeHtml({ html, className }: SafeHtmlProps) {
  const clean = useMemo(
    () =>
      DOMPurify.sanitize(html, {
        ALLOWED_TAGS: [...HTML_ALLOWED_TAGS],
        ALLOWED_ATTR: allowedAttrs,
      }),
    [html],
  );

  return <span className={className} dangerouslySetInnerHTML={{ __html: clean }} />;
}
