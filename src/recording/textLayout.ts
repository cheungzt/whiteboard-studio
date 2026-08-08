type MeasureText = (text: string) => number;

function wrapToken(
  token: string,
  maxWidth: number,
  measure: MeasureText,
): string[] {
  const parts: string[] = [];
  let current = "";

  for (const character of Array.from(token)) {
    const candidate = current + character;
    if (current && measure(candidate) > maxWidth) {
      parts.push(current);
      current = character;
    } else {
      current = candidate;
    }
  }

  if (current) parts.push(current);
  return parts;
}

function wrapParagraph(
  paragraph: string,
  maxWidth: number,
  measure: MeasureText,
): string[] {
  if (!paragraph) return [""];
  if (!Number.isFinite(maxWidth) || maxWidth <= 0) return [paragraph];

  const tokens = paragraph.match(/[A-Za-z0-9]+(?:['’\-][A-Za-z0-9]+)*|\s+|./gu)
    ?? [paragraph];
  const lines: string[] = [];
  let current = "";

  const pushCurrent = () => {
    if (!current) return;
    lines.push(current.trimEnd());
    current = "";
  };

  for (const rawToken of tokens) {
    const token = current ? rawToken : rawToken.trimStart();
    if (!token) continue;
    const candidate = current + token;
    if (measure(candidate) <= maxWidth) {
      current = candidate;
      continue;
    }

    pushCurrent();
    const nextToken = token.trimStart();
    if (measure(nextToken) <= maxWidth) {
      current = nextToken;
      continue;
    }

    const tokenParts = wrapToken(nextToken, maxWidth, measure);
    lines.push(...tokenParts.slice(0, -1));
    current = tokenParts.at(-1) ?? "";
  }

  pushCurrent();
  return lines.length ? lines : [""];
}

export function wrapTextLines(
  text: string,
  maxWidth: number,
  measure: MeasureText,
): string[] {
  return text
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .flatMap((paragraph) => wrapParagraph(paragraph, maxWidth, measure));
}
