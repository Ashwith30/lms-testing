import React, { useState, useEffect } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Card, CardContent } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import { questionService } from '../../services/questionService';
import { testService } from '../../services/testService';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { QuestionBank, Question, TestSettings, TestSectionConfig } from '../../types';

export const CreateTest = () => {
  const { id } = useParams<{ id: string }>();
  const isEditMode = Boolean(id);

  const navigate = useNavigate();
  const { user } = useAuth();
  const { toast } = useToast();

  const [step, setStep] = useState(1);
  const [banks, setBanks] = useState<QuestionBank[]>([]);
  const [allQuestions, setAllQuestions] = useState<Question[]>([]);
  const [isLoading, setIsLoading] = useState(isEditMode);
  
  // Form State
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [selectedBankIds, setSelectedBankIds] = useState<string[]>([]);
  const [selectedQuestionIds, setSelectedQuestionIds] = useState<string[]>([]);
  
  const [settings, setSettings] = useState<TestSettings>({
    duration: 30,
    attemptsAllowed: 1,
    negativeMarking: false,
    randomizeQuestions: true,
    randomizeOptions: true,
    showResultImmediately: true,
    allowBackNavigation: true,
    fullscreenRequired: true,
    autoSubmit: true,
    enableCalculator: false,
    enablePalette: true,
    strikePauseAt: 3,
    strikeSubmitAt: 5,
  });

  // Sections: optional parts of the test, each with its own timer, marks and random draw
  const [useSections, setUseSections] = useState(false);
  const [hadSections, setHadSections] = useState(false);
  const [sections, setSections] = useState<TestSectionConfig[]>([]);
  const [questionSection, setQuestionSection] = useState<Record<string, number>>({});

  const [isSaving, setIsSaving] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [autoSelectCounts, setAutoSelectCounts] = useState({ Easy: 0, Medium: 0, Hard: 0 });

  useEffect(() => {
    const fetchData = async () => {
      try {
        const [banksData, questionsData] = await Promise.all([
          questionService.getQuestionBanks(),
          questionService.getAllQuestions()
        ]);
        setBanks(banksData);
        setAllQuestions(questionsData);

        if (id) {
          const testData = await testService.getTestDetails(id);
          if (testData) {
            setTitle(testData.title);
            setDescription(testData.description || '');
            setSelectedQuestionIds(testData.questionIds || []);
            if (testData.settings) {
              setSettings({ strikePauseAt: 3, strikeSubmitAt: 5, ...testData.settings });
            }
            try {
              const existingSections = await testService.getTestSections(id);
              if (existingSections.length > 0) {
                setUseSections(true);
                setHadSections(true);
                setSections(existingSections.map(({ questionIds: _q, ...rest }) => ({ ...rest, questionIds: [] })));
                const mapping: Record<string, number> = {};
                existingSections.forEach((sec, idx) => sec.questionIds.forEach((qid) => { mapping[qid] = idx; }));
                setQuestionSection(mapping);
              }
            } catch (err) {
              console.warn('Could not load sections', err);
            }

            // Identify which bank IDs the selected questions belong to
            const relevantBankIds = Array.from(new Set(
              questionsData
                .filter(q => testData.questionIds.includes(q.id))
                .map(q => q.questionBankId)
            ));
            setSelectedBankIds(relevantBankIds.length > 0 ? relevantBankIds : banksData.map(b => b.id));
          } else {
            toast('Test not found', 'error');
            const basePath = user?.role === 'institution' ? '/institution' : user?.role === 'admin' ? '/admin' : '/trainer';
            navigate(`${basePath}/tests`);
          }
        }
      } catch (error) {
        console.error("Failed to load test data", error);
        setLoadError('Could not load your question banks. Check that the backend is running and that you are still logged in, then reload this page.');
      } finally {
        setIsLoading(false);
      }
    };
    fetchData();
  }, [id, navigate, toast, user?.id, user?.role]);

  const availableQuestions = allQuestions.filter(q => selectedBankIds.includes(q.questionBankId));

  const toggleBank = (bankId: string) => {
    setSelectedBankIds(prev => {
      const isRemoving = prev.includes(bankId);
      if (isRemoving) {
        const removedQIds = new Set(allQuestions.filter(q => q.questionBankId === bankId).map(q => q.id));
        setSelectedQuestionIds(qPrev => qPrev.filter(qId => !removedQIds.has(qId)));
        return prev.filter(b => b !== bankId);
      }
      return [...prev, bankId];
    });
  };

  const toggleQuestion = (questionId: string) => {
    setSelectedQuestionIds(prev => 
      prev.includes(questionId) ? prev.filter(q => q !== questionId) : [...prev, questionId]
    );
  };

  const selectAllAvailable = () => {
    setSelectedQuestionIds(availableQuestions.map(q => q.id));
    setErrors(prev => ({ ...prev, questions: '' }));
  };

  const handleAutoSelect = () => {
    const pickRandom = (arr: Question[], count: number) => {
      const shuffled = [...arr];
      for (let i = shuffled.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
      }
      return shuffled.slice(0, count).map(q => q.id);
    };

    const easyQs = availableQuestions.filter(q => q.difficulty === 'Easy');
    const medQs = availableQuestions.filter(q => q.difficulty === 'Medium');
    const hardQs = availableQuestions.filter(q => q.difficulty === 'Hard');

    const selectedEasy = pickRandom(easyQs, autoSelectCounts.Easy);
    const selectedMedium = pickRandom(medQs, autoSelectCounts.Medium);
    const selectedHard = pickRandom(hardQs, autoSelectCounts.Hard);

    setSelectedQuestionIds([...selectedEasy, ...selectedMedium, ...selectedHard]);
    setErrors(prev => ({ ...prev, questions: '' }));
  };

  const addSection = () => {
    setSections((prev) => [
      ...prev,
      { title: `Section ${prev.length + 1}`, durationMinutes: null, questionCount: null, marksPerQuestion: null, negativeMarks: null, shuffleQuestions: true, questionIds: [] },
    ]);
  };

  const updateSection = (idx: number, patch: Partial<TestSectionConfig>) => {
    setSections((prev) => prev.map((sec, i) => (i === idx ? { ...sec, ...patch } : sec)));
  };

  const removeSection = (idx: number) => {
    setSections((prev) => prev.filter((_, i) => i !== idx));
    setQuestionSection((prev) => {
      const next: Record<string, number> = {};
      Object.entries(prev).forEach(([qid, secIdx]) => {
        if (secIdx < idx) next[qid] = secIdx;
        else if (secIdx > idx) next[qid] = secIdx - 1;
      });
      return next;
    });
  };

  const buildSectionsPayload = (): TestSectionConfig[] =>
    sections.map((sec, idx) => ({
      ...sec,
      title: sec.title.trim() || `Section ${idx + 1}`,
      questionIds: selectedQuestionIds.filter((qid) => (questionSection[qid] ?? 0) === idx),
    }));

  const validateSections = (): string | null => {
    if (!useSections) return null;
    if (sections.length === 0) return 'Add at least one section, or turn sections off.';
    const payload = buildSectionsPayload();
    for (const sec of payload) {
      if (sec.questionIds.length === 0) return `"${sec.title}" has no questions.`;
      if (sec.questionCount && sec.questionCount > sec.questionIds.length) {
        return `"${sec.title}" draws ${sec.questionCount} questions but only has ${sec.questionIds.length}.`;
      }
    }
    return null;
  };

  const handleSave = async () => {
    if (!title.trim()) {
      toast('Test title is required', 'error');
      return;
    }
    if (selectedQuestionIds.length === 0) {
      toast('Please select at least one question', 'error');
      return;
    }
    if (!Number.isFinite(settings.duration) || settings.duration <= 0) {
      toast('Test duration must be greater than 0 minutes', 'error');
      return;
    }

    const sectionError = validateSections();
    if (sectionError) {
      toast(sectionError, 'error');
      setStep(3);
      return;
    }
    if ((settings.strikeSubmitAt ?? 5) < (settings.strikePauseAt ?? 3)) {
      toast('The auto-submit strike must come at or after the pause strike.', 'error');
      return;
    }

    const testQuestions = allQuestions.filter(q => selectedQuestionIds.includes(q.id));
    const totalMarks = testQuestions.reduce((sum, q) => sum + (Number(q.marks) || 0), 0);
    // Sections are saved after the test; the server then recalculates total marks and duration
    const saveSections = async (testId: string) => {
      if (useSections) {
        await testService.saveTestSections(testId, buildSectionsPayload());
      } else if (hadSections) {
        await testService.saveTestSections(testId, []);
      }
    };

    setIsSaving(true);
    try {
      const basePath = user?.role === 'institution' ? '/institution' : user?.role === 'admin' ? '/admin' : '/trainer';

      if (isEditMode && id) {
        await testService.updateTest(id, {
          title,
          description,
          questionIds: selectedQuestionIds,
          totalMarks,
          settings,
        });
        await saveSections(id);
        toast('Assessment updated successfully!', 'success');
        navigate(`${basePath}/tests`);
      } else {
        const created = await testService.createTest({
          title,
          description,
          questionIds: selectedQuestionIds,
          totalMarks,
          settings,
          createdBy: user?.id || 'unknown',
          status: 'Draft',
        });
        await saveSections(created.id);
        toast('Test created successfully! Please schedule it to make it visible to students.', 'success');
        navigate(`${basePath}/tests/schedule`);
      }
    } catch (e: any) {
      const detail = e?.response?.data?.detail;
      toast(typeof detail === 'string' ? detail : (isEditMode ? 'Failed to update test' : 'Failed to create test'), 'error');
    } finally {
      setIsSaving(false);
    }
  };

  if (isLoading) {
    return <div className="text-center py-16 text-slate-500 font-medium">Loading assessment details...</div>;
  }

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          {isEditMode ? 'Edit Assessment' : 'Create New Assessment'}
        </h1>
        <p className="text-slate-500">
          {isEditMode ? 'Update assessment parameters, selected questions, and proctoring settings.' : 'Configure assessment details and select questions.'}
        </p>
      </div>

      <div className="flex gap-4 mb-6">
        {[1, 2, 3, 4].map((s) => (
          <div key={s} className="flex-1">
            <div className={`h-2 rounded-full ${step >= s ? 'bg-blue-600' : 'bg-slate-200'}`} />
            <p className={`mt-2 text-xs font-medium ${step >= s ? 'text-blue-600' : 'text-slate-500'}`}>
              {s === 1 ? 'Details' : s === 2 ? 'Questions' : s === 3 ? 'Sections' : 'Settings'}
            </p>
          </div>
        ))}
      </div>

      {step === 1 && (
        <Card className="animate-in">
          <CardContent className="p-6 space-y-4">
            <Input 
              label="Test Name" 
              placeholder="e.g. Campus Placement Assessment" 
              value={title}
              onChange={e => { setTitle(e.target.value); setErrors(prev => ({ ...prev, title: '' })); }}
              error={errors.title}
            />
            <div className="space-y-1.5">
              <label className="block text-sm font-medium text-slate-700">Description</label>
              <textarea 
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 min-h-[100px]"
                placeholder="Details about this assessment..."
                value={description}
                onChange={e => setDescription(e.target.value)}
              />
            </div>
            
            <div className="space-y-2 pt-4">
              <label className="block text-sm font-medium text-slate-700">Select Question Banks to draw from</label>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {banks.map(bank => (
                  <label key={bank.id} className={`flex items-center p-4 border rounded-lg cursor-pointer transition-colors ${selectedBankIds.includes(bank.id) ? 'border-blue-500 bg-blue-50' : 'border-slate-200 hover:bg-slate-50'}`}>
                    <input 
                      type="checkbox" 
                      className="h-4 w-4 text-blue-600 rounded border-slate-300"
                      checked={selectedBankIds.includes(bank.id)}
                      onChange={() => { toggleBank(bank.id); setErrors(prev => ({ ...prev, banks: '' })); }}
                    />
                    <div className="ml-3">
                      <p className="text-sm font-medium text-slate-900">{bank.name}</p>
                      <p className="text-xs text-slate-500">{bank.questionCount} Questions</p>
                    </div>
                  </label>
                ))}
                {loadError && (
                  <p className="text-sm text-red-600 col-span-2">{loadError}</p>
                )}
                {!loadError && banks.length === 0 && (
                  <p className="text-sm text-slate-500 col-span-2">
                    <span className="italic">No question banks available to your account yet.</span>{' '}
                    <button
                      type="button"
                      className="text-blue-600 underline font-medium"
                      onClick={() => navigate(`${user?.role === 'institution' ? '/institution' : user?.role === 'admin' ? '/admin' : '/trainer'}/question-bank/upload`)}
                    >
                      Upload a question bank
                    </button>
                  </p>
                )}
              </div>
              {errors.banks && <p className="text-[13px] text-red-500 mt-1.5">{errors.banks}</p>}
            </div>

            <div className="flex justify-end pt-4">
              <Button onClick={() => {
                const newErrors: Record<string, string> = {};
                if (!title.trim()) newErrors.title = 'Please enter a test name';
                if (selectedBankIds.length === 0) newErrors.banks = 'Please select at least one question bank';
                
                if (Object.keys(newErrors).length > 0) {
                  setErrors(newErrors);
                } else {
                  setErrors({});
                  setStep(2);
                }
              }}>Next Step</Button>
            </div>
          </CardContent>
        </Card>
      )}

      {step === 2 && (
        <Card className="animate-in">
          <CardContent className="p-6 space-y-4">
            <div className="flex justify-between items-center pb-4 border-b">
              <h3 className="font-semibold text-lg">Select Questions</h3>
              <div className="flex items-center gap-3">
                <span className="text-sm font-medium text-blue-600 bg-blue-50 px-3 py-1 rounded-full">
                  {selectedQuestionIds.length} Selected
                </span>
                <Button variant="outline" size="sm" onClick={selectAllAvailable}>Select All</Button>
              </div>
            </div>

            <div className="bg-slate-50 p-4 rounded-lg border border-slate-200 space-y-3">
              <h4 className="text-sm font-medium text-slate-700">Auto-Select by Difficulty</h4>
              <div className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-4 gap-3 items-end">
                <div>
                  <Input 
                    type="number" 
                    min={0}
                    label={`Easy (Max: ${availableQuestions.filter(q => q.difficulty === 'Easy').length})`}
                    value={autoSelectCounts.Easy}
                    onChange={e => setAutoSelectCounts(prev => ({ ...prev, Easy: Math.max(0, parseInt(e.target.value) || 0) }))}
                  />
                </div>
                <div>
                  <Input 
                    type="number" 
                    min={0}
                    label={`Medium (Max: ${availableQuestions.filter(q => q.difficulty === 'Medium').length})`}
                    value={autoSelectCounts.Medium}
                    onChange={e => setAutoSelectCounts(prev => ({ ...prev, Medium: Math.max(0, parseInt(e.target.value) || 0) }))}
                  />
                </div>
                <div>
                  <Input 
                    type="number" 
                    min={0}
                    label={`Hard (Max: ${availableQuestions.filter(q => q.difficulty === 'Hard').length})`}
                    value={autoSelectCounts.Hard}
                    onChange={e => setAutoSelectCounts(prev => ({ ...prev, Hard: Math.max(0, parseInt(e.target.value) || 0) }))}
                  />
                </div>
                <Button onClick={handleAutoSelect} variant="outline" className="bg-white w-full">Auto Select</Button>
              </div>
            </div>

            <div className="max-h-[400px] overflow-y-auto space-y-2 pr-2">
              {availableQuestions.map((q, i) => (
                <label key={q.id} className="flex items-start p-3 border border-slate-100 bg-slate-50 rounded-lg hover:bg-slate-100 cursor-pointer">
                  <input 
                    type="checkbox" 
                    className="mt-1 h-4 w-4 text-blue-600 rounded border-slate-300"
                    checked={selectedQuestionIds.includes(q.id)}
                    onChange={() => { toggleQuestion(q.id); setErrors(prev => ({ ...prev, questions: '' })); }}
                  />
                  <div className="ml-3 flex-1">
                    <p className="text-sm font-medium text-slate-900 line-clamp-2">Q{i+1}: {q.question}</p>
                    <div className="flex gap-2 mt-1">
                      <span className="text-xs text-slate-500 bg-slate-200 px-1.5 py-0.5 rounded">{q.category}</span>
                      <span className="text-xs text-slate-500 bg-slate-200 px-1.5 py-0.5 rounded">{q.difficulty}</span>
                    </div>
                  </div>
                </label>
              ))}
            </div>
            {errors.questions && <p className="text-[13px] text-red-500 mt-1.5">{errors.questions}</p>}

            <div className="flex justify-between pt-4">
              <Button variant="outline" onClick={() => setStep(1)}>Back</Button>
              <Button onClick={() => {
                if (selectedQuestionIds.length === 0) {
                  setErrors({ questions: 'Please select at least one question' });
                } else {
                  setErrors({});
                  setStep(3);
                }
              }}>Next Step</Button>
            </div>
          </CardContent>
        </Card>
      )}

      {step === 3 && (
        <Card className="animate-in">
          <CardContent className="p-6 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b">
              <div>
                <h3 className="font-semibold text-lg">Sections</h3>
                <p className="text-sm text-slate-500">
                  Optional. Split the test into parts such as Aptitude, Reasoning and Coding. A section with its own timer locks when its time is up, and students take sections in order.
                </p>
              </div>
              <label className="flex items-center gap-2 shrink-0">
                <input
                  type="checkbox"
                  className="h-4 w-4 text-blue-600 rounded"
                  checked={useSections}
                  onChange={(e) => {
                    setUseSections(e.target.checked);
                    if (e.target.checked && sections.length === 0) addSection();
                  }}
                />
                <span className="text-sm font-medium text-slate-700">Use sections</span>
              </label>
            </div>

            {useSections && (
              <>
                <div className="space-y-4">
                  {sections.map((sec, idx) => {
                    const poolSize = selectedQuestionIds.filter((qid) => (questionSection[qid] ?? 0) === idx).length;
                    return (
                      <div key={idx} className="border border-slate-200 rounded-lg p-4 space-y-3 bg-slate-50">
                        <div className="flex items-start gap-3">
                          <div className="flex-1">
                            <Input
                              label={`Section ${idx + 1} name`}
                              value={sec.title}
                              onChange={(e) => updateSection(idx, { title: e.target.value })}
                            />
                          </div>
                          {sections.length > 1 && (
                            <Button variant="outline" size="sm" className="mt-6" onClick={() => removeSection(idx)}>Remove</Button>
                          )}
                        </div>
                        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                          <Input
                            label="Timer (minutes)"
                            type="number"
                            min={1}
                            placeholder="No timer"
                            value={sec.durationMinutes ?? ''}
                            onChange={(e) => updateSection(idx, { durationMinutes: e.target.value ? Math.max(1, Number(e.target.value)) : null })}
                          />
                          <Input
                            label={`Questions per student (pool ${poolSize})`}
                            type="number"
                            min={1}
                            placeholder="All"
                            value={sec.questionCount ?? ''}
                            onChange={(e) => updateSection(idx, { questionCount: e.target.value ? Math.max(1, Number(e.target.value)) : null })}
                          />
                          <Input
                            label="Marks per question"
                            type="number"
                            min={0}
                            step="0.25"
                            placeholder="From question"
                            value={sec.marksPerQuestion ?? ''}
                            onChange={(e) => updateSection(idx, { marksPerQuestion: e.target.value === '' ? null : Math.max(0, Number(e.target.value)) })}
                          />
                          <Input
                            label="Minus per wrong answer"
                            type="number"
                            min={0}
                            step="0.25"
                            placeholder="Test default"
                            value={sec.negativeMarks ?? ''}
                            onChange={(e) => updateSection(idx, { negativeMarks: e.target.value === '' ? null : Math.max(0, Number(e.target.value)) })}
                          />
                        </div>
                        <label className="flex items-center gap-2">
                          <input
                            type="checkbox"
                            className="h-4 w-4 text-blue-600 rounded"
                            checked={sec.shuffleQuestions}
                            onChange={(e) => updateSection(idx, { shuffleQuestions: e.target.checked })}
                          />
                          <span className="text-sm text-slate-700">Shuffle question order for each student</span>
                        </label>
                        <div>
                          <label className="block text-sm font-medium text-slate-700 mb-1">Instructions shown at the start of this section</label>
                          <textarea
                            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 min-h-[60px]"
                            value={sec.instructions ?? ''}
                            onChange={(e) => updateSection(idx, { instructions: e.target.value || null })}
                          />
                        </div>
                      </div>
                    );
                  })}
                  <Button variant="outline" onClick={addSection}>Add section</Button>
                </div>

                <div className="pt-2">
                  <h4 className="text-sm font-semibold text-slate-800 mb-2">Put each question in a section</h4>
                  <div className="max-h-[360px] overflow-y-auto space-y-2 pr-2">
                    {allQuestions.filter((q) => selectedQuestionIds.includes(q.id)).map((q, i) => (
                      <div key={q.id} className="flex items-center gap-3 p-2 border border-slate-100 bg-white rounded-lg">
                        <p className="flex-1 text-sm text-slate-800 line-clamp-1">
                          Q{i + 1}: {q.question}
                          <span className="ml-2 text-xs text-slate-500">{q.type || 'MCQ'}</span>
                        </p>
                        <select
                          aria-label={`Section for question ${i + 1}`}
                          className="rounded-md border border-slate-300 text-sm px-2 py-1"
                          value={questionSection[q.id] ?? 0}
                          onChange={(e) => setQuestionSection((prev) => ({ ...prev, [q.id]: Number(e.target.value) }))}
                        >
                          {sections.map((sec, idx) => (
                            <option key={idx} value={idx}>{sec.title || `Section ${idx + 1}`}</option>
                          ))}
                        </select>
                      </div>
                    ))}
                  </div>
                </div>
              </>
            )}

            <div className="flex justify-between pt-4 border-t">
              <Button variant="outline" onClick={() => setStep(2)}>Back</Button>
              <Button onClick={() => {
                const err = validateSections();
                if (err) {
                  toast(err, 'error');
                } else {
                  setStep(4);
                }
              }}>Next Step</Button>
            </div>
          </CardContent>
        </Card>
      )}

      {step === 4 && (
        <Card className="animate-in">
          <CardContent className="p-6 space-y-6">
            <h3 className="font-semibold text-lg pb-2 border-b">Test & Proctoring Settings</h3>
            
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div className="space-y-4">
                <Input 
                  label={useSections && sections.length > 0 && sections.every((sec) => sec.durationMinutes) ? 'Duration (set by section timers)' : 'Duration (Minutes)'}
                  type="number"
                  min={5}
                  disabled={useSections && sections.length > 0 && sections.every((sec) => sec.durationMinutes)}
                  value={useSections && sections.length > 0 && sections.every((sec) => sec.durationMinutes)
                    ? sections.reduce((sum, sec) => sum + (sec.durationMinutes || 0), 0)
                    : settings.duration}
                  onChange={e => setSettings({...settings, duration: Number(e.target.value)})}
                />
                <div className="grid grid-cols-2 gap-3">
                  <Input
                    label="Pause for review at strike"
                    type="number"
                    min={1}
                    value={settings.strikePauseAt ?? 3}
                    onChange={e => setSettings({ ...settings, strikePauseAt: Math.max(1, Number(e.target.value) || 1) })}
                  />
                  <Input
                    label="Auto-submit at strike"
                    type="number"
                    min={1}
                    value={settings.strikeSubmitAt ?? 5}
                    onChange={e => setSettings({ ...settings, strikeSubmitAt: Math.max(1, Number(e.target.value) || 1) })}
                  />
                </div>
                <p className="text-xs text-slate-500">
                  Tab switches, leaving fullscreen, reloads, second screens and similar events are strikes. Strikes before the pause are warnings.
                </p>
              </div>
              
              <div className="space-y-4 pt-1">
                <label className="flex items-center gap-3">
                  <input type="checkbox" className="h-4 w-4 text-blue-600 rounded"
                    checked={settings.randomizeQuestions}
                    onChange={e => setSettings({...settings, randomizeQuestions: e.target.checked})} />
                  <span className="text-sm text-slate-700">Randomize Questions</span>
                </label>
                
                <label className="flex items-center gap-3">
                  <input type="checkbox" className="h-4 w-4 text-blue-600 rounded"
                    checked={settings.randomizeOptions}
                    onChange={e => setSettings({...settings, randomizeOptions: e.target.checked})} />
                  <span className="text-sm text-slate-700">Randomize Options</span>
                </label>
                
                <label className="flex items-center gap-3">
                  <input type="checkbox" className="h-4 w-4 text-blue-600 rounded"
                    checked={settings.fullscreenRequired}
                    onChange={e => setSettings({...settings, fullscreenRequired: e.target.checked})} />
                  <span className="text-sm text-slate-700 font-medium">Require Fullscreen Mode (Anti-cheat)</span>
                </label>
                
                <label className="flex items-center gap-3">
                  <input type="checkbox" className="h-4 w-4 text-blue-600 rounded"
                    checked={settings.negativeMarking}
                    onChange={e => setSettings({...settings, negativeMarking: e.target.checked})} />
                  <span className="text-sm text-slate-700">Enable Negative Marking</span>
                </label>
                {settings.negativeMarking && (
                  <Input
                    label="Minus per wrong answer (blank = a quarter of the question's marks)"
                    type="number"
                    min={0}
                    step="0.25"
                    value={settings.negativeMarkValue ?? ''}
                    onChange={e => setSettings({ ...settings, negativeMarkValue: e.target.value === '' ? null : Math.max(0, Number(e.target.value)) })}
                  />
                )}

                <label className="flex items-center gap-3">
                  <input type="checkbox" className="h-4 w-4 text-blue-600 rounded"
                    checked={settings.showResultImmediately}
                    onChange={e => setSettings({...settings, showResultImmediately: e.target.checked})} />
                  <span className="text-sm text-slate-700">Show Results Immediately after Submit</span>
                </label>
              </div>
            </div>

            <div className="flex justify-between pt-6 border-t mt-6">
              <Button variant="outline" onClick={() => setStep(3)}>Back</Button>
              <Button onClick={handleSave} isLoading={isSaving} className="bg-blue-600 hover:bg-blue-700 font-bold px-8">
                {isEditMode ? 'Update Assessment' : 'Create Test'}
              </Button>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
};
