// Search result boundaries, not page prose, establish each URL's provenance.
export function readWebResearch(raw) {
  const text = raw.replace(/-{20,}\s*\n?/g, '\n');
  const headers = [...text.matchAll(/^([^\n]*?) ?\((https?:\/\/[^\n]+)\)\r?\n(cite[^]+)/gm)];
  return headers.map((header, index) => {
    const body = text.slice(header.index + header[0].length, headers[index + 1]?.index ?? text.length)
      .replace(/^\s*\[wordlim:\s*\d+\]\s*(?:Published:[^;]+;\s*)?(?:Crawled:[^;]+;\s*)?/, '').trim();
    if (/citeturn\d+(?:search|view|reddit)/.test(body)) throw Error('Joined search results cannot share source provenance');
    return { title: header[1], url: header[2], ref: header[3], text: body };
  });
}
