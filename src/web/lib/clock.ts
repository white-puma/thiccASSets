import { useMemo } from 'react';
import { dayIn } from '../../shared/value.ts';
import { useHousehold, useHouseholdState } from '../components/Shell.tsx';
import { formatDate, formatDateTime, guessSettings } from './regional.ts';

/** Writes dates and times the way the current household likes them. */
export function useClock(): (iso: string) => string {
  const { current } = useHouseholdState();
  return useMemo(() => {
    const clock = current?.household ?? guessSettings();
    return (iso) => formatDateTime(iso, clock);
  }, [current]);
}

/** Writes a date without a time, such as the day something was bought. */
export function useDay(): (day: string) => string {
  const { household } = useHousehold();
  return (day) => formatDate(`${day}T00:00:00Z`, household.dateFormat, 'UTC');
}

/** Today's date where the household lives, such as "2026-12-24". */
export function useToday(): string {
  const { household } = useHousehold();
  return dayIn(household.timeZone);
}
