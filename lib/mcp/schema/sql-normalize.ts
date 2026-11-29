/** Normalize SQLite schema SQL without discarding literals or structural tokens. */
export function normalizeSchemaSql(input: string | null | undefined): string {
  if (!input) return "";
  const tokens: string[] = [];
  let i = 0;
  while (i < input.length) {
    const char = input[i];
    if (/\s/.test(char)) { i++; continue; }
    if (char === "-" && input[i + 1] === "-") {
      i += 2;
      while (i < input.length && input[i] !== "\n") i++;
      continue;
    }
    if (char === "/" && input[i + 1] === "*") {
      i += 2;
      while (i < input.length && !(input[i] === "*" && input[i + 1] === "/")) i++;
      i = Math.min(input.length, i + 2);
      continue;
    }
    if (char === "'") {
      const start = i++;
      while (i < input.length) {
        if (input[i] === "'" && input[i + 1] === "'") { i += 2; continue; }
        if (input[i++] === "'") break;
      }
      tokens.push(`s:${input.slice(start, i)}`);
      continue;
    }
    if (char === '"' || char === "`" || char === "[") {
      const close = char === "[" ? "]" : char;
      let value = "";
      i++;
      while (i < input.length) {
        if (input[i] === close && input[i + 1] === close && close !== "]") { value += close; i += 2; continue; }
        if (input[i] === close) { i++; break; }
        value += input[i++];
      }
      tokens.push(`i:${value.toLocaleLowerCase("en-US")}`);
      continue;
    }
    if (/[A-Za-z0-9_$]/.test(char)) {
      const start = i++;
      while (i < input.length && /[A-Za-z0-9_$]/.test(input[i])) i++;
      tokens.push(`i:${input.slice(start, i).toLocaleLowerCase("en-US")}`);
      continue;
    }
    tokens.push(`p:${char}`);
    i++;
  }
  return tokens.join("|");
}
