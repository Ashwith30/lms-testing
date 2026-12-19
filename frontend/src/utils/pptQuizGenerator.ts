import * as XLSX from 'xlsx';

export interface ExtractedSlide {
  slideNumber: number;
  title: string;
  bullets: string[];
  rawText: string;
}

export interface GeneratedQuizQuestion {
  id: string;
  slideNumber: number;
  question: string;
  options: string[];
  correctIndex: number;
  explanation: string;
}

export type SourceFileKind = 'PPT' | 'PDF' | 'Excel';

export interface GeneratedPptQuizResult {
  title: string;
  category: string;
  sourceFileName: string;
  sourceFileKind: SourceFileKind;
  slideCount: number;
  slides: ExtractedSlide[];
  questions: GeneratedQuizQuestion[];
  generationMs: number;
}

interface ZipEntry {
  fileName: string;
  compressionMethod: number;
  compressedSize: number;
  uncompressedSize: number;
  localHeaderOffset: number;
}

const MAX_PPT_SIZE_BYTES = 25 * 1024 * 1024; // 25 MB

const STOP_WORDS = new Set([
  'about', 'above', 'after', 'again', 'against', 'almost', 'alone', 'along',
  'already', 'also', 'although', 'always', 'among', 'another', 'around',
  'because', 'before', 'being', 'below', 'between', 'both', 'could', 'during',
  'each', 'either', 'every', 'first', 'found', 'from', 'further', 'great',
  'having', 'hence', 'however', 'including', 'into', 'large', 'later', 'least',
  'might', 'moreover', 'never', 'often', 'other', 'others', 'outside', 'place',
  'point', 'rather', 'really', 'second', 'several', 'should', 'since', 'small',
  'some', 'still', 'study', 'their', 'there', 'these', 'they', 'thing', 'things',
  'think', 'third', 'this', 'those', 'though', 'three', 'through', 'today',
  'under', 'until', 'using', 'various', 'very', 'water', 'where', 'which',
  'while', 'within', 'without', 'would', 'slide', 'topic', 'section', 'chapter',
  'overview', 'summary', 'introduction', 'conclusion', 'thank', 'questions',
]);

function decodeXmlEntities(input: string): string {
  return input
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

function cleanText(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

function truncateText(text: string, maxLen = 115): string {
  const cleaned = cleanText(text);
  if (cleaned.length <= maxLen) return cleaned;
  return `${cleaned.slice(0, maxLen - 1).trimEnd()}…`;
}

function formatFileNameAsTitle(fileName: string): string {
  const withoutExt = fileName.replace(/\.(pptx|ppt|pdf|xlsx|xls|csv)$/i, '');
  const spaced = withoutExt.replace(/[_\-.]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!spaced) return 'Live Quiz';
  return spaced.replace(/\b\w/g, (ch) => ch.toUpperCase());
}

export function detectSourceFileKind(fileName: string): SourceFileKind | null {
  if (/\.(pptx|ppt)$/i.test(fileName)) return 'PPT';
  if (/\.pdf$/i.test(fileName)) return 'PDF';
  if (/\.(xlsx|xls|csv)$/i.test(fileName)) return 'Excel';
  return null;
}

function isZipBuffer(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 4 &&
    bytes[0] === 0x50 &&
    bytes[1] === 0x4b &&
    bytes[2] === 0x03 &&
    bytes[3] === 0x04
  );
}

function readZipCentralDirectory(bytes: Uint8Array): ZipEntry[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  // Locate End of Central Directory record (0x06054b50)
  const minEocdOffset = Math.max(0, bytes.length - 65557);
  let eocdOffset = -1;
  for (let i = bytes.length - 22; i >= minEocdOffset; i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) {
    throw new Error('Invalid PPTX archive: central directory not found.');
  }

  const totalEntries = view.getUint16(eocdOffset + 10, true);
  const centralDirOffset = view.getUint32(eocdOffset + 16, true);

  const decoder = new TextDecoder('utf-8');
  const entries: ZipEntry[] = [];
  let offset = centralDirOffset;

  for (let i = 0; i < totalEntries && offset + 46 <= bytes.length; i++) {
    if (view.getUint32(offset, true) !== 0x02014b50) break;

    const compressionMethod = view.getUint16(offset + 10, true);
    const compressedSize = view.getUint32(offset + 20, true);
    const uncompressedSize = view.getUint32(offset + 24, true);
    const fileNameLen = view.getUint16(offset + 28, true);
    const extraLen = view.getUint16(offset + 30, true);
    const commentLen = view.getUint16(offset + 32, true);
    const localHeaderOffset = view.getUint32(offset + 42, true);

    const nameBytes = bytes.subarray(offset + 46, offset + 46 + fileNameLen);
    const fileName = decoder.decode(nameBytes);

    entries.push({
      fileName,
      compressionMethod,
      compressedSize,
      uncompressedSize,
      localHeaderOffset,
    });

    offset += 46 + fileNameLen + extraLen + commentLen;
  }

  return entries;
}

async function inflateStream(
  compressed: Uint8Array,
  format: 'deflate-raw' | 'deflate'
): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('This browser does not support native decompression.');
  }
  const stream = new DecompressionStream(format);
  const writer = stream.writable.getWriter();
  const safeCopy = new Uint8Array(compressed.byteLength);
  safeCopy.set(compressed);
  await writer.write(safeCopy);
  await writer.close();

  const reader = stream.readable.getReader();
  const chunks: Uint8Array[] = [];
  let totalLength = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      chunks.push(value);
      totalLength += value.byteLength;
    }
  }
  const result = new Uint8Array(totalLength);
  let cursor = 0;
  for (const chunk of chunks) {
    result.set(chunk, cursor);
    cursor += chunk.byteLength;
  }
  return result;
}

async function inflateRaw(compressed: Uint8Array): Promise<Uint8Array> {
  return inflateStream(compressed, 'deflate-raw');
}

function unescapePdfLiteral(str: string): string {
  return str
    .replace(/\\n/g, ' ')
    .replace(/\\r/g, ' ')
    .replace(/\\t/g, ' ')
    .replace(/\\\(/g, '(')
    .replace(/\\\)/g, ')')
    .replace(/\\\\/g, '\\')
    .replace(/\\([0-7]{1,3})/g, (_, oct) => String.fromCharCode(parseInt(oct, 8)));
}

function extractTextFromPdfContentStream(content: string): string[] {
  const lines: string[] = [];
  const btBlocks = content.match(/BT[\s\S]*?ET/g) ?? [content];

  for (const block of btBlocks) {
    const parts: string[] = [];
    // Match TJ arrays: [(Hello) -20 (World)] TJ
    const tjArrayRegex = /\[([\s\S]*?)\]\s*TJ/g;
    let m: RegExpExecArray | null;
    while ((m = tjArrayRegex.exec(block)) !== null) {
      const inner = m[1];
      const strRegex = /\(((?:\\.|[^\\)])*)\)/g;
      let sm: RegExpExecArray | null;
      const chunk: string[] = [];
      while ((sm = strRegex.exec(inner)) !== null) {
        chunk.push(unescapePdfLiteral(sm[1]));
      }
      const joined = cleanText(chunk.join(''));
      if (joined) parts.push(joined);
    }

    // Match simple Tj / ' / " text operators: (Hello World) Tj
    const tjSimpleRegex = /\(((?:\\.|[^\\)])*)\)\s*(?:Tj|'|")/g;
    while ((m = tjSimpleRegex.exec(block)) !== null) {
      const decoded = cleanText(unescapePdfLiteral(m[1]));
      if (decoded) parts.push(decoded);
    }

    const combined = cleanText(parts.join(' '));
    if (combined.length >= 4 && /[A-Za-z]/.test(combined)) {
      lines.push(combined);
    }
  }

  return Array.from(new Set(lines));
}

export async function parsePdfBuffer(
  buffer: ArrayBuffer | Uint8Array
): Promise<ExtractedSlide[]> {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  const latin1 = new TextDecoder('latin1').decode(bytes);
  const allLines: string[] = [];

  // 1. Extract from PDF stream objects (both uncompressed and FlateDecode compressed)
  const streamRegex = /<<([\s\S]*?)>>\s*stream\r?\n([\s\S]*?)\r?\n?endstream/g;
  let match: RegExpExecArray | null;
  while ((match = streamRegex.exec(latin1)) !== null) {
    const dict = match[1];
    const streamBody = match[2];
    const isFlate = /\/FlateDecode\b/.test(dict);

    let decodedText = streamBody;
    if (isFlate) {
      try {
        const streamBytes = new Uint8Array(streamBody.length);
        for (let i = 0; i < streamBody.length; i++) {
          streamBytes[i] = streamBody.charCodeAt(i) & 0xff;
        }
        const inflated = await inflateStream(streamBytes, 'deflate');
        decodedText = new TextDecoder('latin1').decode(inflated);
      } catch {
        continue;
      }
    }

    if (decodedText.includes('Tj') || decodedText.includes('TJ')) {
      allLines.push(...extractTextFromPdfContentStream(decodedText));
    }
  }

  // 2. Fallback: scan top-level BT...ET blocks outside streams if any
  if (allLines.length === 0 && (latin1.includes('Tj') || latin1.includes('TJ'))) {
    allLines.push(...extractTextFromPdfContentStream(latin1));
  }

  const uniqueLines = Array.from(new Set(allLines)).filter((l) => l.length >= 4);
  if (uniqueLines.length === 0) return [];

  const slides: ExtractedSlide[] = [];
  const linesPerPage = 5;
  for (let i = 0; i < uniqueLines.length; i += linesPerPage) {
    const chunk = uniqueLines.slice(i, i + linesPerPage);
    slides.push({
      slideNumber: slides.length + 1,
      title: truncateText(chunk[0], 75),
      bullets: chunk.slice(1),
      rawText: chunk.join('\n'),
    });
  }
  return slides;
}

function normalizeHeaderKey(key: string): string {
  return key.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function parseCorrectOptionIndex(rawAnswer: string, options: string[]): number {
  const cleaned = cleanText(rawAnswer);
  if (!cleaned) return 0;

  const upper = cleaned.toUpperCase();
  const letterMatch = upper.match(/^(?:OPTION\s*)?([A-D])$/);
  if (letterMatch) {
    const idx = letterMatch[1].charCodeAt(0) - 65;
    if (idx >= 0 && idx < options.length) return idx;
  }

  const num = parseInt(cleaned, 10);
  if (!Number.isNaN(num) && num >= 1 && num <= options.length) {
    return num - 1;
  }

  const exactIdx = options.findIndex(
    (opt) => opt.toLowerCase() === cleaned.toLowerCase()
  );
  return exactIdx >= 0 ? exactIdx : 0;
}

export function parseExcelBuffer(
  buffer: ArrayBuffer | Uint8Array,
  desiredCount = 10
): { slides: ExtractedSlide[]; directQuestions: GeneratedQuizQuestion[] } {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  const workbook = XLSX.read(bytes, { type: 'array' });

  const directQuestions: GeneratedQuizQuestion[] = [];
  const slides: ExtractedSlide[] = [];
  let sectionNumber = 1;

  for (const sheetName of workbook.SheetNames) {
    const sheet = workbook.Sheets[sheetName];
    if (!sheet) continue;

    const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, {
      defval: '',
    });
    if (rows.length === 0) continue;

    // Detect if this sheet already has MCQ columns (Question + Options A..D)
    const firstRowKeys = Object.keys(rows[0]).map((k) => ({
      original: k,
      norm: normalizeHeaderKey(k),
    }));

    const findKey = (candidates: string[]) =>
      firstRowKeys.find((k) => candidates.includes(k.norm))?.original;

    const qKey = findKey(['question', 'questiontext', 'prompt', 'q']);
    const optAKey = findKey(['optiona', 'a', 'choicea', 'opt1', 'option1']);
    const optBKey = findKey(['optionb', 'b', 'choiceb', 'opt2', 'option2']);
    const optCKey = findKey(['optionc', 'c', 'choicec', 'opt3', 'option3']);
    const optDKey = findKey(['optiond', 'd', 'choiced', 'opt4', 'option4']);
    const ansKey = findKey(['correctanswer', 'answer', 'correct', 'correctoption', 'key']);
    const expKey = findKey(['explanation', 'reason', 'notes', 'hint']);

    if (qKey && optAKey && optBKey) {
      rows.forEach((row, idx) => {
        const questionText = cleanText(String(row[qKey] ?? ''));
        if (!questionText) return;
        const options = [optAKey, optBKey, optCKey, optDKey]
          .filter((k): k is string => Boolean(k))
          .map((k) => cleanText(String(row[k] ?? '')))
          .filter(Boolean);
        if (options.length < 2) return;

        const rawAns = ansKey ? String(row[ansKey] ?? '') : '';
        const correctIndex = parseCorrectOptionIndex(rawAns, options);
        const explanationText = expKey ? cleanText(String(row[expKey] ?? '')) : '';

        directQuestions.push({
          id: `excel-q-${directQuestions.length + 1}`,
          slideNumber: idx + 1,
          question: questionText,
          options,
          correctIndex,
          explanation:
            explanationText || `Imported from "${sheetName}" (Row ${idx + 2}).`,
        });
      });
    }

    // Also build slide-like concept entries from rows for general spreadsheets
    const bullets: string[] = [];
    for (const row of rows) {
      const pairs = Object.entries(row)
        .map(([k, v]) => [cleanText(k), cleanText(String(v ?? ''))] as const)
        .filter(([, v]) => v.length > 0);
      if (pairs.length === 0) continue;

      if (pairs.length >= 2) {
        bullets.push(`${pairs[0][1]}: ${pairs.slice(1).map(([, v]) => v).join(' — ')}`);
      } else {
        bullets.push(pairs[0][1]);
      }
    }

    if (bullets.length > 0) {
      const chunkSize = 5;
      for (let i = 0; i < bullets.length; i += chunkSize) {
        const chunk = bullets.slice(i, i + chunkSize);
        slides.push({
          slideNumber: sectionNumber++,
          title:
            bullets.length > chunkSize
              ? `${sheetName} (Part ${Math.floor(i / chunkSize) + 1})`
              : sheetName,
          bullets: chunk,
          rawText: [sheetName, ...chunk].join('\n'),
        });
      }
    }
  }

  return {
    slides,
    directQuestions: directQuestions.slice(0, Math.max(1, Math.min(30, desiredCount))),
  };
}

async function extractZipEntryText(bytes: Uint8Array, entry: ZipEntry): Promise<string> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const localOffset = entry.localHeaderOffset;
  if (localOffset + 30 > bytes.length || view.getUint32(localOffset, true) !== 0x04034b50) {
    return '';
  }
  const nameLen = view.getUint16(localOffset + 26, true);
  const extraLen = view.getUint16(localOffset + 28, true);
  const dataStart = localOffset + 30 + nameLen + extraLen;
  const dataEnd = Math.min(bytes.length, dataStart + entry.compressedSize);
  const payload = bytes.subarray(dataStart, dataEnd);

  let rawBytes: Uint8Array;
  if (entry.compressionMethod === 0) {
    rawBytes = payload;
  } else if (entry.compressionMethod === 8) {
    rawBytes = await inflateRaw(payload);
  } else {
    return '';
  }

  return new TextDecoder('utf-8').decode(rawBytes);
}

export function extractSlideFromXml(xml: string, slideNumber: number): ExtractedSlide | null {
  const paragraphs: string[] = [];
  const pMatches = xml.match(/<a:p\b[^>]*>[\s\S]*?<\/a:p>/g) ?? [];

  for (const pXml of pMatches) {
    const textRuns: string[] = [];
    const tRegex = /<a:t\b[^>]*>([\s\S]*?)<\/a:t>/g;
    let match: RegExpExecArray | null;
    while ((match = tRegex.exec(pXml)) !== null) {
      textRuns.push(decodeXmlEntities(match[1]));
    }
    const line = cleanText(textRuns.join(''));
    if (line && !/^\d+$/.test(line)) {
      paragraphs.push(line);
    }
  }

  if (paragraphs.length === 0) return null;

  const uniqueParagraphs = Array.from(new Set(paragraphs));
  const title = uniqueParagraphs[0];
  const bullets = uniqueParagraphs.slice(1).filter((b) => b.length >= 4);

  return {
    slideNumber,
    title,
    bullets,
    rawText: uniqueParagraphs.join('\n'),
  };
}

function extractSlidesFromLegacyPpt(bytes: Uint8Array): ExtractedSlide[] {
  // Best-effort text extraction for binary .ppt (PowerPoint 97-2003) files
  const asciiDecoder = new TextDecoder('latin1');
  const raw = asciiDecoder.decode(bytes);
  const matches = raw.match(/[A-Za-z][A-Za-z0-9 ,.:;()\-/'"]{18,}/g) ?? [];

  const filtered = Array.from(
    new Set(
      matches
        .map((m) => cleanText(m))
        .filter(
          (line) =>
            line.split(' ').length >= 3 &&
            !/PowerPoint|Microsoft|Times New Roman|Arial|Calibri|SlideShow|Click to edit/i.test(line)
        )
    )
  );

  if (filtered.length === 0) return [];

  const slides: ExtractedSlide[] = [];
  const chunkSize = 4;
  for (let i = 0; i < filtered.length; i += chunkSize) {
    const chunk = filtered.slice(i, i + chunkSize);
    slides.push({
      slideNumber: slides.length + 1,
      title: truncateText(chunk[0], 70),
      bullets: chunk.slice(1),
      rawText: chunk.join('\n'),
    });
  }
  return slides;
}

export async function parsePptBuffer(
  buffer: ArrayBuffer | Uint8Array
): Promise<ExtractedSlide[]> {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);

  if (isZipBuffer(bytes)) {
    const entries = readZipCentralDirectory(bytes);
    const slideEntries = entries
      .map((entry) => {
        const match = entry.fileName.match(/^ppt\/slides\/slide(\d+)\.xml$/i);
        return match ? { entry, slideNumber: parseInt(match[1], 10) } : null;
      })
      .filter((item): item is { entry: ZipEntry; slideNumber: number } => item !== null)
      .sort((a, b) => a.slideNumber - b.slideNumber);

    const slides: ExtractedSlide[] = [];
    for (const { entry, slideNumber } of slideEntries) {
      const xml = await extractZipEntryText(bytes, entry);
      const parsed = extractSlideFromXml(xml, slideNumber);
      if (parsed) slides.push(parsed);
    }
    return slides;
  }

  return extractSlidesFromLegacyPpt(bytes);
}

function deterministicShuffle<T>(items: T[], seed: number): T[] {
  const arr = [...items];
  let s = seed || 1;
  for (let i = arr.length - 1; i > 0; i--) {
    s = (s * 1664525 + 1013904223) % 4294967296;
    const j = Math.abs(s) % (i + 1);
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function extractKeywords(text: string): string[] {
  const words = text.match(/\b[A-Za-z][A-Za-z0-9+#-]{3,}\b/g) ?? [];
  const seen = new Set<string>();
  const keywords: string[] = [];
  for (const w of words) {
    const lower = w.toLowerCase();
    if (STOP_WORDS.has(lower) || seen.has(lower)) continue;
    seen.add(lower);
    keywords.push(w);
  }
  return keywords;
}

function buildOptionsWithCorrect(
  correct: string,
  distractorPool: string[],
  fallbackDistractors: string[],
  seed: number
): { options: string[]; correctIndex: number } {
  const normalizedCorrect = correct.toLowerCase();
  const distractors: string[] = [];

  for (const candidate of [...distractorPool, ...fallbackDistractors]) {
    const trimmed = truncateText(candidate, 110);
    if (!trimmed) continue;
    const lower = trimmed.toLowerCase();
    if (lower === normalizedCorrect) continue;
    if (distractors.some((d) => d.toLowerCase() === lower)) continue;
    distractors.push(trimmed);
    if (distractors.length === 3) break;
  }

  const finalCorrect = truncateText(correct, 110);
  const combined = deterministicShuffle([finalCorrect, ...distractors], seed);
  return {
    options: combined,
    correctIndex: combined.indexOf(finalCorrect),
  };
}

export function generateQuestionsFromSlides(
  slides: ExtractedSlide[],
  desiredCount = 10
): GeneratedQuizQuestion[] {
  const targetCount = Math.max(1, Math.min(30, desiredCount));
  const questions: GeneratedQuizQuestion[] = [];
  const usedPrompts = new Set<string>();

  const allBullets = slides.flatMap((s) =>
    s.bullets.map((text) => ({ slideNumber: s.slideNumber, title: s.title, text }))
  );
  const allTitles = slides
    .map((s) => cleanText(s.title))
    .filter((t) => t.length >= 3 && !/^(thank you|agenda|questions|contents|index)$/i.test(t));
  const allKeywords = Array.from(
    new Set(slides.flatMap((s) => extractKeywords(`${s.title} ${s.bullets.join(' ')}`)))
  );

  const genericStatementFallbacks = [
    'It is only applicable to unrelated legacy hardware protocols',
    'It replaces all core system requirements without configuration',
    'None of the concepts presented in this deck',
  ];
  const genericTermFallbacks = [
    'Unstructured Overhead',
    'Static Placeholder',
    'Manual Bypass',
  ];

  // Pass 1: Definition-style bullets ("Term: explanation" or "Term - explanation")
  for (const slide of slides) {
    if (questions.length >= targetCount) break;
    for (const bullet of slide.bullets) {
      if (questions.length >= targetCount) break;
      const defMatch = bullet.match(/^([A-Za-z0-9 ()/+#-]{2,42})\s*(?::|—|–|-)\s+(.{14,})$/);
      if (!defMatch) continue;

      const term = cleanText(defMatch[1]);
      const explanation = cleanText(defMatch[2]);
      if (term.split(' ').length > 6) continue;

      const prompt = `According to Slide ${slide.slideNumber} (${truncateText(slide.title, 50)}), which statement best describes "${term}"?`;
      if (usedPrompts.has(prompt)) continue;
      usedPrompts.add(prompt);

      const otherDefs = allBullets
        .filter((b) => b.text !== bullet && b.text.length >= 14)
        .map((b) => {
          const m = b.text.match(/^[^:–—-]{2,42}\s*(?::|—|–|-)\s+(.{14,})$/);
          return m ? cleanText(m[1]) : b.text;
        });

      const { options, correctIndex } = buildOptionsWithCorrect(
        explanation,
        otherDefs,
        genericStatementFallbacks,
        slide.slideNumber * 31 + questions.length * 17
      );

      questions.push({
        id: `ppt-q-${questions.length + 1}`,
        slideNumber: slide.slideNumber,
        question: prompt,
        options,
        correctIndex,
        explanation: `From Slide ${slide.slideNumber}: "${bullet}"`,
      });
    }
  }

  // Pass 2: Slide topic -> key point matching
  for (const slide of slides) {
    if (questions.length >= targetCount) break;
    if (slide.bullets.length === 0) continue;
    if (/^(thank you|questions|agenda|table of contents)$/i.test(slide.title)) continue;

    const bestBullet =
      slide.bullets.find((b) => b.length >= 18 && b.length <= 130) ?? slide.bullets[0];
    if (!bestBullet || bestBullet.length < 10) continue;

    const prompt = `Which key point is covered under "${truncateText(slide.title, 60)}" (Slide ${slide.slideNumber})?`;
    if (usedPrompts.has(prompt)) continue;
    usedPrompts.add(prompt);

    const otherSlideBullets = allBullets
      .filter((b) => b.slideNumber !== slide.slideNumber && b.text.length >= 10)
      .map((b) => b.text);

    const { options, correctIndex } = buildOptionsWithCorrect(
      bestBullet,
      otherSlideBullets,
      genericStatementFallbacks,
      slide.slideNumber * 53 + questions.length * 19
    );

    questions.push({
      id: `ppt-q-${questions.length + 1}`,
      slideNumber: slide.slideNumber,
      question: prompt,
      options,
      correctIndex,
      explanation: `Slide ${slide.slideNumber} ("${slide.title}") highlights: ${bestBullet}`,
    });
  }

  // Pass 3: Cloze (fill-in-the-blank) questions from slide bullets
  for (const slide of slides) {
    if (questions.length >= targetCount) break;
    for (const bullet of slide.bullets) {
      if (questions.length >= targetCount) break;
      if (bullet.length < 24) continue;
      const keywords = extractKeywords(bullet);
      const targetKeyword = keywords.find((k) => k.length >= 5) ?? keywords[0];
      if (!targetKeyword) continue;

      const masked = bullet.replace(new RegExp(`\\b${targetKeyword.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`), '_____');
      if (masked === bullet) continue;

      const prompt = `Fill in the blank from Slide ${slide.slideNumber} (${truncateText(slide.title, 45)}): "${truncateText(masked, 130)}"`;
      if (usedPrompts.has(prompt)) continue;
      usedPrompts.add(prompt);

      const distractorTerms = [
        ...allKeywords.filter((k) => k.toLowerCase() !== targetKeyword.toLowerCase()),
        ...allTitles.filter((t) => t.toLowerCase() !== targetKeyword.toLowerCase()),
      ];

      const { options, correctIndex } = buildOptionsWithCorrect(
        targetKeyword,
        distractorTerms,
        genericTermFallbacks,
        slide.slideNumber * 71 + questions.length * 23
      );

      questions.push({
        id: `ppt-q-${questions.length + 1}`,
        slideNumber: slide.slideNumber,
        question: prompt,
        options,
        correctIndex,
        explanation: `Slide ${slide.slideNumber} states: "${bullet}"`,
      });
    }
  }

  // Pass 4: Slide topic recognition fallback if deck has minimal bullets
  for (const slide of slides) {
    if (questions.length >= targetCount) break;
    if (!slide.title || slide.title.length < 4) continue;

    const prompt = `Which topic is introduced on Slide ${slide.slideNumber} of this presentation?`;
    if (usedPrompts.has(prompt)) continue;
    usedPrompts.add(prompt);

    const otherTitles = allTitles.filter((t) => t.toLowerCase() !== slide.title.toLowerCase());
    const { options, correctIndex } = buildOptionsWithCorrect(
      slide.title,
      otherTitles,
      genericTermFallbacks,
      slide.slideNumber * 89 + questions.length * 29
    );

    questions.push({
      id: `ppt-q-${questions.length + 1}`,
      slideNumber: slide.slideNumber,
      question: prompt,
      options,
      correctIndex,
      explanation: `Slide ${slide.slideNumber} focuses on "${slide.title}".`,
    });
  }

  return questions.slice(0, targetCount);
}

export async function generateQuizFromPptFile(
  file: File,
  options?: { desiredQuestions?: number; defaultCategory?: string }
): Promise<GeneratedPptQuizResult> {
  const startedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();

  const fileKind = detectSourceFileKind(file.name);
  if (!fileKind) {
    throw new Error('Please upload a PowerPoint (.pptx, .ppt), PDF (.pdf), or Excel (.xlsx, .xls, .csv) file.');
  }
  if (file.size === 0) {
    throw new Error('The uploaded file is empty.');
  }
  if (file.size > MAX_PPT_SIZE_BYTES) {
    throw new Error('Uploaded file exceeds the 25 MB limit.');
  }

  const desiredQuestions = options?.desiredQuestions ?? 10;
  const buffer = await file.arrayBuffer();

  let slides: ExtractedSlide[] = [];
  let questions: GeneratedQuizQuestion[] = [];

  if (fileKind === 'PPT') {
    slides = await parsePptBuffer(buffer);
    if (slides.length === 0) {
      throw new Error(
        'No readable slide text was found in this PowerPoint. Please upload a .pptx with text slides.'
      );
    }
    questions = generateQuestionsFromSlides(slides, desiredQuestions);
  } else if (fileKind === 'PDF') {
    slides = await parsePdfBuffer(buffer);
    if (slides.length === 0) {
      throw new Error(
        'No readable text was found in this PDF. Please upload a text-based PDF (not a scanned image).'
      );
    }
    questions = generateQuestionsFromSlides(slides, desiredQuestions);
  } else {
    const parsedExcel = parseExcelBuffer(buffer, desiredQuestions);
    slides = parsedExcel.slides;
    questions =
      parsedExcel.directQuestions.length > 0
        ? parsedExcel.directQuestions
        : generateQuestionsFromSlides(slides, desiredQuestions);
    if (questions.length === 0) {
      throw new Error(
        'No readable rows or questions were found in this Excel file.'
      );
    }
  }

  if (questions.length === 0) {
    throw new Error('Could not generate quiz questions from the uploaded file.');
  }

  const firstMeaningfulTitle =
    fileKind === 'Excel'
      ? formatFileNameAsTitle(file.name)
      : slides.find((s) => s.title.length >= 4 && s.title.length <= 75)?.title ??
        formatFileNameAsTitle(file.name);

  const endedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const generationMs = Math.max(1, Math.round(endedAt - startedAt));

  return {
    title: firstMeaningfulTitle,
    category: options?.defaultCategory || `${fileKind} Generated`,
    sourceFileName: file.name,
    sourceFileKind: fileKind,
    slideCount: slides.length || questions.length,
    slides,
    questions,
    generationMs,
  };
}
