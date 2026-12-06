// Minimal CSV writer for Meddash eCOA Pro exports.
//
// RFC 4180 style: a field is quoted when it contains a comma, a double
// quote or a line break, and embedded double quotes are doubled. Rows are
// joined with CRLF, as RFC 4180 specifies and spreadsheet tools expect.
// No dependencies.

/** Escape one field value for CSV output. Null and undefined become empty. */
export function csvField(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return "";
  const text = String(value);
  if (/[",\r\n]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

/** Render a header row plus data rows as one CSV document. */
export function toCsv(
  header: string[],
  rows: (string | number | null | undefined)[][],
): string {
  const lines = [header, ...rows].map((row) => row.map(csvField).join(","));
  return lines.join("\r\n") + "\r\n";
}
