import test from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import * as XLSX from 'xlsx';
import {
  extractSlideFromXml,
  parsePptBuffer,
  parsePdfBuffer,
  parseExcelBuffer,
  generateQuestionsFromSlides,
  generateQuizFromPptFile,
} from '../src/utils/pptQuizGenerator.ts';

function buildMinimalZip(files, compress = true) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const { name, content } of files) {
    const nameBytes = Buffer.from(name, 'utf8');
    const rawBytes = Buffer.from(content, 'utf8');
    const dataBytes = compress ? zlib.deflateRawSync(rawBytes) : rawBytes;
    const method = compress ? 8 : 0;

    // Local File Header (30 bytes + name)
    const local = Buffer.alloc(30 + nameBytes.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(method, 8);
    local.writeUInt32LE(dataBytes.length, 18);
    local.writeUInt32LE(rawBytes.length, 22);
    local.writeUInt16LE(nameBytes.length, 26);
    local.writeUInt16LE(0, 28);
    nameBytes.copy(local, 30);

    localParts.push(local, dataBytes);

    // Central Directory File Header (46 bytes + name)
    const central = Buffer.alloc(46 + nameBytes.length);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0, 8);
    central.writeUInt16LE(method, 10);
    central.writeUInt32LE(dataBytes.length, 20);
    central.writeUInt32LE(rawBytes.length, 24);
    central.writeUInt16LE(nameBytes.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt32LE(offset, 42);
    nameBytes.copy(central, 46);

    centralParts.push(central);
    offset += local.length + dataBytes.length;
  }

  const centralDir = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(centralDir.length, 12);
  eocd.writeUInt32LE(offset, 16);

  return Buffer.concat([...localParts, centralDir, eocd]);
}

function makeSlideXml(lines) {
  const paragraphs = lines
    .map((line) => `<a:p><a:r><a:t>${line}</a:t></a:r></a:p>`)
    .join('');
  return `<?xml version="1.0" encoding="UTF-8"?><p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><p:cSld><p:spTree><p:sp><p:txBody>${paragraphs}</p:txBody></p:sp></p:spTree></p:cSld></p:sld>`;
}

test('extractSlideFromXml parses title, bullets, and decodes XML entities', () => {
  const xml = makeSlideXml([
    'Binary Search Trees &amp; Heaps',
    'BST Invariant: Left subtree keys are smaller than the root node key',
    'Balanced trees maintain logarithmic height for lookup operations',
  ]);

  const slide = extractSlideFromXml(xml, 1);
  assert.ok(slide);
  assert.equal(slide.slideNumber, 1);
  assert.equal(slide.title, 'Binary Search Trees & Heaps');
  assert.equal(slide.bullets.length, 2);
});

test('parsePptBuffer extracts deflate-compressed .pptx slides in order and generates valid MCQs', async () => {
  const pptxBuffer = buildMinimalZip(
    [
      {
        name: 'ppt/slides/slide2.xml',
        content: makeSlideXml([
          'Graph Traversal Algorithms',
          'BFS: Explores all neighbor nodes at the present depth before moving deeper',
          'DFS: Explores as far as possible along each branch before backtracking',
        ]),
      },
      {
        name: 'ppt/slides/slide1.xml',
        content: makeSlideXml([
          'Data Structures Fundamentals',
          'Stack: Linear structure following Last In First Out ordering',
          'Queue: Linear structure following First In First Out ordering',
        ]),
      },
      {
        name: 'ppt/slides/slide3.xml',
        content: makeSlideXml([
          'Hashing &amp; Hash Tables',
          'Collision Resolution: Chaining and open addressing handle identical hash slots',
          'Average time complexity for hash table lookup is constant time',
        ]),
      },
    ],
    true
  );

  const slides = await parsePptBuffer(pptxBuffer);
  assert.equal(slides.length, 3);
  assert.equal(slides[0].slideNumber, 1);
  assert.equal(slides[0].title, 'Data Structures Fundamentals');
  assert.equal(slides[2].slideNumber, 3);

  const questions = generateQuestionsFromSlides(slides, 6);
  assert.equal(questions.length, 6);

  for (const q of questions) {
    assert.equal(q.options.length, 4);
    assert.ok(q.correctIndex >= 0 && q.correctIndex < 4);
    assert.equal(new Set(q.options).size, 4);
    assert.ok(q.question.length > 10);
    assert.ok(q.explanation.length > 10);
  }
});

test('generateQuizFromPptFile creates a complete quiz immediately (< 2 min) and rejects invalid files', async () => {
  const pptxBuffer = buildMinimalZip(
    [
      {
        name: 'ppt/slides/slide1.xml',
        content: makeSlideXml([
          'Operating Systems Scheduling',
          'Round Robin: Preemptive scheduling using fixed time quantum slices',
          'Deadlock: Circular wait condition where processes block each other permanently',
        ]),
      },
      {
        name: 'ppt/slides/slide2.xml',
        content: makeSlideXml([
          'Memory Management',
          'Paging: Divides physical memory into fixed-size frames to prevent external fragmentation',
          'Virtual Memory: Allows execution of processes larger than available physical RAM',
        ]),
      },
    ],
    true
  );

  const mockFile = new File([pptxBuffer], 'OS_Unit_3.pptx', {
    type: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  });

  const result = await generateQuizFromPptFile(mockFile, {
    desiredQuestions: 5,
    defaultCategory: 'CSE',
  });

  assert.equal(result.title, 'Operating Systems Scheduling');
  assert.equal(result.category, 'CSE');
  assert.equal(result.sourceFileName, 'OS_Unit_3.pptx');
  assert.equal(result.slideCount, 2);
  assert.equal(result.questions.length, 5);
  assert.ok(result.generationMs < 120_000, 'Quiz must be created well within 2 minutes');

  const badFile = new File(['not supported'], 'notes.txt', { type: 'text/plain' });
  await assert.rejects(
    () => generateQuizFromPptFile(badFile),
    /Please upload a PowerPoint/
  );
});

test('parsePdfBuffer and generateQuizFromPptFile extract text from PDF streams', async () => {
  const contentStream = [
    'BT',
    '/F1 12 Tf',
    '(Database Normalization) Tj',
    '(First Normal Form: Eliminates repeating groups and enforces atomic values) Tj',
    '(Second Normal Form: Removes partial dependencies on composite primary keys) Tj',
    '(Third Normal Form: Eliminates transitive dependencies between non-key attributes) Tj',
    'ET',
  ].join('\n');

  const compressed = zlib.deflateSync(Buffer.from(contentStream, 'latin1'));
  const pdfBytes = Buffer.concat([
    Buffer.from('%PDF-1.4\n1 0 obj\n<< /Filter /FlateDecode /Length ' + compressed.length + ' >>\nstream\n', 'latin1'),
    compressed,
    Buffer.from('\nendstream\nendobj\n%%EOF', 'latin1'),
  ]);

  const slides = await parsePdfBuffer(pdfBytes);
  assert.ok(slides.length >= 1);

  const pdfFile = new File([pdfBytes], 'DBMS_Notes.pdf', { type: 'application/pdf' });
  const result = await generateQuizFromPptFile(pdfFile, { desiredQuestions: 4, defaultCategory: 'CSE' });

  assert.equal(result.sourceFileKind, 'PDF');
  assert.equal(result.sourceFileName, 'DBMS_Notes.pdf');
  assert.ok(result.questions.length >= 1);
  for (const q of result.questions) {
    assert.equal(q.options.length, 4);
    assert.ok(q.correctIndex >= 0 && q.correctIndex < 4);
  }
});

test('parseExcelBuffer and generateQuizFromPptFile import MCQ spreadsheets and general Excel sheets', async () => {
  const wb = XLSX.utils.book_new();
  const mcqRows = [
    {
      Question: 'Which data structure follows LIFO order?',
      'Option A': 'Queue',
      'Option B': 'Stack',
      'Option C': 'Heap',
      'Option D': 'Graph',
      'Correct Answer': 'B',
      Explanation: 'Stack removes the most recently pushed item first.',
    },
    {
      Question: 'What is the average lookup time of a hash table?',
      'Option A': 'O(1)',
      'Option B': 'O(n)',
      'Option C': 'O(n log n)',
      'Option D': 'O(n^2)',
      'Correct Answer': 'A',
    },
  ];
  const ws = XLSX.utils.json_to_sheet(mcqRows);
  XLSX.utils.book_append_sheet(wb, ws, 'DSA MCQs');
  const xlsxBuf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });

  const parsed = parseExcelBuffer(xlsxBuf, 10);
  assert.equal(parsed.directQuestions.length, 2);
  assert.equal(parsed.directQuestions[0].correctIndex, 1);
  assert.equal(parsed.directQuestions[1].correctIndex, 0);

  const excelFile = new File([xlsxBuf], 'DSA_Quiz_Sheet.xlsx', {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const result = await generateQuizFromPptFile(excelFile, { desiredQuestions: 5, defaultCategory: 'CSE' });

  assert.equal(result.sourceFileKind, 'Excel');
  assert.equal(result.title, 'DSA Quiz Sheet');
  assert.equal(result.questions.length, 2);
  assert.equal(result.questions[0].options[result.questions[0].correctIndex], 'Stack');
});
