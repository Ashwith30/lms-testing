import gridArtwork from '../../../shared/art/grid.svg';
import digitArtwork from '../../../shared/art/digit.svg';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import DigitChallenge from './components/DigitChallenge';
import GridChallenge from './components/GridChallenge';
import { IconPlay, IconTimer } from './components/Shapes';
import { BRIDGE_SOURCE, isAllowedOrigin } from './utils/iframeBridge';
import './App.css';

export default function App() {
  const iframeRef = useRef(null);

  const queryConfig = useMemo(() => {
    if (typeof window === 'undefined') {
      return {
        embed: false,
        game: '',
        autostart: false,
        company: 'Capgemini',
        mode: 'practice',
        shape: 'circle',
        accent: '',
      };
    }
    const params = new URLSearchParams(window.location.search);
    const requestedGame = params.get('game');
    return {
      embed: params.get('embed') === 'true',
      game: requestedGame === 'digit' ? 'digit' : requestedGame === 'grid' ? 'grid' : '',
      autostart: params.get('autostart') === 'true',
      company: params.get('company') || 'Capgemini',
      mode: params.get('mode') || 'practice',
      shape: params.get('shape') || 'circle',
      accent: params.get('accent') || '',
    };
  }, []);

  const [activeGame, setActiveGame] = useState(() => queryConfig.game || null);

  const embedUrl = useMemo(() => {
    if (typeof window === 'undefined' || !activeGame) return '';
    const params = new URLSearchParams();
    params.set('embed', 'true');
    params.set('game', activeGame);
    params.set('autostart', 'true');
    if (queryConfig.company) params.set('company', queryConfig.company);
    if (queryConfig.mode) params.set('mode', queryConfig.mode);
    if (queryConfig.shape) params.set('shape', queryConfig.shape);
    if (queryConfig.accent) params.set('accent', queryConfig.accent);
    return `${window.location.origin}${window.location.pathname}?${params.toString()}`;
  }, [activeGame, queryConfig.accent, queryConfig.company, queryConfig.mode, queryConfig.shape]);

  useEffect(() => {
    if (queryConfig.embed || typeof window === 'undefined') return undefined;

    const trustedOrigin = window.location.origin;
    const handleMessage = (event) => {
      if (!isAllowedOrigin(event, trustedOrigin)) return;
      const data = event.data;
      if (!data || data.source !== BRIDGE_SOURCE) return;

      if (data.type === 'EXIT_GAME') {
        setActiveGame(null);
      }
    };

    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [queryConfig.embed]);

  if (queryConfig.embed) {
    if (queryConfig.game === 'digit') {
      return (
        <DigitChallenge
          isEmbedded
          autoStart={queryConfig.autostart}
          companyName={queryConfig.company}
        />
      );
    }
    return (
      <GridChallenge
        isEmbedded
        autoStart={queryConfig.autostart}
        companyName={queryConfig.company}
        initialMode={queryConfig.mode}
        initialShape={queryConfig.shape}
        accentColor={queryConfig.accent}
      />
    );
  }

  if (activeGame) {
    return (
      <main className="iframe-container">
        <iframe
          key={activeGame}
          ref={iframeRef}
          src={embedUrl}
          title={`${queryConfig.company} ${
            activeGame === 'digit' ? 'Digit Challenge' : 'Grid Challenge'
          }`}
          className="game-iframe"
          allow="fullscreen"
          allowFullScreen
        />
      </main>
    );
  }

  return (
    <main className="hub-main">
      <div className="hub-grid">
        <section className="hub-card" aria-labelledby="grid-card-title">
          <img className="hub-preview hub-preview--grid" src={gridArtwork} alt="" />
          <h2 id="grid-card-title" className="hub-title">
            Grid Challenge
          </h2>
          <p className="hub-desc">
            Track darkened circles across a scattered field while solving interleaved symmetry
            checks, then mark them in exact order.
          </p>
          <div className="hub-meta-pill">
            <IconTimer />
            <span>1 MIN PRACTICE • 6 MIN TEST</span>
          </div>
          <button
            type="button"
            className="hub-start-btn"
            onClick={() => setActiveGame('grid')}
          >
            <IconPlay />
            Start the Game
          </button>
        </section>

        <section className="hub-card" aria-labelledby="digit-card-title">
          <img className="hub-preview hub-preview--digit" src={digitArtwork} alt="" />
          <h2 id="digit-card-title" className="hub-title">
            Digit Challenge
          </h2>
          <p className="hub-desc">
            Fill in the blanks using single digits 1–9 with no repeats. Equations are evaluated
            strictly from left to right.
          </p>
          <div className="hub-meta-pill">
            <IconTimer />
            <span>1 MIN PRACTICE • 6 MIN TEST</span>
          </div>
          <button
            type="button"
            className="hub-start-btn"
            onClick={() => setActiveGame('digit')}
          >
            <IconPlay />
            Start the Game
          </button>
        </section>
      </div>
    </main>
  );
}
