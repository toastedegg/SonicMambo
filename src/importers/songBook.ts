export type DrumDirection = {
  feel?: 'driving' | 'half-time' | 'shuffle' | 'straight';
  energy?: number;
  fill?: 'toms' | 'snare' | 'none';
  kick?: string;
  snare?: string;
  hats?: string;
};

export type SongBook = {
  version: 1;
  id: string;
  title: string;
  artist: string;
  category?: string;
  kind?: 'song' | 'scale' | 'technique';
  xml: string;
  islands: {
    id: string;
    name: string;
    description: string;
    scale: string;
    parts: number[];
    drums?: DrumDirection;
  }[];
};

type SongBookIsland = SongBook['islands'][number];

const MAX_INPUT_BYTES = 3 * 1024 * 1024;
const MAX_SLUG_LENGTH = 64;
const MAX_TITLE_LENGTH = 200;
const MAX_ARTIST_LENGTH = 200;
const MAX_ISLAND_NAME_LENGTH = 120;
const MAX_DESCRIPTION_LENGTH = 2000;
const MAX_SCALE_LENGTH = 64;
const MIN_ISLANDS = 1;
const MAX_ISLANDS = 30;
const MIN_PARTS = 1;
const MAX_PARTS = 4;
const MIN_PART_INDEX = 0;
const MAX_PART_INDEX = 127;

const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const ROOT_KEYS = ['version', 'id', 'title', 'artist', 'xml', 'islands'] as const;
const ROOT_KEY_SET = new Set<string>([...ROOT_KEYS, 'category', 'kind']);

const ISLAND_KEYS = ['id', 'name', 'description', 'scale', 'parts'] as const;
const ISLAND_KEY_SET = new Set<string>([...ISLAND_KEYS, 'drums']);

const DRUM_KEYS = [] as const;
const DRUM_KEY_SET = new Set<string>(['feel', 'energy', 'fill', 'kick', 'snare', 'hats']);
const DRUM_FEELS = new Set(['driving', 'half-time', 'shuffle', 'straight']);
const DRUM_FILLS = new Set(['toms', 'snare', 'none']);
const DRUM_GRID_LENGTH = 16;
const DRUM_GRID_PATTERN = /^[.xXg]{16}$/;
const MIN_DRUM_ENERGY = 1;
const MAX_DRUM_ENERGY = 100;

function assertWithinMaxBytes(value: string, label: string): void {
  if (value.length > MAX_INPUT_BYTES) {
    throw new Error(`${label} exceeds maximum size of ${MAX_INPUT_BYTES} bytes`);
  }
  if (value.length * 3 > MAX_INPUT_BYTES && new TextEncoder().encode(value).byteLength > MAX_INPUT_BYTES) {
    throw new Error(`${label} exceeds maximum size of ${MAX_INPUT_BYTES} bytes`);
  }
}

function assertPlainObject(
  value: unknown,
  allowedKeys: readonly string[],
  allowedKeySet: Set<string>,
  label: string,
): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error(`${label} must be a plain object`);
  }
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) {
    throw new Error(`${label} must be a plain object`);
  }

  const record = value as Record<string, unknown>;
  const keys = Object.keys(record);
  for (const key of keys) {
    if (!allowedKeySet.has(key)) {
      throw new Error(`${label} contains unexpected property "${key}"`);
    }
  }
  for (const key of allowedKeys) {
    if (!Object.prototype.hasOwnProperty.call(record, key)) {
      throw new Error(`${label} is missing required property "${key}"`);
    }
  }
  return record;
}

function assertSlug(value: unknown, label: string): string {
  if (typeof value !== 'string') {
    throw new Error(`${label} must be a string`);
  }
  if (value.length === 0 || value.length > MAX_SLUG_LENGTH) {
    throw new Error(`${label} must be between 1 and ${MAX_SLUG_LENGTH} characters`);
  }
  if (!SLUG_PATTERN.test(value)) {
    throw new Error(
      `${label} must be a lowercase kebab-case slug containing only a-z, 0-9, and single hyphens`,
    );
  }
  return value;
}

function assertBoundedString(
  value: unknown,
  label: string,
  maxLength: number,
  options: { allowEmpty: boolean; allowMultiline?: boolean },
): string {
  if (typeof value !== 'string') {
    throw new Error(`${label} must be a string`);
  }
  if (value.length > maxLength) {
    throw new Error(`${label} must be at most ${maxLength} characters`);
  }
  if (!options.allowEmpty && value.trim().length === 0) {
    throw new Error(`${label} must not be empty`);
  }
  if (options.allowEmpty && value.length > 0 && value.trim().length === 0) {
    throw new Error(`${label} must not contain only whitespace`);
  }
  if (
    Array.from(value).some((c) => {
      const code = c.charCodeAt(0);
      return code === 127 || (code < 32 && !(options.allowMultiline && [9, 10, 13].includes(code)));
    })
  ) {
    throw new Error(`${label} contains invalid control characters`);
  }
  return value;
}

function assertXml(value: unknown): string {
  if (typeof value !== 'string') {
    throw new Error('xml must be a string');
  }
  if (value.trim().length === 0) {
    throw new Error('xml must not be empty');
  }
  assertWithinMaxBytes(value, 'xml');
  return value;
}

function validateParts(value: unknown, label: string): number[] {
  if (!Array.isArray(value)) {
    throw new Error(`${label} must be an array`);
  }
  if (value.length < MIN_PARTS || value.length > MAX_PARTS) {
    throw new Error(`${label} must contain between ${MIN_PARTS} and ${MAX_PARTS} part indices`);
  }

  const seen = new Set<number>();
  const parts: number[] = [];
  for (let i = 0; i < value.length; i += 1) {
    const partLabel = `${label}[${i}]`;
    if (!(i in value)) {
      throw new Error(`${partLabel} must be an integer between ${MIN_PART_INDEX} and ${MAX_PART_INDEX}`);
    }
    const part: unknown = value[i];
    if (typeof part !== 'number' || !Number.isInteger(part)) {
      throw new Error(`${partLabel} must be an integer between ${MIN_PART_INDEX} and ${MAX_PART_INDEX}`);
    }
    if (part < MIN_PART_INDEX || part > MAX_PART_INDEX) {
      throw new Error(`${partLabel} must be between ${MIN_PART_INDEX} and ${MAX_PART_INDEX}`);
    }
    const normalized = part === 0 ? 0 : part;
    if (seen.has(normalized)) {
      throw new Error(`${partLabel} duplicates part index ${normalized}`);
    }
    seen.add(normalized);
    parts.push(normalized);
  }

  return parts;
}

function assertDrumGrid(value: unknown, label: string): string {
  if (typeof value !== 'string') {
    throw new Error(`${label} must be a string`);
  }
  if (value.length !== DRUM_GRID_LENGTH) {
    throw new Error(`${label} must be exactly ${DRUM_GRID_LENGTH} characters`);
  }
  if (!DRUM_GRID_PATTERN.test(value)) {
    throw new Error(`${label} must contain only '.', 'x', 'X', or 'g'`);
  }
  return value;
}

export function validateDrums(value: unknown, label = 'drums'): DrumDirection {
  const record = assertPlainObject(value, DRUM_KEYS, DRUM_KEY_SET, label);
  const drums: DrumDirection = {};

  if (record.feel !== undefined) {
    if (typeof record.feel !== 'string' || !DRUM_FEELS.has(record.feel)) {
      throw new Error(`${label}.feel must be one of "driving", "half-time", "shuffle", or "straight"`);
    }
    drums.feel = record.feel as DrumDirection['feel'];
  }

  if (record.energy !== undefined) {
    if (
      typeof record.energy !== 'number' ||
      !Number.isInteger(record.energy) ||
      record.energy < MIN_DRUM_ENERGY ||
      record.energy > MAX_DRUM_ENERGY
    ) {
      throw new Error(`${label}.energy must be an integer between ${MIN_DRUM_ENERGY} and ${MAX_DRUM_ENERGY}`);
    }
    drums.energy = record.energy;
  }

  if (record.fill !== undefined) {
    if (typeof record.fill !== 'string' || !DRUM_FILLS.has(record.fill)) {
      throw new Error(`${label}.fill must be one of "toms", "snare", or "none"`);
    }
    drums.fill = record.fill as DrumDirection['fill'];
  }

  if (record.kick !== undefined) {
    drums.kick = assertDrumGrid(record.kick, `${label}.kick`);
  }
  if (record.snare !== undefined) {
    drums.snare = assertDrumGrid(record.snare, `${label}.snare`);
  }
  if (record.hats !== undefined) {
    drums.hats = assertDrumGrid(record.hats, `${label}.hats`);
  }

  return drums;
}

function validateIsland(value: unknown, index: number, seenIds: Set<string>): SongBookIsland {
  const label = `islands[${index}]`;
  const record = assertPlainObject(value, ISLAND_KEYS, ISLAND_KEY_SET, label);

  const id = assertSlug(record.id, `${label}.id`);
  if (seenIds.has(id)) {
    throw new Error(`${label}.id duplicates island id "${id}"`);
  }
  seenIds.add(id);

  const name = assertBoundedString(record.name, `${label}.name`, MAX_ISLAND_NAME_LENGTH, {
    allowEmpty: false,
  });
  const description = assertBoundedString(
    record.description,
    `${label}.description`,
    MAX_DESCRIPTION_LENGTH,
    { allowEmpty: true, allowMultiline: true },
  );
  const scale = assertBoundedString(record.scale, `${label}.scale`, MAX_SCALE_LENGTH, {
    allowEmpty: false,
  });
  const parts = validateParts(record.parts, `${label}.parts`);
  const drums = record.drums === undefined ? undefined : validateDrums(record.drums, `${label}.drums`);

  return {
    id,
    name,
    description,
    scale,
    parts,
    ...(drums !== undefined ? { drums } : {}),
  };
}

function validateSongBook(value: unknown): SongBook {
  const record = assertPlainObject(value, ROOT_KEYS, ROOT_KEY_SET, 'SongBook');

  if (record.version !== 1) {
    throw new Error('version must be 1');
  }

  const id = assertSlug(record.id, 'id');
  const title = assertBoundedString(record.title, 'title', MAX_TITLE_LENGTH, {
    allowEmpty: false,
  });
  const artist = assertBoundedString(record.artist, 'artist', MAX_ARTIST_LENGTH, {
    allowEmpty: true,
  });
  const xml = assertXml(record.xml);

  if (!Array.isArray(record.islands)) {
    throw new Error('islands must be an array');
  }
  if (record.islands.length < MIN_ISLANDS || record.islands.length > MAX_ISLANDS) {
    throw new Error(`islands must contain between ${MIN_ISLANDS} and ${MAX_ISLANDS} items`);
  }

  const seenIslandIds = new Set<string>();
  const islands: SongBookIsland[] = [];
  for (let i = 0; i < record.islands.length; i += 1) {
    if (!(i in record.islands)) {
      throw new Error(`islands[${i}] must be a plain object`);
    }
    islands.push(validateIsland(record.islands[i], i, seenIslandIds));
  }

  const category =
    record.category === undefined
      ? undefined
      : assertBoundedString(record.category, 'category', 50, { allowEmpty: false }).trim();
  const kind = record.kind;
  if (kind !== undefined && kind !== 'song' && kind !== 'scale' && kind !== 'technique')
    throw new Error('Course kind must be song, scale or technique.');
  return {
    version: 1,
    id,
    title,
    artist,
    xml,
    islands,
    ...(category ? { category } : {}),
    ...(kind ? { kind } : {}),
  };
}

export function parseSongBook(text: string): SongBook {
  if (typeof text !== 'string') {
    throw new Error('Input must be a string');
  }
  assertWithinMaxBytes(text, 'Input');
  if (text.trim().length === 0) {
    throw new Error('Input must not be empty');
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`Invalid JSON: ${message}`);
  }

  return validateSongBook(parsed);
}

export function serializeSongBook(book: SongBook): string {
  const validated = validateSongBook(book);
  const serialized = JSON.stringify(validated);
  assertWithinMaxBytes(serialized, 'Serialized SongBook');
  return serialized;
}
