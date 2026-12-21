import { useMemo } from 'react';
import { useHouseholdState } from '../components/Shell.tsx';
import { formatDateTime, guessSettings } from './regional.ts';

/** Writes dates and times the way the current household likes them. */
export function useClock(): (iso: string) => string {
  const { current } = useHouseholdState();
  return useMemo(() => {
    const clock = current?.household ?? guessSettings();
    return (iso) => formatDateTime(iso, clock);
  }, [current]);
}
