import type { HostRecord, ProjectRecord } from "~~/shared/types";

export interface TextRange {
  start: number;
  end: number;
}

export interface ProjectSearchResult {
  project: ProjectRecord;
  host: HostRecord;
  score: number;
  nameRanges: TextRange[];
  pathRanges: TextRange[];
}

interface FieldMatch {
  score: number;
  ranges: TextRange[];
}

const FIELD_BASE_SCORE = {
  name: 0,
  path: 10,
  host: 20,
} as const;

export function searchProjects(
  query: string,
  projects: readonly ProjectRecord[],
  hosts: readonly HostRecord[],
): ProjectSearchResult[] {
  const tokens = normalizeQuery(query);
  if (tokens.length === 0) return [];

  const hostsById = new Map(hosts.map((host) => [host.id, host]));
  const results: ProjectSearchResult[] = [];

  for (const project of projects) {
    const host = hostsById.get(project.hostId);
    if (!host) continue;

    const match = matchProject(project, host, tokens);
    if (match) results.push({ project, host, ...match });
  }

  return results.toSorted((left, right) => {
    if (left.score !== right.score) return left.score - right.score;
    const byUpdatedAt = right.project.updatedAt.localeCompare(left.project.updatedAt);
    if (byUpdatedAt !== 0) return byUpdatedAt;
    return left.project.name.localeCompare(right.project.name);
  });
}

function matchProject(project: ProjectRecord, host: HostRecord, tokens: readonly string[]) {
  const lowerName = project.name.toLocaleLowerCase();
  const lowerPath = project.remotePath.toLocaleLowerCase();
  const lowerHost = host.name.toLocaleLowerCase();
  let score = 0;
  const nameRanges: TextRange[] = [];
  const pathRanges: TextRange[] = [];

  for (const token of tokens) {
    const nameMatch = matchField(project.name, lowerName, token, FIELD_BASE_SCORE.name);
    const pathMatch = matchField(project.remotePath, lowerPath, token, FIELD_BASE_SCORE.path);
    const hostMatch = matchField(host.name, lowerHost, token, FIELD_BASE_SCORE.host);
    const bestScore = Math.min(
      nameMatch?.score ?? Number.POSITIVE_INFINITY,
      pathMatch?.score ?? Number.POSITIVE_INFINITY,
      hostMatch?.score ?? Number.POSITIVE_INFINITY,
    );

    if (!Number.isFinite(bestScore)) return null;

    score += bestScore;
    if (nameMatch) nameRanges.push(...nameMatch.ranges);
    if (pathMatch) pathRanges.push(...pathMatch.ranges);
  }

  return {
    score,
    nameRanges: mergeRanges(nameRanges),
    pathRanges: mergeRanges(pathRanges),
  };
}

function normalizeQuery(query: string) {
  return query
    .trim()
    .split(/\s+/u)
    .filter(Boolean)
    .map((token) => token.toLocaleLowerCase());
}

function matchField(
  value: string,
  lowerValue: string,
  token: string,
  baseScore: number,
): FieldMatch | null {
  const index = lowerValue.indexOf(token);
  if (index >= 0) {
    const exact = lowerValue === token;
    const prefix = index === 0;
    return {
      score: baseScore + (exact ? 0 : prefix ? 2 : 5 + Math.min(index, 50)),
      ranges:
        lowerValue.length === value.length ? [{ start: index, end: index + token.length }] : [],
    };
  }

  const fuzzy = fuzzyMatch(lowerValue, token);
  if (!fuzzy) return null;

  return {
    score: baseScore + 30 + fuzzy.gap,
    ranges: lowerValue.length === value.length ? fuzzy.ranges : [],
  };
}

function fuzzyMatch(lowerValue: string, token: string) {
  let position = 0;
  const ranges: TextRange[] = [];

  for (const character of token) {
    const index = lowerValue.indexOf(character, position);
    if (index < 0) return null;

    const previous = ranges.at(-1);
    if (previous && previous.end === index) previous.end = index + 1;
    else ranges.push({ start: index, end: index + 1 });

    position = index + 1;
  }

  return {
    ranges,
    gap: Math.max(0, ranges.at(-1)!.end - ranges[0]!.start - token.length),
  };
}

function mergeRanges(ranges: TextRange[]) {
  if (ranges.length < 2) return ranges;

  const sorted = ranges.toSorted((left, right) => left.start - right.start || left.end - right.end);
  const merged: TextRange[] = [sorted[0]!];

  for (const range of sorted.slice(1)) {
    const previous = merged.at(-1)!;
    if (range.start <= previous.end) previous.end = Math.max(previous.end, range.end);
    else merged.push(range);
  }

  return merged;
}
