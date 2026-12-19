import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Building2,
  Calendar,
  GitBranch,
  Users,
  ChevronRight,
  CheckCircle2,
  RotateCcw,
  Clock,
  ArrowLeft,
  Layers,
} from 'lucide-react';
import {
  COLLEGES,
  EMPTY_COLLEGE_SCOPE,
  formatBranchesLabel,
  formatSectionsLabel,
  getCollegeById,
  isScopeComplete,
  normalizeBranches,
  normalizeSections,
  type CollegeScope,
} from '../../data/collegeHierarchy';
import { Button } from '../ui/Button';

interface CollegeScopeSelectorProps {
  moduleLabel: string;
  scope: CollegeScope;
  onChange: (next: CollegeScope) => void;
}

export const CollegeScopeSelector: React.FC<CollegeScopeSelectorProps> = ({
  moduleLabel,
  scope,
  onChange,
}) => {
  const selectedCollege = getCollegeById(scope.collegeId);
  const complete = isScopeComplete(scope);

  const [editingStep, setEditingStep] = useState<'branches' | 'sections' | null>(null);
  const [draftBranches, setDraftBranches] = useState<string[]>(scope.branches);
  const [draftSections, setDraftSections] = useState<string[]>(scope.sections);
  const selectAllBranchesRef = useRef<HTMLInputElement>(null);
  const selectAllSectionsRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setDraftBranches(scope.branches);
  }, [scope.collegeId, scope.year, scope.branches]);

  useEffect(() => {
    setDraftSections(scope.sections);
  }, [scope.collegeId, scope.year, scope.branches, scope.sections]);

  const availableBranches = selectedCollege?.branches ?? [];
  const normalizedDraftBranches = useMemo(
    () => normalizeBranches(scope.collegeId, draftBranches),
    [scope.collegeId, draftBranches]
  );

  const allBranchesSelected =
    availableBranches.length > 0 && normalizedDraftBranches.length === availableBranches.length;
  const someBranchesSelected =
    normalizedDraftBranches.length > 0 && normalizedDraftBranches.length < availableBranches.length;

  const availableSections = selectedCollege?.sections ?? [];
  const normalizedDraftSections = useMemo(
    () => normalizeSections(scope.collegeId, draftSections),
    [scope.collegeId, draftSections]
  );

  const allSectionsSelected =
    availableSections.length > 0 && normalizedDraftSections.length === availableSections.length;
  const someSectionsSelected =
    normalizedDraftSections.length > 0 && normalizedDraftSections.length < availableSections.length;

  useEffect(() => {
    if (selectAllBranchesRef.current) {
      selectAllBranchesRef.current.indeterminate = someBranchesSelected;
    }
  }, [someBranchesSelected]);

  useEffect(() => {
    if (selectAllSectionsRef.current) {
      selectAllSectionsRef.current.indeterminate = someSectionsSelected;
    }
  }, [someSectionsSelected]);

  const selectCollege = (collegeId: string) => {
    setEditingStep(null);
    setDraftBranches([]);
    setDraftSections([]);
    onChange({
      collegeId,
      year: null,
      branches: [],
      sections: [],
    });
  };

  const selectYear = (year: string) => {
    setEditingStep(null);
    setDraftBranches([]);
    setDraftSections([]);
    onChange({
      ...scope,
      year,
      branches: [],
      sections: [],
    });
  };

  const toggleDraftBranch = (branch: string) => {
    setDraftBranches((prev) => {
      const next = prev.includes(branch)
        ? prev.filter((item) => item !== branch)
        : [...prev, branch];
      return normalizeBranches(scope.collegeId, next);
    });
  };

  const toggleSelectAllBranches = () => {
    if (allBranchesSelected) {
      setDraftBranches([]);
    } else {
      setDraftBranches([...availableBranches]);
    }
  };

  const confirmBranches = () => {
    if (normalizedDraftBranches.length === 0) return;
    const wasEditingComplete = editingStep === 'branches' && complete;
    setEditingStep(null);
    onChange({
      ...scope,
      branches: normalizedDraftBranches,
      sections: wasEditingComplete ? scope.sections : [],
    });
  };

  const toggleDraftSection = (section: string) => {
    setDraftSections((prev) => {
      const next = prev.includes(section)
        ? prev.filter((item) => item !== section)
        : [...prev, section];
      return normalizeSections(scope.collegeId, next);
    });
  };

  const toggleSelectAllSections = () => {
    if (allSectionsSelected) {
      setDraftSections([]);
    } else {
      setDraftSections([...availableSections]);
    }
  };

  const confirmSections = () => {
    if (normalizedDraftSections.length === 0) return;
    setEditingStep(null);
    onChange({
      ...scope,
      sections: normalizedDraftSections,
    });
  };

  const openBranchEditor = () => {
    setDraftBranches(scope.branches);
    setEditingStep('branches');
  };

  const openSectionEditor = () => {
    setDraftSections(scope.sections);
    setEditingStep('sections');
  };

  const cancelEditor = () => {
    setDraftBranches(scope.branches);
    setDraftSections(scope.sections);
    setEditingStep(null);
  };

  const resetToCollege = () => {
    setEditingStep(null);
    setDraftBranches([]);
    setDraftSections([]);
    onChange({ ...EMPTY_COLLEGE_SCOPE });
  };

  const resetToYear = () => {
    setEditingStep(null);
    setDraftBranches([]);
    setDraftSections([]);
    onChange({ collegeId: scope.collegeId, year: null, branches: [], sections: [] });
  };

  const resetToBranches = () => {
    setEditingStep(null);
    setDraftBranches(scope.branches);
    setDraftSections([]);
    onChange({ collegeId: scope.collegeId, year: scope.year, branches: [], sections: [] });
  };

  const activeBranchesLabel = formatBranchesLabel(scope.branches, scope.collegeId);
  const draftBranchesLabel = formatBranchesLabel(normalizedDraftBranches, scope.collegeId);
  const activeSectionsLabel = formatSectionsLabel(scope.sections, scope.collegeId);
  const draftSectionsLabel = formatSectionsLabel(normalizedDraftSections, scope.collegeId);
  const isMergedActive = scope.branches.length > 1 || scope.sections.length > 1;

  // Compact active bar once College -> Year -> Branch(es) -> Section(s) are selected
  if (complete && selectedCollege && editingStep === null) {
    return (
      <div className="bg-white rounded-xl border border-blue-200/80 shadow-xs p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <nav
          aria-label="Selected college scope"
          className="flex flex-wrap items-center gap-1.5 text-xs"
        >
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-blue-600 text-white font-semibold">
            <Building2 className="w-3.5 h-3.5" />
            {selectedCollege.code}
          </span>
          <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
          <button
            type="button"
            onClick={resetToYear}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-slate-100 hover:bg-blue-50 hover:text-blue-700 text-slate-700 font-semibold transition-colors cursor-pointer"
            title="Change Year"
          >
            <Calendar className="w-3 h-3 text-slate-500" />
            {scope.year}
          </button>
          <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
          <button
            type="button"
            onClick={openBranchEditor}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-slate-100 hover:bg-blue-50 hover:text-blue-700 text-slate-700 font-semibold transition-colors cursor-pointer"
            title="Switch or Merge Branches"
          >
            <GitBranch className="w-3 h-3 text-slate-500" />
            {activeBranchesLabel}
          </button>
          <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
          <button
            type="button"
            onClick={openSectionEditor}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 font-semibold transition-colors cursor-pointer"
            title="Switch or Merge Sections"
          >
            <Users className="w-3 h-3 text-blue-600" />
            {activeSectionsLabel}
          </button>
          {isMergedActive && (
            <span className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-indigo-50 text-indigo-700 border border-indigo-200 font-semibold text-[11px]">
              <Layers className="w-3 h-3" />
              Merged
            </span>
          )}
        </nav>

        <div className="flex items-center gap-2 self-start lg:self-auto">
          <Button
            type="button"
            variant="outline"
            onClick={openSectionEditor}
            className="text-xs py-1.5 px-3 border-slate-200 text-slate-700 hover:bg-slate-50"
          >
            Edit Sections
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={resetToCollege}
            className="text-xs py-1.5 px-3 border-slate-200 text-slate-700 hover:bg-slate-50"
          >
            <RotateCcw className="w-3.5 h-3.5 mr-1.5" />
            Change College
          </Button>
        </div>
      </div>
    );
  }

  // Step 1: Select College (HITAM / AVN)
  if (!selectedCollege) {
    return (
      <section className="bg-white rounded-2xl border border-[#e2e5ea] shadow-xs p-6 sm:p-8 space-y-6">
        <div>
          <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-blue-700 bg-blue-50 border border-blue-100 px-2.5 py-1 rounded-md">
            Step 1 of 4 • College Selection
          </span>
          <h2 className="text-xl font-bold text-[#1a1d23] mt-3">
            Select a College for {moduleLabel}
          </h2>
          <p className="text-sm text-slate-500 mt-1">
            Choose the college first to configure year, branch, and section-wise {moduleLabel.toLowerCase()}.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {COLLEGES.map((college) => (
            <button
              key={college.id}
              type="button"
              onClick={() => selectCollege(college.id)}
              className="group text-left bg-white rounded-xl border border-[#e2e5ea] hover:border-blue-400 hover:shadow-md p-5 transition-all cursor-pointer flex flex-col justify-between gap-4 focus-visible:outline-2 focus-visible:outline-blue-600 focus-visible:outline-offset-2"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="h-11 w-11 rounded-xl bg-blue-50 text-blue-600 group-hover:bg-blue-600 group-hover:text-white flex items-center justify-center transition-colors shrink-0">
                  <Building2 className="w-5 h-5" />
                </div>
                {college.configured ? (
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-md">
                    <CheckCircle2 className="w-3 h-3" />
                    Active
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-700 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-md">
                    <Clock className="w-3 h-3" />
                    Coming Soon
                  </span>
                )}
              </div>

              <div>
                <h3 className="text-lg font-bold text-[#1a1d23] group-hover:text-blue-700 transition-colors">
                  {college.code}
                </h3>
                <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
                  {college.name}
                </p>
                <p className="text-[11px] text-slate-400 mt-1">{college.location}</p>
              </div>

              <div className="flex items-center justify-between pt-3 border-t border-slate-100 text-xs font-semibold text-blue-600">
                <span>
                  {college.configured
                    ? `${college.years.length} Years • ${college.branches.length} Branches • ${college.sections.length} Sections`
                    : 'Hierarchy setup pending'}
                </span>
                <ChevronRight className="w-4 h-4 group-hover:translate-x-0.5 transition-transform" />
              </div>
            </button>
          ))}
        </div>
      </section>
    );
  }

  // Unconfigured college state (e.g., AVN for now)
  if (!selectedCollege.configured) {
    return (
      <section className="bg-white rounded-2xl border border-[#e2e5ea] shadow-xs p-6 sm:p-8 space-y-5">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <button
            type="button"
            onClick={resetToCollege}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-blue-600 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Back to College Selection
          </button>
          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-700 bg-amber-50 border border-amber-200 px-2.5 py-0.5 rounded-md">
            <Clock className="w-3 h-3" />
            Setup Pending
          </span>
        </div>

        <div className="py-6 text-center max-w-md mx-auto space-y-3">
          <div className="h-12 w-12 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center mx-auto">
            <Building2 className="w-6 h-6" />
          </div>
          <h2 className="text-lg font-bold text-[#1a1d23]">
            {selectedCollege.code} ({selectedCollege.name})
          </h2>
          <p className="text-sm text-slate-500">
            Year, branch, and section configuration for {selectedCollege.code} is not enabled yet. Switch to HITAM to manage {moduleLabel.toLowerCase()} now.
          </p>
          <div className="flex items-center justify-center gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={resetToCollege}
              className="text-xs border-slate-200 text-slate-700"
            >
              Change College
            </Button>
            <Button
              type="button"
              onClick={() => selectCollege('hitam')}
              className="text-xs bg-blue-600 hover:bg-blue-700 text-white"
            >
              Continue with HITAM
            </Button>
          </div>
        </div>
      </section>
    );
  }

  // Configured college (HITAM): Progressive Year -> Branch(es) -> Section(s) drill-down
  const showBranchesStep =
    Boolean(scope.year) && (scope.branches.length === 0 || editingStep === 'branches');
  const showSectionsStep =
    Boolean(scope.year) &&
    scope.branches.length > 0 &&
    !showBranchesStep &&
    (!complete || editingStep === 'sections');

  const currentStep = !scope.year ? 2 : showBranchesStep ? 3 : 4;

  const steps = [
    { num: 1, label: 'College', value: selectedCollege.code, onClick: resetToCollege },
    { num: 2, label: 'Year', value: scope.year, onClick: scope.year ? resetToYear : undefined },
    {
      num: 3,
      label: 'Branches',
      value: showBranchesStep ? draftBranchesLabel || null : activeBranchesLabel || null,
      onClick: scope.branches.length > 0 && !showBranchesStep ? resetToBranches : undefined,
    },
    {
      num: 4,
      label: 'Sections',
      value: showSectionsStep ? draftSectionsLabel || activeSectionsLabel || null : activeSectionsLabel || null,
      onClick: undefined,
    },
  ];

  return (
    <section className="bg-white rounded-2xl border border-[#e2e5ea] shadow-xs p-6 sm:p-8 space-y-6">
      {/* Interactive Stepper / Breadcrumb */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100">
        <nav aria-label="Selection progress" className="flex flex-wrap items-center gap-1.5">
          {steps.map((step, idx) => {
            const isCompleted = Boolean(step.value);
            const isActive = step.num === currentStep;
            return (
              <React.Fragment key={step.label}>
                <button
                  type="button"
                  disabled={!step.onClick}
                  onClick={step.onClick}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold transition-colors ${
                    isActive
                      ? 'bg-blue-600 text-white shadow-xs'
                      : isCompleted
                      ? 'bg-blue-50 text-blue-700 hover:bg-blue-100 cursor-pointer'
                      : 'bg-slate-100 text-slate-400 cursor-default'
                  }`}
                >
                  <span>{step.value || step.label}</span>
                </button>
                {idx < steps.length - 1 && (
                  <ChevronRight className="w-3.5 h-3.5 text-slate-300" />
                )}
              </React.Fragment>
            );
          })}
        </nav>

        <button
          type="button"
          onClick={resetToCollege}
          className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 hover:text-blue-600 cursor-pointer self-start sm:self-auto"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          Change College
        </button>
      </div>

      {/* Step 2: Year */}
      {!scope.year && (
        <div className="space-y-4">
          <div>
            <span className="text-[11px] font-semibold uppercase tracking-wider text-blue-600">
              Step 2 of 4 • {selectedCollege.code}
            </span>
            <h2 className="text-lg font-bold text-[#1a1d23] mt-1">Select Academic Year</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Choose the year to view available branches for {selectedCollege.code}.
            </p>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {selectedCollege.years.map((year) => (
              <button
                key={year}
                type="button"
                onClick={() => selectYear(year)}
                className="group p-4 rounded-xl border border-[#e2e5ea] hover:border-blue-400 hover:bg-blue-50/40 text-left transition-all cursor-pointer focus-visible:outline-2 focus-visible:outline-blue-600 focus-visible:outline-offset-2"
              >
                <Calendar className="w-4 h-4 text-blue-600 mb-2" />
                <div className="text-sm font-bold text-[#1a1d23] group-hover:text-blue-700">
                  {year}
                </div>
                <div className="text-[11px] text-slate-400 mt-0.5">
                  {selectedCollege.branches.length} branches
                </div>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Step 3: Branch(es) — Multi-select */}
      {showBranchesStep && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
            <div>
              <span className="text-[11px] font-semibold uppercase tracking-wider text-blue-600">
                Step 3 of 4 • {selectedCollege.code} • {scope.year}
              </span>
              <h2 className="text-lg font-bold text-[#1a1d23] mt-1">Select Branch(es)</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Pick one branch, or select multiple branches when merging classes for {scope.year}.
              </p>
            </div>

            <label className="inline-flex items-center gap-2 min-h-[44px] px-3 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100/80 text-xs font-semibold text-slate-700 cursor-pointer self-start sm:self-auto select-none">
              <input
                ref={selectAllBranchesRef}
                type="checkbox"
                checked={allBranchesSelected}
                onChange={toggleSelectAllBranches}
                className="w-4 h-4 rounded accent-blue-600 cursor-pointer focus-visible:outline-2 focus-visible:outline-blue-600 focus-visible:outline-offset-2"
              />
              <span>Select all ({availableBranches.length})</span>
            </label>
          </div>

          <fieldset className="space-y-4">
            <legend className="sr-only">
              Select one or more branches for {scope.year}
            </legend>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {availableBranches.map((branch) => {
                const checked = normalizedDraftBranches.includes(branch);
                return (
                  <label
                    key={branch}
                    className={`group relative flex flex-col justify-between min-h-[100px] p-4 rounded-xl border text-left transition-all cursor-pointer select-none ${
                      checked
                        ? 'border-blue-500 bg-blue-50/60 ring-1 ring-blue-500/20 shadow-xs'
                        : 'border-[#e2e5ea] bg-white hover:border-blue-400 hover:bg-blue-50/30'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 mb-2">
                      <GitBranch
                        className={`w-4 h-4 ${
                          checked ? 'text-blue-700' : 'text-blue-600'
                        }`}
                      />
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleDraftBranch(branch)}
                        className="w-4 h-4 rounded accent-blue-600 cursor-pointer focus-visible:outline-2 focus-visible:outline-blue-600 focus-visible:outline-offset-2"
                      />
                    </div>
                    <div>
                      <div
                        className={`text-sm font-bold ${
                          checked
                            ? 'text-blue-800'
                            : 'text-[#1a1d23] group-hover:text-blue-700'
                        }`}
                      >
                        {branch}
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        {checked ? 'Selected' : `${selectedCollege.sections.length} sections`}
                      </div>
                    </div>
                  </label>
                );
              })}
            </div>
          </fieldset>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-4 border-t border-slate-100">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              {normalizedDraftBranches.length === 0 ? (
                <span className="text-slate-500">
                  Select at least one branch to continue.
                </span>
              ) : normalizedDraftBranches.length === 1 ? (
                <span className="font-semibold text-slate-700">
                  Selected: <span className="text-blue-700">{draftBranchesLabel}</span>
                </span>
              ) : (
                <>
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-700 border border-indigo-200 font-semibold text-[11px]">
                    <Layers className="w-3 h-3" />
                    Merged ({normalizedDraftBranches.length} branches)
                  </span>
                  <span className="font-semibold text-slate-700">
                    {draftBranchesLabel}
                  </span>
                </>
              )}
            </div>

            <div className="flex items-center gap-2 self-end sm:self-auto">
              {editingStep === 'branches' && complete && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={cancelEditor}
                  className="text-xs py-1.5 px-3 border-slate-200 text-slate-600"
                >
                  Cancel
                </Button>
              )}
              <Button
                type="button"
                disabled={normalizedDraftBranches.length === 0}
                onClick={confirmBranches}
                className="text-xs py-2 px-4 bg-blue-600 hover:bg-blue-700 text-white disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {editingStep === 'branches' && complete
                  ? 'Apply Branches'
                  : 'Continue to Sections'}
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Step 4: Section(s) — Multi-select for single or merged sections */}
      {showSectionsStep && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
            <div>
              <span className="text-[11px] font-semibold uppercase tracking-wider text-blue-600">
                Step 4 of 4 • {selectedCollege.code} • {scope.year} • {activeBranchesLabel}
              </span>
              <h2 className="text-lg font-bold text-[#1a1d23] mt-1">
                Select Section(s)
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Pick one section, or select multiple sections when merging classes for {moduleLabel.toLowerCase()}.
              </p>
            </div>

            <label className="inline-flex items-center gap-2 min-h-[44px] px-3 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100/80 text-xs font-semibold text-slate-700 cursor-pointer self-start sm:self-auto select-none">
              <input
                ref={selectAllSectionsRef}
                type="checkbox"
                checked={allSectionsSelected}
                onChange={toggleSelectAllSections}
                className="w-4 h-4 rounded accent-blue-600 cursor-pointer focus-visible:outline-2 focus-visible:outline-blue-600 focus-visible:outline-offset-2"
              />
              <span>Select all ({availableSections.length})</span>
            </label>
          </div>

          <fieldset className="space-y-4">
            <legend className="sr-only">
              Select one or more sections for {activeBranchesLabel}
            </legend>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {availableSections.map((section) => {
                const checked = normalizedDraftSections.includes(section);
                return (
                  <label
                    key={section}
                    className={`group relative flex flex-col justify-between min-h-[104px] p-4 rounded-xl border text-left transition-all cursor-pointer select-none ${
                      checked
                        ? 'border-blue-500 bg-blue-50/60 ring-1 ring-blue-500/20 shadow-xs'
                        : 'border-[#e2e5ea] bg-white hover:border-blue-400 hover:bg-blue-50/30'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 mb-2">
                      <Users
                        className={`w-4 h-4 ${
                          checked ? 'text-blue-700' : 'text-blue-600'
                        }`}
                      />
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleDraftSection(section)}
                        className="w-4 h-4 rounded accent-blue-600 cursor-pointer focus-visible:outline-2 focus-visible:outline-blue-600 focus-visible:outline-offset-2"
                      />
                    </div>
                    <div>
                      <div
                        className={`text-sm font-bold ${
                          checked
                            ? 'text-blue-800'
                            : 'text-[#1a1d23] group-hover:text-blue-700'
                        }`}
                      >
                        {section}
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        {checked ? 'Selected' : 'Click to include'}
                      </div>
                    </div>
                  </label>
                );
              })}
            </div>
          </fieldset>

          {/* Confirmation Footer */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-4 border-t border-slate-100">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              {normalizedDraftSections.length === 0 ? (
                <span className="text-slate-500">
                  Select at least one section to continue.
                </span>
              ) : normalizedDraftSections.length === 1 ? (
                <span className="font-semibold text-slate-700">
                  Selected: <span className="text-blue-700">{draftSectionsLabel}</span>
                </span>
              ) : (
                <>
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-700 border border-indigo-200 font-semibold text-[11px]">
                    <Layers className="w-3 h-3" />
                    Merged ({normalizedDraftSections.length} sections)
                  </span>
                  <span className="font-semibold text-slate-700">
                    {draftSectionsLabel}
                  </span>
                </>
              )}
            </div>

            <div className="flex items-center gap-2 self-end sm:self-auto">
              {editingStep === 'sections' && complete && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={cancelEditor}
                  className="text-xs py-1.5 px-3 border-slate-200 text-slate-600"
                >
                  Cancel
                </Button>
              )}
              <Button
                type="button"
                disabled={normalizedDraftSections.length === 0}
                onClick={confirmSections}
                className="text-xs py-2 px-4 bg-blue-600 hover:bg-blue-700 text-white disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {normalizedDraftSections.length > 1 || scope.branches.length > 1
                  ? `Open ${moduleLabel} for Merged Cohort`
                  : `Open ${moduleLabel}`}
              </Button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
