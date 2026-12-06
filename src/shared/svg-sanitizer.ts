/**
 * Strips scripts, inline JS event handlers, javascript: URIs, and remote
 * http(s)/ftp resource references from SVG and HTML before offline conversion.
 */
export function sanitizeSvgOffline(svgContent: string): string {
  return svgContent
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject\b[^>]*>[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(?:xlink:)?href\s*=\s*["']\s*(?:https?:|ftp:|javascript:|\/\/)[^"']*["']/gi, '')
    .replace(/url\(\s*["']?\s*(?:https?:|ftp:|\/\/)[^)]*\)/gi, 'none')
    .replace(/@import\s+(?:url\()?["']?\s*(?:https?:|ftp:|\/\/)[^;)]*["']?\)?;?/gi, '');
}

export function sanitizeHtmlOffline(htmlContent: string): string {
  return htmlContent
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<iframe\b[^>]*>[\s\S]*?<\/iframe>/gi, '')
    .replace(/<object\b[^>]*>[\s\S]*?<\/object>/gi, '')
    .replace(/<embed\b[^>]*\/?>/gi, '')
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(src|href)\s*=\s*["']\s*(?:https?:|ftp:|javascript:|\/\/)[^"']*["']/gi, '$1=""')
    .replace(/url\(\s*["']?\s*(?:https?:|ftp:|\/\/)[^)]*\)/gi, 'none');
}
