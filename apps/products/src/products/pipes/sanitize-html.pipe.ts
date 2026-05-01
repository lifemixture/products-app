import { Injectable, PipeTransform } from '@nestjs/common';
import sanitizeHtml from 'sanitize-html';
import { HTML_ALLOWED_TAGS, HTML_ALLOWED_ATTR } from '@app/contracts/sanitize';

@Injectable()
export class SanitizeHtmlPipe implements PipeTransform<unknown, unknown> {
  private readonly options: sanitizeHtml.IOptions = {
    allowedTags: [...HTML_ALLOWED_TAGS],
    allowedAttributes: Object.fromEntries(
      Object.entries(HTML_ALLOWED_ATTR).map(([tag, attrs]) => [tag, [...attrs]]),
    ),
  };

  transform(value: unknown): unknown {
    if (value && typeof value === 'object' && 'description' in value) {
      const obj = value as { description?: unknown };
      if (typeof obj.description === 'string') {
        obj.description = sanitizeHtml(obj.description, this.options);
      }
    }
    return value;
  }
}
