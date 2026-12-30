export const UNREACHABLE = 1_000_000;

/**
 * Indique si deux lieux sont reliés par une arête directe du graphe non orienté.
 * Retourne false pour un lieu identique, une boucle ou une arête inconnue.
 */
export function areAdjacent(
  edges: readonly (readonly [string, string])[],
  from: string,
  to: string,
): boolean {
  if (from === to) {
    return false;
  }
  for (const [first, second] of edges) {
    if (first === second) {
      continue;
    }
    if ((first === from && second === to) || (first === to && second === from)) {
      return true;
    }
  }
  return false;
}

export interface TravelInfo {
  locationIds: string[];
  indexById: Map<string, number>;
  adjacency: number[][];
  distances: number[][];
  connected: boolean;
  tourCosts: number[];
}

export function buildTravelInfo(
  locationIds: readonly string[],
  edges: readonly (readonly [string, string])[],
  startLocationId: string,
): TravelInfo {
  const ids = [...locationIds];
  const indexById = new Map<string, number>();
  for (let index = 0; index < ids.length; index += 1) {
    const id = ids[index];
    if (id !== undefined) {
      indexById.set(id, index);
    }
  }
  const count = ids.length;
  const adjacency: number[][] = Array.from({ length: count }, () => []);
  for (const edge of edges) {
    const firstId = edge[0];
    const secondId = edge[1];
    const first = indexById.get(firstId);
    const second = indexById.get(secondId);
    if (first === undefined || second === undefined || first === second) {
      continue;
    }
    const firstNeighbors = adjacency[first];
    const secondNeighbors = adjacency[second];
    if (firstNeighbors !== undefined && !firstNeighbors.includes(second)) {
      firstNeighbors.push(second);
    }
    if (secondNeighbors !== undefined && !secondNeighbors.includes(first)) {
      secondNeighbors.push(first);
    }
  }
  for (const neighbors of adjacency) {
    neighbors.sort((left, right) => left - right);
  }

  const distances: number[][] = Array.from({ length: count }, () =>
    Array.from({ length: count }, () => UNREACHABLE),
  );
  for (let source = 0; source < count; source += 1) {
    const row = distances[source];
    if (row === undefined) {
      continue;
    }
    row[source] = 0;
    const queue: number[] = [source];
    let head = 0;
    while (head < queue.length) {
      const current = queue[head];
      head += 1;
      if (current === undefined) {
        continue;
      }
      const currentDistance = distances[source]?.[current] ?? UNREACHABLE;
      const neighbors = adjacency[current] ?? [];
      for (const neighbor of neighbors) {
        if ((distances[source]?.[neighbor] ?? UNREACHABLE) >= UNREACHABLE) {
          const neighborRow = distances[source];
          if (neighborRow !== undefined) {
            neighborRow[neighbor] = currentDistance + 1;
            queue.push(neighbor);
          }
        }
      }
    }
  }

  let connected = true;
  for (let source = 0; source < count; source += 1) {
    for (let target = 0; target < count; target += 1) {
      if ((distances[source]?.[target] ?? UNREACHABLE) >= UNREACHABLE) {
        connected = false;
      }
    }
  }

  const startIndex = indexById.get(startLocationId) ?? 0;
  const tourCosts = buildClosedTourTable(count, startIndex, distances);

  return {
    locationIds: ids,
    indexById,
    adjacency,
    distances,
    connected,
    tourCosts,
  };
}

function buildClosedTourTable(
  count: number,
  startIndex: number,
  distances: readonly (readonly number[])[],
): number[] {
  const others: number[] = [];
  for (let index = 0; index < count; index += 1) {
    if (index !== startIndex) {
      others.push(index);
    }
  }
  const otherCount = others.length;
  const subsetCount = 1 << otherCount;
  const dp: number[][] = Array.from({ length: subsetCount }, () =>
    Array.from({ length: otherCount }, () => UNREACHABLE),
  );

  const distanceAt = (from: number, to: number): number => distances[from]?.[to] ?? UNREACHABLE;

  for (let position = 0; position < otherCount; position += 1) {
    const node = others[position];
    if (node === undefined) {
      continue;
    }
    const distance = distanceAt(startIndex, node);
    const row = dp[1 << position];
    if (row !== undefined && distance < UNREACHABLE) {
      row[position] = distance;
    }
  }

  for (let mask = 1; mask < subsetCount; mask += 1) {
    const row = dp[mask];
    if (row === undefined) {
      continue;
    }
    for (let last = 0; last < otherCount; last += 1) {
      if ((mask & (1 << last)) === 0) {
        continue;
      }
      const current = row[last] ?? UNREACHABLE;
      const lastNode = others[last];
      if (current >= UNREACHABLE || lastNode === undefined) {
        continue;
      }
      for (let next = 0; next < otherCount; next += 1) {
        if ((mask & (1 << next)) !== 0) {
          continue;
        }
        const nextNode = others[next];
        if (nextNode === undefined) {
          continue;
        }
        const leg = distanceAt(lastNode, nextNode);
        if (leg >= UNREACHABLE) {
          continue;
        }
        const candidate = current + leg;
        const nextMask = mask | (1 << next);
        const nextRow = dp[nextMask];
        if (nextRow !== undefined && candidate < (nextRow[next] ?? UNREACHABLE)) {
          nextRow[next] = candidate;
        }
      }
    }
  }

  const nonStartTour = new Array<number>(subsetCount).fill(UNREACHABLE);
  nonStartTour[0] = 0;
  for (let mask = 1; mask < subsetCount; mask += 1) {
    const row = dp[mask];
    if (row === undefined) {
      continue;
    }
    let best = UNREACHABLE;
    for (let last = 0; last < otherCount; last += 1) {
      if ((mask & (1 << last)) === 0) {
        continue;
      }
      const current = row[last] ?? UNREACHABLE;
      const lastNode = others[last];
      if (current >= UNREACHABLE || lastNode === undefined) {
        continue;
      }
      const back = distanceAt(lastNode, startIndex);
      if (back >= UNREACHABLE) {
        continue;
      }
      const total = current + back;
      if (total < best) {
        best = total;
      }
    }
    nonStartTour[mask] = best;
  }

  const fullCount = 1 << count;
  const table = new Array<number>(fullCount).fill(UNREACHABLE);
  for (let fullMask = 0; fullMask < fullCount; fullMask += 1) {
    let subsetMask = 0;
    for (let position = 0; position < otherCount; position += 1) {
      const node = others[position];
      if (node !== undefined && (fullMask & (1 << node)) !== 0) {
        subsetMask |= 1 << position;
      }
    }
    table[fullMask] = nonStartTour[subsetMask] ?? UNREACHABLE;
  }
  return table;
}
