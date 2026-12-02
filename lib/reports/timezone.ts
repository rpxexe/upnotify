export interface ZonedDateTimeParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  date: string;
  minutesSinceMidnight: number;
}

export function isValidIanaTimeZone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone });
    return true;
  } catch {
    return false;
  }
}

export function getZonedDateTimeParts(
  utcDate: Date,
  timeZone: string
): ZonedDateTimeParts {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });

  const partsMap = new Map<string, string>();
  for (const part of formatter.formatToParts(utcDate)) {
    if (part.type !== "literal") {
      partsMap.set(part.type, part.value);
    }
  }

  const year = Number(partsMap.get("year"));
  const month = Number(partsMap.get("month"));
  const day = Number(partsMap.get("day"));
  const rawHour = Number(partsMap.get("hour"));
  const hour = rawHour === 24 ? 0 : rawHour;
  const minute = Number(partsMap.get("minute"));
  const second = Number(partsMap.get("second"));

  const pad = (n: number) => String(n).padStart(2, "0");
  const date = `${year}-${pad(month)}-${pad(day)}`;

  return {
    year,
    month,
    day,
    hour,
    minute,
    second,
    date,
    minutesSinceMidnight: hour * 60 + minute,
  };
}

export function getLocalBusinessDate(
  utcDate: Date,
  timeZone: string
): string {
  return getZonedDateTimeParts(utcDate, timeZone).date;
}

function zonedWallClockToUtc(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  second: number,
  timeZone: string
): Date {
  const targetAsUtc = Date.UTC(year, month - 1, day, hour, minute, second, 0);

  let candidateMs = targetAsUtc;
  for (let i = 0; i < 2; i += 1) {
    const parts = getZonedDateTimeParts(new Date(candidateMs), timeZone);
    const observedAsUtc = Date.UTC(
      parts.year,
      parts.month - 1,
      parts.day,
      parts.hour,
      parts.minute,
      parts.second,
      0
    );
    const offsetMs = observedAsUtc - candidateMs;
    candidateMs = targetAsUtc - offsetMs;
  }

  return new Date(candidateMs);
}

export function getLocalBusinessDayUtcBounds(
  localDate: string,
  timeZone: string
): { startUtc: Date; endUtc: Date } {
  const match = localDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) {
    throw new Error(`Invalid localDate format: ${localDate}`);
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);

  const startUtc = zonedWallClockToUtc(year, month, day, 0, 0, 0, timeZone);

  // Advance one calendar day safely via UTC calendar arithmetic
  const nextCal = new Date(Date.UTC(year, month - 1, day + 1));
  const endUtc = zonedWallClockToUtc(
    nextCal.getUTCFullYear(),
    nextCal.getUTCMonth() + 1,
    nextCal.getUTCDate(),
    0,
    0,
    0,
    timeZone
  );

  return { startUtc, endUtc };
}

export function parseReportTimeMinutes(reportTime: string): number {
  const match = reportTime.match(/^([01]\d|2[0-3]):([0-5]\d)$/);
  if (!match) {
    return 18 * 60;
  }
  return Number(match[1]) * 60 + Number(match[2]);
}

export function isWorkspaceReportDue(
  nowUtc: Date,
  config: {
    timezone: string;
    reportTime: string;
    reportEnabled: boolean;
  }
): {
  due: boolean;
  localDate: string;
  localMinutes: number;
  targetMinutes: number;
} {
  const timeZone = isValidIanaTimeZone(config.timezone)
    ? config.timezone
    : "UTC";
  const parts = getZonedDateTimeParts(nowUtc, timeZone);
  const targetMinutes = parseReportTimeMinutes(config.reportTime);

  return {
    due: config.reportEnabled && parts.minutesSinceMidnight >= targetMinutes,
    localDate: parts.date,
    localMinutes: parts.minutesSinceMidnight,
    targetMinutes,
  };
}
