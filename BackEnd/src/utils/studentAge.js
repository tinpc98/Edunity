const { getZonedParts, compareCalendarDay } = require("./timezone");

const MIN_AGE_WITHOUT_PARENT = 16;

function getStudentAge(dateOfBirth, now = new Date()) {
  if (!(dateOfBirth instanceof Date) || !Number.isFinite(+dateOfBirth)) return null;
  const birthday = getZonedParts(dateOfBirth);
  const today = getZonedParts(now);
  if (birthday.year < 1900 || compareCalendarDay(today, birthday) < 0) return null;

  const years = today.year - birthday.year;
  return compareCalendarDay(today, { ...birthday, year: today.year }) < 0 ? years - 1 : years;
}

module.exports = { getStudentAge, MIN_AGE_WITHOUT_PARENT };
