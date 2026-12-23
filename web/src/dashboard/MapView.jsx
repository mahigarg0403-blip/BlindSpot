import { useEffect, useRef } from "react";
import { Map as MapLibre, Marker, setWorkerUrl } from "maplibre-gl";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";

setWorkerUrl(workerUrl);
import "maplibre-gl/dist/maplibre-gl.css";

const colors = { construction: "#f2a900", fireworks: "#ff6f61", loud_music: "#009688" };

export default function MapView({ incidents, selected, onSelect }) {
  const box = useRef(null); // the div that holds the map
  const map = useRef(null); // the map itself

  // create the map and markers when the page loads
  useEffect(() => {
    map.current = new MapLibre({
      container: box.current,
      style: "https://tiles.openfreemap.org/styles/fiord",
      center: [77.2327, 28.6655], // longitude first!
      zoom: 15,
    });

    incidents.forEach((i) => {
      const marker = new Marker({ color: colors[i.type] })
        .setLngLat([i.lon, i.lat])
        .addTo(map.current);
      marker.getElement().addEventListener("click", () => onSelect(i));
    });

    return () => map.current.remove(); // clean up
  }, [incidents]);

  // move to whichever incident is clicked
  useEffect(() => {
    if (selected) map.current.flyTo({ center: [selected.lon, selected.lat], zoom: 16 });
  }, [selected]);

  return <div ref={box} className="map" />;
}