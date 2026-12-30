// Vorhersage für die Tagesfarben im Angelkalender: derselbe Ort wie im Wetter-Reiter (gemerkte Auswahl).
import { useMemo } from 'react';
import { forecastQuery, type Forecast } from '../../domain/forecast';
import { searchedKey } from '../../domain/placeSearch';
import { useForecast } from '../weather/useForecast';
import {
  useCurrentPosition,
  useForecastChoice,
  useSearchedPlaces,
  useWaterOptions,
} from '../weather/useForecastPlace';

export function useCalendarForecast(enabled: boolean): Forecast | undefined {
  const waters = useWaterOptions();
  const [choice] = useForecastChoice();
  const [searched] = useSearchedPlaces();
  const picked = searched.find((h) => searchedKey(h.id) === choice) ?? waters?.find((o) => o.key === choice);
  const useMe = choice === 'me' || (waters !== undefined && !picked);
  const geo = useCurrentPosition(enabled && useMe);
  const pos = useMe ? (geo.status === 'ok' ? geo : undefined) : picked;
  const lat = pos?.lat;
  const lng = pos?.lng;
  const q = useMemo(
    () => (lat !== undefined && lng !== undefined ? forecastQuery({ lat, lng }) : undefined),
    [lat, lng],
  );
  const { state } = useForecast(enabled ? q : undefined);
  return state.status === 'ok' ? state.forecast : state.status === 'loading' ? state.cached : undefined;
}
