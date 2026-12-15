import { describe, expect, it } from 'vitest';
import { dailyNumber, dayCentral, daysBetween, LAUNCH_DAY, nextMidnightCentral } from './daily';

const at = (iso: string) => Date.parse(iso);

describe('daily time rules', () => {
  it('uses Central time, not UTC', () => {
    expect(dayCentral(at('2027-01-10T05:59:00Z'))).toBe('2027-01-09'); // 11:59 pm CST
    expect(dayCentral(at('2027-01-10T06:00:00Z'))).toBe('2027-01-10');
    expect(dayCentral(at('2027-07-10T04:59:00Z'))).toBe('2027-07-09'); // 11:59 pm CDT
    expect(dayCentral(at('2027-07-10T05:00:00Z'))).toBe('2027-07-10');
  });
  it('finds the next Central midnight in winter, summer and on DST change days', () => {
    expect(new Date(nextMidnightCentral(at('2027-01-10T12:00:00Z'))).toISOString()).toBe('2027-01-11T06:00:00.000Z');
    expect(new Date(nextMidnightCentral(at('2027-07-10T12:00:00Z'))).toISOString()).toBe('2027-07-11T05:00:00.000Z');
    // 2027-03-14 spring forward; midnight after it is CDT
    expect(new Date(nextMidnightCentral(at('2027-03-14T12:00:00Z'))).toISOString()).toBe('2027-03-15T05:00:00.000Z');
    // 2027-11-07 fall back; midnight after it is CST
    expect(new Date(nextMidnightCentral(at('2027-11-07T12:00:00Z'))).toISOString()).toBe('2027-11-08T06:00:00.000Z');
    // just before midnight
    expect(new Date(nextMidnightCentral(at('2027-01-11T05:59:59Z'))).toISOString()).toBe('2027-01-11T06:00:00.000Z');
  });
  it('numbers days from LAUNCH_DAY', () => {
    expect(dailyNumber(LAUNCH_DAY)).toBe(1);
    expect(daysBetween('2027-03-13', '2027-03-15')).toBe(2);
    expect(daysBetween('2026-12-31', '2027-01-01')).toBe(1);
  });
});
