import fs from 'node:fs';
import path from 'node:path';

const STYLE_PATH = path.resolve(process.cwd(), 'MY_STYLE.md');

/**
 * Reads Tideframe's MY_STYLE.md before every film generation.
 * Empty headings fall back gracefully to engine defaults.
 */
export function getStyleGuidePromptBlock(): string {
  try {
    if (!fs.existsSync(STYLE_PATH)) return '';
    const raw = fs.readFileSync(STYLE_PATH, 'utf-8');
    const lines = raw.split(/\r?\n/);
    const sections: Array<{ heading: string; entries: string[] }> = [];
    let current: { heading: string; entries: string[] } | null = null;

    for (const line of lines) {
      const trimmed = line.trim();
      if (trimmed.startsWith('## ')) {
        current = { heading: trimmed.slice(3).trim(), entries: [] };
        sections.push(current);
      } else if (current && trimmed.length > 0 && !trimmed.startsWith('#')) {
        current.entries.push(trimmed.replace(/^[-*]\s+/, ''));
      }
    }

    const active = sections.filter((s) => s.entries.length > 0);
    if (active.length === 0) return '';

    const formatted = active
      .map((s) => `- ${s.heading}: ${s.entries.join(' | ')}`)
      .join('\n');
    return `\n\nKULLANICI STİL REHBERİ (MY_STYLE.md):\n${formatted}\n`;
  } catch {
    return '';
  }
}
