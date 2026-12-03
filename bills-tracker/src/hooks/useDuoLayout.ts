import { useEffect, useState } from 'react';

export interface DuoLayoutState {
  /** True on iPhone Duo unfolded 7.6" near-square inner screen (>= 700px) and tablets/desktop */
  isUnfolded: boolean;
  /** True on spacious desktop viewports (>= 1160px) where side nav shows full labels cleanly */
  isExpandedNav: boolean;
  width: number;
  height: number;
  aspectRatio: number;
}

const UNFOLDED_MIN_WIDTH = 700;
const EXPANDED_NAV_MIN_WIDTH = 1040;

function readLayout(): DuoLayoutState {
  if (typeof window === 'undefined') {
    return { isUnfolded: false, isExpandedNav: false, width: 390, height: 844, aspectRatio: 0.46 };
  }
  const width = window.innerWidth;
  const height = window.innerHeight;
  return {
    isUnfolded: width >= UNFOLDED_MIN_WIDTH,
    isExpandedNav: width >= EXPANDED_NAV_MIN_WIDTH,
    width,
    height,
    aspectRatio: height > 0 ? width / height : 1,
  };
}

/**
 * Tracks iPhone Duo fold transitions (5.4" outer screen <-> 7.6" near-square inner screen)
 * smoothly on resize and orientation changes.
 */
export function useDuoLayout(): DuoLayoutState {
  const [layout, setLayout] = useState<DuoLayoutState>(readLayout);

  useEffect(() => {
    let raf = 0;
    const handleResize = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        setLayout(readLayout());
      });
    };

    window.addEventListener('resize', handleResize);
    window.addEventListener('orientationchange', handleResize);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('orientationchange', handleResize);
    };
  }, []);

  return layout;
}
