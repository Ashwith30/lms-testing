import React, { useState, useEffect, useRef } from 'react';
import {
  Gamepad2,
  Lock,
  Unlock,
  ArrowLeft,
  Maximize2,
  Minimize2,
  Play,
  Clock,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { Button } from '../../components/ui/Button';
import cognizantLogo from '../../assets/companies/cognizant.png';
import accentureLogo from '../../assets/companies/accenture.png';
import ibmLogo from '../../assets/companies/ibm.png';

export interface GameItem {
  id: string;
  companyId: string;
  title: string;
  description: string;
  artwork: string;
  url: string;
  accentBg: string;
  locked: boolean;
}

export interface CompanyGamesTrack {
  id: 'cognizant' | 'accenture' | 'ibm';
  name: string;
  logo: string;
  tagline: string;
  available: boolean;
}

export const COMPANY_GAME_TRACKS: CompanyGamesTrack[] = [
  {
    id: 'cognizant',
    name: 'Cognizant',
    logo: cognizantLogo,
    tagline: 'GenC & Cognizant cognitive assessment games',
    available: true,
  },
  {
    id: 'accenture',
    name: 'Accenture',
    logo: accentureLogo,
    tagline: 'Cognitive & gamified assessment practice',
    available: false,
  },
  {
    id: 'ibm',
    name: 'IBM',
    logo: ibmLogo,
    tagline: 'IBM Cognitive Ability Games practice',
    available: false,
  },
];

export const PHONETIC_GAMES: GameItem[] = [
  {
    id: 'motion',
    companyId: 'cognizant',
    title: 'Motion Challenge',
    description: 'Slide the blocks. Make a path. Roll the red ball home.',
    artwork: '/games-suite/shared/art/motion.svg',
    url: '/games-suite/games/motion/index.html',
    accentBg: 'from-rose-50 to-orange-50',
    locked: false,
  },
  {
    id: 'inductive',
    companyId: 'cognizant',
    title: 'Inductive Challenge',
    description: 'Find the hidden rule that connects the grids.',
    artwork: '/games-suite/shared/art/inductive.svg',
    url: '/games-suite/games/inductive/index.html',
    accentBg: 'from-blue-50 to-indigo-50',
    locked: false,
  },
  {
    id: 'deductive',
    companyId: 'cognizant',
    title: 'Deductive Challenge',
    description: 'Work out which symbol fits.',
    artwork: '/games-suite/shared/art/deductive.svg',
    url: '/games-suite/games/deductive/index.html',
    accentBg: 'from-violet-50 to-purple-50',
    locked: false,
  },
  {
    id: 'switch',
    companyId: 'cognizant',
    title: 'Switch Challenge',
    description: 'Pick the code that reorders the shapes.',
    artwork: '/games-suite/shared/art/switch.svg',
    url: '/games-suite/games/switch/index.html',
    accentBg: 'from-amber-50 to-yellow-50',
    locked: false,
  },
  {
    id: 'grid',
    companyId: 'cognizant',
    title: 'Grid Challenge',
    description: 'Remember the dots in order.',
    artwork: '/games-suite/shared/art/grid.svg',
    url: '/games-suite/games/grid-digit/index.html?embed=true&game=grid',
    accentBg: 'from-emerald-50 to-teal-50',
    locked: false,
  },
  {
    id: 'digit',
    companyId: 'cognizant',
    title: 'Digit Challenge',
    description: 'Make the equation hit its target.',
    artwork: '/games-suite/shared/art/digit.svg',
    url: '/games-suite/games/grid-digit/index.html?embed=true&game=digit',
    accentBg: 'from-sky-50 to-cyan-50',
    locked: false,
  },
];

const GAMES_STORAGE_KEY = 'phonetic_games_v5';

export const Games = () => {
  const { user } = useAuth();
  const isAdminOrTrainer =
    user?.role === 'admin' || user?.role === 'trainer' || user?.role === 'institution';

  const [games, setGames] = useState<GameItem[]>(() => {
    try {
      const saved = localStorage.getItem(GAMES_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          const lockMap = new Map<string, boolean>(
            parsed.map((item: { id: string; locked: boolean }) => [item.id, Boolean(item.locked)])
          );
          return PHONETIC_GAMES.map((game) => ({
            ...game,
            locked: lockMap.get(game.id) ?? game.locked,
          }));
        }
      }
    } catch {
      // ignore
    }
    return PHONETIC_GAMES;
  });

  const [selectedCompanyId, setSelectedCompanyId] = useState<CompanyGamesTrack['id'] | null>(null);
  const [activeGameId, setActiveGameId] = useState<string | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const playerContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    try {
      localStorage.setItem(
        GAMES_STORAGE_KEY,
        JSON.stringify(games.map(({ id, locked }) => ({ id, locked })))
      );
    } catch {
      // ignore
    }
  }, [games]);

  useEffect(() => {
    const onFullscreenChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', onFullscreenChange);
  }, []);

  const toggleLock = (id: string) => {
    setGames((prev) =>
      prev.map((game) => (game.id === id ? { ...game, locked: !game.locked } : game))
    );
  };

  const toggleFullscreen = async () => {
    const el = playerContainerRef.current;
    if (!el) return;
    try {
      if (!document.fullscreenElement) {
        await el.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // ignore browser fullscreen errors
    }
  };

  const selectedCompany = selectedCompanyId
    ? COMPANY_GAME_TRACKS.find((c) => c.id === selectedCompanyId) ?? null
    : null;

  const companyGames = selectedCompanyId
    ? games.filter((g) => g.companyId === selectedCompanyId)
    : [];
  const visibleGames = isAdminOrTrainer
    ? companyGames
    : companyGames.filter((g) => !g.locked);

  const activeGame = activeGameId ? games.find((g) => g.id === activeGameId) ?? null : null;

  // 1. Embedded Game Player View
  if (activeGame) {
    return (
      <div
        ref={playerContainerRef}
        className={`flex flex-col bg-white ${
          isFullscreen
            ? 'h-screen w-screen'
            : 'rounded-2xl border border-slate-200 shadow-xs overflow-hidden h-[calc(100vh-8.5rem)] min-h-[600px]'
        }`}
      >
        <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-slate-200 bg-slate-50/80 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                if (document.fullscreenElement) {
                  void document.exitFullscreen().catch(() => {});
                }
                setActiveGameId(null);
              }}
              className="text-xs py-1.5 px-3 border-slate-200 bg-white text-slate-700 hover:bg-slate-100"
            >
              <ArrowLeft className="w-3.5 h-3.5 mr-1.5" />
              Back to {selectedCompany?.name || 'Games'}
            </Button>
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-slate-900 truncate">
                {activeGame.title}
              </h2>
            </div>
          </div>

          <Button
            type="button"
            variant="outline"
            onClick={toggleFullscreen}
            className="text-xs py-1.5 px-3 border-slate-200 bg-white text-slate-700 hover:bg-slate-100 shrink-0"
          >
            {isFullscreen ? (
              <>
                <Minimize2 className="w-3.5 h-3.5 mr-1.5" />
                Exit Fullscreen
              </>
            ) : (
              <>
                <Maximize2 className="w-3.5 h-3.5 mr-1.5" />
                Fullscreen
              </>
            )}
          </Button>
        </div>

        <iframe
          key={activeGame.id}
          src={activeGame.url}
          title={activeGame.title}
          allow="fullscreen"
          className="w-full flex-1 border-0 bg-white"
        />
      </div>
    );
  }

  return (
    <div className="space-y-6 animate-in pb-16 font-sans text-slate-900">
      {/* 2. Company Selection View */}
      {!selectedCompany ? (
        <div className="min-h-[calc(100vh-11rem)] flex flex-col items-center justify-center">
          <div className="w-full max-w-6xl mx-auto space-y-8">
            <div className="text-center">
              <h2 className="text-2xl sm:text-3xl font-bold text-slate-900">Select a Company</h2>
              <p className="text-sm text-slate-500 mt-1.5">
                Pick a company below to open its cognitive games suite
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
              {COMPANY_GAME_TRACKS.map((company) => (
                <button
                  key={company.id}
                  type="button"
                  onClick={() => setSelectedCompanyId(company.id)}
                  className="group text-left bg-white rounded-2xl border border-slate-200/90 hover:border-blue-400 hover:shadow-lg transition-all duration-200 overflow-hidden cursor-pointer flex flex-col justify-between focus-visible:outline-2 focus-visible:outline-blue-600 focus-visible:outline-offset-2"
                >
                  {/* Logo Banner */}
                  <div className="relative h-52 bg-white flex items-center justify-center p-8 border-b border-slate-100">
                    <img
                      src={company.logo}
                      alt={`${company.name} logo`}
                      className="max-h-28 max-w-[82%] object-contain group-hover:scale-105 transition-transform duration-300"
                    />
                  </div>

                  {/* Card Footer */}
                  <div className="p-6 bg-slate-50/40 flex-1">
                    <h3 className="text-lg font-bold text-slate-900 group-hover:text-blue-700 transition-colors">
                      {company.name}
                    </h3>
                    <p className="text-sm text-slate-500 mt-1">{company.tagline}</p>
                  </div>
                </button>
              ))}
            </div>
          </div>
        </div>
      ) : !selectedCompany.available ? (
        /* 3. Coming Soon Company View (Accenture / IBM) */
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-6 sm:p-8 space-y-6">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <button
              type="button"
              onClick={() => setSelectedCompanyId(null)}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-blue-600 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Back to Companies
            </button>
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-700 bg-amber-50 border border-amber-200 px-2.5 py-0.5 rounded-md">
              <Clock className="w-3 h-3" />
              Coming Soon
            </span>
          </div>

          <div className="py-8 text-center max-w-md mx-auto space-y-4">
            <div className="h-20 flex items-center justify-center">
              <img
                src={selectedCompany.logo}
                alt={`${selectedCompany.name} logo`}
                className="max-h-14 max-w-[200px] object-contain"
              />
            </div>
            <div>
              <h2 className="text-lg font-bold text-slate-900">
                {selectedCompany.name} Games Coming Soon
              </h2>
              <p className="text-sm text-slate-500 mt-1">
                We are preparing the {selectedCompany.name} cognitive assessment games suite. Meanwhile, you can practice all 6 games under Cognizant.
              </p>
            </div>
            <div className="flex items-center justify-center gap-2 pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setSelectedCompanyId(null)}
                className="text-xs border-slate-200 text-slate-700"
              >
                All Companies
              </Button>
              <Button
                type="button"
                onClick={() => setSelectedCompanyId('cognizant')}
                className="text-xs bg-blue-600 hover:bg-blue-700 text-white"
              >
                Open Cognizant Games
              </Button>
            </div>
          </div>
        </div>
      ) : (
        /* 4. Selected Company Games Grid (Cognizant) */
        <div className="space-y-5">
          <div>
            <button
              type="button"
              onClick={() => setSelectedCompanyId(null)}
              className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-600 hover:text-blue-600 transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              Back
            </button>
          </div>

          {visibleGames.length === 0 ? (
            <div className="text-center py-16 bg-white rounded-2xl border border-slate-200">
              <Gamepad2 className="h-12 w-12 text-slate-300 mx-auto mb-3" />
              <p className="text-slate-500 font-medium text-sm">
                No games available at the moment.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
              {visibleGames.map((g) => (
                <div
                  key={g.id}
                  onClick={() => {
                    if (!g.locked || isAdminOrTrainer) {
                      setActiveGameId(g.id);
                    }
                  }}
                  className={`group relative rounded-2xl overflow-hidden shadow-xs hover:shadow-md transition-all duration-200 border bg-white flex flex-col justify-between ${
                    g.locked && !isAdminOrTrainer
                      ? 'border-slate-200 opacity-75 cursor-not-allowed'
                      : 'border-slate-200/90 hover:border-blue-300 cursor-pointer'
                  }`}
                >
                  {/* Artwork Banner */}
                  <div
                    className={`relative h-44 bg-gradient-to-br ${g.accentBg} flex items-center justify-center p-5 overflow-hidden border-b border-slate-100`}
                  >
                    <img
                      src={g.artwork}
                      alt={g.title}
                      className="max-h-full max-w-full object-contain group-hover:scale-105 transition-transform duration-300"
                      loading="eager"
                    />

                    {/* Locked overlay */}
                    {g.locked && (
                      <div className="absolute inset-0 bg-slate-900/45 backdrop-blur-[2px] flex items-center justify-center">
                        <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-slate-900/80 text-white text-xs font-semibold">
                          <Lock className="h-3.5 w-3.5" />
                          Locked for Students
                        </span>
                      </div>
                    )}

                    {/* Admin/Trainer lock toggle */}
                    {isAdminOrTrainer && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleLock(g.id);
                        }}
                        className="absolute top-3 right-3 p-1.5 rounded-full bg-white/90 text-slate-700 hover:bg-white shadow-xs border border-slate-200 transition-all cursor-pointer z-10"
                        title={g.locked ? 'Unlock for students' : 'Lock for students'}
                      >
                        {g.locked ? (
                          <Lock className="w-3.5 h-3.5 text-rose-600" />
                        ) : (
                          <Unlock className="w-3.5 h-3.5 text-emerald-600" />
                        )}
                      </button>
                    )}
                  </div>

                  {/* Card Footer */}
                  <div className="p-4 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <h3 className="text-sm font-bold text-slate-900 group-hover:text-blue-700 transition-colors truncate">
                        {g.title}
                      </h3>
                      <p className="text-xs text-slate-500 mt-0.5 line-clamp-2">
                        {g.description}
                      </p>
                    </div>

                    <Button
                      type="button"
                      size="sm"
                      disabled={g.locked && !isAdminOrTrainer}
                      onClick={(e) => {
                        e.stopPropagation();
                        setActiveGameId(g.id);
                      }}
                      className="shrink-0 bg-blue-600 hover:bg-blue-700 text-white text-xs px-3 py-1.5"
                    >
                      <Play className="w-3.5 h-3.5 mr-1 fill-current" />
                      Play
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
