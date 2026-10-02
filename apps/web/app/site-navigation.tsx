'use client';

import Link from 'next/link';
import { useEffect, useRef } from 'react';

export function SiteNavigation() {
  const menuRef = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    const closeOnOutsideInteraction = (target: EventTarget | null) => {
      const menu = menuRef.current;
      if (menu?.open && target instanceof Node && !menu.contains(target)) {
        menu.open = false;
      }
    };
    const onPointerDown = (event: PointerEvent) =>
      closeOnOutsideInteraction(event.target);
    const onFocusIn = (event: FocusEvent) =>
      closeOnOutsideInteraction(event.target);
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && menuRef.current?.open) {
        menuRef.current.open = false;
        menuRef.current.querySelector('summary')?.focus();
      }
    };

    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('focusin', onFocusIn);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('focusin', onFocusIn);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  return (
    <header className="site-navigation">
      <Link
        className="site-navigation-brand"
        href="/"
        aria-label="Language Learner home"
      >
        <span aria-hidden="true">L</span>
        Language Learner
      </Link>
      <nav className="site-navigation-links" aria-label="Main navigation">
        <Link href="/history">Conversations</Link>
        <Link href="/reviews">Reviews</Link>
        <Link href="/dictionary">Dictionary</Link>
        <Link href="/tasks/create">Create new task</Link>
      </nav>
      <details className="site-navigation-menu" ref={menuRef}>
        <summary aria-label="Open configuration menu">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M4 6h16M4 12h16M4 18h16" />
          </svg>
        </summary>
        <nav aria-label="Configuration">
          <Link
            href="/settings"
            onClick={(event) => {
              const menu = event.currentTarget.closest('details');
              if (menu) menu.open = false;
            }}
          >
            Settings
          </Link>
        </nav>
      </details>
    </header>
  );
}
