import React from 'react';

// Use the same icon as the GatedSpace Windows app, including its transparent corners.
const source = new URL('./assets/gatedspace.png', import.meta.url).href;

export function GatedSpaceMark({size = 19, className, style}: {
  size?: number | string;
  className?: string;
  style?: React.CSSProperties;
  strokeWidth?: number;
}) {
  return <img src={source} width={size} height={size} alt="" aria-hidden="true"
    draggable={false} className={className} style={{flexShrink: 0, verticalAlign: 'middle', ...style}}/>;
}
