import { marked } from 'marked';

marked.setOptions({ gfm: true, breaks: true });

export function renderListingMarkdown(source: string): string {
  return marked.parse(source) as string;
}
