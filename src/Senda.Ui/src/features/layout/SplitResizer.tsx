import { useRef, useState } from 'react';

interface SplitResizerProps {
  orientation: 'vertical-bar' | 'horizontal-bar';
  onDrag: (clientX: number, clientY: number) => void;
  onDoubleClick?: () => void;
  onStep?: (delta: number) => void;
  ariaLabel: string;
}

export function SplitResizer({
  orientation,
  onDrag,
  onDoubleClick,
  onStep,
  ariaLabel,
}: SplitResizerProps) {
  const [dragging, setDragging] = useState(false);
  const prevUserSelectRef = useRef<string>('');
  const isVerticalBar = orientation === 'vertical-bar';

  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) {
      return;
    }
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    prevUserSelectRef.current = document.body.style.userSelect;
    document.body.style.userSelect = 'none';
    setDragging(true);
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging) {
      return;
    }
    onDrag(event.clientX, event.clientY);
  };

  const endDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging) {
      return;
    }
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    document.body.style.userSelect = prevUserSelectRef.current;
    setDragging(false);
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (!onStep) {
      return;
    }
    if (isVerticalBar) {
      if (event.key === 'ArrowLeft') {
        event.preventDefault();
        onStep(-1);
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        onStep(1);
      }
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      onStep(-1);
    } else if (event.key === 'ArrowDown') {
      event.preventDefault();
      onStep(1);
    }
  };

  return (
    <div
      role="separator"
      tabIndex={0}
      aria-label={ariaLabel}
      aria-orientation={isVerticalBar ? 'vertical' : 'horizontal'}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onDoubleClick={onDoubleClick}
      onKeyDown={handleKeyDown}
      className={`group relative shrink-0 touch-none select-none focus:outline-none ${
        isVerticalBar
          ? 'w-1.5 cursor-col-resize'
          : 'h-1.5 cursor-row-resize'
      }`}
    >
      <div
        className={`absolute transition-colors ${
          isVerticalBar
            ? 'inset-y-0 left-1/2 w-px -translate-x-1/2'
            : 'inset-x-0 top-1/2 h-px -translate-y-1/2'
        } ${
          dragging
            ? 'bg-blue-500'
            : 'bg-slate-800 group-hover:bg-blue-500/70 group-focus-visible:bg-blue-500'
        }`}
      />
    </div>
  );
}
