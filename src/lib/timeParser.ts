const MONTH_MAP: Record<string, number> = {
  jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11,
  january: 0, february: 1, march: 2, april: 3, june: 5, july: 6, august: 7, september: 8, october: 9, november: 10, december: 11
};

/**
 * Parses raw timestamp strings of various formats into UTC Date objects.
 * Standardizes to UTC for consistent active_days logic.
 */
export function parseTimestamp(tsStr: string | null | undefined): Date | null {
  if (!tsStr) return null;
  const clean = tsStr.trim();
  if (!clean) return null;

  // Format 1: DD/MM/YYYY HH:mm[:ss]
  const slashMatch = clean.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})\s+(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
  if (slashMatch) {
    const [, d, m, y, h, min, s] = slashMatch;
    const day = parseInt(d, 10);
    const month = parseInt(m, 10);
    const year = parseInt(y, 10);
    const hour = parseInt(h, 10);
    const minute = parseInt(min, 10);
    const second = s ? parseInt(s, 10) : 0;

    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      const date = new Date(Date.UTC(year, month - 1, day, hour, minute, second));
      if (!isNaN(date.getTime())) return date;
    }
  }

  // Format 2: DD-Mon-YYYY HH:mm:ss
  const dashMonMatch = clean.match(/^(\d{1,2})-([A-Za-z]+)-(\d{4})\s+(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
  if (dashMonMatch) {
    const [, d, monStr, y, h, min, s] = dashMonMatch;
    const day = parseInt(d, 10);
    const monthStr = monStr.toLowerCase();
    const year = parseInt(y, 10);
    const hour = parseInt(h, 10);
    const minute = parseInt(min, 10);
    const second = s ? parseInt(s, 10) : 0;

    if (monthStr in MONTH_MAP && day >= 1 && day <= 31) {
      const monthIndex = MONTH_MAP[monthStr];
      const date = new Date(Date.UTC(year, monthIndex, day, hour, minute, second));
      if (!isNaN(date.getTime())) return date;
    }
  }

  // Format 3: YYYY-MM-DD[T ]HH:mm:ss
  const isoMatch = clean.match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2}):(\d{2})(?:\.\d+)?(Z|[+-]\d{2}:?\d{2})?$/);
  if (isoMatch) {
    const [, y, m, d, h, min, s, offset] = isoMatch;
    const year = parseInt(y, 10);
    const month = parseInt(m, 10);
    const day = parseInt(d, 10);
    const hour = parseInt(h, 10);
    const minute = parseInt(min, 10);
    const second = parseInt(s, 10);

    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      if (offset) {
        const date = new Date(clean);
        if (!isNaN(date.getTime())) return date;
      } else {
        const date = new Date(Date.UTC(year, month - 1, day, hour, minute, second));
        if (!isNaN(date.getTime())) return date;
      }
    }
  }

  // Fallback: try parsing with native Date.parse
  const fallbackDate = new Date(clean);
  if (!isNaN(fallbackDate.getTime())) {
    return fallbackDate;
  }

  return null;
}
