import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  parseSongBook,
  serializeSongBook,
  type DrumDirection,
  type SongBook,
} from '../src/importers/songBook.ts';

const MAX_BYTES = 3 * 1024 * 1024;

function makeBook(overrides: Partial<SongBook> = {}): SongBook {
  return {
    version: 1,
    id: 'sample-song-1',
    title: 'Autumn Waltz',
    artist: 'Example Composer',
    xml: '<?xml version="1.0" encoding="UTF-8"?>\n<score-partwise version="4.0"><part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list></score-partwise>',
    islands: [
      {
        id: 'intro',
        name: 'Intro',
        description: 'Gentle opening phrase.\nPlay softly.',
        scale: 'C major',
        parts: [0, 1],
      },
    ],
    ...overrides,
  };
}

describe('songBook import/export', () => {
  it('round-trips a valid SongBook with literal XML intact', () => {
    const xml =
      '<?xml version="1.0"?>\n<!-- comment -->\n<not-validated attr="a&amp;b"><![CDATA[raw text]]></not-validated>\r\n';
    const book = makeBook({
      xml,
      artist: '',
      islands: [
        {
          id: 'sample-song-1',
          name: 'Verse',
          description: '',
          scale: 'A minor',
          parts: [0, 127],
        },
        {
          id: 'chorus-2',
          name: 'Chorus',
          description: 'Line 1\twith tab\nLine 2',
          scale: 'D dorian',
          parts: [0, 2, 3, 4],
        },
      ],
    });

    const json = serializeSongBook(book);
    const parsed = parseSongBook(json);
    assert.deepStrictEqual(parsed, book);
    assert.strictEqual(parsed.xml, xml);
  });

  it('does not parse XML content', () => {
    const malformedXml = '<broken><xml>not closed && "quotes"';
    const book = makeBook({ xml: malformedXml });
    const parsed = parseSongBook(serializeSongBook(book));
    assert.strictEqual(parsed.xml, malformedXml);
  });

  it('returns cloned objects without aliasing', () => {
    const book = makeBook();
    const parsed = parseSongBook(serializeSongBook(book));
    parsed.islands[0].parts.push(99);
    assert.deepStrictEqual(book.islands[0].parts, [0, 1]);
  });

  it('rejects invalid JSON, empty input, and non-string input', () => {
    assert.throws(() => parseSongBook(''), /empty/i);
    assert.throws(() => parseSongBook('   \n\t  '), /empty/i);
    assert.throws(() => parseSongBook('{bad json'), /Invalid JSON/i);
    assert.throws(() => parseSongBook(null as unknown as string), /string/i);
    assert.throws(() => parseSongBook('[]'), /plain object/i);
    assert.throws(() => parseSongBook('null'), /plain object/i);
  });

  it('enforces version === 1', () => {
    for (const badVersion of [0, 2, 1.5, '1', true, null]) {
      const input = makeBook() as unknown as Record<string, unknown>;
      input.version = badVersion;
      assert.throws(() => parseSongBook(JSON.stringify(input)), /version/i);
      assert.throws(() => serializeSongBook(input as unknown as SongBook), /version/i);
    }
  });

  it('enforces safe short kebab-case slugs for book and island ids', () => {
    const validSlugs = ['a', '0', 'song-1', 'a'.repeat(64)];
    for (const id of validSlugs) {
      const book = makeBook({
        id,
        islands: [{ ...makeBook().islands[0], id }],
      });
      assert.strictEqual(parseSongBook(serializeSongBook(book)).id, id);
    }

    const invalidSlugs = [
      '',
      'Song-1',
      'song_1',
      '-song',
      'song-',
      'song--1',
      'song 1',
      '../song',
      'song.xml',
      'café',
      'a'.repeat(65),
    ];
    for (const badId of invalidSlugs) {
      assert.throws(() => serializeSongBook(makeBook({ id: badId })), /id/i);
      assert.throws(
        () => serializeSongBook(makeBook({ islands: [{ ...makeBook().islands[0], id: badId }] })),
        /islands\[0\]\.id/i,
      );
    }
  });

  it('enforces unique island ids and 1..30 islands', () => {
    assert.throws(() => serializeSongBook(makeBook({ islands: [] })), /between 1 and 30/i);

    const thirty = Array.from({ length: 30 }, (_, i) => ({
      id: `island-${i}`,
      name: `Island ${i}`,
      description: '',
      scale: 'C major',
      parts: [i % 128],
    }));
    assert.strictEqual(parseSongBook(serializeSongBook(makeBook({ islands: thirty }))).islands.length, 30);

    const thirtyOne = [
      ...thirty,
      { id: 'island-30', name: 'Extra', description: '', scale: 'C major', parts: [0] },
    ];
    assert.throws(() => serializeSongBook(makeBook({ islands: thirtyOne })), /between 1 and 30/i);

    const duplicateIds = [
      { id: 'dup', name: 'First', description: '', scale: 'C major', parts: [0] },
      { id: 'dup', name: 'Second', description: '', scale: 'G major', parts: [1] },
    ];
    assert.throws(
      () => serializeSongBook(makeBook({ islands: duplicateIds })),
      /duplicates island id "dup"/i,
    );
  });

  it('enforces 1..4 distinct integer part indices in 0..127', () => {
    const validParts = [[0], [127], [0, 1, 2, 127]];
    for (const parts of validParts) {
      const book = makeBook({
        islands: [{ ...makeBook().islands[0], parts }],
      });
      assert.deepStrictEqual(parseSongBook(serializeSongBook(book)).islands[0].parts, parts);
    }

    // Normalizes -0 to 0
    const withNegZero = makeBook({
      islands: [{ ...makeBook().islands[0], parts: [-0] }],
    });
    assert.strictEqual(
      Object.is(
        serializeSongBook(withNegZero) && parseSongBook(serializeSongBook(withNegZero)).islands[0].parts[0],
        0,
      ),
      true,
    );

    const invalidParts: unknown[] = [
      [],
      [0, 1, 2, 3, 4],
      [2, 2],
      [-1],
      [128],
      [1.5],
      [Number.NaN],
      [Number.POSITIVE_INFINITY],
      ['0'],
      '0',
    ];
    for (const parts of invalidParts) {
      const book = makeBook({
        islands: [{ ...makeBook().islands[0], parts: parts as number[] }],
      });
      assert.throws(() => serializeSongBook(book), /parts/i);
    }

    const sparse: number[] = [];
    sparse.length = 2;
    sparse[0] = 1;
    assert.throws(
      () => serializeSongBook(makeBook({ islands: [{ ...makeBook().islands[0], parts: sparse }] })),
      /parts\[1\]/i,
    );
  });

  it('enforces string limits and control character rules', () => {
    assert.throws(() => serializeSongBook(makeBook({ title: '' })), /title/i);
    assert.throws(() => serializeSongBook(makeBook({ title: '   ' })), /title/i);
    assert.throws(() => serializeSongBook(makeBook({ title: 'a'.repeat(201) })), /title/i);
    assert.throws(() => serializeSongBook(makeBook({ title: 'Line1\nLine2' })), /title/i);

    assert.throws(() => serializeSongBook(makeBook({ artist: '   ' })), /artist/i);
    assert.throws(() => serializeSongBook(makeBook({ artist: 'a'.repeat(201) })), /artist/i);
    assert.throws(() => serializeSongBook(makeBook({ artist: 'Bad\u0000Name' })), /artist/i);

    assert.throws(() => serializeSongBook(makeBook({ xml: '' })), /xml/i);
    assert.throws(() => serializeSongBook(makeBook({ xml: '  \n  ' })), /xml/i);

    assert.throws(
      () => serializeSongBook(makeBook({ islands: [{ ...makeBook().islands[0], name: '' }] })),
      /name/i,
    );
    assert.throws(
      () => serializeSongBook(makeBook({ islands: [{ ...makeBook().islands[0], name: 'a'.repeat(121) }] })),
      /name/i,
    );
    assert.throws(
      () =>
        serializeSongBook(
          makeBook({
            islands: [{ ...makeBook().islands[0], description: 'a'.repeat(2001) }],
          }),
        ),
      /description/i,
    );
    assert.throws(
      () =>
        serializeSongBook(
          makeBook({
            islands: [{ ...makeBook().islands[0], description: 'bad\u0007bell' }],
          }),
        ),
      /description/i,
    );
    assert.throws(
      () => serializeSongBook(makeBook({ islands: [{ ...makeBook().islands[0], scale: '' }] })),
      /scale/i,
    );
    assert.throws(
      () => serializeSongBook(makeBook({ islands: [{ ...makeBook().islands[0], scale: 'a'.repeat(65) }] })),
      /scale/i,
    );
  });

  it('rejects unknown, missing, and prototype-polluting properties', () => {
    const withExtra = { ...makeBook(), extra: 123 };
    assert.throws(() => parseSongBook(JSON.stringify(withExtra)), /unexpected property "extra"/i);

    const withProto =
      '{"version":1,"id":"s","title":"T","artist":"","xml":"<x/>","islands":[{"id":"i","name":"N","description":"","scale":"C","parts":[0]}],"__proto__":{"polluted":true}}';
    assert.throws(() => parseSongBook(withProto), /unexpected property "__proto__"/i);

    const missingTitle = { ...makeBook() } as Record<string, unknown>;
    delete missingTitle.title;
    assert.throws(() => parseSongBook(JSON.stringify(missingTitle)), /missing required property "title"/i);

    const islandExtra = makeBook();
    (islandExtra.islands[0] as Record<string, unknown>).bonus = true;
    assert.throws(
      () => parseSongBook(JSON.stringify(islandExtra)),
      /islands\[0\] contains unexpected property "bonus"/i,
    );

    const nonPlain = Object.assign(new Date(), makeBook());
    assert.throws(() => serializeSongBook(nonPlain as unknown as SongBook), /plain object/i);
  });

  it('enforces the 3MB UTF-8 input and serialized size limit', () => {
    const base = makeBook({ xml: '<x/>' });
    const baseJsonLen = Buffer.byteLength(JSON.stringify(base), 'utf8');
    const exactXmlLen = MAX_BYTES - baseJsonLen + 4; // replacing <x/>
    const exactBook = makeBook({ xml: 'x'.repeat(exactXmlLen) });
    const exactJson = serializeSongBook(exactBook);
    assert.strictEqual(Buffer.byteLength(exactJson, 'utf8'), MAX_BYTES);
    assert.strictEqual(parseSongBook(exactJson).xml.length, exactXmlLen);

    const tooBigJson = JSON.stringify(makeBook({ xml: 'x'.repeat(exactXmlLen + 1) }));
    assert.strictEqual(Buffer.byteLength(tooBigJson, 'utf8'), MAX_BYTES + 1);
    assert.throws(() => parseSongBook(tooBigJson), /exceeds maximum size/i);

    // Multibyte UTF-8: fewer than 3M characters, but > 3MB bytes
    const multiCharXml = '€'.repeat(1_100_000);
    assert.ok(multiCharXml.length < MAX_BYTES);
    assert.ok(Buffer.byteLength(multiCharXml, 'utf8') > MAX_BYTES);
    assert.throws(() => serializeSongBook(makeBook({ xml: multiCharXml })), /exceeds maximum size/i);
    assert.throws(
      () => parseSongBook(JSON.stringify(makeBook({ xml: multiCharXml }))),
      /exceeds maximum size/i,
    );

    // Escaping expansion in serializeSongBook pushes serialized JSON over 3MB
    const quoteXml = '"'.repeat(2_000_000);
    assert.ok(Buffer.byteLength(quoteXml, 'utf8') < MAX_BYTES);
    assert.throws(
      () => serializeSongBook(makeBook({ xml: quoteXml })),
      /Serialized SongBook exceeds maximum size/i,
    );
  });
});

it('keeps course category and type editable, including for imported courses', () => {
  for (const kind of ['song', 'scale', 'technique'] as const) {
    const book = makeBook({ category: 'Jazz', kind });
    assert.deepEqual(parseSongBook(serializeSongBook(book)), book);
  }
  for (const invalid of [{ category: ' ' }, { kind: 'other' }, { kind: 3 }])
    assert.throws(() => parseSongBook(JSON.stringify({ ...makeBook(), ...invalid })));
});

describe('songBook island drums direction', () => {
  it('omits drums key on prior books without drums', () => {
    const book = makeBook();
    const json = serializeSongBook(book);
    const parsed = parseSongBook(json);
    assert.strictEqual('drums' in parsed.islands[0], false);
    assert.strictEqual(json.includes('"drums"'), false);

    // Explicit undefined omits drums and optional drum fields without emitting undefined keys
    const withUndefined = makeBook({
      islands: [{ ...makeBook().islands[0], drums: undefined }],
    });
    assert.strictEqual('drums' in parseSongBook(serializeSongBook(withUndefined)).islands[0], false);

    const partialUndefined = makeBook({
      islands: [
        {
          ...makeBook().islands[0],
          drums: { feel: 'driving', energy: undefined, kick: undefined },
        },
      ],
    });
    const parsedPartial = parseSongBook(serializeSongBook(partialUndefined));
    assert.deepStrictEqual(parsedPartial.islands[0].drums, { feel: 'driving' });
    assert.deepStrictEqual(Object.keys(parsedPartial.islands[0].drums!), ['feel']);
  });

  it('round-trips valid drums directions and clones without aliasing', () => {
    const full: DrumDirection = {
      feel: 'driving',
      energy: 75,
      fill: 'toms',
      kick: 'X...x..gX...x...',
      snare: '....X..g....X...',
      hats: 'x.x.x.x.x.x.x.Xg',
    };
    const book = makeBook({
      islands: [{ ...makeBook().islands[0], drums: full }],
    });
    const parsed = parseSongBook(serializeSongBook(book));
    assert.deepStrictEqual(parsed.islands[0].drums, full);

    parsed.islands[0].drums!.energy = 10;
    assert.strictEqual(book.islands[0].drums!.energy, 75);

    // Empty drums object is valid
    const emptyDrums = makeBook({
      islands: [{ ...makeBook().islands[0], drums: {} }],
    });
    assert.deepStrictEqual(parseSongBook(serializeSongBook(emptyDrums)).islands[0].drums, {});

    // All allowed feels, fills, and energy bounds
    for (const feel of ['driving', 'half-time', 'shuffle', 'straight'] as const) {
      const b = makeBook({ islands: [{ ...makeBook().islands[0], drums: { feel } }] });
      assert.deepStrictEqual(parseSongBook(serializeSongBook(b)).islands[0].drums, { feel });
    }
    for (const fill of ['toms', 'snare', 'none'] as const) {
      const b = makeBook({ islands: [{ ...makeBook().islands[0], drums: { fill } }] });
      assert.deepStrictEqual(parseSongBook(serializeSongBook(b)).islands[0].drums, { fill });
    }
    for (const energy of [1, 50, 100]) {
      const b = makeBook({ islands: [{ ...makeBook().islands[0], drums: { energy } }] });
      assert.deepStrictEqual(parseSongBook(serializeSongBook(b)).islands[0].drums, { energy });
    }

    // Object with null prototype
    const nullProto = Object.assign(Object.create(null) as DrumDirection, {
      feel: 'shuffle',
      energy: 42,
    });
    const fromNullProto = parseSongBook(
      serializeSongBook(makeBook({ islands: [{ ...makeBook().islands[0], drums: nullProto }] })),
    );
    assert.deepStrictEqual(fromNullProto.islands[0].drums, { feel: 'shuffle', energy: 42 });
  });

  it('rejects non-object, null, array, non-plain, unknown, and __proto__ drums values', () => {
    const invalidDrums: unknown[] = [null, [], 'driving', 50, true, new Date()];
    for (const drums of invalidDrums) {
      const book = makeBook({
        islands: [{ ...makeBook().islands[0], drums: drums as DrumDirection }],
      });
      assert.throws(() => serializeSongBook(book), /islands\[0\]\.drums must be a plain object/i);
      assert.throws(() => parseSongBook(JSON.stringify(book)), /islands\[0\]\.drums must be a plain object/i);
    }

    const withExtra = makeBook({
      islands: [
        {
          ...makeBook().islands[0],
          drums: { feel: 'driving', tempo: 120 } as unknown as DrumDirection,
        },
      ],
    });
    assert.throws(() => serializeSongBook(withExtra), /unexpected property "tempo"/i);
    assert.throws(() => parseSongBook(JSON.stringify(withExtra)), /unexpected property "tempo"/i);

    const withProtoJson =
      '{"version":1,"id":"s","title":"T","artist":"","xml":"<x/>","islands":[{"id":"i","name":"N","description":"","scale":"C","parts":[0],"drums":{"__proto__":{"polluted":true}}}]}';
    assert.throws(() => parseSongBook(withProtoJson), /unexpected property "__proto__"/i);
  });

  it('rejects invalid feel, fill, energy, and grid strings in both parse and serialize', () => {
    const invalidDrumsList: unknown[] = [
      { feel: 'swing' },
      { feel: 'Driving' },
      { feel: '' },
      { feel: null },
      { feel: 1 },
      { feel: [] },
      { fill: 'cymbal' },
      { fill: 'Toms' },
      { fill: '' },
      { fill: null },
      { fill: false },
      { energy: 0 },
      { energy: -1 },
      { energy: -0 },
      { energy: 101 },
      { energy: 50.5 },
      { energy: '50' },
      { energy: true },
      { energy: null },
      { energy: [] },
      { energy: {} },
    ];

    for (const drums of invalidDrumsList) {
      const book = makeBook({
        islands: [{ ...makeBook().islands[0], drums: drums as DrumDirection }],
      });
      assert.throws(() => serializeSongBook(book), /drums\./i);
      assert.throws(() => parseSongBook(JSON.stringify(book)), /drums\./i);
    }

    // Non-finite numbers rejected during serialize (JSON.stringify turns them into null, also rejected)
    for (const energy of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      const book = makeBook({
        islands: [{ ...makeBook().islands[0], drums: { energy } }],
      });
      assert.throws(() => serializeSongBook(book), /drums\.energy/i);
      assert.throws(() => parseSongBook(JSON.stringify(book)), /drums\.energy/i);
    }

    const invalidGrids: unknown[] = [
      '',
      '.'.repeat(15),
      '.'.repeat(17),
      'x'.repeat(15) + ' ',
      'x'.repeat(15) + 'o',
      'x'.repeat(15) + 'O',
      'x'.repeat(15) + 'G',
      'x'.repeat(15) + '-',
      'x'.repeat(15) + '\n',
      null,
      123,
      ['.'.repeat(16)],
      {},
    ];

    for (const gridKey of ['kick', 'snare', 'hats'] as const) {
      for (const grid of invalidGrids) {
        const book = makeBook({
          islands: [
            {
              ...makeBook().islands[0],
              drums: { [gridKey]: grid } as unknown as DrumDirection,
            },
          ],
        });
        assert.throws(() => serializeSongBook(book), new RegExp(`drums\\.${gridKey}`, 'i'));
        assert.throws(() => parseSongBook(JSON.stringify(book)), new RegExp(`drums\\.${gridKey}`, 'i'));
      }
    }
  });
});
