import * as XLSX from 'xlsx';
import { Question } from '../types';

export interface ParseResult {
  validQuestions: Omit<Question, 'id' | 'questionBankId'>[];
  errors: { row: number; error: string }[];
}

export const parseExcelQuestions = (file: File): Promise<ParseResult> => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();

    reader.onload = (e) => {
      try {
        const data = e.target?.result;
        const workbook = XLSX.read(data, { type: 'array' });

        // Header names are matched loosely ("question text", " Question ", "Answer" ...) so files
        // saved from other tools still import. Each header is mapped to the template's name.
        const canon = (h: string) => h.toLowerCase().replace(/[^a-z0-9]/g, '');
        const aliases: Record<string, string> = {
          question: 'Question', questiontext: 'Question', questions: 'Question', questionstatement: 'Question',
          type: 'Type', questiontype: 'Type',
          optiona: 'Option A', option1: 'Option A', a: 'Option A',
          optionb: 'Option B', option2: 'Option B', b: 'Option B',
          optionc: 'Option C', option3: 'Option C', c: 'Option C',
          optiond: 'Option D', option4: 'Option D', d: 'Option D',
          correctanswer: 'Correct Answer', answer: 'Correct Answer', correctoption: 'Correct Answer', key: 'Correct Answer', answerkey: 'Correct Answer',
          category: 'Category', section: 'Category', topic: 'Category',
          difficulty: 'Difficulty', level: 'Difficulty',
          marks: 'Marks', mark: 'Marks', score: 'Marks',
          explanation: 'Explanation', solution: 'Explanation',
        };
        const normaliseRow = (row: Record<string, unknown>) => {
          const out: Record<string, unknown> = {};
          for (const [k, v] of Object.entries(row)) out[aliases[canon(k)] ?? k.trim()] = v;
          return out;
        };

        // Use the first sheet that has a Question column (so a "Read me" sheet first is fine).
        let rawData: any[] = [];
        let foundHeaders: string[] = [];
        for (const name of workbook.SheetNames) {
          const rows = (XLSX.utils.sheet_to_json(workbook.Sheets[name]) as Record<string, unknown>[]).map(normaliseRow);
          if (!foundHeaders.length && rows.length) foundHeaders = Object.keys(rows[0]);
          if (rows.some((r) => 'Question' in r)) { rawData = rows; break; }
        }

        const validQuestions: Omit<Question, 'id' | 'questionBankId'>[] = [];
        const errors: { row: number; error: string }[] = [];

        if (!rawData.length) {
          errors.push({
            row: 1,
            error: foundHeaders.length
              ? `No "Question" column found. This file's columns are: ${foundHeaders.slice(0, 8).join(', ')}. Use Download Template for the expected layout.`
              : 'The file has no rows. Use Download Template for the expected layout.',
          });
          resolve({ validQuestions, errors });
          return;
        }

        const isMissingCell = (val: unknown) => val === undefined || val === null || String(val).trim() === '';

        rawData.forEach((row, index) => {
          const rowNum = index + 2; // Assuming row 1 is header

          // Validate required fields (allow numeric 0 as a valid option/question value)
          if (isMissingCell(row['Question'])) {
            errors.push({ row: rowNum, error: 'Missing Question text' });
            return;
          }

          // Optional "Type" column: MCQ (default), FILL_BLANK, or WRITTEN
          const rawType = String(row['Type'] ?? 'MCQ').trim().toUpperCase().replace(/[\s-]+/g, '_');
          const typeMap: Record<string, 'MCQ' | 'FILL_BLANK' | 'SUBJECTIVE'> = {
            MCQ: 'MCQ',
            FILL_BLANK: 'FILL_BLANK',
            FILL_IN_THE_BLANK: 'FILL_BLANK',
            BLANK: 'FILL_BLANK',
            WRITTEN: 'SUBJECTIVE',
            SUBJECTIVE: 'SUBJECTIVE',
            DESCRIPTIVE: 'SUBJECTIVE',
          };
          const qType = typeMap[rawType];
          if (!qType) {
            errors.push({ row: rowNum, error: `Invalid Type: "${row['Type']}". Use MCQ, FILL_BLANK or WRITTEN.` });
            return;
          }

          if (isMissingCell(row['Category'])) {
            errors.push({ row: rowNum, error: 'Missing Category' });
            return;
          }
          const rawDifficulty = String(row['Difficulty'] ?? '').trim().toLowerCase() || 'medium';
          const difficultyLookup: Record<string, 'Easy' | 'Medium' | 'Hard'> = { easy: 'Easy', medium: 'Medium', hard: 'Hard' };
          const textDifficulty = difficultyLookup[rawDifficulty];
          if (qType !== 'MCQ' && !textDifficulty) {
            errors.push({ row: rowNum, error: `Invalid Difficulty: "${row['Difficulty']}". Must be Easy, Medium, or Hard.` });
            return;
          }
          let textMarks = Number(row['Marks']);
          if (isNaN(textMarks) || textMarks <= 0) textMarks = 1;

          if (qType === 'FILL_BLANK') {
            const accepted = String(row['Correct Answer'] ?? '').split('|').map((a) => a.trim()).filter(Boolean);
            if (accepted.length === 0) {
              errors.push({ row: rowNum, error: 'Fill in the blank needs the answer in "Correct Answer" (separate alternatives with |)' });
              return;
            }
            validQuestions.push({
              type: 'FILL_BLANK',
              question: String(row['Question']).trim(),
              options: {},
              acceptedAnswers: accepted,
              correctAnswer: accepted.join(' | '),
              category: String(row['Category']).trim(),
              difficulty: textDifficulty,
              marks: textMarks,
              explanation: !isMissingCell(row['Explanation']) ? String(row['Explanation']).trim() : undefined,
            });
            return;
          }
          if (qType === 'SUBJECTIVE') {
            validQuestions.push({
              type: 'SUBJECTIVE',
              question: String(row['Question']).trim(),
              options: {},
              correctAnswer: '(marked by trainer)',
              category: String(row['Category']).trim(),
              difficulty: textDifficulty,
              marks: textMarks,
              explanation: !isMissingCell(row['Explanation']) ? String(row['Explanation']).trim() : undefined,
            });
            return;
          }

          if (
            isMissingCell(row['Option A']) ||
            isMissingCell(row['Option B']) ||
            isMissingCell(row['Option C']) ||
            isMissingCell(row['Option D'])
          ) {
            errors.push({ row: rowNum, error: 'Missing one or more options (A, B, C, D)' });
            return;
          }
          
          const correct = String(row['Correct Answer'] ?? '').toUpperCase().trim();
          if (!['A', 'B', 'C', 'D'].includes(correct)) {
            errors.push({ row: rowNum, error: `Invalid Correct Answer: "${correct}". Must be A, B, C, or D.` });
            return;
          }

          if (isMissingCell(row['Category'])) {
            errors.push({ row: rowNum, error: 'Missing Category' });
            return;
          }

          const rawDiff = String(row['Difficulty'] ?? '').trim().toLowerCase() || 'medium'; // blank = Medium
          const difficultyMap: Record<string, 'Easy' | 'Medium' | 'Hard'> = {
            easy: 'Easy',
            medium: 'Medium',
            hard: 'Hard',
          };
          const difficulty = difficultyMap[rawDiff];
          if (!difficulty) {
            errors.push({ row: rowNum, error: `Invalid Difficulty: "${row['Difficulty']}". Must be Easy, Medium, or Hard.` });
            return;
          }

          let marks = Number(row['Marks']);
          if (isNaN(marks) || marks <= 0) {
            marks = 1; // Default
          }

          validQuestions.push({
            type: 'MCQ',
            question: String(row['Question']).trim(),
            options: {
              A: String(row['Option A']).trim(),
              B: String(row['Option B']).trim(),
              C: String(row['Option C']).trim(),
              D: String(row['Option D']).trim(),
            },
            correctAnswer: correct as 'A' | 'B' | 'C' | 'D',
            category: String(row['Category']).trim(),
            difficulty,
            marks,
            explanation: !isMissingCell(row['Explanation']) ? String(row['Explanation']).trim() : undefined,
          });
        });

        resolve({ validQuestions, errors });
      } catch (err) {
        reject(new Error('Failed to parse Excel file'));
      }
    };

    reader.onerror = () => {
      reject(new Error('Failed to read file'));
    };

    reader.readAsArrayBuffer(file);
  });
};

export const downloadTemplate = () => {
  const templateData = [
    {
      'Type': 'MCQ',
      'Question': 'What is 20% of 200?',
      'Option A': '20',
      'Option B': '30',
      'Option C': '40',
      'Option D': '50',
      'Correct Answer': 'C',
      'Category': 'Aptitude',
      'Difficulty': 'Easy',
      'Marks': 1,
      'Explanation': '20/100 * 200 = 40'
    },
    {
      'Type': 'FILL_BLANK',
      'Question': 'The keyword to remove duplicate rows in a SELECT is ____.',
      'Option A': '',
      'Option B': '',
      'Option C': '',
      'Option D': '',
      'Correct Answer': 'DISTINCT|SELECT DISTINCT',
      'Category': 'SQL',
      'Difficulty': 'Easy',
      'Marks': 1,
      'Explanation': 'Separate accepted answers with |. Matching ignores case and extra spaces.'
    },
    {
      'Type': 'WRITTEN',
      'Question': 'Explain the difference between a process and a thread.',
      'Option A': '',
      'Option B': '',
      'Option C': '',
      'Option D': '',
      'Correct Answer': '',
      'Category': 'Operating Systems',
      'Difficulty': 'Medium',
      'Marks': 5,
      'Explanation': 'Written answers are marked by the trainer after the test.'
    }
  ];

  const ws = XLSX.utils.json_to_sheet(templateData);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Template");
  
  XLSX.writeFile(wb, "Question_Bank_Template.xlsx");
};
