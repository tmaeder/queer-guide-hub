import { useEffect, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { MapPin } from '@/components/icons';
import { getMapStyle } from '@/config/mapStyle';
import { isWebglSupported } from '@/lib/webglSupport';

interface CountryData {
  country: string;
  latitude: number | null;
  longitude: number | null;
  count: number;
  percentage: number;
}

interface UmamiMapProps {
  countryData: CountryData[];
  loading?: boolean;
}

export const UmamiMap = ({ countryData, loading = false }: UmamiMapProps) => {
  const mapContainer = useRef<HTMLDivElement>(null);
  const map = useRef<maplibregl.Map | null>(null);
  const markers = useRef<maplibregl.Marker[]>([]);
  const [mapReady, setMapReady] = useState(false);

  // Initialize map — recreated when the theme flips so the basemap follows it.
  useEffect(() => {
    if (!mapContainer.current || map.current) return;
    if (!isWebglSupported()) return;

    const mapInstance = new maplibregl.Map({
      container: mapContainer.current,
      style: getMapStyle(),
      zoom: 1.5,
      center: [0, 20],
    });

    mapInstance.addControl(
      new maplibregl.NavigationControl({
        visualizePitch: true,
      }),
      'top-right',
    );

    // Ref publishes on `load` so the marker effect never touches a style
    // that is still loading (theme-toggle recreate window).
    mapInstance.on('load', () => {
      map.current = mapInstance;
      setMapReady(true);
    });

    return () => {
      map.current = null;
      setMapReady(false);
      mapInstance.remove();
    };
  }, []);

  // Update markers when data changes
  useEffect(() => {
    if (!map.current || !mapReady || loading) return;

    // Clear existing markers
    markers.current.forEach((marker) => marker.remove());
    markers.current = [];

    // Add markers for countries with data
    countryData.forEach((country) => {
      if (country.latitude != null && country.longitude != null && map.current) {
        // Calculate marker size based on percentage
        const size = Math.max(20, Math.min(60, country.percentage * 2));
        const opacity = Math.max(0.6, country.percentage / 100);

        // Create marker element
        const markerElement = document.createElement('div');
        markerElement.className = 'analytics-marker';
        markerElement.style.cssText = `
          width: ${size}px;
          height: ${size}px;
          background-color: hsl(var(--primary));
          border: 2px solid hsl(var(--background));
          border-radius: 50%;
          opacity: ${opacity};
          cursor: pointer;
          display: flex;
          align-items: center;
          justify-content: center;
          color: hsl(var(--primary-foreground));
          font-size: ${Math.max(8, size / 4)}px;
          font-weight: bold;
          box-shadow: 0 2px 4px rgba(0,0,0,0.2);
          transition: all var(--motion-fast) ease;
        `;
        markerElement.textContent = country.count.toString();

        // Add hover effect
        markerElement.addEventListener('mouseenter', () => {
          markerElement.style.scale = '1.2';
          markerElement.style.zIndex = '1000';
        });
        markerElement.addEventListener('mouseleave', () => {
          markerElement.style.scale = '1';
          markerElement.style.zIndex = '1';
        });

        // Create popup
        const popup = new maplibregl.Popup({
          offset: 25,
          closeButton: false,
          closeOnClick: false,
        }).setText(
          `${country.country} · ${country.count.toLocaleString()} sessions (${country.percentage}%)`,
        );

        // Create marker element
        const markerElement = document.createElement('div');
        markerElement.className = 'analytics-marker';
        markerElement.style.cssText = `
          width: ${size}px;
          height: ${size}px;
          background-color: hsl(var(--primary));
          border: 2px solid hsl(var(--background));
          border-radius: 50%;
          opacity: ${opacity};
          cursor: pointer;
          display: flex;
          align-items: center;
          justify-content: center;
          color: hsl(var(--primary-foreground));
          font-size: ${Math.max(8, size / 4)}px;
          font-weight: bold;
          box-shadow: 0 2px 4px rgba(0,0,0,0.2);
          transition: all var(--motion-fast) ease;
        `;
        markerElement.textContent = country.count.toString();

        // Add hover effect
        markerElement.addEventListener('mouseenter', () => {
          markerElement.style.scale = '1.2';
          markerElement.style.zIndex = '1000';
        });
        markerElement.addEventListener('mouseleave', () => {
          markerElement.style.scale = '1';
          markerElement.style.zIndex = '1';
        });

        // Create popup
        const popup = new maplibregl.Popup({
          offset: 25,
          closeButton: false,
          closeOnClick: false,
        }).setHTML(`
          <div style="padding: 8px; min-width: 120px;">
            <div style="font-weight: bold; margin-bottom: 4px;">${country.country}</div>
            <div style="color: hsl(var(--muted-foreground)); font-size: 12px;">
              ${country.count.toLocaleString()} sessions (${country.percentage}%)
            </div>
          </div>
        `);

        // Create marker
        const marker = new maplibregl.Marker({ element: markerElement })
          .setLngLat([country.longitude, country.latitude])
          .setPopup(popup)
          .addTo(map.current);

        markers.current.push(marker);

        // Show popup on hover
        markerElement.addEventListener('mouseenter', () => {
          popup.addTo(map.current!);
        });
        markerElement.addEventListener('mouseleave', () => {
          popup.remove();
        });
      }
    });

    // Cleanup function
    return () => {
      markers.current.forEach((marker) => marker.remove());
      markers.current = [];
    };
  }, [countryData, loading, mapReady]);

  if (loading) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>
            <span className="flex items-center gap-2">
              <MapPin className="h-4 w-4" />
              Geographic Distribution
            </span>
          </CardTitle>
          <CardDescription>Top five countries by sessions</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="h-96 bg-muted rounded-element flex items-center justify-center animate-pulse">
            <p className="text-muted-foreground">Loading map...</p>
          </div>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <span className="flex items-center gap-2">
            <MapPin className="h-4 w-4" />
            Geographic Distribution
          </span>
        </CardTitle>
        <CardDescription>
          Top five countries by sessions - Hover over markers for details
        </CardDescription>
      </CardHeader>
      <CardContent>
        <div
          ref={mapContainer}
          className="h-96 rounded-element overflow-hidden bg-surface-container"
        />
        <div className="mt-4 flex items-center justify-between text-sm text-muted-foreground">
          <p className="text-sm text-muted-foreground">
            Showing top {countryData.length} countries
          </p>
          <div className="flex items-center gap-4">
            <div className="flex items-center gap-2">
              <span className="w-3 h-3 rounded-full bg-primary opacity-60" />
              <p className="text-sm text-muted-foreground">Low traffic</p>
            </div>
            <div className="flex items-center gap-2">
              <span className="w-4 h-4 rounded-full bg-primary" />
              <p className="text-sm text-muted-foreground">High traffic</p>
            </div>
          </div>
        </div>
      </CardContent>
    </Card>
  );
};
