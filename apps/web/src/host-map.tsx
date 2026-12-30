import { initials, locationImage, playerColorClass, portraitFor } from "./art";
import type { HostLocationView } from "./host-view";
import { IconMask, IconPin } from "./icons";

export interface ManorMapRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface ManorMapLayout {
  readonly width: number;
  readonly height: number;
  readonly rooms: ReadonlyMap<string, ManorMapRect>;
}

const MANOIR_WIDTH = 1400;
const MANOIR_HEIGHT = 820;
const MANOIR_RECTS: Record<string, ManorMapRect> = {
  bibliotheque: { x: 40, y: 270, width: 270, height: 340 },
  salon: { x: 440, y: 210, width: 300, height: 380 },
  cuisine: { x: 850, y: 50, width: 240, height: 230 },
  cave: { x: 850, y: 500, width: 240, height: 240 },
  bureau: { x: 1160, y: 180, width: 200, height: 250 },
  jardin: { x: 1160, y: 520, width: 200, height: 220 },
};
const GRID_COLUMNS = 3;
const GRID_MARGIN = 30;
const GRID_GAP = 30;
const GRID_CELL_WIDTH = 360;
const GRID_CELL_HEIGHT = 220;

export function buildManorMapLayout(locations: readonly { readonly id: string }[]): ManorMapLayout {
  if (
    locations.length > 0 &&
    locations.every((location) => Object.hasOwn(MANOIR_RECTS, location.id))
  ) {
    const rooms = new Map<string, ManorMapRect>();
    for (const location of locations) {
      const rect = MANOIR_RECTS[location.id];
      if (rect !== undefined) {
        rooms.set(location.id, rect);
      }
    }
    return { width: MANOIR_WIDTH, height: MANOIR_HEIGHT, rooms };
  }

  const rows = Math.max(1, Math.ceil(locations.length / GRID_COLUMNS));
  const width = GRID_MARGIN * 2 + GRID_COLUMNS * GRID_CELL_WIDTH + (GRID_COLUMNS - 1) * GRID_GAP;
  const height = GRID_MARGIN * 2 + rows * GRID_CELL_HEIGHT + (rows - 1) * GRID_GAP;
  const rooms = new Map<string, ManorMapRect>();
  locations.forEach((location, index) => {
    const column = index % GRID_COLUMNS;
    const row = Math.floor(index / GRID_COLUMNS);
    rooms.set(location.id, {
      x: GRID_MARGIN + column * (GRID_CELL_WIDTH + GRID_GAP),
      y: GRID_MARGIN + row * (GRID_CELL_HEIGHT + GRID_GAP),
      width: GRID_CELL_WIDTH,
      height: GRID_CELL_HEIGHT,
    });
  });
  return { width, height, rooms };
}

function percent(value: number, total: number): string {
  return `${(value / total) * 100}%`;
}

function centerOf(rect: ManorMapRect): { readonly x: number; readonly y: number } {
  return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
}

export interface HostMapProps {
  readonly locationViews: readonly HostLocationView[];
  readonly edges: readonly (readonly [string, string])[];
}

export function HostMap({ locationViews, edges }: HostMapProps) {
  const layout = buildManorMapLayout(locationViews);
  const visibleEdges = edges.filter(([from, to]) => {
    return from !== to && layout.rooms.has(from) && layout.rooms.has(to);
  });

  return (
    <div className="estate-map-wrap">
      <div className="estate-map-legend">
        <span className="estate-map-legend-item">
          <span
            className="estate-map-legend-swatch estate-map-legend-swatch--player"
            aria-hidden="true"
          />
          Joueurs
        </span>
        <span className="estate-map-legend-item">
          <span
            className="estate-map-legend-swatch estate-map-legend-swatch--suspect"
            aria-hidden="true"
          >
            <IconMask className="estate-map-legend-mask" />
          </span>
          Suspects
        </span>
      </div>
      <div className="estate-map-scroll">
        <div className="estate-map" style={{ aspectRatio: `${layout.width} / ${layout.height}` }}>
          <svg
            className="estate-map-links"
            viewBox={`0 0 ${layout.width} ${layout.height}`}
            preserveAspectRatio="none"
            aria-hidden="true"
            focusable="false"
          >
            {visibleEdges.map(([from, to]) => {
              const fromRect = layout.rooms.get(from);
              const toRect = layout.rooms.get(to);
              if (fromRect === undefined || toRect === undefined) {
                return null;
              }
              const start = centerOf(fromRect);
              const end = centerOf(toRect);
              return (
                <g key={`${from}-${to}`} data-edge={`${from}-${to}`}>
                  <line
                    className="estate-map-corridor"
                    x1={start.x}
                    y1={start.y}
                    x2={end.x}
                    y2={end.y}
                  />
                  <line
                    className="estate-map-corridor-line"
                    x1={start.x}
                    y1={start.y}
                    x2={end.x}
                    y2={end.y}
                  />
                </g>
              );
            })}
          </svg>
          {locationViews.map((location) => {
            const rect = layout.rooms.get(location.id);
            if (rect === undefined) {
              return null;
            }
            const image = locationImage(location.id);
            const neighborLabel =
              location.neighbors.length === 0
                ? "aucun"
                : location.neighbors.map((neighbor) => neighbor.name).join(", ");
            return (
              <article
                key={location.id}
                className="map-room"
                data-location={location.id}
                aria-label={`${location.name} — relié à : ${neighborLabel}`}
                style={{
                  left: percent(rect.x, layout.width),
                  top: percent(rect.y, layout.height),
                  width: percent(rect.width, layout.width),
                  height: percent(rect.height, layout.height),
                }}
              >
                {image === null ? (
                  <div className="map-room-image map-room-image--fallback" aria-hidden="true">
                    <IconPin className="icon icon--large" />
                  </div>
                ) : (
                  <img
                    className="map-room-image"
                    src={image}
                    alt=""
                    width={800}
                    height={600}
                    loading="lazy"
                    decoding="async"
                  />
                )}
                <div className="map-room-scrim" aria-hidden="true" />
                <div className="map-room-content">
                  <h3>{location.name}</h3>
                  <p className="map-room-description">{location.description}</p>
                  {location.players.length > 0 || location.suspects.length > 0 ? (
                    <div className="map-room-tokens">
                      {location.players.map((player) => (
                        <span
                          key={player.id}
                          role="img"
                          className={`map-token map-token--player ${playerColorClass(player.id)}${
                            player.connected ? "" : " map-token--absent"
                          }`}
                          aria-label={`${player.label}, joueur${
                            player.connected ? "" : ", absent"
                          }`}
                        >
                          <span className="monogram monogram--sm" aria-hidden="true">
                            {initials(player.label)}
                          </span>
                          <span className="map-token-label">
                            {player.label}
                            {player.connected ? "" : " (absent)"}
                          </span>
                        </span>
                      ))}
                      {location.suspects.map((suspect) => {
                        const portrait = portraitFor(suspect.id) ?? portraitFor(suspect.name);
                        return (
                          <span
                            key={suspect.id}
                            role="img"
                            className="map-token map-token--suspect"
                            aria-label={`${suspect.name}, suspect`}
                          >
                            {portrait === null ? (
                              <span
                                className="map-token-portrait map-token-portrait--fallback"
                                aria-hidden="true"
                              >
                                {initials(suspect.name)}
                              </span>
                            ) : (
                              <img
                                className="map-token-portrait"
                                src={portrait}
                                alt=""
                                width={512}
                                height={512}
                                loading="lazy"
                                decoding="async"
                              />
                            )}
                            <span className="map-token-label">{suspect.name}</span>
                            <IconMask className="map-token-mask" />
                          </span>
                        );
                      })}
                    </div>
                  ) : null}
                  {location.discoveredPois.length > 0 ? (
                    <p className="map-room-pois">
                      {location.discoveredPois.map((poi) => poi.name).join(" · ")}
                    </p>
                  ) : null}
                </div>
              </article>
            );
          })}
        </div>
      </div>
    </div>
  );
}
