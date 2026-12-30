import { useEffect, type MutableRefObject } from 'react';
import * as maplibregl from 'maplibre-gl';
import { type GeoJSONSource } from 'maplibre-gl';
import { FOCUS_RING_LAYER, FOCUS_SOURCE } from '@/config/mapLayers';
import { ink } from '@/lib/mapTokens';
import { durationMs, imperativeDurationMs } from '@/lib/animation';

interface UseFocusRingParams {
  mapRef: MutableRefObject<maplibregl.Map | null>;
  mapReady: boolean;
  selectedId?: string | null;
  highlightedId?: string | null;
  pointsGeoJSON: GeoJSON.FeatureCollection<GeoJSON.Point, { id: string }>;
}

/**
 * Focus ring around the rail-hovered (or selected) pin. Extracted verbatim from
 * ExploreMap — behavior-preserving.
 */
export function useFocusRing({
  mapRef,
  mapReady,
  selectedId,
  highlightedId,
  pointsGeoJSON,
}: UseFocusRingParams) {
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    // Hover wins over selection so the ring tracks the card you're pointing at;
    // it falls back to the last selected pin when nothing is hovered.
    const focusId = highlightedId ?? selectedId ?? null;

    let coords: [number, number] | null = null;
    if (focusId) {
      const f = pointsGeoJSON.features.find((ft) => ft.properties?.id === focusId);
      if (f) coords = (f.geometry as GeoJSON.Point).coordinates as [number, number];
    }

    const fc: GeoJSON.FeatureCollection = {
      type: 'FeatureCollection',
      features: coords
        ? [{ type: 'Feature', geometry: { type: 'Point', coordinates: coords }, properties: {} }]
        : [],
    };

    const src = map.getSource(FOCUS_SOURCE) as GeoJSONSource | undefined;
    if (src) {
      src.setData(fc);
    } else {
      map.addSource(FOCUS_SOURCE, { type: 'geojson', data: fc });
      map.addLayer({
        id: FOCUS_RING_LAYER,
        type: 'circle',
        source: FOCUS_SOURCE,
        paint: {
          // Must clear the largest thing it can sit on: a featured pin's
          // interchange ring (usePointLayers: 18→20 + 1.5px stroke over
          // z11→z16). A flat 18 sat INSIDE the featured pin once pins grew,
          // so selecting a featured place showed no ring at all.
          'circle-radius': ['interpolate', ['linear'], ['zoom'], 11, 21, 16, 23],
          'circle-color': ink(0.06),
          'circle-stroke-width': 3.5,
          'circle-stroke-color': ink(),
          'circle-stroke-opacity': 1,
          'circle-radius-transition': {
            duration: imperativeDurationMs(durationMs.fast),
            delay: 0,
          },
        },
      });
    }
  }, [selectedId, highlightedId, pointsGeoJSON, mapReady, mapRef]);
}
