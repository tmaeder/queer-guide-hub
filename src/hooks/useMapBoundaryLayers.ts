/**
 * Manages MapLibre boundary polygon layers (fill + stroke + label) with
 * hover feature-state and click popups. Handles add/update/remove lifecycle
 * for a single boundary type (countries, cities, or neighbourhoods).
 *
 * Extracted from ExploreMap.tsx to DRY up ~300 lines of triplicated code.
 */

import { useCallback, useEffect, useRef, type MutableRefObject } from 'react';
import * as maplibregl from 'maplibre-gl';
import type { GeoJSONSource, MapLayerMouseEvent } from 'maplibre-gl';
import type { LayerType, MapMarker } from '@/hooks/useExploreMapData';
import { enrichBoundaryFeatures } from '@/utils/boundaryUtils';
import { ink, paper } from '@/lib/mapTokens';
import { MAP_FONT_BOLD } from '@/config/mapStyle';
import type { MatchMode } from '@/utils/boundaryUtils';
import { durationMs, imperativeDurationMs } from '@/lib/animation';

/**
 * Per-entity boundary styling.
 *
 * Boundaries are ink, at three weights. They used to carry their own
 * chromatic palette — "muted terracotta" `#a85e54` for countries and "muted
 * steel" `#5b82b0` for cities, each lighting up to a vivid hue on selection —
 * a second colour system invented alongside `LAYER_COLORS` and desaturated by
 * hand. The selected country stroke was `#dc2626`, i.e. the destructive red,
 * on an element that means "you clicked this", not "danger".
 *
 * Ink is also the *right* answer, not just the compliant one: administrative
 * borders are context under the pins, and on a subway map the only things
 * allowed to carry a track colour are the lines and their stations. Selection
 * now reads through weight and opacity instead of hue.
 *
 * Each tuple is [default, hovered, selected]. Values are resolved lazily
 * because `/admin/design` can repaint the tokens at runtime.
 */
interface BoundaryPaint {
  fillOpacity: [number, number, number];
  lineWidth: [number, number, number];
  lineOpacity: [number, number, number];
}
const BOUNDARY_PAINT: Record<string, BoundaryPaint> = {
  countries: {
    fillOpacity: [0.035, 0.09, 0.16],
    lineWidth: [0.7, 1.2, 2.0],
    lineOpacity: [0.32, 0.6, 0.85],
  },
  cities: {
    fillOpacity: [0.05, 0.12, 0.2],
    lineWidth: [0.8, 1.4, 2.2],
    lineOpacity: [0.4, 0.62, 0.85],
  },
  neighbourhoods: {
    fillOpacity: [0.06, 0.14, 0.22],
    lineWidth: [0.8, 1.4, 2.2],
    lineOpacity: [0.4, 0.62, 0.8],
  },
};

export interface BoundaryLayerConfig {
  /** Unique prefix for source/layer IDs, e.g. 'countries' */
  key: string;
  /** Layer type for popup rendering */
  entityType: LayerType;
  /** GeoJSON property to match against markers */
  matchKey: string;
  /** Match mode: 'code' for countries (ISO_A2→meta.code), 'entityId' for cities/villages */
  matchMode: MatchMode;
  /** Minimum zoom for label display */
  minLabelZoom?: number;
  /** Minimum zoom for all layers */
  minLayerZoom?: number;
}

interface UseMapBoundaryLayersOptions {
  mapRef: MutableRefObject<maplibregl.Map | null>;
  mapReady: boolean;
  config: BoundaryLayerConfig;
  boundaries: GeoJSON.FeatureCollection | undefined;
  markers: MapMarker[];
  enabled: boolean;
  tooltipRef: MutableRefObject<HTMLDivElement | null>;
  onPopup: (map: maplibregl.Map, lngLat: maplibregl.LngLat, marker: MapMarker) => void;
}

function sourceId(key: string) {
  return `boundary-${key}`;
}
function fillId(key: string) {
  return `boundary-${key}-fill`;
}
function strokeId(key: string) {
  return `boundary-${key}-stroke`;
}
function labelId(key: string) {
  return `boundary-${key}-label`;
}

export function useMapBoundaryLayers({
  mapRef,
  mapReady,
  config,
  boundaries,
  markers,
  enabled,
  tooltipRef,
  onPopup,
}: UseMapBoundaryLayersOptions) {
  const hoveredIdRef = useRef<number | null>(null);
  const addedRef = useRef(false);

  const { key, entityType, matchKey, matchMode, minLabelZoom = 3, minLayerZoom } = config;
  const src = sourceId(key);
  const fill = fillId(key);
  const stroke = strokeId(key);
  const label = labelId(key);

  const removeLayers = useCallback(
    (m: maplibregl.Map) => {
      try {
        if (m.getLayer(label)) m.removeLayer(label);
        if (m.getLayer(stroke)) m.removeLayer(stroke);
        if (m.getLayer(fill)) m.removeLayer(fill);
        if (m.getSource(src)) m.removeSource(src);
      } catch {
        /* map may be destroyed */
      }
      addedRef.current = false;
    },
    [src, fill, stroke, label],
  );

  useEffect(() => {
    const map = mapRef.current;
    const tooltipEl = tooltipRef.current;
    if (!map || !mapReady) return;
    // Guard against destroyed map (e.g. ErrorBoundary remount)
    try {
      map.getContainer();
    } catch {
      return;
    }

    // Remove if disabled or no data
    if (!boundaries || !enabled) {
      removeLayers(map);
      return;
    }

    const enriched = enrichBoundaryFeatures(boundaries, markers, matchKey, matchMode);
    if (enriched.features.length === 0) return;

    const paint = BOUNDARY_PAINT[entityType] ?? BOUNDARY_PAINT.cities;

    // Update existing source
    const existingSource = map.getSource(src) as GeoJSONSource | undefined;
    if (existingSource) {
      existingSource.setData(enriched);
      return;
    }

    // Create source + layers
    map.addSource(src, {
      type: 'geojson',
      data: enriched,
      promoteId: 'entityId',
    });

    map.addLayer({
      id: fill,
      type: 'fill',
      source: src,
      ...(minLayerZoom != null && { minzoom: minLayerZoom }),
      paint: {
        'fill-color': ink(),
        'fill-opacity': [
          'case',
          ['boolean', ['feature-state', 'selected'], false],
          paint.fillOpacity[2],
          ['boolean', ['feature-state', 'hovered'], false],
          paint.fillOpacity[1],
          paint.fillOpacity[0],
        ],
        'fill-opacity-transition': {
          duration: imperativeDurationMs(durationMs.normal),
        },
      },
    });

    map.addLayer({
      id: stroke,
      type: 'line',
      source: src,
      ...(minLayerZoom != null && { minzoom: minLayerZoom }),
      paint: {
        'line-color': ink(),
        'line-width': [
          'case',
          ['boolean', ['feature-state', 'selected'], false],
          paint.lineWidth[2],
          ['boolean', ['feature-state', 'hovered'], false],
          paint.lineWidth[1],
          paint.lineWidth[0],
        ],
        'line-opacity': [
          'case',
          ['boolean', ['feature-state', 'selected'], false],
          paint.lineOpacity[2],
          ['boolean', ['feature-state', 'hovered'], false],
          paint.lineOpacity[1],
          paint.lineOpacity[0],
        ],
        'line-width-transition': { duration: imperativeDurationMs(durationMs.fast) },
        'line-opacity-transition': { duration: imperativeDurationMs(durationMs.fast) },
      },
    });

    map.addLayer({
      id: label,
      type: 'symbol',
      source: src,
      minzoom: minLabelZoom,
      layout: {
        'text-field': ['get', 'name'],
        'text-size': ['interpolate', ['linear'], ['zoom'], 2, 10, 5, 12, 8, 14],
        'text-font': [MAP_FONT_BOLD],
        'text-allow-overlap': false,
        'text-ignore-placement': false,
        'text-anchor': 'center',
      },
      paint: {
        'text-color': ink(),
        'text-halo-color': paper(),
        'text-halo-width': 1.25,
      },
    });

    // Hover via feature-state
    map.on('mousemove', fill, (e: MapLayerMouseEvent) => {
      const feat = e.features?.[0];
      if (!feat) return;
      map.getCanvas().style.cursor = 'pointer';
      const numId = feat.id as number | undefined;

      if (hoveredIdRef.current !== null && hoveredIdRef.current !== numId) {
        map.setFeatureState({ source: src, id: hoveredIdRef.current }, { hovered: false });
      }
      if (numId != null) {
        map.setFeatureState({ source: src, id: numId }, { hovered: true });
        hoveredIdRef.current = numId;
      }

      // Tooltip
      if (tooltipEl && feat.properties) {
        const props = feat.properties as Record<string, string>;
        while (tooltipEl.firstChild) tooltipEl.removeChild(tooltipEl.firstChild);
        const nameEl = document.createElement('strong');
        nameEl.textContent = props.name ?? '';
        tooltipEl.appendChild(nameEl);
        tooltipEl.style.left = `${e.point.x + 12}px`;
        tooltipEl.style.top = `${e.point.y - 12}px`;
        tooltipEl.style.display = 'block';
      }
    });

    map.on('mouseleave', fill, () => {
      map.getCanvas().style.cursor = '';
      if (hoveredIdRef.current !== null) {
        map.setFeatureState({ source: src, id: hoveredIdRef.current }, { hovered: false });
        hoveredIdRef.current = null;
      }
      if (tooltipEl) tooltipEl.style.display = 'none';
    });

    // Click → popup
    map.on('click', fill, (e: MapLayerMouseEvent) => {
      const feat = e.features?.[0];
      if (!feat) return;
      const props = feat.properties as Record<string, string>;
      const meta: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(props)) {
        if (k.startsWith('meta_')) {
          try {
            meta[k.slice(5)] = JSON.parse(v);
          } catch {
            meta[k.slice(5)] = v;
          }
        }
      }
      const marker = markers.find((m) => m.id === props.entityId);
      const lngLat = marker ? new maplibregl.LngLat(marker.lng, marker.lat) : e.lngLat;

      onPopup(map, lngLat, {
        id: props.entityId,
        type: entityType,
        lat: lngLat.lat,
        lng: lngLat.lng,
        name: props.name,
        subtitle: props.subtitle || undefined,
        color: props.color,
        linkTo: props.linkTo || undefined,
        meta,
      });
    });

    addedRef.current = true;
  }, [
    mapRef,
    mapReady,
    boundaries,
    markers,
    enabled,
    config,
    tooltipRef,
    onPopup,
    removeLayers,
    src,
    fill,
    stroke,
    label,
    key,
    entityType,
    matchKey,
    matchMode,
    minLabelZoom,
    minLayerZoom,
  ]);

  return { removeLayers };
}
