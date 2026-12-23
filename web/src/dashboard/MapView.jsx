import { useEffect, useRef } from "react";
import { Map as MapLibre, Marker, NavigationControl, setWorkerUrl } from "maplibre-gl";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";
import "maplibre-gl/dist/maplibre-gl.css";

setWorkerUrl(workerUrl);

const colors = { construction: "#f2a900", fireworks: "#ff6f61", loud_music: "#009688" };
const home = [77.2327, 28.6655];

export default function MapView({ incidents, selected, focus, drawer, onSelect }) {
  const box = useRef(null);
  const map = useRef(null);

  // make the map once
  useEffect(() => {
    map.current = new MapLibre({
      container: box.current,
      style: "https://tiles.openfreemap.org/styles/fiord",
      center: home,
      zoom: 15,
    });
    map.current.addControl(new NavigationControl(), "bottom-right");
    return () => map.current.remove();
  }, []);

  // redraw pins when the filter changes
  useEffect(() => {
    const pins = incidents.map((i) => {
      const pin = new Marker({ color: colors[i.type] })
        .setLngLat([Number(i.lon), Number(i.lat)])
        .addTo(map.current);
      pin.getElement().addEventListener("click", () => onSelect(i));
      return pin;
    });
    return () => pins.forEach((p) => p.remove());
  }, [incidents]);

  // fly to the chosen incident
  useEffect(() => {
    if (selected) {
      map.current.flyTo({ center: [Number(selected.lon), Number(selected.lat)], zoom: 16.5 });
    }
  }, [selected, focus]);

  return (
    <div className={drawer ? "mapwrap open" : "mapwrap"}>
      <div ref={box} className="map" />
      <div className="shown">{incidents.length} incidents shown</div>
      <div className="legend">
        {Object.entries(colors).map(([name, color]) => (
          <span key={name}><i style={{ background: color }} />{name.replace("_", " ")}</span>
        ))}
      </div>
      <button className="recenter" onClick={() => map.current.flyTo({ center: home, zoom: 15 })}>
        Recenter
      </button>
    </div>
  );
}