import React from 'react';
import { Link } from 'react-router-dom';
import { SlidingGlassPill } from '@/shared/ui';

const MobileNavItem = ({ icon, label, to, active, badge, prominent }) => {
  return (
    <Link
      to={to}
      draggable={false}
      onDragStart={(e) => e.preventDefault()}
      className={prominent ? 'tab tab--prominent' : 'tab'}
      aria-pressed={prominent ? (active ? 'true' : 'false') : undefined}
      aria-current={active ? 'page' : undefined}
      aria-label={badge > 0 ? `${label}, ${badge} new` : label}
    >
      {active && (
        <SlidingGlassPill
          layoutId="mobile-bottom-nav-pill"
          radiusClass="rounded-full"
        />
      )}
      <span className="ico">
        {React.cloneElement(icon, {
          size: prominent ? 21 : 20,
          weight: active ? 'fill' : prominent ? 'bold' : 'regular',
          'aria-hidden': 'true',
        })}
        {badge > 0 && (
          <span className="badge">{badge > 9 ? '9+' : badge}</span>
        )}
      </span>
      <span className="relative z-10 truncate max-w-full px-1">{label}</span>
    </Link>
  );
};

export default MobileNavItem;
