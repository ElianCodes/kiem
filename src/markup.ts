/** Only a trusted, explicitly rendered Markdown value can fill data-markdown. */
export class Markdown {
  constructor(readonly html: string) { if (new.target === Markdown) Object.freeze(this) }
}

export function escape(value: unknown): string {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}
