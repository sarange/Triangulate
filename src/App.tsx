import React, { useState, useMemo, useCallback, useEffect } from 'react';
import { MapContainer, TileLayer, Marker, Polyline, useMapEvents, Circle } from 'react-leaflet';
import L from 'leaflet';
import { Trash2, MapPin, Navigation, Compass, Target, Info, Share2 } from 'lucide-react';
import proj4 from 'proj4';

// Fix Leaflet marker icon issue
import icon from 'leaflet/dist/images/marker-icon.png';
import iconShadow from 'leaflet/dist/images/marker-shadow.png';

let DefaultIcon = L.icon({
  iconUrl: icon,
  shadowUrl: iconShadow,
  iconSize: [25, 41],
  iconAnchor: [12, 41],
});
L.Marker.prototype.options.icon = DefaultIcon;

type Point = { lat: string; lng: string };
type DataPoint = {
  id: string;
  type: 'line' | 'azimuth';
  p1: Point;
  p2?: Point;
  azimuth?: number;
};

const WGS84 = "EPSG:4326";
const WEB_MERCATOR = "EPSG:3857";
const MERCATOR_LIMIT = 20037508.34;
const STORAGE_KEY = 'triangulate_data_points';

function intersectLinesPlanar(
  p1: [number, number], p2: [number, number],
  p3: [number, number], p4: [number, number]
): [number, number] | null {
  const [x1, y1] = p1;
  const [x2, y2] = p2;
  const [x3, y3] = p3;
  const [x4, y4] = p4;
  const det = (x1 - x2) * (y3 - y4) - (y1 - y2) * (x3 - x4);
  if (Math.abs(det) < 1e-6) return null;
  const x = ((x1 * y2 - y1 * x2) * (x3 - x4) - (x1 - x2) * (x3 * y4 - y3 * x4)) / det;
  const y = ((x1 * y2 - y1 * x2) * (y3 - y4) - (y1 - y2) * (x3 * y4 - y3 * x4)) / det;
  const dot1 = (x - x1) * (x2 - x1) + (y - y1) * (y2 - y1);
  const dot2 = (x - x3) * (x4 - x3) + (y - y3) * (y4 - y3);
  if (dot1 < -0.1 || dot2 < -0.1) return null;
  return [x, y];
}

// Welzl's Algorithm for Minimum Enclosing Circle
type CircleResult = { center: { x: number; y: number }; radius: number };

function getCircle2P(p1: { x: number; y: number }, p2: { x: number; y: number }): CircleResult {
  const center = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
  const radius = Math.sqrt((p1.x - p2.x) ** 2 + (p1.y - p2.y) ** 2) / 2;
  return { center, radius };
}

function getCircle3P(p1: { x: number; y: number }, p2: { x: number; y: number }, p3: { x: number; y: number }): CircleResult {
  const x1 = p1.x, y1 = p1.y, x2 = p2.x, y2 = p2.y, x3 = p3.x, y3 = p3.y;
  const D = 2 * (x1 * (y2 - y3) + x2 * (y3 - y1) + x3 * (y1 - y2));
  if (Math.abs(D) < 1e-9) {
    const d12 = Math.sqrt((x1-x2)**2+(y1-y2)**2);
    const d13 = Math.sqrt((x1-x3)**2+(y1-y3)**2);
    const d23 = Math.sqrt((x2-x3)**2+(y2-y3)**2);
    if (d12 >= d13 && d12 >= d23) return getCircle2P(p1, p2);
    if (d13 >= d12 && d13 >= d23) return getCircle2P(p1, p3);
    return getCircle2P(p2, p3);
  }
  const center = {
    x: ((x1**2 + y1**2)*(y2 - y3) + (x2**2 + y2**2)*(y3 - y1) + (x3**2 + y3**2)*(y1 - y2)) / D,
    y: ((x1**2 + y1**2)*(x3 - x2) + (x2**2 + y2**2)*(x1 - x3) + (x3**2 + y3**2)*(x2 - x1)) / D
  };
  const radius = Math.sqrt((center.x - x1)**2 + (center.y - y1)**2);
  return { center, radius };
}

function minDiskWith2Points(points: {x:number, y:number}[], q1: {x:number, y:number}, q2: {x:number, y:number}): CircleResult {
  let D = getCircle2P(q1, q2);
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    const dist = Math.sqrt((p.x - D.center.x)**2 + (p.y - D.center.y)**2);
    if (dist > D.radius + 1e-9) {
      D = getCircle3P(q1, q2, p);
    }
  }
  return D;
}

function minDiskWithPoint(points: {x:number, y:number}[], q: {x:number, y:number}): CircleResult {
  let D = getCircle2P(points[0], q);
  for (let i = 1; i < points.length; i++) {
    const p = points[i];
    const dist = Math.sqrt((p.x - D.center.x)**2 + (p.y - D.center.y)**2);
    if (dist > D.radius + 1e-9) {
      D = minDiskWith2Points(points.slice(0, i), p, q);
    }
  }
  return D;
}

function welzl(points: {x:number, y:number}[]): CircleResult | null {
  if (points.length === 0) return null;
  if (points.length === 1) return { center: points[0], radius: 0 };
  const P = [...points].sort(() => Math.random() - 0.5);
  let D = getCircle2P(P[0], P[1]);
  for (let i = 2; i < P.length; i++) {
    const p = P[i];
    const dist = Math.sqrt((p.x - D.center.x)**2 + (p.y - D.center.y)**2);
    if (dist > D.radius + 1e-9) {
      D = minDiskWithPoint(P.slice(0, i), p);
    }
  }
  return D;
}

function MapEvents({ onMapClick }: { onMapClick: (lat: number, lng: number) => void }) {
  useMapEvents({
    click: (e) => onMapClick(e.latlng.lat, e.latlng.lng),
  });
  return null;
}

function clipRayToMercator(x: number, y: number, dx: number, dy: number): [number, number] {
  let t = 1e18;
  if (dx > 1e-9) t = Math.min(t, (MERCATOR_LIMIT - x) / dx);
  if (dx < -1e-9) t = Math.min(t, (-MERCATOR_LIMIT - x) / dx);
  if (dy > 1e-9) t = Math.min(t, (MERCATOR_LIMIT - y) / dy);
  if (dy < -1e-9) t = Math.min(t, (-MERCATOR_LIMIT - y) / dy);
  return [x + t * dx, y + t * dy];
}

// Utility to encode/decode state for URL
function encodeState(data: DataPoint[]): string {
  try {
    return btoa(JSON.stringify(data));
  } catch (e) {
    return '';
  }
}

function decodeState(encoded: string): DataPoint[] | null {
  try {
    return JSON.parse(atob(encoded));
  } catch (e) {
    return null;
  }
}

export default function App() {
  const [dataPoints, setDataPoints] = useState<DataPoint[]>(() => {
    // Priority 1: URL state
    const params = new URLSearchParams(window.location.search);
    const urlState = params.get('s');
    if (urlState) {
      const decoded = decodeState(urlState);
      if (decoded) return decoded;
    }

    // Priority 2: LocalStorage
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) {
      try {
        return JSON.parse(saved);
      } catch (e) {
        return [];
      }
    }
    return [];
  });

  const [activeInput, setActiveInput] = useState<{ id: string; field: 'p1' | 'p2' } | null>(null);

  // Sync to LocalStorage and URL
  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(dataPoints));
    
    const encoded = encodeState(dataPoints);
    const url = new URL(window.location.href);
    if (encoded) {
      url.searchParams.set('s', encoded);
    } else {
      url.searchParams.delete('s');
    }
    window.history.replaceState({}, '', url.toString());
  }, [dataPoints]);

  const getForwardRay = (p1_m: [number, number], p2_m: [number, number]) => {
    const dx = p2_m[0] - p1_m[0];
    const dy = p2_m[1] - p1_m[1];
    if (Math.abs(dx) < 1e-6 && Math.abs(dy) < 1e-6) return { x1: p1_m[0], y1: p1_m[1], x2: p1_m[0], y2: p1_m[1] };
    const end = clipRayToMercator(p1_m[0], p1_m[1], dx, dy);
    return { x1: p1_m[0], y1: p1_m[1], x2: end[0], y2: end[1] };
  };

  const results = useMemo(() => {
    if (dataPoints.length < 2) return null;
    const lines = dataPoints.map(dp => {
      const lat1 = parseFloat(dp.p1.lat);
      const lng1 = parseFloat(dp.p1.lng);
      if (isNaN(lat1) || isNaN(lng1)) return null;

      const p1_m = proj4(WGS84, WEB_MERCATOR, [lng1, lat1]) as [number, number];
      if (dp.type === 'line' && dp.p2) {
        const lat2 = parseFloat(dp.p2.lat);
        const lng2 = parseFloat(dp.p2.lng);
        if (isNaN(lat2) || isNaN(lng2)) return null;
        
        const p2_m = proj4(WGS84, WEB_MERCATOR, [lng2, lat2]) as [number, number];
        return getForwardRay(p1_m, p2_m);
      } else if (dp.type === 'azimuth' && dp.azimuth !== undefined) {
        const toRad = (d: number) => (d * Math.PI) / 180;
        const toDeg = (r: number) => (r * 180) / Math.PI;
        const R = 6371000;
        const d = 100000;
        const rLat1 = toRad(lat1);
        const rLon1 = toRad(lng1);
        const brng = toRad(dp.azimuth);
        const lat2 = Math.asin(Math.sin(rLat1) * Math.cos(d / R) + Math.cos(rLat1) * Math.sin(d / R) * Math.cos(brng));
        const lon2 = rLon1 + Math.atan2(Math.sin(brng) * Math.sin(d / R) * Math.cos(rLat1), Math.cos(d / R) - Math.sin(rLat1) * Math.sin(lat2));
        const p2_m = proj4(WGS84, WEB_MERCATOR, [toDeg(lon2), toDeg(lat2)]) as [number, number];
        return getForwardRay(p1_m, p2_m);
      }
      return null;
    }).filter(l => l !== null) as { x1: number; y1: number; x2: number; y2: number }[];

    if (lines.length < 2) return null;
    const intersections: { x: number; y: number }[] = [];
    for (let i = 0; i < lines.length; i++) {
      for (let j = i + 1; j < lines.length; j++) {
        const inter = intersectLinesPlanar([lines[i].x1, lines[i].y1], [lines[i].x2, lines[i].y2], [lines[j].x1, lines[j].y1], [lines[j].x2, lines[j].y2]);
        if (inter) intersections.push({ x: inter[0], y: inter[1] });
      }
    }
    if (intersections.length === 0) return null;
    if (intersections.length === 1) {
      const ll = proj4(WEB_MERCATOR, WGS84, [intersections[0].x, intersections[0].y]);
      return { type: 'point', point: { lat: ll[1], lng: ll[0] } };
    }
    const circle = welzl(intersections);
    if (!circle) return null;
    const centerLL = proj4(WEB_MERCATOR, WGS84, [circle.center.x, circle.center.y]);
    const scaleFactor = 1 / Math.cos(centerLL[1] * Math.PI / 180);
    const radiusMeters = circle.radius / scaleFactor;
    return {
      type: 'circle',
      center: { lat: centerLL[1], lng: centerLL[0] },
      radius: radiusMeters,
      intersections: intersections.map(p => {
        const ll = proj4(WEB_MERCATOR, WGS84, [p.x, p.y]);
        return { lat: ll[1], lng: ll[0] };
      })
    };
  }, [dataPoints]);

  const handleMapClick = (lat: number, lng: number) => {
    if (activeInput) {
      const dp = dataPoints.find(p => p.id === activeInput.id);
      if (dp) {
        if (activeInput.field === 'p1') {
          setDataPoints(dataPoints.map(p => p.id === dp.id ? { ...p, p1: { lat: lat.toString(), lng: lng.toString() } } : p));
        } else if (activeInput.field === 'p2') {
          setDataPoints(dataPoints.map(p => p.id === dp.id ? { ...p, p2: { lat: lat.toString(), lng: lng.toString() } } : p));
        }
      }
      setActiveInput(null);
    }
  };

  const updateCoord = (id: string, field: 'p1' | 'p2', axis: 'lat' | 'lng', value: string) => {
    setDataPoints(dataPoints.map(p => {
      if (p.id === id) {
        if (field === 'p1') {
          return { ...p, p1: { ...p.p1, [axis]: value } };
        } else if (field === 'p2' && p.p2) {
          return { ...p, p2: { ...p.p2, [axis]: value } };
        }
      }
      return p;
    }));
  };

  const handleMarkerDrag = useCallback((id: string, field: 'p1' | 'p2', e: L.DragEndEvent) => {
    const marker = e.target;
    const position = marker.getLatLng();
    setDataPoints(prev => prev.map(p => {
      if (p.id === id) {
        if (field === 'p1') {
          return { ...p, p1: { lat: position.lat.toString(), lng: position.lng.toString() } };
        } else if (field === 'p2' && p.p2) {
          return { ...p, p2: { lat: position.lat.toString(), lng: position.lng.toString() } };
        }
      }
      return p;
    }));
  }, []);

  const shareUrl = () => {
    const url = window.location.href;
    navigator.clipboard.writeText(url).then(() => {
      alert('URL with current points copied to clipboard!');
    });
  };

  return (
    <div className="app-container">
      <div className="sidebar">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <h2><Compass size={28} /> Triangulate</h2>
          <button className="share-btn" onClick={shareUrl} style={{ background: 'transparent', border: '1px solid #444', padding: '6px' }} title="Copy shareable URL">
             <Share2 size={18} />
          </button>
        </div>
        <p className="hint"><Info size={14} inline /> Points are saved in your browser and URL for sharing. Markers are draggable.</p>
        
        <div className="action-buttons">
          <button onClick={() => setDataPoints([...dataPoints, { id: Math.random().toString(36).substr(2, 9), type: 'line', p1: { lat: '0', lng: '0' }, p2: { lat: '0', lng: '0' } }])}>
            <Navigation size={18} /> Add Line
          </button>
          <button onClick={() => setDataPoints([...dataPoints, { id: Math.random().toString(36).substr(2, 9), type: 'azimuth', p1: { lat: '0', lng: '0' }, azimuth: 0 }])}>
            <Compass size={18} /> Add Azimuth
          </button>
        </div>

        <div className="data-list" style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          {dataPoints.map((dp, idx) => (
            <div key={dp.id} className="input-group">
              <div className="input-header">
                <span>{dp.type === 'line' ? 'Point-to-Point' : 'Point & Azimuth'} #{idx + 1}</span>
                <button className="danger" style={{ padding: '4px' }} onClick={() => setDataPoints(dataPoints.filter(p => p.id !== dp.id))}>
                  <Trash2 size={16} />
                </button>
              </div>
              
              <div className="input-row">
                <MapPin size={18} />
                <input type="text" value={dp.p1.lat} onChange={e => updateCoord(dp.id, 'p1', 'lat', e.target.value)} placeholder="Lat" />
                <input type="text" value={dp.p1.lng} onChange={e => updateCoord(dp.id, 'p1', 'lng', e.target.value)} placeholder="Lng" />
                <button 
                  onClick={() => setActiveInput({ id: dp.id, field: 'p1' })} 
                  className={activeInput?.id === dp.id && activeInput?.field === 'p1' ? 'active' : ''}
                >
                  {activeInput?.id === dp.id && activeInput?.field === 'p1' ? 'Click Map' : 'Set'}
                </button>
              </div>
              
              {dp.type === 'line' ? (
                <div className="input-row">
                  <MapPin size={18} />
                  <input type="text" value={dp.p2?.lat} onChange={e => updateCoord(dp.id, 'p2', 'lat', e.target.value)} placeholder="Lat" />
                  <input type="text" value={dp.p2?.lng} onChange={e => updateCoord(dp.id, 'p2', 'lng', e.target.value)} placeholder="Lng" />
                  <button 
                    onClick={() => setActiveInput({ id: dp.id, field: 'p2' })} 
                    className={activeInput?.id === dp.id && activeInput?.field === 'p2' ? 'active' : ''}
                  >
                    {activeInput?.id === dp.id && activeInput?.field === 'p2' ? 'Click Map' : 'Set'}
                  </button>
                </div>
              ) : (
                <div className="input-row">
                  <Navigation size={18} style={{ transform: 'rotate(45deg)' }} />
                  <input type="number" value={dp.azimuth} onChange={e => setDataPoints(dataPoints.map(p => p.id === dp.id ? { ...p, azimuth: parseFloat(e.target.value) || 0 } : p))} placeholder="Azimuth (0-360)" />
                  <div style={{ width: '70px', fontSize: '0.8rem', textAlign: 'center' }}>DEGREES</div>
                </div>
              )}
            </div>
          ))}
        </div>

        {results && (
          <div className="result-card">
            <h3><Target size={20} /> Results</h3>
            <div className="result-data">
              {results.type === 'point' ? (
                 <>
                   <span className="result-label">Intersection Point</span>
                   <div>Lat: {results.point?.lat.toFixed(6)}</div>
                   <div>Lng: {results.point?.lng.toFixed(6)}</div>
                 </>
              ) : (
                 <>
                   <span className="result-label">Minimum Enclosing Circle</span>
                   <div>Center: {results.center?.lat.toFixed(6)}, {results.center?.lng.toFixed(6)}</div>
                   <div>Radius: {results.radius?.toFixed(1)}m</div>
                   <div>Intersections Found: {results.intersections?.length}</div>
                 </>
              )}
            </div>
          </div>
        )}
      </div>

      <div className="map-container">
        <MapContainer center={[20, 0]} zoom={3} zoomControl={false}>
          <TileLayer 
            url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" 
            attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
          />
          <MapEvents onMapClick={handleMapClick} />
          {dataPoints.map(dp => {
             const lat1 = parseFloat(dp.p1.lat);
             const lng1 = parseFloat(dp.p1.lng);
             if (isNaN(lat1) || isNaN(lng1)) return null;

             const p1_m = proj4(WGS84, WEB_MERCATOR, [lng1, lat1]) as [number, number];
             let p2_m: [number, number] | null = null;
             if (dp.type === 'line' && dp.p2) {
                const lat2 = parseFloat(dp.p2.lat);
                const lng2 = parseFloat(dp.p2.lng);
                if (isNaN(lat2) || isNaN(lng2)) p2_m = null;
                else p2_m = proj4(WGS84, WEB_MERCATOR, [lng2, lat2]) as [number, number];
             } else if (dp.type === 'azimuth' && dp.azimuth !== undefined) {
                const toRad = (d: number) => (d * Math.PI) / 180;
                const toDeg = (r: number) => (r * 180) / Math.PI;
                const R = 6371000;
                const d = 100000;
                const rLat1 = toRad(lat1);
                const rLon1 = toRad(lng1);
                const brng = toRad(dp.azimuth);
                const lat2 = Math.asin(Math.sin(rLat1) * Math.cos(d / R) + Math.cos(rLat1) * Math.sin(d / R) * Math.cos(brng));
                const lon2 = rLon1 + Math.atan2(Math.sin(brng) * Math.sin(d / R) * Math.cos(rLat1), Math.cos(d / R) - Math.sin(rLat1) * Math.sin(lat2));
                p2_m = proj4(WGS84, WEB_MERCATOR, [toDeg(lon2), toDeg(lat2)]) as [number, number];
             }
             if (p2_m) {
                const ext = getForwardRay(p1_m, p2_m);
                const pt2 = proj4(WEB_MERCATOR, WGS84, [ext.x2, ext.y2]);
                return (
                  <React.Fragment key={dp.id}>
                    <Marker 
                      position={[lat1, lng1]} 
                      draggable={true}
                      eventHandlers={{ dragend: (e) => handleMarkerDrag(dp.id, 'p1', e) }}
                    />
                    {dp.type === 'line' && dp.p2 && !isNaN(parseFloat(dp.p2.lat)) && !isNaN(parseFloat(dp.p2.lng)) && (
                      <Marker 
                        position={[parseFloat(dp.p2.lat), parseFloat(dp.p2.lng)]} 
                        draggable={true}
                        eventHandlers={{ dragend: (e) => handleMarkerDrag(dp.id, 'p2', e) }}
                      />
                    )}
                    <Polyline 
                      positions={[[lat1, lng1], [pt2[1], pt2[0]]]} 
                      color={dp.type === 'line' ? '#3b82f6' : '#10b981'} 
                      dashArray={dp.type === 'azimuth' ? '10,10' : ''} 
                      weight={3}
                    />
                  </React.Fragment>
                );
             }
             return (
               <Marker 
                 key={dp.id} 
                 position={[lat1, lng1]} 
                 draggable={true}
                 eventHandlers={{ dragend: (e) => handleMarkerDrag(dp.id, 'p1', e) }}
               />
             );
          })}
          {results?.type === 'point' && results.point && (
            <Marker 
              position={[results.point.lat, results.point.lng]} 
              icon={L.divIcon({ 
                className: 'res-pt', 
                html: '<div style="background:#ef4444;width:14px;height:14px;border-radius:50%;border:3px solid white;box-shadow:0 0 10px rgba(239,68,68,0.5)"></div>', 
                iconSize: [14,14], 
                iconAnchor:[7,7] 
              })} 
            />
          )}
          {results?.type === 'circle' && results.center && (
            <>
              <Circle center={[results.center.lat, results.center.lng]} radius={results.radius} color="#ef4444" weight={2} fillOpacity={0.15} />
              {results.intersections?.map((p, i) => (
                <Marker 
                  key={i} 
                  position={[p.lat, p.lng]} 
                  icon={L.divIcon({ 
                    className: 'res-pt', 
                    html: '<div style="background:#ef4444;width:8px;height:8px;border-radius:50%;border:1px solid white"></div>', 
                    iconSize: [8,8], 
                    iconAnchor:[4,4] 
                  })} 
                />
              ))}
            </>
          )}
        </MapContainer>
      </div>
    </div>
  );
}
