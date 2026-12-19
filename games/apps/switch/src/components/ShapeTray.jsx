import React from 'react';
import { getShapeById } from '../data/shapes.jsx';

export function ShapeTray({ shapeIds, className = 'shape-tray' }) {
  const isCompact = shapeIds.length >= 6 && className === 'shape-tray';
  return (
    <div className={`${className}${isCompact ? ' compact-gap' : ''}`}>
      {shapeIds.map((id, idx) => {
        const shape = getShapeById(id);
        return (
          <div key={`${id}-${idx}`} className="shape-item" title={shape.name}>
            {shape.render()}
          </div>
        );
      })}
    </div>
  );
}

export function TopFunnelSvg({ count }) {
  const width = 92;
  const dots = Array.from({ length: count }, (_, i) => {
    const cx = 14 + (i * (width - 28)) / (count - 1);
    return <circle key={i} cx={cx} cy="6" r="2.2" fill="#9a5138" />;
  });

  return (
    <div className="funnel-graphic" aria-hidden="true">
      <svg width="92" height="44" viewBox="0 0 92 44">
        <path d="M5 5h82L55 28v11H37V28z" fill="#f5d6c3" stroke="#9a5138" strokeWidth="2" />
        {dots}
      </svg>
    </div>
  );
}

export function BottomFunnelSvg({ count }) {
  const width = 92;
  const dots = Array.from({ length: count }, (_, i) => {
    const cx = 14 + (i * (width - 28)) / (count - 1);
    return <circle key={i} cx={cx} cy="38" r="2.2" fill="#9a5138" />;
  });

  return (
    <div className="funnel-graphic" aria-hidden="true">
      <svg width="92" height="44" viewBox="0 0 92 44">
        <path d="M37 5h18v11l32 23H5l32-23z" fill="#f5d6c3" stroke="#9a5138" strokeWidth="2" />
        {dots}
      </svg>
    </div>
  );
}
