import React from 'react';

export const SHAPES = [
  {
    id: 'triangle',
    name: 'Triangle',
    render: () => (
      <svg viewBox="0 0 48 48" width="100%" height="100%" aria-label="Triangle">
        <path
          d="M21.4 8.5c1.2-2 4-2 5.2 0l14.5 25c1.2 2-.2 4.5-2.6 4.5H9.5c-2.4 0-3.8-2.5-2.6-4.5l14.5-25z"
          fill="#f59e0b"
        />
      </svg>
    ),
  },
  {
    id: 'plus',
    name: 'Plus',
    render: () => (
      <svg viewBox="0 0 48 48" width="100%" height="100%" aria-label="Plus">
        <path
          d="M21 9a3 3 0 0 1 6 0v12h12a3 3 0 0 1 0 6H27v12a3 3 0 0 1-6 0V27H9a3 3 0 0 1 0-6h12V9z"
          fill="#2563eb"
        />
      </svg>
    ),
  },
  {
    id: 'star',
    name: 'Star',
    render: () => (
      <svg viewBox="0 0 48 48" width="100%" height="100%" aria-label="Star">
        <path
          d="M24 6.5l5.1 10.6 11.7 1.6-8.5 8.2 2.1 11.6L24 33l-10.4 5.5 2.1-11.6-8.5-8.2 11.7-1.6L24 6.5z"
          stroke="#9333ea"
          strokeWidth="2.5"
          strokeLinejoin="round"
          fill="#9333ea"
        />
      </svg>
    ),
  },
  {
    id: 'circle',
    name: 'Circle',
    render: () => (
      <svg viewBox="0 0 48 48" width="100%" height="100%" aria-label="Circle">
        <circle cx="24" cy="24" r="16" fill="#f43f5e" />
      </svg>
    ),
  },
  {
    id: 'square',
    name: 'Square',
    render: () => (
      <svg viewBox="0 0 48 48" width="100%" height="100%" aria-label="Square">
        <rect x="9" y="9" width="30" height="30" rx="5" fill="#10b981" />
      </svg>
    ),
  },
  {
    id: 'diamond',
    name: 'Diamond',
    render: () => (
      <svg viewBox="0 0 48 48" width="100%" height="100%" aria-label="Diamond">
        <path
          d="M24 6l16 18-16 18L8 24 24 6z"
          stroke="#06b6d4"
          strokeWidth="2"
          strokeLinejoin="round"
          fill="#06b6d4"
        />
      </svg>
    ),
  },
  {
    id: 'pentagon',
    name: 'Pentagon',
    render: () => (
      <svg viewBox="0 0 48 48" width="100%" height="100%" aria-label="Pentagon">
        <path
          d="M24 7l16 11.6-6.1 19H14.1L8 18.6 24 7z"
          stroke="#ea580c"
          strokeWidth="2"
          strokeLinejoin="round"
          fill="#ea580c"
        />
      </svg>
    ),
  },
  {
    id: 'hexagon',
    name: 'Hexagon',
    render: () => (
      <svg viewBox="0 0 48 48" width="100%" height="100%" aria-label="Hexagon">
        <path
          d="M24 6l15 9v18l-15 9-15-9V15l15-9z"
          stroke="#4f46e5"
          strokeWidth="2"
          strokeLinejoin="round"
          fill="#4f46e5"
        />
      </svg>
    ),
  },
  {
    id: 'oval',
    name: 'Oval',
    render: () => (
      <svg viewBox="0 0 48 48" width="100%" height="100%" aria-label="Oval">
        <ellipse cx="24" cy="24" rx="19" ry="12" fill="#db2777" />
      </svg>
    ),
  },
  {
    id: 'rectangle',
    name: 'Rectangle',
    render: () => (
      <svg viewBox="0 0 48 48" width="100%" height="100%" aria-label="Rectangle">
        <rect x="5" y="14" width="38" height="20" rx="4" fill="#0284c7" />
      </svg>
    ),
  },
  {
    id: 'parallelogram',
    name: 'Parallelogram',
    render: () => (
      <svg viewBox="0 0 48 48" width="100%" height="100%" aria-label="Parallelogram">
        <polygon points="14,12 43,12 34,36 5,36" fill="#0d9488" />
      </svg>
    ),
  },
];

export function getShapeById(id) {
  return SHAPES.find((s) => s.id === id) || SHAPES[0];
}
